import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle, Plus } from 'lucide-react'
import { api } from '../../../api/client'
import { useAlert } from '../../../contexts/AlertContext'
import { RoveSelect } from '../../../components/RoveSelect'
import { TablePagination, ROWS_PER_PAGE } from '../../../components/TablePagination'
import { PluralTableShell } from '../../../components/PluralTableShell'
import { RoveFormLabel } from '../../../components/roveFormUi'
import { FinanceiroActionBtn } from './FinanceiroActionBtn'
import { FinanceiroConfirmModal } from './FinanceiroConfirmModal'
import type { ClienteFinanceiro, FinanceChargeRow, FinancePaymentRow, PeriodoFiltro } from './types'
import { PERIODO_OPCOES, estadoBadge, kz, sortRows } from './types'

const METODOS = [
  { id: 'multicaixa_express', label: 'Multicaixa Express' },
  { id: 'transferencia', label: 'Transferência bancária' },
  { id: 'dinheiro', label: 'Dinheiro' },
  { id: 'outro', label: 'Outro' },
]

export function FinanceiroPagamentos({ onChanged }: { onChanged?: () => void }) {
  const { showError, showSuccess } = useAlert()
  const [rows, setRows] = useState<FinancePaymentRow[]>([])
  const [clients, setClients] = useState<ClienteFinanceiro[]>([])
  const [charges, setCharges] = useState<FinanceChargeRow[]>([])
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [q, setQ] = useState('')
  const [periodo, setPeriodo] = useState<PeriodoFiltro>('ano')
  const [de, setDe] = useState('')
  const [ate, setAte] = useState('')
  const [estado, setEstado] = useState('')
  const [metodo, setMetodo] = useState('')
  const [sortKey, setSortKey] = useState<'dataRecebimento' | 'valor' | 'clienteNome'>('dataRecebimento')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    clientId: '',
    chargeId: '',
    valor: '',
    metodo: 'multicaixa_express',
    referencia: '',
    comprovativo: '',
    dataRecebimento: new Date().toISOString().slice(0, 10),
  })

  const load = useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams({ periodo })
    if (periodo === 'custom') {
      if (de) params.set('de', de)
      if (ate) params.set('ate', ate)
    }
    if (q.trim()) params.set('q', q.trim())
    if (estado) params.set('estado', estado)
    if (metodo) params.set('metodo', metodo)
    return api
      .get<FinancePaymentRow[]>(`/api/financeiro/pagamentos?${params}`)
      .then((list) => setRows(Array.isArray(list) ? list : []))
      .catch((e) => {
        showError(e instanceof Error ? e.message : 'Erro ao carregar pagamentos')
        setRows([])
      })
      .finally(() => setLoading(false))
  }, [q, periodo, de, ate, estado, metodo, showError])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    api.get<ClienteFinanceiro[]>('/api/clients').then((list) => setClients(Array.isArray(list) ? list : [])).catch(() => setClients([]))
  }, [])

  useEffect(() => {
    if (!form.clientId) {
      setCharges([])
      return
    }
    api
      .get<FinanceChargeRow[]>(`/api/financeiro/cobrancas?clientId=${form.clientId}`)
      .then((list) => setCharges((Array.isArray(list) ? list : []).filter((c) => c.estado !== 'pago' && c.estado !== 'cancelado')))
      .catch(() => setCharges([]))
  }, [form.clientId])

  const sorted = useMemo(
    () =>
      sortRows(rows, (p) => {
        if (sortKey === 'valor') return Number(p.valor)
        if (sortKey === 'clienteNome') return p.clienteNome
        return String(p.dataRecebimento)
      }, sortDir),
    [rows, sortKey, sortDir]
  )
  const totalPages = Math.max(1, Math.ceil(sorted.length / ROWS_PER_PAGE))
  const current = Math.min(page, totalPages)
  const paged = sorted.slice((current - 1) * ROWS_PER_PAGE, current * ROWS_PER_PAGE)

  function toggleSort(key: typeof sortKey) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir(key === 'clienteNome' ? 'asc' : 'desc')
    }
  }

  async function guardar() {
    setSaving(true)
    try {
      await api.post('/api/financeiro/pagamentos', {
        clientId: Number(form.clientId),
        chargeId: form.chargeId ? Number(form.chargeId) : null,
        valor: Number(form.valor),
        metodo: form.metodo,
        referencia: form.referencia || null,
        comprovativo: form.comprovativo || null,
        dataRecebimento: form.dataRecebimento,
        confirmar: true,
      })
      showSuccess('Pagamento registado e confirmado.')
      setOpen(false)
      await load()
      onChanged?.()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao registar pagamento')
    } finally {
      setSaving(false)
    }
  }

  async function confirmar(id: number) {
    try {
      await api.post(`/api/financeiro/pagamentos/${id}/confirmar`, {})
      showSuccess('Pagamento confirmado.')
      await load()
      onChanged?.()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao confirmar pagamento')
    }
  }

  return (
    <div className="space-y-4">
      <div className="plural-panel p-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="section-kicker mb-2">_ pagamentos recebidos</p>
          <p className="text-sm text-white/45">Só pagamentos confirmados entram na receita efectivamente recebida. São permitidos pagamentos parciais. A validade da assinatura só avança quando a cobrança fica paga.</p>
        </div>
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-white text-black text-sm font-medium">
          <Plus className="w-4 h-4" />
          Registar pagamento
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar cliente ou referência" className="plural-input flex-1 min-w-[200px]" />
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
        <RoveSelect compact value={estado} onChange={(e) => setEstado(e.target.value)}>
          <option value="">Todos os estados</option>
          <option value="pendente">Pendente</option>
          <option value="confirmado">Confirmado</option>
          <option value="cancelado">Cancelado</option>
        </RoveSelect>
        <RoveSelect compact value={metodo} onChange={(e) => setMetodo(e.target.value)}>
          <option value="">Todos os métodos</option>
          {METODOS.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </RoveSelect>
      </div>
      <PluralTableShell>
        {loading ? (
          <div className="p-12 text-center text-sm text-gray-400">A carregar...</div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center text-sm text-gray-400">Ainda não há pagamentos registados.</div>
        ) : (
          <>
            <table className="plural-table plural-table--cards-md plural-table--dense">
              <thead>
                <tr>
                  <th className="text-left py-2 px-3"><button type="button" onClick={() => toggleSort('clienteNome')}>Cliente</button></th>
                  <th className="text-left py-2 px-3"><button type="button" onClick={() => toggleSort('dataRecebimento')}>Data</button></th>
                  <th className="text-right py-2 px-3"><button type="button" onClick={() => toggleSort('valor')}>Valor</button></th>
                  <th className="text-left py-2 px-3">Método</th>
                  <th className="text-left py-2 px-3">Cobrança</th>
                  <th className="text-left py-2 px-3">Referência</th>
                  <th className="text-left py-2 px-3">Comprovativo</th>
                  <th className="text-left py-2 px-3">Responsável</th>
                  <th className="text-left py-2 px-3">Estado</th>
                  <th className="text-right py-2 px-3">Ações</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 px-3 text-white" data-label="Cliente">{p.clienteNome}</td>
                    <td className="py-2 px-3" data-label="Data">{String(p.dataRecebimento).slice(0, 10)}</td>
                    <td className="py-2 px-3 text-right" data-label="Valor">{kz(p.valor)}</td>
                    <td className="py-2 px-3" data-label="Método">{METODOS.find((m) => m.id === p.metodo)?.label ?? p.metodo}</td>
                    <td className="py-2 px-3" data-label="Cobrança">{p.charge ? `#${p.charge.id} · ${p.charge.tipo}` : p.chargeId ? `#${p.chargeId}` : '—'}</td>
                    <td className="py-2 px-3" data-label="Referência">{p.referencia || '—'}</td>
                    <td className="py-2 px-3" data-label="Comprovativo">{p.comprovativo || '—'}</td>
                    <td className="py-2 px-3" data-label="Responsável">{p.responsavelNome || '—'}</td>
                    <td className={`py-2 px-3 ${estadoBadge(p.estado)}`} data-label="Estado">{p.estado}</td>
                    <td className="plural-table-cell-actions py-2 px-3 text-right" data-label="Ações">
                      {p.estado === 'pendente' && (
                        <FinanceiroActionBtn icon={CheckCircle} label="Confirmar" variant="green" onClick={() => void confirmar(p.id)} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TablePagination totalItems={sorted.length} currentPage={current} onPageChange={setPage} />
          </>
        )}
      </PluralTableShell>

      <FinanceiroConfirmModal
        open={open}
        onClose={() => !saving && setOpen(false)}
        onConfirm={() => void guardar()}
        icon={Plus}
        title="Registar pagamento"
        confirmLabel="Confirmar pagamento"
        confirmDisabled={!form.clientId || Number(form.valor) <= 0}
        loading={saving}
      >
        <div className="space-y-3">
          <div>
            <RoveFormLabel required>Cliente</RoveFormLabel>
            <RoveSelect value={form.clientId} onChange={(e) => setForm((f) => ({ ...f, clientId: e.target.value, chargeId: '' }))}>
              <option value="">Seleccione o cliente</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.nome}</option>
              ))}
            </RoveSelect>
          </div>
          <div>
            <RoveFormLabel>Cobrança</RoveFormLabel>
            <RoveSelect value={form.chargeId} onChange={(e) => setForm((f) => ({ ...f, chargeId: e.target.value }))}>
              <option value="">Associar automaticamente</option>
              {charges.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.id} · {c.tipo} · saldo {kz(c.saldo)}
                </option>
              ))}
            </RoveSelect>
          </div>
          <div>
            <RoveFormLabel required>Valor recebido</RoveFormLabel>
            <input className="plural-input" type="number" min={0} step="0.01" value={form.valor} onChange={(e) => setForm((f) => ({ ...f, valor: e.target.value }))} />
          </div>
          <div>
            <RoveFormLabel>Método</RoveFormLabel>
            <RoveSelect value={form.metodo} onChange={(e) => setForm((f) => ({ ...f, metodo: e.target.value }))}>
              {METODOS.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </RoveSelect>
          </div>
          <div>
            <RoveFormLabel>Referência</RoveFormLabel>
            <input className="plural-input" value={form.referencia} onChange={(e) => setForm((f) => ({ ...f, referencia: e.target.value }))} />
          </div>
          <div>
            <RoveFormLabel>Comprovativo</RoveFormLabel>
            <input className="plural-input" value={form.comprovativo} onChange={(e) => setForm((f) => ({ ...f, comprovativo: e.target.value }))} placeholder="Número, nota ou referência do comprovativo" />
          </div>
          <div>
            <RoveFormLabel>Data</RoveFormLabel>
            <input className="plural-input" type="date" value={form.dataRecebimento} onChange={(e) => setForm((f) => ({ ...f, dataRecebimento: e.target.value }))} />
          </div>
        </div>
      </FinanceiroConfirmModal>
    </div>
  )
}
