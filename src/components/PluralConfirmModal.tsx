import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { RoveModalOverlay } from './RoveModalOverlay'

export function PluralConfirmModal({
  open = true,
  onClose,
  onConfirm,
  title,
  subtitle,
  description,
  detail,
  icon: Icon,
  tone = 'default',
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  loading = false,
  confirmDisabled = false,
  children,
  maxWidth = 'max-w-md',
}: {
  open?: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  subtitle?: ReactNode
  description?: ReactNode
  detail?: ReactNode
  icon: LucideIcon
  tone?: 'default' | 'danger'
  confirmLabel?: string
  cancelLabel?: string
  loading?: boolean
  confirmDisabled?: boolean
  children?: ReactNode
  maxWidth?: string
}) {
  if (!open) return null

  const danger = tone === 'danger'

  return (
    <RoveModalOverlay>
      <div className={`plural-confirm-panel ${maxWidth}`}>
        <div className="shrink-0 border-b border-white/10 p-6">
          <div className="flex items-start gap-3">
            <div className={`plural-confirm-icon ${danger ? 'plural-confirm-icon-danger' : ''}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xl font-semibold tracking-tight text-white">{title}</h3>
              {subtitle != null && subtitle !== '' && (
                <div className="mt-0.5 text-sm text-white/50">{subtitle}</div>
              )}
            </div>
          </div>
          <div className={`mt-4 h-px w-12 ${danger ? 'bg-red-500' : 'bg-accent-500'}`} />
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-6">
          {description != null && description !== '' && (
            <div className="text-sm leading-relaxed text-white/70">{description}</div>
          )}
          {detail != null && detail !== '' && (
            <div className="whitespace-pre-wrap text-xs leading-relaxed text-white/40">{detail}</div>
          )}
          {children}
        </div>

        <div className="flex shrink-0 gap-3 border-t border-white/10 p-6 pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="btn-ghost flex-1 !px-4 !py-2.5 disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading || confirmDisabled}
            className={`flex-1 rounded-sm px-4 py-2.5 text-sm font-medium transition-colors disabled:opacity-50 ${
              danger
                ? 'border border-red-500/40 bg-transparent text-red-400 hover:bg-red-500/10'
                : 'bg-white text-black hover:bg-neutral-200'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </RoveModalOverlay>
  )
}
