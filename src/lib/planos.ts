/** Planos e preços usados no painel (kz). */

export type PlanoIptv = { id: string; label: string; valor: number; ativo?: boolean }
export type PlanoNetflix = { id: string; label: string; valor: number; inscricao: number; ativo?: boolean }

export type PlanosCatalogo = {
  iptv: PlanoIptv[]
  netflix: PlanoNetflix[]
}

export const PLANOS_IPTV_DEFAULT: PlanoIptv[] = [
  { id: 'Pacote Premium', label: 'Pacote Premium', valor: 9500, ativo: true },
  { id: 'Pacote Ultimate', label: 'Pacote Ultimate', valor: 12500, ativo: true },
]

export const PLANOS_NETFLIX_DEFAULT: PlanoNetflix[] = [
  { id: 'Plano Room', label: 'Plano Room', valor: 5000, inscricao: 2000, ativo: true },
  { id: 'Plano Solo', label: 'Plano Solo', valor: 18500, inscricao: 4000, ativo: true },
]

export let PLANOS_IPTV: PlanoIptv[] = PLANOS_IPTV_DEFAULT.map((p) => ({ ...p }))
export let PLANOS_NETFLIX: PlanoNetflix[] = PLANOS_NETFLIX_DEFAULT.map((p) => ({ ...p }))

export function applyPlanosCatalogo(catalogo: Partial<PlanosCatalogo> | null | undefined) {
  if (Array.isArray(catalogo?.iptv) && catalogo.iptv.length > 0) {
    PLANOS_IPTV = catalogo.iptv.map((p) => ({
      id: p.id,
      label: p.label || p.id,
      valor: Number(p.valor) || 0,
      ativo: p.ativo !== false,
    }))
  }
  if (Array.isArray(catalogo?.netflix) && catalogo.netflix.length > 0) {
    PLANOS_NETFLIX = catalogo.netflix.map((p) => ({
      id: p.id,
      label: p.label || p.id,
      valor: Number(p.valor) || 0,
      inscricao: Number(p.inscricao) || 0,
      ativo: p.ativo !== false,
    }))
  }
}

export function planosActivosIptv(actual?: string | null): PlanoIptv[] {
  return PLANOS_IPTV.filter((p) => p.ativo !== false || p.id === actual)
}

export function planosActivosNetflix(actual?: string | null): PlanoNetflix[] {
  return PLANOS_NETFLIX.filter((p) => p.ativo !== false || p.id === actual)
}

export function inscricaoValorPlano(plano: string | null | undefined): number | null {
  const p = PLANOS_NETFLIX.find((x) => x.id === plano)
  return p?.inscricao ?? null
}

export function valorMensalidadePlano(
  servico: string | null | undefined,
  plano: string | null | undefined,
  valorCliente?: number | string | null
): number | null {
  const lista = servico === 'netflix' ? PLANOS_NETFLIX : servico === 'iptv' ? PLANOS_IPTV : []
  const catalogo = lista.find((x) => x.id === plano)
  if (catalogo) return catalogo.valor
  const fallback = Number(valorCliente)
  return Number.isFinite(fallback) && fallback > 0 ? fallback : null
}

export function formatValorKz(valor: number): string {
  return `${Math.round(valor).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}kz`
}

export function servicoPagamentoLabel(servico: string | null | undefined): string {
  if (servico === 'netflix') return 'NETFLIX'
  if (servico === 'iptv') return 'IPTV'
  return (servico || 'SERVIÇO').toUpperCase()
}
