import { Router } from 'express'
import { prisma } from '../lib/prisma.js'
import { authMiddleware, canAccessFinanceiro } from '../middleware/auth.js'
import type { AuthPayload } from '../middleware/auth.js'
import { auditLog } from '../middleware/audit.js'
import { recordAuditLog } from '../lib/auditLog.js'
import {
  readyFinance,
  resolvePeriodo,
  financeSummary,
  listMovements,
  listCharges,
  listPayments,
  createMovement,
  confirmMovement,
  updatePendingMovement,
  reverseMovement,
  registerPayment,
  confirmPayment,
  clientFinanceHistory,
  parseDate,
  toCsv,
  toSpreadsheetMl,
  toSimplePdf,
  METODOS_PAGAMENTO,
} from '../lib/financeService.js'
import { money } from '../lib/financeMoney.js'

const router = Router()

router.use(authMiddleware)
router.use((req, res, next) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessFinanceiro(user.role)) {
    return res.status(403).json({ error: 'Acesso restrito ao módulo financeiro' })
  }
  next()
})

function userId(req: unknown): number {
  return (req as { user: AuthPayload }).user.userId
}

router.get('/resumo', async (req, res) => {
  await readyFinance()
  const { de, ate, periodo } = resolvePeriodo(req.query)
  const summary = await financeSummary(de, ate)
  res.json({ ...summary, periodo: { ...summary.periodo, filtro: periodo } })
})

router.get('/categorias', async (_req, res) => {
  await readyFinance()
  const rows = await prisma.financeExpenseCategory.findMany({ orderBy: [{ tipo: 'asc' }, { nome: 'asc' }] })
  res.json(rows)
})

router.get('/responsaveis', async (_req, res) => {
  const rows = await prisma.user.findMany({
    where: { status: 'ativo', role: { in: ['admin', 'financeiro'] } },
    select: { id: true, nome: true, role: true },
    orderBy: { nome: 'asc' },
  })
  res.json(rows)
})

router.get('/movimentos', async (req, res) => {
  const { de, ate } = resolvePeriodo({
    periodo: req.query.periodo || (req.query.de || req.query.ate ? 'custom' : 'ano'),
    de: req.query.de,
    ate: req.query.ate,
  })
  const rows = await listMovements({
    tipo: req.query.tipo ? String(req.query.tipo) : undefined,
    categoria: req.query.categoria ? String(req.query.categoria) : undefined,
    estado: req.query.estado ? String(req.query.estado) : undefined,
    q: req.query.q ? String(req.query.q) : undefined,
    createdById: req.query.responsavel ? Number(req.query.responsavel) : undefined,
    de: req.query.periodo || req.query.de || req.query.ate ? de : undefined,
    ate: req.query.periodo || req.query.de || req.query.ate ? ate : undefined,
  })
  res.json(rows)
})

router.post('/movimentos', auditLog('create_finance_movement', 'finance'), async (req, res) => {
  try {
    const tipo = req.body?.tipo === 'saida' ? 'saida' : 'entrada'
    const mov = await createMovement({
      tipo,
      descricao: String(req.body?.descricao || ''),
      categoriaSlug: String(req.body?.categoriaSlug || (tipo === 'entrada' ? 'outros_recebimentos' : 'outras_despesas')),
      valor: money(req.body?.valor),
      dataMovimento: parseDate(req.body?.dataMovimento),
      metodo: req.body?.metodo ? String(req.body.metodo) : null,
      referencia: req.body?.referencia ? String(req.body.referencia) : null,
      clientId: req.body?.clientId ? Number(req.body.clientId) : null,
      chargeId: req.body?.chargeId ? Number(req.body.chargeId) : null,
      servidorId: req.body?.servidorId ? Number(req.body.servidorId) : null,
      salaId: req.body?.salaId ? Number(req.body.salaId) : null,
      estado: req.body?.confirmar === true ? 'confirmado' : 'pendente',
      observacoes: req.body?.observacoes ? String(req.body.observacoes) : null,
      origem: 'manual',
      userId: userId(req),
    })
    res.status(201).json(mov)
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Erro ao registar movimento' })
  }
})

