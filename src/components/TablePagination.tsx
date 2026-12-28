import { ChevronLeft, ChevronRight } from 'lucide-react'

export const ROWS_PER_PAGE = 8

interface TablePaginationProps {
  totalItems: number
  currentPage: number
  onPageChange: (page: number) => void
  pageSize?: number
}

export function TablePagination({
  totalItems,
  currentPage,
  onPageChange,
  pageSize = ROWS_PER_PAGE,
}: TablePaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const from = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1
  const to = Math.min(currentPage * pageSize, totalItems)

  if (totalItems <= pageSize) return null

  return (
    <div className="plural-table-foot flex flex-wrap items-center justify-between gap-3 tracking-wide">
      <span className="text-white/45">
        A mostrar <span className="font-semibold text-white">{from}</span> a{' '}
        <span className="font-semibold text-white">{to}</span> de{' '}
        <span className="font-semibold text-white">{totalItems}</span> registos
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          className="plural-icon-btn h-9 w-9 disabled:cursor-not-allowed disabled:opacity-35"
          aria-label="Página anterior"
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={2.5} />
        </button>
        <div className="flex items-center gap-1">
          {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onPageChange(p)}
              className={`flex h-9 min-w-[2.25rem] items-center justify-center rounded-sm text-sm font-semibold transition-colors ${
                p === currentPage
                  ? 'bg-accent-500 text-black'
                  : 'border border-white/10 text-white/55 hover:border-accent-500/50 hover:text-white'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
          className="plural-icon-btn h-9 w-9 disabled:cursor-not-allowed disabled:opacity-35"
          aria-label="Página seguinte"
        >
          <ChevronRight className="h-4 w-4" strokeWidth={2.5} />
        </button>
      </div>
    </div>
  )
}
