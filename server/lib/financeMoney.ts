/** Valores monetários em AOA com 2 casas. Evita float solto nos totais. */
export function money(raw: unknown): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) return 0
  return Math.round(n * 100) / 100
}

export function moneyPositive(raw: unknown): number | null {
  const n = money(raw)
  return n > 0 ? n : null
}

export function addMoney(a: unknown, b: unknown): number {
  return money(money(a) + money(b))
}

export function subMoney(a: unknown, b: unknown): number {
  return money(money(a) - money(b))
}