router.patch('/movimentos/:id', auditLog('update_finance_movement', 'finance'), async (req, res) => {
  try {
    const mov = await updatePendingMovement(Number(req.params.id), {
      descricao: req.body?.descricao,
      valor: req.body?.valor != null ? money(req.body.valor) : undefined,
      dataMovimento: req.body?.dataMovimento ? parseDate(req.body.dataMovimento) : undefined,
      metodo: req.body?.metodo,
      referencia: req.body?.referencia,
      observacoes: req.body?.observacoes,
      categoriaSlug: req.body?.categoriaSlug,
    })
    res.json(mov)
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Erro ao editar movimento' })
  }
})

router.post('/movimentos/:id/confirmar', auditLog('confirm_finance_movement', 'finance'), async (req, res) => {
  try {
    const mov = await confirmMovement(Number(req.params.id))
    res.json(mov)
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Erro ao confirmar movimento' })
  }
})

router.post('/movimentos/:id/estornar', auditLog('reverse_finance_movement', 'finance'), async (req, res) => {
  try {
    const mov = await reverseMovement(Number(req.params.id), userId(req), req.body?.motivo)
    res.json(mov)
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Erro ao estornar movimento' })
  }
})

router.get('/cobrancas', async (req, res) => {
  const rows = await listCharges({
    estado: req.query.estado ? String(req.query.estado) : undefined,
    tipo: req.query.tipo ? String(req.query.tipo) : undefined,
    q: req.query.q ? String(req.query.q) : undefined,
    clientId: req.query.clientId ? Number(req.query.clientId) : undefined,
  })
  res.json(rows)
})

router.post('/cobrancas/:id/tentativa', auditLog('finance_charge_attempt', 'finance'), async (req, res) => {
  await readyFinance()
  const chargeId = Number(req.params.id)
  const charge = await prisma.financeCharge.findUnique({ where: { id: chargeId } })
  if (!charge) return res.status(404).json({ error: 'Cobrança não encontrada' })
  const attempt = await prisma.financeChargeAttempt.create({
    data: {
      chargeId,
      canal: String(req.body?.canal || 'whatsapp'),
      nota: req.body?.nota ? String(req.body.nota) : null,
      createdById: userId(req),
    },
  })
  res.status(201).json(attempt)
})

router.get('/pagamentos', async (req, res) => {
  const periodo = req.query.periodo || req.query.de || req.query.ate ? resolvePeriodo(req.query) : null
  const rows = await listPayments({
    estado: req.query.estado ? String(req.query.estado) : undefined,
    metodo: req.query.metodo ? String(req.query.metodo) : undefined,
    q: req.query.q ? String(req.query.q) : undefined,
    clientId: req.query.clientId ? Number(req.query.clientId) : undefined,
    de: periodo?.de,
    ate: periodo?.ate,
  })
  res.json(rows)
})

router.post('/pagamentos', auditLog('create_finance_payment', 'finance'), async (req, res) => {
  try {
    const payment = await registerPayment({
      clientId: Number(req.body?.clientId),
      chargeId: req.body?.chargeId ? Number(req.body.chargeId) : null,
      valor: money(req.body?.valor),
      dataRecebimento: parseDate(req.body?.dataRecebimento),
      metodo: req.body?.metodo,
      referencia: req.body?.referencia ? String(req.body.referencia) : null,
      comprovativo: req.body?.comprovativo ? String(req.body.comprovativo) : null,
      observacoes: req.body?.observacoes ? String(req.body.observacoes) : null,
      confirmar: req.body?.confirmar !== false,
      aplicarAssinatura: req.body?.aplicarAssinatura === true,
      userId: userId(req),
    })
    res.status(201).json(payment)
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Erro ao registar pagamento' })
  }
})

router.post('/pagamentos/:id/confirmar', auditLog('confirm_finance_payment', 'finance'), async (req, res) => {
  try {
    const payment = await confirmPayment(Number(req.params.id), userId(req))
    res.json(payment)
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Erro ao confirmar pagamento' })
  }
})

router.get('/clientes/:id/historico', async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isFinite(id) || id < 1) return res.status(400).json({ error: 'Cliente inválido' })
  const hist = await clientFinanceHistory(id)
  res.json(hist)
})

