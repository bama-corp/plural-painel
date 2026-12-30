import { prisma } from './prisma.js'
import { ensureFinanceSchema } from './financeSchema.js'
import { money, addMoney, subMoney } from './financeMoney.js'
import { getPlanosCatalogo, refreshPlanosCatalogo } from './planos.js'
import { debitarCreditosRenovacaoCliente, loadServidorCreditos, saveServidorCreditos } from './servidorCreditos.js'
import { sendWhatsAppMessage, templates } from '../services/whatsapp.js'
import { notifyPhPanel } from './notifyPh.js'

export const METODOS_PAGAMENTO = ['multicaixa_express', 'transferencia', 'dinheiro', 'outro'] as const
export type MetodoPagamento = (typeof METODOS_PAGAMENTO)[number]

let schemaReady: Promise<void> | null = null
let seeded = false

export async function readyFinance(): Promise<void> {
  if (!schemaReady) {
    schemaReady = ensureFinanceSchema().catch((e) => {
      schemaReady = null
      throw e
    })
  }
  await schemaReady
  if (!seeded) {
    seeded = true
    await seedOpenChargesForVencidos().catch((e) => {
      seeded = false
      console.error('[finance] seed cobranças vencidas:', e)
    })
  }
}

export function parseMetodo(raw: unknown): MetodoPagamento {
  const v = String(raw || '').trim().toLowerCase()
  if ((METODOS_PAGAMENTO as readonly string[]).includes(v)) return v as MetodoPagamento
  if (v === 'multicaixa' || v === 'mcx') return 'multicaixa_express'
  if (v === 'transferência' || v === 'transferencia bancaria' || v === 'transferência bancária') return 'transferencia'
  return 'outro'
}

export function parseDate(raw: unknown, fallback = new Date()): Date {
  if (raw == null || raw === '') return fallback
  const d = new Date(String(raw))
  return Number.isNaN(d.getTime()) ? fallback : d
}

