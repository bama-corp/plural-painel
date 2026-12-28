import type { ButtonHTMLAttributes } from 'react'
import type { LucideIcon } from 'lucide-react'

export function PluralActionBtn({
  icon: Icon,
  label,
  tone = 'default',
  className = '',
  title,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: LucideIcon
  label?: string
  tone?: 'default' | 'danger'
}) {
  return (
    <button
      type="button"
      title={title ?? label}
      className={`plural-action ${label ? 'plural-action-label' : ''} ${
        tone === 'danger' ? 'plural-action-danger' : ''
      } ${className}`.trim()}
      {...props}
    >
      {Icon ? <Icon className="h-4 w-4 shrink-0" /> : null}
      {label ? <span>{label}</span> : null}
    </button>
  )
}
