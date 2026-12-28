import { Lock } from 'lucide-react'
import type { ReactNode } from 'react'

export const ROVE_FORM_INPUT_SM =
  'plural-input'

export const ROVE_FORM_LOCKED_SM =
  'flex min-h-[42px] w-full items-center justify-between gap-2 rounded-sm border border-white/15 bg-white/[0.04] px-3 py-2.5 text-sm text-white/90'

export function RoveLockedBadge({ label = 'Bloqueado' }: { label?: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-white/15 bg-white/[0.06] px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white/70">
      <Lock className="h-3 w-3" />
      {label}
    </span>
  )
}

export function RequiredMark() {
  return (
    <span className="font-normal text-accent-500" aria-hidden>
      {' '}
      *
    </span>
  )
}

export function mesesPagamentoLabel(n: number): string {
  return n === 1 ? '1 Mês' : `${n} Meses`
}

export function RoveFormLabel({
  children,
  required,
}: {
  children: ReactNode
  required?: boolean
}) {
  return (
    <label className="mb-1.5 block text-sm font-medium tracking-wide text-white/70">
      {children}
      {required && <RequiredMark />}
    </label>
  )
}