export function startOfDay(d: Date): Date {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

export function endOfDay(d: Date): Date {
  const x = new Date(d)
  x.setHours(23, 59, 59, 999)
  return x
}

export type PeriodoFiltro =
  | 'hoje'
  | 'semana'
  | 'mes'
  | 'mes_anterior'
  | '3meses'
  | '6meses'
  | 'ano'
  | 'custom'

export function resolvePeriodo(query: {
  periodo?: unknown
  de?: unknown
  ate?: unknown
}): { de: Date; ate: Date; periodo: PeriodoFiltro } {
  const today = startOfDay(new Date())
  const periodo = String(query.periodo || 'mes') as PeriodoFiltro
  if (periodo === 'custom') {
    const de = startOfDay(parseDate(query.de, today))
    const ate = endOfDay(parseDate(query.ate, today))
    return { de, ate, periodo }
  }
  if (periodo === 'hoje') return { de: today, ate: endOfDay(today), periodo }
  if (periodo === 'semana') {
    const de = new Date(today)
    const day = de.getDay()
    const diff = day === 0 ? 6 : day - 1
    de.setDate(de.getDate() - diff)
    return { de, ate: endOfDay(today), periodo }
  }
  if (periodo === 'mes_anterior') {
    const de = new Date(today.getFullYear(), today.getMonth() - 1, 1)
    const ate = endOfDay(new Date(today.getFullYear(), today.getMonth(), 0))
    return { de, ate, periodo }
  }
  if (periodo === '3meses') {
    const de = new Date(today.getFullYear(), today.getMonth() - 2, 1)
    return { de, ate: endOfDay(today), periodo }
  }
  if (periodo === '6meses') {
    const de = new Date(today.getFullYear(), today.getMonth() - 5, 1)
    return { de, ate: endOfDay(today), periodo }
  }
  if (periodo === 'ano') {
    const de = new Date(today.getFullYear(), 0, 1)
    return { de, ate: endOfDay(today), periodo }
  }
  const de = new Date(today.getFullYear(), today.getMonth(), 1)
  return { de, ate: endOfDay(today), periodo: 'mes' }
}

function num(v: unknown): number {
  return money(v)
}

function chargeEstado(valorDevido: number, valorPago: number, vencimento: Date, current?: string): string {
  if (current === 'cancelado') return 'cancelado'
  if (valorPago + 0.001 >= valorDevido && valorDevido > 0) return 'pago'
  if (valorPago > 0) return 'parcial'
  if (startOfDay(vencimento) < startOfDay(new Date())) return 'vencido'
  return 'pendente'
}

async function categoriaBySlug(slug: string) {
  return prisma.financeExpenseCategory.findUnique({ where: { slug } })
}

export function categoriaEntradaAssinatura(servico: string): string {
  return servico === 'netflix' ? 'assinatura_netflix' : 'assinatura_iptv'
}

export function categoriaInscricao(plano: string): string {
  const p = String(plano || '').toLowerCase()
  if (p.includes('solo')) return 'inscricao_solo'
  return 'inscricao_room'
}

export async function catalogoMensal(servico: string, plano: string, fallback: number): Promise<number> {
  await refreshPlanosCatalogo()
  const cat = getPlanosCatalogo()
  if (servico === 'iptv') {
    const found = cat.iptv.find((p) => p.id === plano)
    if (found) return found.valor
  }
  if (servico === 'netflix') {
    const found = cat.netflix.find((p) => p.id === plano)
    if (found) return found.valor
  }
  return money(fallback)
}

export async function catalogoInscricao(plano: string): Promise<number | null> {
  await refreshPlanosCatalogo()
  const found = getPlanosCatalogo().netflix.find((p) => p.id === plano)
  return found ? found.inscricao : null
}

async function refreshCharge(id: number) {
  const charge = await prisma.financeCharge.findUnique({ where: { id } })
  if (!charge) return null
  const estado = chargeEstado(num(charge.valorDevido), num(charge.valorPago), charge.dataVencimento, charge.estado)
  const dataPagamento = estado === 'pago' ? charge.dataPagamento ?? new Date() : estado === 'parcial' ? charge.dataPagamento : null
  return prisma.financeCharge.update({
    where: { id },
    data: { estado, dataPagamento: estado === 'pago' ? dataPagamento : charge.dataPagamento },
  })
}

export async function refreshOpenChargeStates(): Promise<void> {
  await readyFinance()
  const open = await prisma.financeCharge.findMany({
    where: { estado: { in: ['pendente', 'parcial', 'vencido'] } },
    select: { id: true },
  })
  for (const c of open) await refreshCharge(c.id)
}

export async function findOpenCharge(clientId: number, tipo: string) {
  if (tipo === 'assinatura') {
    const pendingRenewal = await prisma.financeCharge.findFirst({
      where: {
        clientId,
        tipo,
        estado: { in: ['pendente', 'parcial', 'vencido'] },
        assinaturaAplicada: false,
      },
      orderBy: { dataVencimento: 'asc' },
    })
    if (pendingRenewal) return pendingRenewal
  }
  return prisma.financeCharge.findFirst({
    where: { clientId, tipo, estado: { in: ['pendente', 'parcial', 'vencido'] } },
    orderBy: { dataVencimento: 'asc' },
  })
}

export async function createCharge(input: {
  clientId: number
  tipo: 'assinatura' | 'inscricao'
  servico: string
  plano: string
  meses?: number
  valorDevido: number
  dataVencimento: Date
  periodoInicio?: Date | null
  periodoFim?: Date | null
  assinaturaAplicada?: boolean
  createdById?: number | null
}): Promise<{ charge: Awaited<ReturnType<typeof prisma.financeCharge.create>>; created: boolean }> {
  await readyFinance()
  const valorDevido = money(input.valorDevido)
  if (valorDevido <= 0) throw new Error('Valor da cobrança inválido')

  if (input.periodoInicio && input.periodoFim) {
    const dup = await prisma.financeCharge.findFirst({
      where: {
        clientId: input.clientId,
        tipo: input.tipo,
        estado: { not: 'cancelado' },
        periodoInicio: input.periodoInicio,
        periodoFim: input.periodoFim,
      },
    })
    if (dup) return { charge: dup, created: false }
  }

  const open = await findOpenCharge(input.clientId, input.tipo)
  if (open && input.tipo === 'inscricao') return { charge: open, created: false }

  const charge = await prisma.financeCharge.create({
    data: {
      clientId: input.clientId,
      tipo: input.tipo,
      servico: input.servico,
      plano: input.plano,
      meses: Math.max(1, Math.round(input.meses || 1)),
      valorDevido,
      valorPago: 0,
      dataVencimento: input.dataVencimento,
      estado: chargeEstado(valorDevido, 0, input.dataVencimento),
      periodoInicio: input.periodoInicio ?? null,
      periodoFim: input.periodoFim ?? null,
      assinaturaAplicada: input.assinaturaAplicada === true,
      createdById: input.createdById ?? null,
    },
  })
  return { charge, created: true }
}

export async function seedOpenChargesForVencidos(): Promise<number> {
  await ensureFinanceSchema()
  const vencidos = await prisma.client.findMany({
    where: { status: 'vencido' },
    select: { id: true, servico: true, plano: true, valor: true, dataFim: true },
  })
  let created = 0
  for (const c of vencidos) {
    const existing = await prisma.financeCharge.findFirst({
      where: { clientId: c.id, tipo: 'assinatura', estado: { not: 'cancelado' } },
    })
    if (existing) continue
    await prisma.financeCharge.create({
      data: {
        clientId: c.id,
        tipo: 'assinatura',
        servico: c.servico,
        plano: c.plano,
        meses: 1,
        valorDevido: money(c.valor),
        valorPago: 0,
        dataVencimento: c.dataFim,
        estado: 'vencido',
        periodoInicio: c.dataFim,
        periodoFim: c.dataFim,
        assinaturaAplicada: false,
      },
    })
    created += 1
  }
  return created
}

export async function onClientCreated(client: {
  id: number
  servico: string
  plano: string
  valor: unknown
  dataInicio: Date
  dataFim: Date
  inscricaoPaga?: boolean | null
}, userId?: number | null) {
  await readyFinance()
  await createCharge({
    clientId: client.id,
    tipo: 'assinatura',
    servico: client.servico,
    plano: client.plano,
    meses: 1,
    valorDevido: money(client.valor),
    dataVencimento: client.dataFim,
    periodoInicio: client.dataInicio,
    periodoFim: client.dataFim,
    assinaturaAplicada: true,
    createdById: userId,
  })
  if (client.servico === 'netflix' && client.inscricaoPaga !== true) {
    const insc = await catalogoInscricao(client.plano)
    if (insc && insc > 0) {
      await createCharge({
        clientId: client.id,
        tipo: 'inscricao',
        servico: 'netflix',
        plano: client.plano,
        meses: 1,
        valorDevido: insc,
        dataVencimento: client.dataInicio,
        createdById: userId,
      })
    }
  }
}

export async function onClientRenewed(input: {
  clientId: number
  meses: number
  periodoInicio: Date
  periodoFim: Date
  valorMensal?: number
  userId?: number | null
}) {
  await readyFinance()
  const client = await prisma.client.findUnique({ where: { id: input.clientId } })
  if (!client) return null
  const mensal =
    input.valorMensal != null
      ? money(input.valorMensal)
      : await catalogoMensal(client.servico, client.plano, num(client.valor))
  const meses = Math.max(1, Math.round(input.meses))
  const { charge } = await createCharge({
    clientId: client.id,
    tipo: 'assinatura',
    servico: client.servico,
    plano: client.plano,
    meses,
    valorDevido: money(mensal * meses),
    dataVencimento: input.periodoInicio,
    periodoInicio: input.periodoInicio,
    periodoFim: input.periodoFim,
    assinaturaAplicada: false,
    createdById: input.userId,
  })
  return charge
}

export async function applyPaidSubscription(chargeId: number): Promise<{
  applied: boolean
  clientId: number
  clientName: string
  whatsapp: string
  dataFim: Date
  creditosWarning: string | null
} | null> {
  const charge = await prisma.financeCharge.findUnique({ where: { id: chargeId } })
  if (!charge || charge.tipo !== 'assinatura' || charge.estado !== 'pago' || charge.assinaturaAplicada || !charge.periodoFim) {
    return null
  }
  const client = await prisma.client.findUnique({ where: { id: charge.clientId } })
  if (!client) return null
  const previousFim = new Date(client.dataFim)
  const mensal = money(Number(charge.valorDevido) / Math.max(1, charge.meses))
  const extended = charge.periodoFim.getTime() > previousFim.getTime()
  if (extended) {
    await prisma.client.update({
      where: { id: client.id },
      data: {
        dataFim: charge.periodoFim,
        valor: mensal > 0 ? mensal : client.valor,
        status: 'ativo',
        whatsappNotificadoVencimentoAt: null,
      },
    })
  }
  await prisma.financeCharge.update({
    where: { id: charge.id },
    data: { assinaturaAplicada: true },
  })
  let creditosWarning: string | null = null
  if (extended && client.servico === 'iptv') {
    const creditosResult = await debitarCreditosRenovacaoCliente(client.id, charge.meses).catch((e) => {
      console.error('[finance] debitarCreditosRenovacaoCliente:', e)
      return { gastos: [], warning: null as string | null }
    })
    creditosWarning = creditosResult.warning
    for (const g of creditosResult.gastos) {
      await recordCreditConsumption({ servidorId: g.servidorId, clientId: client.id, quantidade: g.gastou }).catch((e) => {
        console.error('[finance] consumo créditos:', e)
      })
    }
  }
  if (extended) {
    const fimStr = charge.periodoFim.toLocaleDateString('pt-BR')
    void sendWhatsAppMessage(client.whatsapp, templates.renovado(client.nome, fimStr)).catch(() => {})
    void notifyPhPanel({
      event: 'renovar',
      clientId: client.id,
      clientName: client.nome,
      amount: Number(charge.valorDevido),
      servico: String(client.servico),
    })
  }
  return {
    applied: true,
    clientId: client.id,
    clientName: client.nome,
    whatsapp: client.whatsapp,
    dataFim: charge.periodoFim,
    creditosWarning,
  }
}

async function assertNoDuplicatePayment(input: {
  clientId: number
  chargeId?: number | null
  valor: number
  referencia?: string | null
  metodo: string
}) {
  const ref = input.referencia?.trim()
  if (ref) {
    const dupRef = await prisma.financePayment.findFirst({
      where: { referencia: ref, estado: { in: ['pendente', 'confirmado'] } },
    })
    if (dupRef) throw new Error('Já existe um pagamento com esta referência.')
  }
  const since = new Date(Date.now() - 2 * 60 * 1000)
  const dupRecent = await prisma.financePayment.findFirst({
    where: {
      clientId: input.clientId,
      chargeId: input.chargeId ?? undefined,
      valor: input.valor,
      metodo: input.metodo,
      estado: { in: ['pendente', 'confirmado'] },
      createdAt: { gte: since },
    },
  })
  if (dupRecent) throw new Error('Pagamento duplicado detectado. Aguarde ou confirme o registo anterior.')
}

export async function registerPayment(input: {
  clientId: number
  chargeId?: number | null
  valor: number
  dataRecebimento?: Date
  metodo?: unknown
  referencia?: string | null
  comprovativo?: string | null
  observacoes?: string | null
  confirmar?: boolean
  aplicarAssinatura?: boolean
  userId?: number | null
}) {
  await readyFinance()
  const valor = money(input.valor)
  if (valor <= 0) throw new Error('Valor do pagamento inválido')
  const client = await prisma.client.findUnique({ where: { id: input.clientId } })
  if (!client) throw new Error('Cliente não encontrado')

  let charge = input.chargeId
    ? await prisma.financeCharge.findUnique({ where: { id: input.chargeId } })
    : await findOpenCharge(input.clientId, 'assinatura')
  if (input.chargeId && (!charge || charge.clientId !== input.clientId)) {
    throw new Error('Cobrança inválida para este cliente')
  }
  if (charge && charge.estado === 'cancelado') throw new Error('Cobrança cancelada')
  if (charge && charge.estado === 'pago') throw new Error('Esta cobrança já está paga')

  const metodo = parseMetodo(input.metodo)
  await assertNoDuplicatePayment({
    clientId: input.clientId,
    chargeId: charge?.id ?? null,
    valor,
    referencia: input.referencia,
    metodo,
  })

  if (charge) {
    const saldo = subMoney(charge.valorDevido, charge.valorPago)
    if (valor - saldo > 0.009) throw new Error(`O valor excede o saldo em dívida (${saldo.toFixed(2)} kz).`)
  }

  const confirmar = input.confirmar !== false
  const dataRecebimento = input.dataRecebimento ?? new Date()

  const payment = await prisma.$transaction(async (tx) => {
    const created = await tx.financePayment.create({
      data: {
        clientId: input.clientId,
        chargeId: charge?.id ?? null,
        valor,
        dataRecebimento,
        metodo,
        referencia: input.referencia?.trim() || null,
        comprovativo: input.comprovativo?.trim() || null,
        estado: confirmar ? 'confirmado' : 'pendente',
        observacoes: input.observacoes?.trim() || null,
        createdById: input.userId ?? null,
        confirmedAt: confirmar ? new Date() : null,
      },
    })

    if (confirmar && charge) {
      const novoPago = addMoney(charge.valorPago, valor)
      const estado = chargeEstado(num(charge.valorDevido), novoPago, charge.dataVencimento)
      await tx.financeCharge.update({
        where: { id: charge.id },
        data: {
          valorPago: novoPago,
          estado,
          dataPagamento: estado === 'pago' || estado === 'parcial' ? dataRecebimento : charge.dataPagamento,
        },
      })
    }

    if (confirmar) {
      const slug =
        charge?.tipo === 'inscricao'
          ? categoriaInscricao(charge.plano)
          : categoriaEntradaAssinatura(client.servico)
      const cat = await tx.financeExpenseCategory.findUnique({ where: { slug } })
      await tx.financeMovement.create({
        data: {
          tipo: 'entrada',
          descricao:
            charge?.tipo === 'inscricao'
              ? `Inscrição ${client.plano} — ${client.nome}`
              : `Pagamento ${client.servico.toUpperCase()} — ${client.nome}`,
          categoriaId: cat?.id ?? null,
          categoriaSlug: slug,
          valor,
          dataMovimento: dataRecebimento,
          metodo,
          referencia: input.referencia?.trim() || null,
          clientId: client.id,
          chargeId: charge?.id ?? null,
          paymentId: created.id,
          estado: 'confirmado',
          origem: 'pagamento',
          afectaCaixa: true,
          afectaLucro: true,
          createdById: input.userId ?? null,
        },
      })
    }

    return created
  })

  if (confirmar && charge?.tipo === 'inscricao') {
    const refreshed = await prisma.financeCharge.findUnique({ where: { id: charge.id } })
    if (refreshed?.estado === 'pago') {
      await prisma.client.update({ where: { id: client.id }, data: { inscricaoPaga: true } })
    }
  }

  if (confirmar && charge?.tipo === 'assinatura') {
    await applyPaidSubscription(charge.id)
  }

  return payment
}

export async function confirmPayment(paymentId: number, userId?: number | null) {
  await readyFinance()
  const payment = await prisma.financePayment.findUnique({ where: { id: paymentId } })
  if (!payment) throw new Error('Pagamento não encontrado')
  if (payment.estado === 'confirmado') return payment
  if (payment.estado === 'cancelado') throw new Error('Pagamento cancelado')

  return prisma.$transaction(async (tx) => {
    const updated = await tx.financePayment.update({
      where: { id: paymentId },
      data: { estado: 'confirmado', confirmedAt: new Date() },
    })
    if (payment.chargeId) {
      const charge = await tx.financeCharge.findUnique({ where: { id: payment.chargeId } })
      if (charge) {
        const novoPago = addMoney(charge.valorPago, payment.valor)
        const estado = chargeEstado(num(charge.valorDevido), novoPago, charge.dataVencimento)
        await tx.financeCharge.update({
          where: { id: charge.id },
          data: {
            valorPago: novoPago,
            estado,
            dataPagamento: new Date(),
          },
        })
      }
    }
    const client = await tx.client.findUnique({ where: { id: payment.clientId } })
    const charge = payment.chargeId ? await tx.financeCharge.findUnique({ where: { id: payment.chargeId } }) : null
    const slug =
      charge?.tipo === 'inscricao'
        ? categoriaInscricao(charge.plano)
        : categoriaEntradaAssinatura(client?.servico || 'iptv')
    const cat = await tx.financeExpenseCategory.findUnique({ where: { slug } })
    const existingMov = await tx.financeMovement.findFirst({ where: { paymentId } })
    if (!existingMov) {
      await tx.financeMovement.create({
        data: {
          tipo: 'entrada',
          descricao: `Pagamento — ${client?.nome || payment.clientId}`,
          categoriaId: cat?.id ?? null,
          categoriaSlug: slug,
          valor: payment.valor,
          dataMovimento: payment.dataRecebimento,
          metodo: payment.metodo,
          referencia: payment.referencia,
          clientId: payment.clientId,
          chargeId: payment.chargeId,
          paymentId: payment.id,
          estado: 'confirmado',
          origem: 'pagamento',
          afectaCaixa: true,
          afectaLucro: true,
          createdById: userId ?? payment.createdById,
        },
      })
    }
    return updated
  }).then(async (updated) => {
    if (payment.chargeId) {
      const charge = await prisma.financeCharge.findUnique({ where: { id: payment.chargeId } })
      if (charge?.tipo === 'inscricao' && charge.estado === 'pago') {
        await prisma.client.update({ where: { id: payment.clientId }, data: { inscricaoPaga: true } })
      }
      await applyPaidSubscription(payment.chargeId)
    }
    return updated
  })
}

export async function onMarcarPago(input: {
  clientId: number
  valor?: number
  metodo?: unknown
  referencia?: string | null
  userId?: number | null
}) {
  await readyFinance()
  const client = await prisma.client.findUnique({ where: { id: input.clientId } })
  if (!client) throw new Error('Cliente não encontrado')
  let charge = await findOpenCharge(client.id, 'assinatura')
  if (!charge) {
    const created = await createCharge({
      clientId: client.id,
      tipo: 'assinatura',
      servico: client.servico,
      plano: client.plano,
      meses: 1,
      valorDevido: money(client.valor),
      dataVencimento: client.dataFim,
      periodoInicio: client.dataInicio,
      periodoFim: client.dataFim,
      assinaturaAplicada: true,
      createdById: input.userId,
    })
    charge = created.charge
  }
  const saldo = subMoney(charge.valorDevido, charge.valorPago)
  const valor = input.valor != null ? money(input.valor) : saldo
  if (valor <= 0) return null
  return registerPayment({
    clientId: client.id,
    chargeId: charge.id,
    valor,
    metodo: input.metodo,
    referencia: input.referencia,
    confirmar: true,
    aplicarAssinatura: true,
    userId: input.userId,
  })
}

export async function onInscricaoPaga(clientId: number, userId?: number | null) {
  await readyFinance()
  const client = await prisma.client.findUnique({ where: { id: clientId } })
  if (!client || client.servico !== 'netflix') return null
  const already = await prisma.financeMovement.findFirst({
    where: {
      clientId,
      categoriaSlug: { in: ['inscricao_room', 'inscricao_solo'] },
      estado: 'confirmado',
    },
  })
  if (already) return already
  const insc = (await catalogoInscricao(client.plano)) ?? 0
  if (insc <= 0) return null
  let charge = await findOpenCharge(clientId, 'inscricao')
  if (!charge) {
    const created = await createCharge({
      clientId,
      tipo: 'inscricao',
      servico: 'netflix',
      plano: client.plano,
      valorDevido: insc,
      dataVencimento: client.dataInicio,
      createdById: userId,
    })
    charge = created.charge
  }
  const saldo = subMoney(charge.valorDevido, charge.valorPago)
  if (saldo <= 0) return null
  return registerPayment({
    clientId,
    chargeId: charge.id,
    valor: saldo,
    metodo: 'outro',
    confirmar: true,
    userId,
    observacoes: 'Inscrição confirmada no painel',
  })
}

export async function createMovement(input: {
  tipo: 'entrada' | 'saida'
  descricao: string
  categoriaSlug: string
  valor: number
  dataMovimento?: Date
  metodo?: string | null
  referencia?: string | null
  clientId?: number | null
  chargeId?: number | null
  servidorId?: number | null
  salaId?: number | null
  estado?: string
  observacoes?: string | null
  origem?: string
  afectaCaixa?: boolean
  afectaLucro?: boolean
  userId?: number | null
}) {
  await readyFinance()
  const valor = money(input.valor)
  if (valor <= 0) throw new Error('Valor do movimento inválido')
  if (!input.descricao.trim()) throw new Error('Descrição obrigatória')
  const cat = await categoriaBySlug(input.categoriaSlug)
  if (!cat) throw new Error('Categoria inválida')
  if (cat.tipo !== input.tipo && input.categoriaSlug !== 'estorno') {
    throw new Error('A categoria não corresponde ao tipo do movimento')
  }
  return prisma.financeMovement.create({
    data: {
      tipo: input.tipo,
      descricao: input.descricao.trim(),
      categoriaId: cat.id,
      categoriaSlug: cat.slug,
      valor,
      dataMovimento: input.dataMovimento ?? new Date(),
      metodo: input.metodo || null,
      referencia: input.referencia?.trim() || null,
      clientId: input.clientId ?? null,
      chargeId: input.chargeId ?? null,
      servidorId: input.servidorId ?? null,
      salaId: input.salaId ?? null,
      estado: input.estado || 'pendente',
      observacoes: input.observacoes?.trim() || null,
      origem: input.origem || 'manual',
      afectaCaixa: input.afectaCaixa !== false,
      afectaLucro: input.afectaLucro !== false,
      createdById: input.userId ?? null,
    },
  })
}

export async function confirmMovement(id: number) {
  const mov = await prisma.financeMovement.findUnique({ where: { id } })
  if (!mov) throw new Error('Movimento não encontrado')
  if (mov.estado === 'cancelado') throw new Error('Movimento cancelado')
  if (mov.estado === 'confirmado') return mov
  return prisma.financeMovement.update({ where: { id }, data: { estado: 'confirmado' } })
}

export async function updatePendingMovement(
  id: number,
  patch: {
    descricao?: string
    valor?: number
    dataMovimento?: Date
    metodo?: string | null
    referencia?: string | null
    observacoes?: string | null
    categoriaSlug?: string
  }
) {
  const mov = await prisma.financeMovement.findUnique({ where: { id } })
  if (!mov) throw new Error('Movimento não encontrado')
  if (mov.estado !== 'pendente') throw new Error('Só é possível editar movimentos pendentes')
  const data: Record<string, unknown> = {}
  if (patch.descricao != null) data.descricao = patch.descricao.trim()
  if (patch.valor != null) {
    const v = money(patch.valor)
    if (v <= 0) throw new Error('Valor inválido')
    data.valor = v
  }
  if (patch.dataMovimento) data.dataMovimento = patch.dataMovimento
  if (patch.metodo !== undefined) data.metodo = patch.metodo
  if (patch.referencia !== undefined) data.referencia = patch.referencia
  if (patch.observacoes !== undefined) data.observacoes = patch.observacoes
  if (patch.categoriaSlug) {
    const cat = await categoriaBySlug(patch.categoriaSlug)
    if (!cat) throw new Error('Categoria inválida')
    data.categoriaId = cat.id
    data.categoriaSlug = cat.slug
  }
  return prisma.financeMovement.update({ where: { id }, data })
}

export async function reverseMovement(id: number, userId?: number | null, motivo?: string) {
  await readyFinance()
  const mov = await prisma.financeMovement.findUnique({ where: { id } })
  if (!mov) throw new Error('Movimento não encontrado')
  if (mov.estado !== 'confirmado') throw new Error('Só é possível estornar movimentos confirmados')
  const already = await prisma.financeMovement.findFirst({
    where: { estornoDeId: id, estado: { not: 'cancelado' } },
  })
  if (already) throw new Error('Este movimento já foi estornado')

  const cat = await categoriaBySlug('estorno')
  const reversal = await prisma.$transaction(async (tx) => {
    const created = await tx.financeMovement.create({
      data: {
        tipo: mov.tipo === 'entrada' ? 'saida' : 'entrada',
        descricao: `Estorno #${mov.id}: ${mov.descricao}`,
        categoriaId: cat?.id ?? null,
        categoriaSlug: 'estorno',
        valor: mov.valor,
        dataMovimento: new Date(),
        metodo: mov.metodo,
        referencia: mov.referencia,
        clientId: mov.clientId,
        chargeId: mov.chargeId,
        paymentId: mov.paymentId,
        servidorId: mov.servidorId,
        salaId: mov.salaId,
        estado: 'confirmado',
        observacoes: motivo || `Estorno do movimento #${mov.id}`,
        origem: 'estorno',
        estornoDeId: mov.id,
        afectaCaixa: mov.afectaCaixa,
        afectaLucro: mov.afectaLucro,
        createdById: userId ?? null,
      },
    })
    if (mov.paymentId) {
      await tx.financePayment.update({
        where: { id: mov.paymentId },
        data: { estado: 'cancelado' },
      })
      if (mov.chargeId) {
        const charge = await tx.financeCharge.findUnique({ where: { id: mov.chargeId } })
        if (charge) {
          const novoPago = Math.max(0, subMoney(charge.valorPago, mov.valor))
          const estado = chargeEstado(num(charge.valorDevido), novoPago, charge.dataVencimento)
          await tx.financeCharge.update({
            where: { id: charge.id },
            data: { valorPago: novoPago, estado, dataPagamento: novoPago > 0 ? charge.dataPagamento : null },
          })
        }
      }
    }
    return created
  })
  return reversal
}

export async function recordServerPayment(input: {
  servidorId: number
  meses: number
  userId?: number | null
}) {
  await readyFinance()
  const servidor = await prisma.servidor.findUnique({ where: { id: input.servidorId } })
  if (!servidor) return null
  const mensal = money(servidor.mensalidade)
  if (mensal <= 0) return null
  const meses = Math.max(1, Math.round(input.meses))
  return createMovement({
    tipo: 'saida',
    descricao: `Pagamento servidor ${servidor.nome} (${meses} mês/meses)`,
    categoriaSlug: 'pagamento_servidor',
    valor: money(mensal * meses),
    servidorId: servidor.id,
    estado: 'confirmado',
    origem: 'servidor',
    afectaCaixa: true,
    afectaLucro: true,
    userId: input.userId,
  })
}

export async function recordSalaPayment(input: { salaId: number; userId?: number | null }) {
  await readyFinance()
  const sala = await prisma.sala.findUnique({ where: { id: input.salaId } })
  if (!sala) return null
  const custo = money(sala.custoMensal ?? process.env.SALA_NETFLIX_CUSTO_MENSAL ?? 0)
  if (custo <= 0) return null
  return createMovement({
    tipo: 'saida',
    descricao: `Renovação sala Netflix ${sala.nome}`,
    categoriaSlug: 'renovacao_sala',
    valor: custo,
    salaId: sala.id,
    estado: 'confirmado',
    origem: 'sala',
    afectaCaixa: true,
    afectaLucro: true,
    userId: input.userId,
  })
}

export async function recordCreditPurchase(input: {
  servidorId: number
  quantidade: number
  custoUnitario?: number | null
  saldoAntes?: number
  userId?: number | null
}) {
  await readyFinance()
  const cred = await loadServidorCreditos(input.servidorId)
  const qtd = Math.max(1, Math.trunc(input.quantidade))
  const unit = money(input.custoUnitario ?? cred.valorCredito ?? 0)
  const saldoAntes = Math.max(0, input.saldoAntes ?? cred.creditos - qtd)
  const custoAntes = money(cred.valorCredito ?? 0)
  let novoCusto = unit
  if (unit > 0 && saldoAntes + qtd > 0) {
    novoCusto = money((saldoAntes * custoAntes + qtd * unit) / (saldoAntes + qtd))
  } else if (custoAntes > 0) {
    novoCusto = custoAntes
  }
  if (novoCusto > 0) {
    await saveServidorCreditos(input.servidorId, false, cred.creditos, novoCusto)
  }

  let movementId: number | null = null
  if (unit > 0) {
    const mov = await createMovement({
      tipo: 'saida',
      descricao: `Compra de ${qtd} crédito(s) — servidor #${input.servidorId}`,
      categoriaSlug: 'compra_creditos',
      valor: money(qtd * unit),
      servidorId: input.servidorId,
      estado: 'confirmado',
      origem: 'creditos',
      afectaCaixa: true,
      afectaLucro: false,
      userId: input.userId,
    })
    movementId = mov.id
  }

  await prisma.financeCreditPurchase.create({
    data: {
      servidorId: input.servidorId,
      quantidade: qtd,
      custoUnitario: unit,
      valorTotal: money(qtd * unit),
      movementId,
      createdById: input.userId ?? null,
    },
  })
  return { custoUnitario: novoCusto, valorTotal: money(qtd * unit) }
}

export async function recordCreditConsumption(input: {
  servidorId: number
  clientId?: number | null
  quantidade: number
}) {
  await readyFinance()
  const cred = await loadServidorCreditos(input.servidorId)
  const qtd = Math.max(1, Math.trunc(input.quantidade))
  const unit = money(cred.valorCredito ?? 0)
  const total = money(qtd * unit)
  await prisma.financeCreditConsumption.create({
    data: {
      servidorId: input.servidorId,
      clientId: input.clientId ?? null,
      quantidade: qtd,
      custoUnitario: unit,
      custoTotal: total,
    },
  })
  if (total > 0) {
    await createMovement({
      tipo: 'saida',
      descricao: `Consumo de ${qtd} crédito(s) — servidor #${input.servidorId}`,
      categoriaSlug: 'consumo_creditos',
      valor: total,
      servidorId: input.servidorId,
      clientId: input.clientId ?? null,
      estado: 'confirmado',
      origem: 'creditos',
      afectaCaixa: false,
      afectaLucro: true,
    })
  }
  return { custoUnitario: unit, custoTotal: total }
}

export async function recordPlanPriceChanges(
  before: { iptv: Array<{ id: string; valor: number }>; netflix: Array<{ id: string; valor: number; inscricao: number }> },
  after: { iptv: Array<{ id: string; valor: number }>; netflix: Array<{ id: string; valor: number; inscricao: number }> },
  userId?: number | null
) {
  await readyFinance()
  const rows: Array<{ servico: string; plano: string; campo: string; valorAntigo: number; valorNovo: number }> = []
  for (const p of after.iptv) {
    const old = before.iptv.find((x) => x.id === p.id)
    if (old && money(old.valor) !== money(p.valor)) {
      rows.push({ servico: 'iptv', plano: p.id, campo: 'valor', valorAntigo: money(old.valor), valorNovo: money(p.valor) })
    }
  }
  for (const p of after.netflix) {
    const old = before.netflix.find((x) => x.id === p.id)
    if (old && money(old.valor) !== money(p.valor)) {
      rows.push({ servico: 'netflix', plano: p.id, campo: 'valor', valorAntigo: money(old.valor), valorNovo: money(p.valor) })
    }
    if (old && money(old.inscricao) !== money(p.inscricao)) {
      rows.push({
        servico: 'netflix',
        plano: p.id,
        campo: 'inscricao',
        valorAntigo: money(old.inscricao),
        valorNovo: money(p.inscricao),
      })
    }
  }
  for (const r of rows) {
    await prisma.financePlanPriceHistory.create({
      data: { ...r, createdById: userId ?? null },
    })
  }
  return rows.length
}

function effectiveMovements<T extends { id: number; estornoDeId: number | null }>(
  rows: T[],
  reversedIds?: Set<number>
): T[] {
  const reversed = reversedIds ?? new Set(rows.filter((m) => m.estornoDeId != null).map((m) => m.estornoDeId as number))
  return rows.filter((m) => m.estornoDeId == null && !reversed.has(m.id))
}

async function loadReversedMovementIds(): Promise<Set<number>> {
  const rows = await prisma.financeMovement.findMany({
    where: { estornoDeId: { not: null }, estado: 'confirmado' },
    select: { estornoDeId: true },
  })
  return new Set(rows.map((r) => r.estornoDeId).filter((id): id is number => id != null))
}

function serializeMovement(m: {
  id: number
  tipo: string
  descricao: string
  categoriaSlug: string
  valor: unknown
  dataMovimento: Date
  metodo: string | null
  referencia: string | null
  clientId: number | null
  chargeId: number | null
  paymentId: number | null
  servidorId: number | null
  salaId: number | null
  estado: string
  observacoes: string | null
  origem: string
  estornoDeId: number | null
  afectaCaixa: boolean
  afectaLucro: boolean
  createdById: number | null
  createdAt: Date
  client?: { nome: string } | null
  createdBy?: { nome: string } | null
  servidor?: { nome: string } | null
  sala?: { nome: string } | null
}) {
  return {
    ...m,
    valor: num(m.valor),
    clienteNome: m.client?.nome ?? null,
    responsavelNome: m.createdBy?.nome ?? null,
    servidorNome: m.servidor?.nome ?? null,
    salaNome: m.sala?.nome ?? null,
  }
}

export async function listMovements(filters: {
  tipo?: string
  categoria?: string
  estado?: string
  q?: string
  de?: Date
  ate?: Date
  createdById?: number
  clientId?: number
}) {
  await readyFinance()
  const where: Record<string, unknown> = {}
  if (filters.tipo) where.tipo = filters.tipo
  if (filters.categoria) where.categoriaSlug = filters.categoria
  if (filters.estado) where.estado = filters.estado
  if (filters.createdById) where.createdById = filters.createdById
  if (filters.clientId) where.clientId = filters.clientId
  if (filters.de || filters.ate) {
    where.dataMovimento = {
      ...(filters.de ? { gte: filters.de } : {}),
      ...(filters.ate ? { lte: filters.ate } : {}),
    }
  }
  if (filters.q) {
    const q = filters.q.trim()
    where.OR = [
      { descricao: { contains: q, mode: 'insensitive' } },
      { referencia: { contains: q, mode: 'insensitive' } },
      { client: { nome: { contains: q, mode: 'insensitive' } } },
    ]
  }
  const rows = await prisma.financeMovement.findMany({
    where,
    include: {
      client: { select: { nome: true } },
      createdBy: { select: { nome: true } },
      servidor: { select: { nome: true } },
      sala: { select: { nome: true } },
    },
    orderBy: [{ dataMovimento: 'desc' }, { id: 'desc' }],
    take: 1000,
  })
  return rows.map(serializeMovement)
}

export async function listCharges(filters: { estado?: string; tipo?: string; q?: string; clientId?: number }) {
  await readyFinance()
  await refreshOpenChargeStates()
  const where: Record<string, unknown> = {}
  if (filters.estado) where.estado = filters.estado
  if (filters.tipo) where.tipo = filters.tipo
  if (filters.clientId) where.clientId = filters.clientId
  if (filters.q) {
    where.client = { nome: { contains: filters.q.trim(), mode: 'insensitive' } }
  }
  const rows = await prisma.financeCharge.findMany({
    where,
    include: {
      client: { select: { id: true, nome: true, whatsapp: true, servico: true, plano: true, dataFim: true, status: true } },
      payments: { orderBy: { createdAt: 'desc' } },
      attempts: { orderBy: { createdAt: 'desc' } },
    },
    orderBy: [{ dataVencimento: 'asc' }, { id: 'desc' }],
    take: 1000,
  })
  return rows.map((c) => ({
    ...c,
    valorDevido: num(c.valorDevido),
    valorPago: num(c.valorPago),
    saldo: subMoney(c.valorDevido, c.valorPago),
    payments: c.payments.map((p) => ({ ...p, valor: num(p.valor) })),
  }))
}

export async function listPayments(filters: { estado?: string; metodo?: string; q?: string; de?: Date; ate?: Date; clientId?: number }) {
  await readyFinance()
  const where: Record<string, unknown> = {}
  if (filters.estado) where.estado = filters.estado
  if (filters.metodo) where.metodo = filters.metodo
  if (filters.clientId) where.clientId = filters.clientId
  if (filters.de || filters.ate) {
    where.dataRecebimento = {
      ...(filters.de ? { gte: filters.de } : {}),
      ...(filters.ate ? { lte: filters.ate } : {}),
    }
  }
  if (filters.q) {
    const q = filters.q.trim()
    where.OR = [
      { referencia: { contains: q, mode: 'insensitive' } },
      { client: { nome: { contains: q, mode: 'insensitive' } } },
    ]
  }
  const rows = await prisma.financePayment.findMany({
    where,
    include: {
      client: { select: { nome: true, servico: true, plano: true } },
      charge: { select: { id: true, tipo: true, plano: true, valorDevido: true, estado: true } },
      createdBy: { select: { nome: true } },
    },
    orderBy: [{ dataRecebimento: 'desc' }, { id: 'desc' }],
    take: 1000,
  })
  return rows.map((p) => ({
    ...p,
    valor: num(p.valor),
    clienteNome: p.client.nome,
    responsavelNome: p.createdBy?.nome ?? null,
    charge: p.charge ? { ...p.charge, valorDevido: num(p.charge.valorDevido) } : null,
  }))
}

export async function financeSummary(de: Date, ate: Date) {
  await readyFinance()
  await refreshOpenChargeStates()

  const reversedIds = await loadReversedMovementIds()
  const confirmedRaw = await prisma.financeMovement.findMany({
    where: { estado: 'confirmado', dataMovimento: { gte: de, lte: ate } },
    include: { client: { select: { servico: true, servidorId: true } }, servidor: { select: { id: true, nome: true } } },
  })
  const confirmed = effectiveMovements(confirmedRaw, reversedIds)

  const entradas = confirmed.filter((m) => m.tipo === 'entrada' && m.afectaCaixa)
  const saidasCaixa = confirmed.filter((m) => m.tipo === 'saida' && m.afectaCaixa)
  const custosLucro = confirmed.filter((m) => m.tipo === 'saida' && m.afectaLucro)
  const receitasLucro = confirmed.filter((m) => m.tipo === 'entrada' && m.afectaLucro)

  const totalEntradas = entradas.reduce((s, m) => addMoney(s, m.valor), 0)
  const totalDespesas = saidasCaixa.reduce((s, m) => addMoney(s, m.valor), 0)
  const resultadoCaixa = subMoney(totalEntradas, totalDespesas)
  const receitasReconhecidas = receitasLucro.reduce((s, m) => addMoney(s, m.valor), 0)
  const custosOperacionais = custosLucro.reduce((s, m) => addMoney(s, m.valor), 0)
  const lucroOperacional = subMoney(receitasReconhecidas, custosOperacionais)

  const charges = await prisma.financeCharge.findMany({
    where: { estado: { in: ['pendente', 'parcial', 'vencido'] } },
    include: { client: { select: { servico: true } } },
  })
  const totalPendente = charges.reduce((s, c) => addMoney(s, subMoney(c.valorDevido, c.valorPago)), 0)
  const vencidas = charges.filter((c) => c.estado === 'vencido' || startOfDay(c.dataVencimento) < startOfDay(new Date()))
  const totalVencido = vencidas.reduce((s, c) => addMoney(s, subMoney(c.valorDevido, c.valorPago)), 0)

  const today = startOfDay(new Date())
  const activos = await prisma.client.findMany({
    where: { status: 'ativo', dataFim: { gte: today } },
    select: { valor: true, servico: true, servidorId: true, plano: true },
  })
  const receitaProjetada = activos.reduce((s, c) => addMoney(s, c.valor), 0)
  const receitaProjetadaIptv = activos.filter((c) => c.servico === 'iptv').reduce((s, c) => addMoney(s, c.valor), 0)
  const receitaProjetadaNetflix = activos.filter((c) => c.servico === 'netflix').reduce((s, c) => addMoney(s, c.valor), 0)

  const servidoresInf = await prisma.servidor.findMany({
    where: { tipo: 'principal', creditosInfinitos: true, status: { not: 'desativado' } },
    select: { mensalidade: true },
  })
  const custoServidores = servidoresInf.reduce((s, x) => addMoney(s, x.mensalidade ?? 0), 0)
  const salas = await prisma.sala.findMany({ where: { status: 'ativo' }, select: { custoMensal: true } })
  const salaFallback = money(process.env.SALA_NETFLIX_CUSTO_MENSAL || 0)
  const custoSalas = salas.reduce((s, sala) => addMoney(s, sala.custoMensal ?? salaFallback), 0)
  const custosPrevistos = addMoney(custoServidores, custoSalas)

  const months: Array<{ mes: string; entradas: number; despesas: number; lucro: number; iptv: number; netflix: number }> = []
  const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
  const histStart = new Date(today.getFullYear(), today.getMonth() - 5, 1)
  const hist = effectiveMovements(
    await prisma.financeMovement.findMany({
      where: { estado: 'confirmado', dataMovimento: { gte: histStart, lte: endOfDay(today) } },
      include: { client: { select: { servico: true } } },
    }),
    reversedIds
  )
  for (let i = 5; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1)
    const start = new Date(d.getFullYear(), d.getMonth(), 1)
    const end = endOfDay(new Date(d.getFullYear(), d.getMonth() + 1, 0))
    const inMonth = hist.filter((m) => m.dataMovimento >= start && m.dataMovimento <= end)
    const ent = inMonth.filter((m) => m.tipo === 'entrada' && m.afectaCaixa).reduce((s, m) => addMoney(s, m.valor), 0)
    const sai = inMonth.filter((m) => m.tipo === 'saida' && m.afectaCaixa).reduce((s, m) => addMoney(s, m.valor), 0)
    const lucro = subMoney(
      inMonth.filter((m) => m.tipo === 'entrada' && m.afectaLucro).reduce((s, m) => addMoney(s, m.valor), 0),
      inMonth.filter((m) => m.tipo === 'saida' && m.afectaLucro).reduce((s, m) => addMoney(s, m.valor), 0)
    )
    const iptv = inMonth
      .filter((m) => m.tipo === 'entrada' && m.client?.servico === 'iptv')
      .reduce((s, m) => addMoney(s, m.valor), 0)
    const netflix = inMonth
      .filter((m) => m.tipo === 'entrada' && m.client?.servico === 'netflix')
      .reduce((s, m) => addMoney(s, m.valor), 0)
    months.push({ mes: `${monthNames[d.getMonth()]} ${d.getFullYear()}`, entradas: ent, despesas: sai, lucro, iptv, netflix })
  }

  const despesasPorCategoria: Record<string, number> = {}
  for (const m of custosLucro) {
    despesasPorCategoria[m.categoriaSlug] = addMoney(despesasPorCategoria[m.categoriaSlug] || 0, m.valor)
  }

  const porServidorMap = new Map<number, { servidorId: number; servidorNome: string; receita: number; custo: number }>()
  const servidores = await prisma.servidor.findMany({
    where: { status: { not: 'desativado' } },
    select: { id: true, nome: true },
  })
  for (const s of servidores) porServidorMap.set(s.id, { servidorId: s.id, servidorNome: s.nome, receita: 0, custo: 0 })
  for (const m of confirmed) {
    if (m.tipo === 'entrada' && m.client?.servidorId && porServidorMap.has(m.client.servidorId)) {
      const ent = porServidorMap.get(m.client.servidorId)!
      ent.receita = addMoney(ent.receita, m.valor)
    }
    if (m.tipo === 'saida' && m.servidorId && porServidorMap.has(m.servidorId)) {
      const ent = porServidorMap.get(m.servidorId)!
      ent.custo = addMoney(ent.custo, m.valor)
    }
  }

  const receitaIptv = entradas.filter((m) => m.client?.servico === 'iptv').reduce((s, m) => addMoney(s, m.valor), 0)
  const receitaNetflix = entradas.filter((m) => m.client?.servico === 'netflix').reduce((s, m) => addMoney(s, m.valor), 0)

  const clientesVencidos = await prisma.client.count({ where: { status: 'vencido' } })
  const vencendoHoje = await prisma.client.count({
    where: { status: 'ativo', dataFim: { gte: today, lt: new Date(today.getTime() + 86400000) } },
  })
  const in7 = new Date(today)
  in7.setDate(in7.getDate() + 7)
  const vencendoEm7Dias = await prisma.client.count({
    where: { status: 'ativo', dataFim: { gte: today, lte: in7 } },
  })

  return {
    periodo: { de, ate },
    totalEntradas,
    totalDespesas,
    resultadoCaixa,
    lucroOperacional,
    receitasReconhecidas,
    custosOperacionais,
    totalPendente,
    totalVencido,
    receitaProjetada,
    receitaProjetadaIptv,
    receitaProjetadaNetflix,
    custosPrevistos,
    custoServidores,
    custoSalas,
    receitaIptv,
    receitaNetflix,
    serieMensal: months,
    despesasPorCategoria: Object.entries(despesasPorCategoria).map(([categoria, valor]) => ({ categoria, valor })),
    porServidor: Array.from(porServidorMap.values()).filter((s) => s.receita > 0 || s.custo > 0),
    clientesVencidos,
    vencendoHoje,
    vencendoEm7Dias,
    cobrancasAbertas: charges.length,
  }
}

