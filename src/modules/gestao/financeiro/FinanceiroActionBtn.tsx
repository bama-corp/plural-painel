import type { LucideIcon } from 'lucide-react'
import { PluralActionBtn } from '../../../components/PluralActionBtn'

type Variant = 'green' | 'emerald' | 'amber' | 'blue' | 'red'

export function FinanceiroActionBtn({
  icon,
  label,
  onClick,
  disabled,
  variant = 'green',
  title,
  hideLabel,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
  disabled?: boolean
  variant?: Variant
  title?: string
  hideLabel?: boolean
}) {
  return (
    <PluralActionBtn
      icon={icon}
      label={hideLabel ? undefined : label}
      title={title ?? label}
      tone={variant === 'red' ? 'danger' : 'default'}
      disabled={disabled}
      onClick={onClick}
    />
  )
}
