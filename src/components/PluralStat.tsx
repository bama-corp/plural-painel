import type { ReactNode } from 'react'

export function PluralStat({
  value,
  children,
  strong = false,
}: {
  value: ReactNode
  children: ReactNode
  strong?: boolean
}) {
  return (
    <span className={strong ? 'plural-chip-strong' : 'plural-chip'}>
      <span className={`font-semibold tabular-nums ${strong ? 'text-black' : 'text-white'}`}>{value}</span>
      {children}
    </span>
  )
}