export async function clientFinanceHistory(clientId: number) {
  await readyFinance()
  const [charges, payments, movements] = await Promise.all([
    listCharges({ clientId }),
    listPayments({ clientId }),
    listMovements({ clientId }),
  ])
  return { charges, payments, movements }
}

export function toCsv(rows: Array<Record<string, unknown>>, columns: Array<{ key: string; label: string }>): string {
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v)
    if (/[",\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`
    return s
  }
  const header = columns.map((c) => esc(c.label)).join(';')
  const body = rows.map((r) => columns.map((c) => esc(r[c.key])).join(';')).join('\n')
  return `\uFEFF${header}\n${body}`
}

export function toSpreadsheetMl(title: string, rows: Array<Record<string, unknown>>, columns: Array<{ key: string; label: string }>): string {
  const cell = (v: unknown) =>
    `<Cell><Data ss:Type="String">${String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')}</Data></Cell>`
  const header = `<Row>${columns.map((c) => cell(c.label)).join('')}</Row>`
  const body = rows.map((r) => `<Row>${columns.map((c) => cell(r[c.key])).join('')}</Row>`).join('')
  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="${title.slice(0, 31)}"><Table>${header}${body}</Table></Worksheet>
</Workbook>`
}

export function toSimplePdf(title: string, lines: string[]): Buffer {
  const pageSize = 42
  const pages: string[][] = []
  const source = lines.length ? lines : ['Sem dados no periodo']
  for (let i = 0; i < source.length; i += pageSize) pages.push(source.slice(i, i + pageSize))

  const objects: string[] = []
  const pageIds: number[] = []
  let nextId = 3
  const fontId = 3 + pages.length * 2
  for (let p = 0; p < pages.length; p++) {
    const pageId = nextId++
    const contentId = nextId++
    pageIds.push(pageId)
    const body = [
      `BT /F1 11 Tf 36 800 Td (${escapePdf(`${title}  ${p + 1}/${pages.length}`)}) Tj`,
      ...pages[p].map((l) => `0 -16 Td (${escapePdf(l)}) Tj`),
    ].join('\n') + '\nET'
    objects.push(
      `${pageId} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >> endobj`
    )
    objects.push(`${contentId} 0 obj << /Length ${body.length} >> stream\n${body}\nendstream endobj`)
  }
  objects.push(`${fontId} 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj`)

  const all = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    `2 0 obj << /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >> endobj`,
    ...objects,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (const obj of all) {
    offsets.push(pdf.length)
    pdf += obj + '\n'
  }
  const xref = pdf.length
  pdf += `xref\n0 ${all.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer << /Size ${all.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(pdf, 'utf8')
}

function escapePdf(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').slice(0, 110)
}
