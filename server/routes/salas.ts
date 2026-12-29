import { Router } from 'express'
import { prisma } from '../lib/prisma.js'
import { authMiddleware, canAccessSalas, canManageSalas, canEditSalaCustos } from '../middleware/auth.js'
import type { AuthPayload } from '../middleware/auth.js'
import { auditLog } from '../middleware/audit.js'
import { templates } from '../services/whatsapp.js'
import { notifyPanelUsers, notifySalaClients, formatDateBr, markExpiredClientsStatus } from '../lib/whatsappNotify.js'
import { activeClientsCountSelect } from '../lib/activeClients.js'
import { decryptField, encryptField } from '../lib/fieldCrypto.js'
import { recordSalaPayment, readyFinance } from '../lib/financeService.js'
import { STATUS_DESATIVADO } from '../lib/inactiveStatus.js'

const router = Router()

/** Garante que a coluna status existe em salas (para quando o Prisma Client ainda não foi regenerado). */
async function ensureSalaStatusColumn(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    ALTER TABLE salas ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ativo'
  `)
}

function stripSalaSenha<T extends { senha?: string | null }>(s: T) {
  const { senha, ...rest } = s
  return { ...rest, senhaSet: !!(senha && String(senha).length > 0) }
}

function withDecryptedSenha<T extends { senha?: string | null }>(s: T) {
  return { ...s, senha: decryptField(s.senha ?? null) }
}

/**
 * Soma meses preservando o dia de referência da própria sala.
 * Ex.: 03/01 -> 03/02 -> 03/03 (independente da data atual).
 */
function addMonthsKeepingBillingDay(base: Date, months: number): Date {
  const d = new Date(base)
  d.setHours(0, 0, 0, 0)
  const billingDay = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(billingDay, lastDay))
  return d
}

router.use(authMiddleware)

router.get('/', async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessSalas(user.role)) return res.status(403).json({ error: 'Sem acesso a salas' })
  await ensureSalaStatusColumn().catch(() => {})
  await readyFinance().catch(() => {})
  await markExpiredClientsStatus().catch(() => {})
  const [list, linkedCounts] = await Promise.all([
    prisma.sala.findMany({
      orderBy: { nome: 'asc' },
      include: { _count: { select: activeClientsCountSelect() } },
    }),
    prisma.client.groupBy({
      by: ['salaId'],
      where: { salaId: { not: null } },
      _count: { _all: true },
    }),
  ])
  const linkedMap = Object.fromEntries(
    linkedCounts.filter((r) => r.salaId != null).map((r) => [r.salaId as number, r._count._all])
  )
  let statusMap: Record<number, string> = {}
  try {
    const withStatus = await prisma.$queryRawUnsafe<Array<{ id: number; status: string }>>(
      'SELECT id, status FROM salas ORDER BY nome ASC'
    )
    statusMap = Object.fromEntries((withStatus ?? []).map((r) => [r.id, r.status]))
  } catch {
    // coluna status pode não existir ainda
  }
  res.json(
    list.map((s) => {
      const { _count, ...rest } = s
      return {
        ...stripSalaSenha(rest),
        custoMensal: rest.custoMensal != null ? Number(rest.custoMensal) : null,
        status: statusMap[s.id] ?? 'ativo',
        totalClientes: _count.clients,
        totalClientesVinculados: linkedMap[s.id] ?? 0,
      }
    })
  )
})

router.post('/', auditLog('create_sala', 'sala'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageSalas(user.role)) return res.status(403).json({ error: 'Sem permissão para criar salas' })
  const { nome, email, senha, observacoes, dataFim } = req.body
  if (!nome || String(nome).trim() === '') return res.status(400).json({ error: 'Nome da sala é obrigatório' })
  try {
    await ensureSalaStatusColumn()
    const sala = await prisma.sala.create({
      data: {
        nome: String(nome).trim(),
        email: email != null && String(email).trim() !== '' ? String(email).trim() : null,
        senha: senha != null && String(senha) !== '' ? encryptField(String(senha)) : null,
        observacoes: observacoes != null ? String(observacoes).trim() || null : null,
        dataFim: dataFim ? new Date(dataFim) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    })
    const withStatus = await prisma.$queryRawUnsafe<Array<{ status: string }>>('SELECT status FROM salas WHERE id = $1', sala.id).then((r) => r[0])
    void notifyPanelUsers('salas', `Nova sala Netflix: "${sala.nome}" — renovação ${formatDateBr(sala.dataFim ?? new Date())}.`)
    res.status(201).json({ ...withDecryptedSenha(sala), status: withStatus?.status ?? 'ativo' })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Erro ao criar sala'
    if (message.includes('FIELD_ENCRYPTION_KEY')) {
      return res.status(503).json({
        error:
          'FIELD_ENCRYPTION_KEY em falta no ambiente. Define a variável no Vercel (Production/Preview) e volta a fazer deploy.',
      })
    }
    console.error('[salas] create:', e)
    res.status(500).json({ error: message })
  }
})

// Rotas com path específico antes de /:id para não serem capturadas por outras
router.post('/:id/suspender', auditLog('suspend_sala', 'sala'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageSalas(user.role)) return res.status(403).json({ error: 'Sem permissão para suspender salas' })
  const id = Number(req.params.id)
  const existing = await prisma.sala.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Sala não encontrada' })
  try {
    await ensureSalaStatusColumn()
    await prisma.$executeRawUnsafe('UPDATE salas SET status = $1 WHERE id = $2', 'suspenso', id)
    const [row] = await prisma.$queryRawUnsafe<Array<{ id: number; nome: string; observacoes: string | null; data_fim: Date | null; status: string; createdAt: Date; updatedAt: Date }>>(
      'SELECT id, nome, observacoes, data_fim, status, "createdAt", "updatedAt" FROM salas WHERE id = $1',
      id
    )
    const countResult = await prisma.$queryRawUnsafe<Array<{ count: number }>>('SELECT COUNT(*)::int as count FROM clients WHERE sala_id = $1', id)
    const totalClientes = countResult[0]?.count ?? 0
    if (!row) return res.status(500).json({ error: 'Erro ao obter sala após suspender' })
    void notifySalaClients(id, (nome) => templates.salaSuspensa(nome, row.nome))
    void notifyPanelUsers('salas', `Sala Netflix suspensa: "${row.nome}" (${totalClientes} cliente(s)).`)
    res.json({
      id: row.id,
      nome: row.nome,
      observacoes: row.observacoes,
      dataFim: row.data_fim,
      status: row.status,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      totalClientes,
    })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Erro ao suspender'
    res.status(500).json({ error: message })
  }
})

router.post('/:id/desativar', auditLog('deactivate_sala', 'sala'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageSalas(user.role)) return res.status(403).json({ error: 'Sem permissão para desativar salas' })
  const id = Number(req.params.id)
  const existing = await prisma.sala.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Sala não encontrada' })
  try {
    await ensureSalaStatusColumn()
    const current = await prisma.$queryRawUnsafe<Array<{ status: string }>>(
      'SELECT status FROM salas WHERE id = $1',
      id
    ).then((r) => r[0]?.status ?? 'ativo')
    if (current === STATUS_DESATIVADO) {
      return res.status(400).json({ error: 'Sala já está desativada.' })
    }
    await prisma.$executeRawUnsafe('UPDATE salas SET status = $1 WHERE id = $2', STATUS_DESATIVADO, id)
    const [row] = await prisma.$queryRawUnsafe<Array<{ id: number; nome: string; observacoes: string | null; data_fim: Date | null; status: string; createdAt: Date; updatedAt: Date }>>(
      'SELECT id, nome, observacoes, data_fim, status, "createdAt", "updatedAt" FROM salas WHERE id = $1',
      id
    )
    const countResult = await prisma.$queryRawUnsafe<Array<{ count: number }>>('SELECT COUNT(*)::int as count FROM clients WHERE sala_id = $1', id)
    const totalClientes = countResult[0]?.count ?? 0
    if (!row) return res.status(500).json({ error: 'Erro ao obter sala após desativar' })
    void notifyPanelUsers('salas', `Sala Netflix desativada: "${row.nome}" (${totalClientes} cliente(s)). Saiu das estatísticas.`)
    res.json({
      id: row.id,
      nome: row.nome,
      observacoes: row.observacoes,
      dataFim: row.data_fim,
      status: row.status,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      totalClientes,
    })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Erro ao desativar'
    res.status(500).json({ error: message })
  }
})

router.post('/:id/ativar', auditLog('activate_sala', 'sala'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageSalas(user.role)) return res.status(403).json({ error: 'Sem permissão para ativar salas' })
  const id = Number(req.params.id)
  const existing = await prisma.sala.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Sala não encontrada' })
  try {
    await ensureSalaStatusColumn()
    await prisma.$executeRawUnsafe('UPDATE salas SET status = $1 WHERE id = $2', 'ativo', id)
    const [row] = await prisma.$queryRawUnsafe<Array<{ id: number; nome: string; observacoes: string | null; data_fim: Date | null; status: string; createdAt: Date; updatedAt: Date }>>(
      'SELECT id, nome, observacoes, data_fim, status, "createdAt", "updatedAt" FROM salas WHERE id = $1',
      id
    )
    const countResult = await prisma.$queryRawUnsafe<Array<{ count: number }>>('SELECT COUNT(*)::int as count FROM clients WHERE sala_id = $1', id)
    const totalClientes = countResult[0]?.count ?? 0
    if (!row) return res.status(500).json({ error: 'Erro ao obter sala após ativar' })
    const fimStr = row.data_fim ? formatDateBr(row.data_fim) : '—'
    void notifySalaClients(id, (nome) => templates.salaReativada(nome, row.nome, fimStr))
    void notifyPanelUsers('salas', `Sala Netflix reativada: "${row.nome}" — renovação ${fimStr}.`)
    res.json({
      id: row.id,
      nome: row.nome,
      observacoes: row.observacoes,
      dataFim: row.data_fim,
      status: row.status,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      totalClientes,
    })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Erro ao ativar'
    res.status(500).json({ error: message })
  }
})

router.post('/:id/pagar-mes', auditLog('pay_sala_month', 'sala'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessSalas(user.role)) return res.status(403).json({ error: 'Sem acesso a salas' })
  const id = Number(req.params.id)
  const existing = await prisma.sala.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Sala não encontrada' })

  // Pagamento da conta Netflix da sala (+1 mês). Datas de renovação dos clientes são independentes.
  const baseDate = existing.dataFim ?? new Date()
  const nextMonth = addMonthsKeepingBillingDay(baseDate, 1)

  const sala = await prisma.sala.update({
    where: { id },
    data: { dataFim: nextMonth },
  })
  void recordSalaPayment({ salaId: id, userId: user.userId }).catch((e) => {
    console.error('[salas] movimento renovação:', e)
  })

  const countResult = await prisma.$queryRawUnsafe<Array<{ count: number }>>(
    'SELECT COUNT(*)::int as count FROM clients WHERE sala_id = $1',
    id
  )
  const totalClientes = countResult[0]?.count ?? 0

  let statusVal = 'ativo'
  try {
    const row = await prisma.$queryRawUnsafe<Array<{ status: string }>>(
      'SELECT status FROM salas WHERE id = $1',
      id
    ).then((r) => r[0])
    statusVal = row?.status ?? 'ativo'
  } catch {
    // coluna status pode não existir
  }

  const fimStr = formatDateBr(nextMonth)
  void notifySalaClients(id, (nome) => templates.salaContaRenovada(nome, sala.nome, fimStr))
  void notifyPanelUsers(
    'salas',
    `Conta Netflix renovada: sala "${sala.nome}" — ${totalClientes} cliente(s) — próxima renovação da conta ${fimStr}.`
  )

  res.json({ ...stripSalaSenha(sala), status: statusVal, totalClientes })
})

router.get('/:id', async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessSalas(user.role)) return res.status(403).json({ error: 'Sem acesso a salas' })
  const includeSenha = String(req.query.includeSenha) === '1' && canManageSalas(user.role)
  const s = await prisma.sala.findUnique({
    where: { id: Number(req.params.id) },
    include: {
      clients: {
        select: {
          id: true,
          nome: true,
          whatsapp: true,
          status: true,
          dataFim: true,
          plano: true,
          perfil: true,
        },
      },
    },
  })
  if (!s) return res.status(404).json({ error: 'Sala não encontrada' })
  const { clients, ...sala } = s
  res.json({
    ...(includeSenha ? withDecryptedSenha(sala) : stripSalaSenha(sala)),
    clients,
  })
})

router.patch('/:id', auditLog('update_sala', 'sala'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  const id = Number(req.params.id)
  const existing = await prisma.sala.findUnique({ where: { id } })
  if (!existing) return res.status(404).json({ error: 'Sala não encontrada' })
  const { nome, email, senha, observacoes, dataFim, status, custoMensal, dataInicio } = req.body
  const wantsGestao =
    nome != null || email !== undefined || senha !== undefined || observacoes !== undefined || status != null
  const wantsCustos = dataFim !== undefined || custoMensal !== undefined || dataInicio !== undefined
  if (wantsGestao && !canManageSalas(user.role)) {
    return res.status(403).json({ error: 'Sem permissão para editar salas' })
  }
  if (wantsCustos && !canEditSalaCustos(user.role)) {
    return res.status(403).json({ error: 'Sem permissão para editar a data de renovação da sala' })
  }
  if (!wantsGestao && !wantsCustos) {
    return res.status(400).json({ error: 'Nada para atualizar' })
  }
  const update: Record<string, unknown> = {}
  if (canManageSalas(user.role)) {
    if (nome != null) update.nome = String(nome).trim()
    if (email !== undefined) update.email = email != null && String(email).trim() !== '' ? String(email).trim() : null
    if (senha !== undefined) {
      update.senha = senha != null && String(senha) !== '' ? encryptField(String(senha)) : null
    }
    if (observacoes !== undefined) {
      update.observacoes =
        observacoes != null && String(observacoes).trim() !== '' ? String(observacoes).trim() : null
    }
  }
  if (wantsCustos && canEditSalaCustos(user.role)) {
    if (dataFim !== undefined) update.dataFim = dataFim ? new Date(dataFim) : null
    if (custoMensal !== undefined) update.custoMensal = custoMensal != null && custoMensal !== '' ? Number(custoMensal) : null
    if (dataInicio !== undefined) update.dataInicio = dataInicio ? new Date(dataInicio) : null
  }
  if (Object.keys(update).length > 0) {
    await prisma.sala.update({ where: { id }, data: update })
  }
  if (status != null && canManageSalas(user.role)) {
    await ensureSalaStatusColumn()
    await prisma.$executeRawUnsafe('UPDATE salas SET status = $1 WHERE id = $2', status, id)
  }
  const sala = await prisma.sala.findUnique({ where: { id } })
  if (!sala) return res.status(500).json({ error: 'Sala não encontrada' })
  const countResult = await prisma.$queryRawUnsafe<Array<{ count: number }>>('SELECT COUNT(*)::int as count FROM clients WHERE sala_id = $1', id)
  const totalClientes = countResult[0]?.count ?? 0
  let statusVal = 'ativo'
  try {
    const row = await prisma.$queryRawUnsafe<Array<{ status: string }>>('SELECT status FROM salas WHERE id = $1', id).then((r) => r[0])
    statusVal = row?.status ?? 'ativo'
  } catch {
    // coluna status pode não existir
  }
  res.json({ ...withDecryptedSenha(sala), status: statusVal, totalClientes })
})

router.delete('/:id', auditLog('delete_sala', 'sala'), async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canManageSalas(user.role)) return res.status(403).json({ error: 'Sem permissão para eliminar salas' })
  const id = Number(req.params.id)
  await prisma.client.updateMany({ where: { salaId: id }, data: { salaId: null } })
  await prisma.sala.delete({ where: { id } })
  res.status(204).send()
})

export default router
