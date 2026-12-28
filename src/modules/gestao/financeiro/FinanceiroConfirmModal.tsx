import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { PluralConfirmModal } from '../../../components/PluralConfirmModal'

export type FinanceiroModalVariant = 'green' | 'emerald' | 'amber' | 'blue' | 'red' | 'primary'

export function FinanceiroConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  subtitle,
  description,
  detail,
  icon,
  variant = 'green',
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  loading = false,
  confirmDisabled = false,
  children,
  maxWidth = 'max-w-md',
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  subtitle?: ReactNode
  description?: ReactNode
  detail?: ReactNode
  icon: LucideIcon
  variant?: FinanceiroModalVariant
  confirmLabel?: string
  cancelLabel?: string
  loading?: boolean
  confirmDisabled?: boolean
  children?: ReactNode
  maxWidth?: string
}) {
  return (
    <PluralConfirmModal
      open={open}
      onClose={onClose}
      onConfirm={onConfirm}
      title={title}
      subtitle={subtitle}
      description={description}
      detail={detail}
      icon={icon}
      tone={variant === 'red' ? 'danger' : 'default'}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      loading={loading}
      confirmDisabled={confirmDisabled}
      maxWidth={maxWidth}
    >
      {children}
    </PluralConfirmModal>
  )
}
