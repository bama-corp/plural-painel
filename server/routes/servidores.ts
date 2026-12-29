import { Router } from 'express'
import { prisma } from '../lib/prisma.js'
import { authMiddleware, canAccessServidores, canManageServidores, canEditServidorCustos } from '../middleware/auth.js'
import type { AuthPayload } from '../middleware/auth.js'
import { auditLog } from '../middleware/audit.js'
import { templates } from '../services/whatsapp.js'
import {
  notifyPanelUsers,
  notifyServidorClients,
  formatDateBr,
  markExpiredClientsStatus,
} from '../lib/whatsappNotify.js'
import { activeClientsCountSelect } from '../lib/activeClients.js'
import {
  adicionarCreditosServidor,
  ensureServidorCreditosColumns,
  loadServidorCreditos,
  loadServidorCreditosMap,
  saveServidorCreditos,
} from '../lib/servidorCreditos.js'
import { recordServerPayment, recordCreditPurchase } from '../lib/financeService.js'
import { STATUS_DESATIVADO, isServidorDesativado } from '../lib/inactiveStatus.js'

const router = Router()

router.use(authMiddleware)

async function ensureServidorPagamentoColumns(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    ALTER TABLE servidores
    ADD COLUMN IF NOT EXISTS mensalidade DECIMAL(10,2)
  `)
  await prisma.$executeRawUnsafe(`
    ALTER TABLE servidores
    ADD COLUMN IF NOT EXISTS data_pagamento TIMESTAMP
  `)
  await ensureServidorCreditosColumns()
}

function parseCreditosInfinitos(raw: unknown, fallback = true): boolean {
  if (raw === false || raw === 'false' || raw === 0 || raw === '0') return false
  if (raw === true || raw === 'true' || raw === 1 || raw === '1') return true
  return fallback
}

function parseCreditos(raw: unknown, fallback = 0): number {
  if (raw == null || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.trunc(n)
}

function parseValorCredito(raw: unknown): number | null {
  if (raw == null || raw === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.round(n * 100) / 100
}

function addMonthsKeepingDay(base: Date, months: number): Date {
  const d = new Date(base)
  d.setHours(0, 0, 0, 0)
  const billingDay = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(billingDay, lastDay))
  return d
}

router.get('/', async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessServidores(user.role)) return res.status(403).json({ error: 'Sem acesso a servidores' })
  await ensureServidorPagamentoColumns().catch(() => {})
  await markExpiredClientsStatus().catch(() => {})
  const list = await prisma.servidor.findMany({
    orderBy: { nome: 'asc' },
    include: {
      _count: { select: activeClientsCountSelect() },
      servidor: { select: { id: true, nome: true } },
    },
  })
  const pagamentos = await prisma.$queryRawUnsafe<Array<{ id: number; mensalidade: number | null; data_pagamento: Date | null }>>(
    'SELECT id, mensalidade, data_pagamento FROM servidores'
  ).catch(() => [])
  const pagamentosMap = new Map<number, { mensalidade: number | null; data_pagamento: Date | null }>(
    pagamentos.map((p) => [p.id, { mensalidade: p.mensalidade, data_pagamento: p.data_pagamento }])
  )
  const creditosMap = await loadServidorCreditosMap().catch(() => new Map())
  res.json(
    list.map((s) => {
      const { _count, servidor, ...rest } = s
      const pay = pagamentosMap.get(s.id)
      const cred = creditosMap.get(s.id)
      return {
        ...rest,
        totalClientes: _count.clients,
        servidor,
        mensalidade: pay?.mensalidade != null ? Number(pay.mensalidade) : null,
        dataPagamento: pay?.data_pagamento ?? null,
        creditosInfinitos: cred?.creditosInfinitos ?? true,
        creditos: cred?.creditos ?? 0,
        valorCredito: cred?.valorCredito ?? null,
      }
    })
  )
})

router.get('/:id', async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessServidores(user.role)) return res.status(403).json({ error: 'Sem acesso a servidores' })
  const s = await prisma.servidor.findUnique({
    where: { id: Number(req.params.id) },
    include: { clients: true },
  })
  if (!s) return res.status(404).json({ error: 'Servidor não encontrado' })
  const cred = await loadServidorCreditos(s.id).catch(() => ({
    creditosInfinitos: true,
    creditos: 0,
    valorCredito: null,
  }))
  res.json({ ...s, ...cred })
})

router.post('/', auditLog('create_servidor', 'servidor'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageServidores(user.role)) return res.status(403).json({ error: 'Sem permissão para criar servidores' })
  const { nome, tipo, status, servidorId, mensalidade, dataPagamento, creditosInfinitos, creditos, valorCredito } =
    req.body
  await ensureServidorPagamentoColumns().catch(() => {})
  const infinito = parseCreditosInfinitos(creditosInfinitos, true)
  const saldo = infinito ? 0 : parseCreditos(creditos, 0)
  const precoCredito = infinito ? null : parseValorCredito(valorCredito)
  const data: Record<string, unknown> = {
    nome: nome || 'Novo servidor',
    tipo: tipo || 'principal',
    status: status || 'online',
  }
  if (tipo === 'secundario' && servidorId) data.servidorId = Number(servidorId)
  else if (tipo !== 'secundario') data.servidorId = null
  const servidor = await prisma.servidor.create({ data: data as never })
  await saveServidorCreditos(servidor.id, infinito, saldo, precoCredito).catch(() => {})
  if (infinito && tipo === 'principal' && (mensalidade !== undefined || dataPagamento !== undefined)) {
    await prisma.$executeRawUnsafe(
      'UPDATE servidores SET mensalidade = $1, data_pagamento = $2 WHERE id = $3',
      mensalidade != null && mensalidade !== '' ? Number(mensalidade) : null,
      dataPagamento ? new Date(dataPagamento) : null,
      servidor.id
    ).catch(() => {})
  }
  const pay = await prisma.$queryRawUnsafe<Array<{ mensalidade: number | null; data_pagamento: Date | null }>>(
    'SELECT mensalidade, data_pagamento FROM servidores WHERE id = $1',
    servidor.id
  ).then((r) => r[0]).catch(() => ({ mensalidade: null, data_pagamento: null }))
  res.status(201).json({
    ...servidor,
    mensalidade: pay?.mensalidade != null ? Number(pay.mensalidade) : null,
    dataPagamento: pay?.data_pagamento ?? null,
    creditosInfinitos: infinito,
    creditos: saldo,
    valorCredito: precoCredito,
  })
  void notifyPanelUsers('servidores', `Novo servidor IPTV: "${servidor.nome}" (${servidor.tipo}).`)
})

router.patch('/:id', auditLog('update_servidor', 'servidor'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  const id = Number(req.params.id)
  const existing = await prisma.servidor.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Servidor não encontrado' })
  const { nome, tipo, status, servidorId, mensalidade, dataPagamento, creditosInfinitos, creditos, valorCredito } =
    req.body
  const wantsCreditos = creditosInfinitos !== undefined || creditos !== undefined
  const wantsGestao =
    nome != null || tipo != null || status != null || servidorId != null || wantsCreditos
  const wantsCustos =
    mensalidade !== undefined || dataPagamento !== undefined || valorCredito !== undefined
  if (wantsGestao && !canManageServidores(user.role)) {
    return res.status(403).json({ error: 'Sem permissão para editar servidores' })
  }
  if (wantsCustos && !canEditServidorCustos(user.role)) {
    return res.status(403).json({ error: 'Sem permissão para editar custos do servidor' })
  }
  if (!wantsGestao && !wantsCustos) {
    return res.status(400).json({ error: 'Nada para atualizar' })
  }
  await ensureServidorPagamentoColumns().catch(() => {})
  const update: Record<string, unknown> = {}
  if (canManageServidores(user.role)) {
    if (nome != null) update.nome = nome
    if (tipo != null) update.tipo = tipo
    if (status != null) update.status = status
    if (tipo === 'secundario' && servidorId != null) update.servidorId = Number(servidorId)
    else if (tipo != null && tipo !== 'secundario') update.servidorId = null
  }
  const servidor =
    Object.keys(update).length > 0
      ? await prisma.servidor.update({ where: { id }, data: update })
      : existing
  let cred = await loadServidorCreditos(id).catch(() => ({
    creditosInfinitos: true,
    creditos: 0,
    valorCredito: null as number | null,
  }))
  if (wantsCreditos && canManageServidores(user.role)) {
    const infinito =
      creditosInfinitos !== undefined
        ? parseCreditosInfinitos(creditosInfinitos, cred.creditosInfinitos)
        : cred.creditosInfinitos
    const saldo =
      creditos !== undefined ? parseCreditos(creditos, cred.creditos) : cred.creditos
    await saveServidorCreditos(id, infinito, infinito ? 0 : saldo).catch(() => {})
    cred = { ...cred, creditosInfinitos: infinito, creditos: infinito ? 0 : saldo }
  }
  if (wantsCustos && canEditServidorCustos(user.role)) {
    if (!cred.creditosInfinitos) {
      const preco =
        valorCredito !== undefined ? parseValorCredito(valorCredito) : cred.valorCredito
      await saveServidorCreditos(id, false, cred.creditos, preco).catch(() => {})
      cred = { ...cred, valorCredito: preco }
    } else {
      await prisma.$executeRawUnsafe(
        'UPDATE servidores SET mensalidade = $1, data_pagamento = $2 WHERE id = $3',
        mensalidade != null && mensalidade !== '' ? Number(mensalidade) : null,
        dataPagamento ? new Date(dataPagamento) : null,
        id
      ).catch(() => {})
    }
  }
  const pay = await prisma.$queryRawUnsafe<Array<{ mensalidade: number | null; data_pagamento: Date | null }>>(
    'SELECT mensalidade, data_pagamento FROM servidores WHERE id = $1',
    id
  ).then((r) => r[0]).catch(() => ({ mensalidade: null, data_pagamento: null }))
  res.json({
    ...servidor,
    mensalidade: pay?.mensalidade != null ? Number(pay.mensalidade) : null,
    dataPagamento: pay?.data_pagamento ?? null,
    ...cred,
    valorCredito: cred.valorCredito,
  })
  if (status != null && status !== existing.status && (status === 'offline' || status === 'instável')) {
    void notifyPanelUsers(
      'servidores',
      `Servidor "${servidor.nome}" passou a ${status}.`
    )
    if (status === 'offline') {
      void notifyServidorClients(id, (nome) => templates.servidorManutencao(nome, servidor.nome))
    }
  }
})

router.post('/:id/pagar-mes-principal', auditLog('pay_servidor_month', 'servidor'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessServidores(user.role)) return res.status(403).json({ error: 'Sem acesso a servidores' })
  const id = Number(req.params.id)
  const existing = await prisma.servidor.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Servidor não encontrado' })
  if (existing.tipo !== 'principal') {
    return res.status(400).json({ error: 'Pagamento disponível apenas para servidores principais.' })
  }
  await ensureServidorPagamentoColumns().catch(() => {})
  const credPay = await loadServidorCreditos(id).catch(() => ({
    creditosInfinitos: true,
    creditos: 0,
    valorCredito: null,
  }))
  if (!credPay.creditosInfinitos) {
    return res.status(400).json({
      error: 'Servidores limitados são geridos por créditos, não por data de pagamento.',
    })
  }
  const pay = await prisma.$queryRawUnsafe<Array<{ data_pagamento: Date | null }>>(
    'SELECT data_pagamento FROM servidores WHERE id = $1',
    id
  ).then((r) => r[0]).catch(() => ({ data_pagamento: null }))
  const mesesRaw = Number(req.body?.meses)
  const mesesAdd = Number.isFinite(mesesRaw) ? Math.min(24, Math.max(1, Math.round(mesesRaw))) : 1
  const base = pay?.data_pagamento ? new Date(pay.data_pagamento) : new Date()
  const next = addMonthsKeepingDay(base, mesesAdd)
  await prisma.$executeRawUnsafe('UPDATE servidores SET data_pagamento = $1 WHERE id = $2', next, id)
  void recordServerPayment({ servidorId: id, meses: mesesAdd, userId: user.userId }).catch((e) => {
    console.error('[servidores] movimento pagamento:', e)
  })
  const updated = await prisma.$queryRawUnsafe<Array<{ mensalidade: number | null; data_pagamento: Date | null }>>(
    'SELECT mensalidade, data_pagamento FROM servidores WHERE id = $1',
    id
  ).then((r) => r[0]).catch(() => ({ mensalidade: null, data_pagamento: null }))
  res.json({
    id: existing.id,
    nome: existing.nome,
    tipo: existing.tipo,
    status: existing.status,
    mensalidade: updated?.mensalidade != null ? Number(updated.mensalidade) : null,
    dataPagamento: updated?.data_pagamento ?? null,
  })
  const fimStr = updated?.data_pagamento ? formatDateBr(updated.data_pagamento) : '—'
  void notifyPanelUsers(
    ['servidores', 'financeiro'],
    `Pagamento servidor registado: "${existing.nome}" — próximo pagamento ${fimStr}.`
  )
})

router.post('/:id/adicionar-creditos', auditLog('add_servidor_creditos', 'servidor'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageServidores(user.role) && !canEditServidorCustos(user.role)) {
    return res.status(403).json({ error: 'Sem permissão para adicionar créditos' })
  }
  const id = Number(req.params.id)
  const existing = await prisma.servidor.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Servidor não encontrado' })
  const quantidadeRaw = Number(req.body?.creditos)
  const quantidade = Number.isFinite(quantidadeRaw) ? Math.trunc(quantidadeRaw) : 0
  if (quantidade < 1) {
    return res.status(400).json({ error: 'Indique quantos créditos deseja adicionar.' })
  }
  try {
    const antes = await loadServidorCreditos(id)
    const cred = await adicionarCreditosServidor(id, quantidade)
    const custoUnitario =
      req.body?.custoUnitario != null
        ? Number(req.body.custoUnitario)
        : req.body?.valorTotal != null
          ? Number(req.body.valorTotal) / quantidade
          : cred.valorCredito
    void recordCreditPurchase({
      servidorId: id,
      quantidade,
      custoUnitario,
      saldoAntes: antes.creditos,
      userId: user.userId,
    }).catch((e) => {
      console.error('[servidores] compra créditos:', e)
    })
    res.json({
      id: existing.id,
      nome: existing.nome,
      tipo: existing.tipo,
      status: existing.status,
      ...cred,
    })
    const total =
      cred.valorCredito != null ? ` · ${(quantidade * cred.valorCredito).toFixed(2)} kz` : ''
    void notifyPanelUsers(
      ['servidores', 'financeiro'],
      `Créditos adicionados: "${existing.nome}" — +${quantidade} crédito(s)${total}. Saldo ${cred.creditos}.`
    )
  } catch (e) {
    return res.status(400).json({ error: e instanceof Error ? e.message : 'Erro ao adicionar créditos' })
  }
})

router.post('/:id/suspender', auditLog('suspend_servidor', 'servidor'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageServidores(user.role)) return res.status(403).json({ error: 'Sem permissão para suspender servidores' })
  const id = Number(req.params.id)
  const existing = await prisma.servidor.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Servidor não encontrado' })
  if (isServidorDesativado(existing.status)) {
    return res.status(400).json({ error: 'Servidor desativado. Reative-o antes de suspender.' })
  }
  if (existing.status === 'offline') {
    return res.status(400).json({ error: 'Servidor já está suspenso/offline.' })
  }
  const servidor = await prisma.servidor.update({
    where: { id },
    data: { status: 'offline' },
  })
  void notifyPanelUsers('servidores', `Servidor "${servidor.nome}" suspenso (offline).`)
  void notifyServidorClients(id, (nome) => templates.servidorManutencao(nome, servidor.nome))
  res.json(servidor)
})

router.post('/:id/desativar', auditLog('deactivate_servidor', 'servidor'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageServidores(user.role)) return res.status(403).json({ error: 'Sem permissão para desativar servidores' })
  const id = Number(req.params.id)
  const existing = await prisma.servidor.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Servidor não encontrado' })
  if (isServidorDesativado(existing.status)) {
    return res.status(400).json({ error: 'Servidor já está desativado.' })
  }
  const servidor = await prisma.servidor.update({
    where: { id },
    data: { status: STATUS_DESATIVADO },
  })
  void notifyPanelUsers('servidores', `Servidor "${servidor.nome}" desativado. Saiu das estatísticas.`)
  res.json(servidor)
})

router.post('/:id/reativar', auditLog('reactivate_servidor', 'servidor'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageServidores(user.role)) return res.status(403).json({ error: 'Sem permissão para reativar servidores' })
  const id = Number(req.params.id)
  const existing = await prisma.servidor.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Servidor não encontrado' })
  if (!isServidorDesativado(existing.status)) {
    return res.status(400).json({ error: 'Só é possível reativar um servidor desativado.' })
  }
  const servidor = await prisma.servidor.update({
    where: { id },
    data: { status: 'online' },
  })
  void notifyPanelUsers('servidores', `Servidor "${servidor.nome}" reativado.`)
  res.json(servidor)
})

router.delete('/:id', auditLog('delete_servidor', 'servidor'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageServidores(user.role)) return res.status(403).json({ error: 'Sem permissão para eliminar servidores' })
  await prisma.servidor.delete({ where: { id: Number(req.params.id) } })
  res.status(204).send()
})

export default router
