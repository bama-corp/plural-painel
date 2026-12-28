/** Planos e preços usados no painel (kz). */

import { prisma } from './prisma.js'

export type PlanoIptv = { id: string; label: string; valor: number; ativo: boolean }
export type PlanoNetflix = { id: string; label: string; valor: number; inscricao: number; ativo: boolean }

export const PLANOS_CATALOGO_KEY = 'planos_catalogo'

export const PLANOS_IPTV_DEFAULT: PlanoIptv[] = [
  { id: 'Pacote Premium', label: 'Pacote Premium', valor: 9500, ativo: true },
  { id: 'Pacote Ultimate', label: 'Pacote Ultimate', valor: 12500, ativo: true },
]

export const PLANOS_NETFLIX_DEFAULT: PlanoNetflix[] = [
  { id: 'Plano Room', label: 'Plano Room', valor: 5000, inscricao: 2000, ativo: true },
  { id: 'Plano Solo', label: 'Plano Solo', valor: 18500, inscricao: 4000, ativo: true },
]

export type PlanosCatalogo = {
  iptv: PlanoIptv[]
  netflix: PlanoNetflix[]
}

let catalogo: PlanosCatalogo = {
  iptv: PLANOS_IPTV_DEFAULT.map((p) => ({ ...p })),
  netflix: PLANOS_NETFLIX_DEFAULT.map((p) => ({ ...p })),
}

function positiveNumber(raw: unknown, fallback: number): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.round(n)
}

function asPlan(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
}

function planId(raw: Record<string, unknown>, fallbackLabel: string): string {
  const id = String(raw.id || raw.label || fallbackLabel).trim()
  return id || fallbackLabel
}

function mergeIptv(input: unknown[]): PlanoIptv[] {
  const seen = new Set<string>()
  const out: PlanoIptv[] = []
  const push = (p: PlanoIptv) => {
    if (seen.has(p.id)) return
    seen.add(p.id)
    out.push(p)
  }
  for (const def of PLANOS_IPTV_DEFAULT) {
    const found = input.map(asPlan).find((p) => p && String(p.id) === def.id)
    push({
      id: def.id,
      label: found?.label ? String(found.label) : def.label,
      valor: positiveNumber(found?.valor, def.valor),
      ativo: found?.ativo === false ? false : true,
    })
  }
  for (const raw of input) {
    const p = asPlan(raw)
    if (!p) continue
    const id = planId(p, '')
    if (!id || seen.has(id)) continue
    push({
      id,
      label: String(p.label || id),
      valor: positiveNumber(p.valor, 0),
      ativo: p.ativo === false ? false : true,
    })
  }
  return out
}

function mergeNetflix(input: unknown[]): PlanoNetflix[] {
  const seen = new Set<string>()
  const out: PlanoNetflix[] = []
  const push = (p: PlanoNetflix) => {
    if (seen.has(p.id)) return
    seen.add(p.id)
    out.push(p)
  }
  for (const def of PLANOS_NETFLIX_DEFAULT) {
    const found = input.map(asPlan).find((p) => p && String(p.id) === def.id)
    push({
      id: def.id,
      label: found?.label ? String(found.label) : def.label,
      valor: positiveNumber(found?.valor, def.valor),
      inscricao: positiveNumber(found?.inscricao, def.inscricao),
      ativo: found?.ativo === false ? false : true,
    })
  }
  for (const raw of input) {
    const p = asPlan(raw)
    if (!p) continue
    const id = planId(p, '')
    if (!id || seen.has(id)) continue
    push({
      id,
      label: String(p.label || id),
      valor: positiveNumber(p.valor, 0),
      inscricao: positiveNumber(p.inscricao, 0),
      ativo: p.ativo === false ? false : true,
    })
  }
  return out
}

function mergeCatalog(raw: unknown): PlanosCatalogo {
  const body = raw && typeof raw === 'object' ? (raw as { iptv?: unknown; netflix?: unknown }) : {}
  const iptvIn = Array.isArray(body.iptv) ? body.iptv : []
  const netflixIn = Array.isArray(body.netflix) ? body.netflix : []
  return {
    iptv: mergeIptv(iptvIn),
    netflix: mergeNetflix(netflixIn),
  }
}

export function getPlanosCatalogo(): PlanosCatalogo {
  return {
    iptv: catalogo.iptv.map((p) => ({ ...p })),
    netflix: catalogo.netflix.map((p) => ({ ...p })),
  }
}

export async function refreshPlanosCatalogo(): Promise<PlanosCatalogo> {
  try {
    const rows = await prisma.$queryRaw<Array<{ value: string }>>`
      SELECT value FROM panel_settings WHERE key = ${PLANOS_CATALOGO_KEY} LIMIT 1
    `
    if (rows[0]?.value) {
      catalogo = mergeCatalog(JSON.parse(rows[0].value))
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('[planos] Falha a ler catálogo:', msg)
  }
  return getPlanosCatalogo()
}

export async function savePlanosCatalogo(input: unknown, userId?: number | null): Promise<PlanosCatalogo> {
  await refreshPlanosCatalogo()
  const before = getPlanosCatalogo()
  const next = mergeCatalog(input)
  for (const p of [...next.iptv, ...next.netflix]) {
    if (!Number.isFinite(p.valor) || p.valor <= 0) {
      throw new Error(`Valor inválido no plano ${p.label}`)
    }
  }
  for (const p of next.netflix) {
    if (!Number.isFinite(p.inscricao) || p.inscricao <= 0) {
      throw new Error(`Inscrição inválida no plano ${p.label}`)
    }
  }
  const value = JSON.stringify(next)
  await prisma.$executeRaw`
    INSERT INTO panel_settings (key, value, updated_at)
    VALUES (${PLANOS_CATALOGO_KEY}, ${value}, NOW())
    ON CONFLICT (key)
    DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
  `
  catalogo = next

  try {
    const { recordPlanPriceChanges } = await import('./financeService.js')
    await recordPlanPriceChanges(before, next, userId)
  } catch (e) {
    console.error('[planos] histórico de preços:', e)
  }
  return getPlanosCatalogo()
}

export function valorMensalidadePlano(
  servico: string | null | undefined,
  plano: string | null | undefined,
  valorCliente?: number | string | { toString(): string } | null
): number | null {
  const lista = servico === 'netflix' ? catalogo.netflix : servico === 'iptv' ? catalogo.iptv : []
  const found = lista.find((x) => x.id === plano)
  if (found) return found.valor
  const fallback = Number(valorCliente == null ? NaN : String(valorCliente))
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
