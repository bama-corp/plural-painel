import { useState } from 'react'
import { Download } from 'lucide-react'
import { useAlert } from '../../../contexts/AlertContext'
import { RoveSelect } from '../../../components/RoveSelect'
import type { PeriodoFiltro } from './types'
import { PERIODO_OPCOES } from './types'

const RELATORIOS = [
  { id: 'entradas', label: 'Entradas' },
  { id: 'despesas', label: 'Despesas' },
  { id: 'lucro', label: 'Lucro' },
  { id: 'dividas', label: 'Dívidas' },
  { id: 'pagamentos_metodo', label: 'Pagamentos por método' },
  { id: 'iptv', label: 'Receita IPTV' },
  { id: 'netflix', label: 'Receita Netflix' },
  { id: 'servidor', label: 'Por servidor' },
  { id: 'custos', label: 'Custos operacionais' },
]

async function downloadReport(tipo: string, formato: string, periodo: PeriodoFiltro, de: string, ate: string) {
  const params = new URLSearchParams({ periodo, formato })
  if (periodo === 'custom') {
    if (de) params.set('de', de)
    if (ate) params.set('ate', ate)
  }
  const res = await fetch(`/api/financeiro/relatorios/${tipo}?${params}`, { credentials: 'include' })
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Erro ao exportar' }))) as { error?: string }
    throw new Error(err.error || 'Erro ao exportar')
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `relatorio-${tipo}.${formato === 'excel' ? 'xls' : formato}`
  a.click()
  URL.revokeObjectURL(url)
}

export function FinanceiroRelatorios() {
  const { showError, showSuccess } = useAlert()
  const [periodo, setPeriodo] = useState<PeriodoFiltro>('mes')
  const [de, setDe] = useState('')
  const [ate, setAte] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  async function exportar(tipo: string, formato: 'pdf' | 'excel' | 'csv') {
    setBusy(`${tipo}-${formato}`)
    try {
      await downloadReport(tipo, formato, periodo, de, ate)
      showSuccess('Relatório exportado.')
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao exportar relatório')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="plural-panel p-5">
        <p className="section-kicker mb-2">_ relatórios financeiros</p>
        <p className="text-sm text-white/45 mb-4">Todos os relatórios usam o período seleccionado e dados reais da base.</p>
        <div className="flex flex-wrap items-end gap-3">
          <RoveSelect compact value={periodo} onChange={(e) => setPeriodo(e.target.value as PeriodoFiltro)}>
            {PERIODO_OPCOES.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </RoveSelect>
          {periodo === 'custom' && (
            <>
              <input type="date" value={de} onChange={(e) => setDe(e.target.value)} className="plural-input w-40" />
              <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="plural-input w-40" />
            </>
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {RELATORIOS.map((r) => (
          <div key={r.id} className="plural-panel p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-white font-medium">{r.label}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!!busy} onClick={() => void exportar(r.id, 'pdf')} className="btn-ghost !py-1.5 !px-3 !text-xs">
                <Download className="w-3.5 h-3.5" /> PDF
              </button>
              <button type="button" disabled={!!busy} onClick={() => void exportar(r.id, 'excel')} className="btn-ghost !py-1.5 !px-3 !text-xs">
                <Download className="w-3.5 h-3.5" /> Excel
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