router.get('/creditos', async (_req, res) => {
  await readyFinance()
  const [purchases, consumptions, servidores] = await Promise.all([
    prisma.financeCreditPurchase.findMany({
      include: { servidor: { select: { nome: true } } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    }),
    prisma.financeCreditConsumption.findMany({
      include: { servidor: { select: { nome: true } } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    }),
    prisma.servidor.findMany({
      where: { creditosInfinitos: false },
      select: { id: true, nome: true, creditos: true, valorCredito: true, status: true },
    }),
  ])
  res.json({
    servidores: servidores.map((s) => ({
      ...s,
      valorCredito: s.valorCredito != null ? money(s.valorCredito) : null,
    })),
    purchases: purchases.map((p) => ({
      ...p,
      custoUnitario: money(p.custoUnitario),
      valorTotal: money(p.valorTotal),
      servidorNome: p.servidor.nome,
    })),
    consumptions: consumptions.map((c) => ({
      ...c,
      custoUnitario: money(c.custoUnitario),
      custoTotal: money(c.custoTotal),
      servidorNome: c.servidor.nome,
    })),
  })
})

router.get('/planos/associados', async (req, res) => {
  const servico = String(req.query.servico || '')
  const plano = String(req.query.plano || '')
  if (!servico || !plano) return res.status(400).json({ error: 'Indique o serviço e o plano' })
  const rows = await prisma.client.findMany({
    where: { servico, plano, status: { in: ['ativo', 'vencido'] } },
    select: { id: true, nome: true, status: true, valor: true, dataFim: true },
    orderBy: { nome: 'asc' },
    take: 500,
  })
  res.json(rows.map((c) => ({ ...c, valor: money(c.valor) })))
})

router.get('/planos/historico', async (_req, res) => {
  await readyFinance()
  const rows = await prisma.financePlanPriceHistory.findMany({ orderBy: { createdAt: 'desc' }, take: 200 })
  res.json(
    rows.map((r) => ({
      ...r,
      valorAntigo: money(r.valorAntigo),
      valorNovo: money(r.valorNovo),
    }))
  )
})

router.get('/planos/receita', async (req, res) => {
  await readyFinance()
  const { de, ate } = resolvePeriodo(req.query)
  const payments = await prisma.financePayment.findMany({
    where: { estado: 'confirmado', dataRecebimento: { gte: de, lte: ate } },
    include: { client: { select: { servico: true, plano: true } } },
  })
  const map = new Map<string, { servico: string; plano: string; receita: number; pagamentos: number; clientes: Set<number> }>()
  for (const p of payments) {
    const key = `${p.client.servico}::${p.client.plano}`
    const ent = map.get(key) ?? {
      servico: p.client.servico,
      plano: p.client.plano,
      receita: 0,
      pagamentos: 0,
      clientes: new Set<number>(),
    }
    ent.receita = money(ent.receita + Number(p.valor))
    ent.pagamentos += 1
    ent.clientes.add(p.clientId)
    map.set(key, ent)
  }
  const clientes = await prisma.client.groupBy({
    by: ['servico', 'plano'],
    where: { status: { in: ['ativo', 'vencido'] } },
    _count: { _all: true },
  })
  res.json({
    receita: Array.from(map.values()).map((r) => ({
      servico: r.servico,
      plano: r.plano,
      receita: r.receita,
      pagamentos: r.pagamentos,
      clientesPagos: r.clientes.size,
    })),
    clientesPorPlano: clientes.map((c) => ({ servico: c.servico, plano: c.plano, clientes: c._count._all })),
  })
})

router.get('/metodos', (_req, res) => {
  res.json(METODOS_PAGAMENTO)
})

async function reportRows(tipo: string, de: Date, ate: Date) {
  if (tipo === 'entradas' || tipo === 'despesas' || tipo === 'lucro') {
    const all = await listMovements({ estado: 'confirmado', de, ate })
    const reversed = new Set(all.filter((m) => m.estornoDeId != null).map((m) => m.estornoDeId))
    const movs = all.filter((m) => {
      if (m.estornoDeId || reversed.has(m.id)) return false
      if (tipo === 'entradas') return m.tipo === 'entrada'
      if (tipo === 'despesas') return m.tipo === 'saida'
      return true
    })
    return {
      columns: [
        { key: 'id', label: 'ID' },
        { key: 'dataMovimento', label: 'Data' },
        { key: 'tipo', label: 'Tipo' },
        { key: 'descricao', label: 'Descrição' },
        { key: 'categoriaSlug', label: 'Categoria' },
        { key: 'valor', label: 'Valor' },
        { key: 'clienteNome', label: 'Cliente' },
        { key: 'estado', label: 'Estado' },
      ],
      rows: movs.map((m) => ({ ...m, dataMovimento: new Date(m.dataMovimento).toISOString().slice(0, 10) })),
    }
  }
  if (tipo === 'dividas') {
    const charges = await listCharges({})
    const open = charges.filter((c) => c.estado !== 'pago' && c.estado !== 'cancelado')
    return {
      columns: [
        { key: 'id', label: 'ID' },
        { key: 'cliente', label: 'Cliente' },
        { key: 'plano', label: 'Plano' },
        { key: 'valorDevido', label: 'Devido' },
        { key: 'valorPago', label: 'Pago' },
        { key: 'saldo', label: 'Saldo' },
        { key: 'estado', label: 'Estado' },
        { key: 'dataVencimento', label: 'Vencimento' },
      ],
      rows: open.map((c) => ({
        ...c,
        cliente: c.client.nome,
        dataVencimento: new Date(c.dataVencimento).toISOString().slice(0, 10),
      })),
    }
  }
  if (tipo === 'pagamentos_metodo' || tipo === 'iptv' || tipo === 'netflix') {
    const pays = await listPayments({ estado: 'confirmado', de, ate })
    const filtered =
      tipo === 'iptv'
        ? pays.filter((p) => p.client.servico === 'iptv')
        : tipo === 'netflix'
          ? pays.filter((p) => p.client.servico === 'netflix')
          : pays
    return {
      columns: [
        { key: 'id', label: 'ID' },
        { key: 'dataRecebimento', label: 'Data' },
        { key: 'clienteNome', label: 'Cliente' },
        { key: 'valor', label: 'Valor' },
        { key: 'metodo', label: 'Método' },
        { key: 'referencia', label: 'Referência' },
        { key: 'estado', label: 'Estado' },
      ],
      rows: filtered.map((p) => ({ ...p, dataRecebimento: new Date(p.dataRecebimento).toISOString().slice(0, 10) })),
    }
  }
  if (tipo === 'servidor' || tipo === 'custos') {
    const all = await listMovements({ estado: 'confirmado', de, ate })
    const reversed = new Set(all.filter((m) => m.estornoDeId != null).map((m) => m.estornoDeId))
    const movs = all.filter((m) => m.tipo === 'saida' && !m.estornoDeId && !reversed.has(m.id))
    return {
      columns: [
        { key: 'id', label: 'ID' },
        { key: 'dataMovimento', label: 'Data' },
        { key: 'descricao', label: 'Descrição' },
        { key: 'categoriaSlug', label: 'Categoria' },
        { key: 'valor', label: 'Valor' },
        { key: 'servidorNome', label: 'Servidor' },
        { key: 'salaNome', label: 'Sala' },
      ],
      rows: movs.map((m) => ({ ...m, dataMovimento: new Date(m.dataMovimento).toISOString().slice(0, 10) })),
    }
  }
  throw new Error('Tipo de relatório inválido')
}

router.get('/relatorios/:tipo', async (req, res) => {
  try {
    await readyFinance()
    const { de, ate } = resolvePeriodo(req.query)
    const tipo = String(req.params.tipo)
    const formato = String(req.query.formato || 'json')
    const report = await reportRows(tipo, de, ate)
    await recordAuditLog({
      userId: userId(req),
      action: 'export_finance_report',
      entity: 'finance',
      details: JSON.stringify({ tipo, formato, de, ate }),
    })
    if (formato === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="relatorio-${tipo}.csv"`)
      return res.send(toCsv(report.rows as Array<Record<string, unknown>>, report.columns))
    }
    if (formato === 'excel' || formato === 'xls') {
      res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="relatorio-${tipo}.xls"`)
      return res.send(toSpreadsheetMl(tipo, report.rows as Array<Record<string, unknown>>, report.columns))
    }
    if (formato === 'pdf') {
      const lines = (report.rows as Array<Record<string, unknown>>).map((r) =>
        report.columns.map((c) => `${c.label}: ${r[c.key] ?? ''}`).join(' | ')
      )
      const pdf = toSimplePdf(`Relatorio ${tipo}`, lines.length ? lines : ['Sem dados no periodo'])
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', `attachment; filename="relatorio-${tipo}.pdf"`)
      return res.send(pdf)
    }
    res.json({ tipo, de, ate, ...report })
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Erro ao gerar relatório' })
  }
})

export default router
