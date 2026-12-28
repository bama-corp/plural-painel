import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { moduleForPath } from '../modules/panelModules'

export function PluralPageHeader({
  kicker,
  title,
  description,
  actions,
}: {
  kicker: string
  title: string
  description?: ReactNode
  actions?: ReactNode
}) {
  const location = useLocation()
  const currentModule = moduleForPath(location.pathname)
  const kickerText = currentModule ? `${currentModule.label} · ${kicker}` : kicker

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="section-kicker mb-3">_ {kickerText}</p>
        <h1 className="plural-page-title">{title}</h1>
        {description ? (
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/50 sm:text-base">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="shrink-0">{actions}</div> : null}
    </div>
  )
}
