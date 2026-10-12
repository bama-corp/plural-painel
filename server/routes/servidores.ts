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
} from '../lib/whatsappNotify.js'
import {
  ensureServidorCreditosColumns,
  loadServidorCreditos,
  loadServidorCreditosMap,
  saveServidorCreditos,
} from '../lib/servidorCreditos.js'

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
  const list = await prisma.servidor.findMany({
    orderBy: { nome: 'asc' },
    include: {
      _count: { select: { clients: true } },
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
  }))
  res.json({ ...s, ...cred })
})

router.post('/', auditLog('create_servidor', 'servidor'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageServidores(user.role)) return res.status(403).json({ error: 'Sem permissão para criar servidores' })
  const { nome, tipo, status, servidorId, mensalidade, dataPagamento, creditosInfinitos, creditos } =
    req.body
  await ensureServidorPagamentoColumns().catch(() => {})
  const infinito = parseCreditosInfinitos(creditosInfinitos, true)
  const saldo = infinito ? 0 : parseCreditos(creditos, 0)
  const data: Record<string, unknown> = {
    nome: nome || 'Novo servidor',
    tipo: tipo || 'principal',
    status: status || 'online',
  }
  if (tipo === 'secundario' && servidorId) data.servidorId = Number(servidorId)
  else if (tipo !== 'secundario') data.servidorId = null
  const servidor = await prisma.servidor.create({ data: data as never })
  await saveServidorCreditos(servidor.id, infinito, saldo).catch(() => {})
  if (tipo === 'principal' && (mensalidade !== undefined || dataPagamento !== undefined)) {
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
  })
  void notifyPanelUsers('servidores', `Novo servidor IPTV: "${servidor.nome}" (${servidor.tipo}).`)
})

router.patch('/:id', auditLog('update_servidor', 'servidor'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  const id = Number(req.params.id)
  const existing = await prisma.servidor.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Servidor não encontrado' })
  const { nome, tipo, status, servidorId, mensalidade, dataPagamento, creditosInfinitos, creditos } =
    req.body
  const wantsCreditos = creditosInfinitos !== undefined || creditos !== undefined
  const wantsGestao =
    nome != null || tipo != null || status != null || servidorId != null || wantsCreditos
  const wantsCustos = mensalidade !== undefined || dataPagamento !== undefined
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
  }))
  if (wantsCreditos && canManageServidores(user.role)) {
    const infinito =
      creditosInfinitos !== undefined
        ? parseCreditosInfinitos(creditosInfinitos, cred.creditosInfinitos)
        : cred.creditosInfinitos
    const saldo =
      creditos !== undefined ? parseCreditos(creditos, cred.creditos) : cred.creditos
    await saveServidorCreditos(id, infinito, saldo).catch(() => {})
    cred = { creditosInfinitos: infinito, creditos: saldo }
  }
  if (wantsCustos && canEditServidorCustos(user.role)) {
    await prisma.$executeRawUnsafe(
      'UPDATE servidores SET mensalidade = $1, data_pagamento = $2 WHERE id = $3',
      mensalidade != null && mensalidade !== '' ? Number(mensalidade) : null,
      dataPagamento ? new Date(dataPagamento) : null,
      id
    ).catch(() => {})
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
  const pay = await prisma.$queryRawUnsafe<Array<{ data_pagamento: Date | null }>>(
    'SELECT data_pagamento FROM servidores WHERE id = $1',
    id
  ).then((r) => r[0]).catch(() => ({ data_pagamento: null }))
  const mesesRaw = Number(req.body?.meses)
  const mesesAdd = Number.isFinite(mesesRaw) ? Math.min(24, Math.max(1, Math.round(mesesRaw))) : 1
  const base = pay?.data_pagamento ? new Date(pay.data_pagamento) : new Date()
  const next = addMonthsKeepingDay(base, mesesAdd)
  await prisma.$executeRawUnsafe('UPDATE servidores SET data_pagamento = $1 WHERE id = $2', next, id)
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

router.post('/:id/suspender', auditLog('suspend_servidor', 'servidor'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageServidores(user.role)) return res.status(403).json({ error: 'Sem permissão para suspender servidores' })
  const id = Number(req.params.id)
  const existing = await prisma.servidor.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Servidor não encontrado' })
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

router.delete('/:id', auditLog('delete_servidor', 'servidor'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageServidores(user.role)) return res.status(403).json({ error: 'Sem permissão para eliminar servidores' })
  await prisma.servidor.delete({ where: { id: Number(req.params.id) } })
  res.status(204).send()
})

export default router
