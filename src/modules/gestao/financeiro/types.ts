export interface ReceitaPorServidor {
  servidorId: number
  servidorNome: string
  receita: number
  clientes: number
}

export interface FinanceData {
  receitaMes: number
  receitaMesNetflix?: number
  receitaMesIptv?: number
  receitaMesAnterior?: number
  variacaoReceita?: number
  totalClientes: number
  totalNetflix: number
  totalIptv: number
  vencendoHoje: number
  vencendoEm7Dias?: number
  clientesVencidos?: number
  receitaUltimosMeses?: { mes: string; valor: number; valorNetflix?: number; valorIptv?: number }[]
  valorVencidoNetflix?: number
  valorVencidoIptv?: number
  valorVencidoTotal?: number
  receitaMensalProjetada?: number
  receitaMensalProjetadaNetflix?: number
  receitaMensalProjetadaIptv?: number
  receitaPorServidor?: ReceitaPorServidor[]
  custoSalasNetflix?: number
  custoServidoresIptv?: number
  lucroEstimado?: number
  totalSalasAtivas?: number
  salasVencendo?: number
  salasVencidas?: number
}

export interface FinanceResumo {
  totalEntradas: number
  totalDespesas: number
  resultadoCaixa: number
  lucroOperacional: number
  receitasReconhecidas: number
  custosOperacionais: number
  totalPendente: number
  totalVencido: number
  receitaProjetada: number
  receitaProjetadaIptv: number
  receitaProjetadaNetflix: number
  custosPrevistos: number
  custoServidores: number
  custoSalas: number
  receitaIptv: number
  receitaNetflix: number
  serieMensal: Array<{ mes: string; entradas: number; despesas: number; lucro: number; iptv: number; netflix: number }>
  despesasPorCategoria: Array<{ categoria: string; valor: number }>
  porServidor: Array<{ servidorId: number; servidorNome: string; receita: number; custo: number }>
  clientesVencidos: number
  vencendoHoje: number
  vencendoEm7Dias: number
  cobrancasAbertas: number
}

export interface FinanceMovement {
  id: number
  tipo: string
  descricao: string
  categoriaSlug: string
  valor: number
  dataMovimento: string
  metodo?: string | null
  referencia?: string | null
  clientId?: number | null
  clienteNome?: string | null
  servidorNome?: string | null
  salaNome?: string | null
  estado: string
  observacoes?: string | null
  origem: string
  estornoDeId?: number | null
  responsavelNome?: string | null
  createdAt: string
}

export interface FinanceChargeRow {
  id: number
  clientId: number
  tipo: string
  servico: string
  plano: string
  meses: number
  valorDevido: number
  valorPago: number
  saldo: number
  dataVencimento: string
  dataPagamento?: string | null
  estado: string
  client: { id: number; nome: string; whatsapp: string; servico: string; plano: string; dataFim: string; status: string }
  attempts?: Array<{ id: number; canal: string; nota?: string | null; createdAt: string }>
}

export interface FinancePaymentRow {
  id: number
  clientId: number
  chargeId?: number | null
  valor: number
  dataRecebimento: string
  metodo: string
  referencia?: string | null
  comprovativo?: string | null
  estado: string
  clienteNome: string
  responsavelNome?: string | null
  client: { nome: string; servico: string; plano: string }
  charge?: { id: number; tipo: string; plano: string; valorDevido: number; estado: string } | null
}

export interface SalaFinanceira {
  id: number
  nome: string
  dataFim: string | null
  dataInicio?: string | null
  custoMensal?: number | null
  status: string
  totalClientes: number
}

export interface ServidorFinanceiro {
  id: number
  nome: string
  tipo: string
  status: string
  totalClientes: number
  mensalidade?: number | null
  dataPagamento?: string | null
  creditosInfinitos?: boolean
  creditos?: number
  valorCredito?: number | null
}

export interface ClienteFinanceiro {
  id: number
  nome: string
  whatsapp: string
  servico: string
  plano: string
  valor: number
  dataFim: string
  status: string
  inscricaoPaga?: boolean | null
  sala?: { nome: string } | null
  servidor?: { nome: string } | null
}

export type FinanceiroTab =
  | 'visao'
  | 'movimentos'
  | 'cobrancas'
  | 'pagamentos'
  | 'custos'
  | 'inscricoes'
  | 'planos'
  | 'relatorios'
export type ServicoView = 'todos' | 'iptv' | 'netflix'
export type CobrancaFiltro = 'vencidos' | 'hoje' | '7dias' | 'ativos' | 'todos'
export type PeriodoFiltro = 'hoje' | 'semana' | 'mes' | 'mes_anterior' | '3meses' | '6meses' | 'ano' | 'custom'

export const PERIODO_OPCOES: Array<{ id: PeriodoFiltro; label: string }> = [
  { id: 'hoje', label: 'Hoje' },
  { id: 'semana', label: 'Esta semana' },
  { id: 'mes', label: 'Este mês' },
  { id: 'mes_anterior', label: 'Mês anterior' },
  { id: '3meses', label: 'Últimos 3 meses' },
  { id: '6meses', label: 'Últimos 6 meses' },
  { id: 'ano', label: 'Este ano' },
  { id: 'custom', label: 'Intervalo' },
]

export function kz(n: number | null | undefined): string {
  return `${Number(n ?? 0).toFixed(2)} kz`
}

export function sortRows<T>(rows: T[], getter: (row: T) => string | number, dir: 'asc' | 'desc'): T[] {
  const copy = [...rows]
  copy.sort((a, b) => {
    const av = getter(a)
    const bv = getter(b)
    if (typeof av === 'number' && typeof bv === 'number') return dir === 'asc' ? av - bv : bv - av
    return dir === 'asc' ? String(av).localeCompare(String(bv), 'pt') : String(bv).localeCompare(String(av), 'pt')
  })
  return copy
}

export function estadoBadge(estado: string): string {
  if (estado === 'confirmado' || estado === 'pago') return 'text-emerald-300'
  if (estado === 'pendente' || estado === 'parcial') return 'text-amber-300'
  if (estado === 'vencido' || estado === 'cancelado') return 'text-red-300'
  return 'text-white/70'
}
