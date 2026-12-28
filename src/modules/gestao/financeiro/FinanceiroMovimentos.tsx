import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle, Pencil, Plus, RotateCcw } from 'lucide-react'
import { api } from '../../../api/client'
import { useAlert } from '../../../contexts/AlertContext'
import { RoveSelect } from '../../../components/RoveSelect'
import { TablePagination, ROWS_PER_PAGE } from '../../../components/TablePagination'
import { PluralTableShell } from '../../../components/PluralTableShell'
import { RoveFormLabel } from '../../../components/roveFormUi'
import { FinanceiroActionBtn } from './FinanceiroActionBtn'
import { FinanceiroConfirmModal } from './FinanceiroConfirmModal'
import type { ClienteFinanceiro, FinanceMovement, PeriodoFiltro, SalaFinanceira, ServidorFinanceiro } from './types'
import { PERIODO_OPCOES, estadoBadge, kz, sortRows } from './types'

type Categoria = { id: number; nome: string; tipo: string; slug: string }
type Responsavel = { id: number; nome: string; role: string }

const emptyForm = {
  tipo: 'entrada',
  descricao: '',
  categoriaSlug: 'outros_recebimentos',
  valor: '',
  dataMovimento: new Date().toISOString().slice(0, 10),
  metodo: 'multicaixa_express',
  referencia: '',
  observacoes: '',
  clientId: '',
  servidorId: '',
  salaId: '',
  confirmar: true,
}

export function FinanceiroMovimentos() {
  const { showError, showSuccess } = useAlert()
  const [rows, setRows] = useState<FinanceMovement[]>([])
  const [cats, setCats] = useState<Categoria[]>([])
  const [clients, setClients] = useState<ClienteFinanceiro[]>([])
  const [servidores, setServidores] = useState<ServidorFinanceiro[]>([])
  const [salas, setSalas] = useState<SalaFinanceira[]>([])
  const [responsaveis, setResponsaveis] = useState<Responsavel[]>([])
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [tipo, setTipo] = useState('')
  const [categoria, setCategoria] = useState('')
  const [estado, setEstado] = useState('')
  const [q, setQ] = useState('')
  const [periodo, setPeriodo] = useState<PeriodoFiltro>('ano')
  const [de, setDe] = useState('')
  const [ate, setAte] = useState('')
  const [responsavel, setResponsavel] = useState('')
  const [sortKey, setSortKey] = useState<'id' | 'dataMovimento' | 'valor' | 'descricao'>('dataMovimento')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [edit, setEdit] = useState<FinanceMovement | null>(null)
  const [estorno, setEstorno] = useState<FinanceMovement | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams({ periodo })
    if (periodo === 'custom') {
      if (de) params.set('de', de)
      if (ate) params.set('ate', ate)
    }
    if (tipo) params.set('tipo', tipo)
    if (categoria) params.set('categoria', categoria)
    if (estado) params.set('estado', estado)
    if (q.trim()) params.set('q', q.trim())
    if (responsavel) params.set('responsavel', responsavel)
    return api
      .get<FinanceMovement[]>(`/api/financeiro/movimentos?${params}`)
      .then((list) => setRows(Array.isArray(list) ? list : []))
      .catch((e) => {
        showError(e instanceof Error ? e.message : 'Erro ao carregar movimentos')
        setRows([])
      })
      .finally(() => setLoading(false))
  }, [tipo, categoria, estado, q, periodo, de, ate, responsavel, showError])

  useEffect(() => {
    api.get<Categoria[]>('/api/financeiro/categorias').then(setCats).catch(() => setCats([]))
    api.get<ClienteFinanceiro[]>('/api/clients').then((list) => setClients(Array.isArray(list) ? list : [])).catch(() => setClients([]))
    api.get<ServidorFinanceiro[]>('/api/servidores').then((list) => setServidores(Array.isArray(list) ? list : [])).catch(() => setServidores([]))
    api.get<SalaFinanceira[]>('/api/salas').then((list) => setSalas(Array.isArray(list) ? list : [])).catch(() => setSalas([]))
    api.get<Responsavel[]>('/api/financeiro/responsaveis').then((list) => setResponsaveis(Array.isArray(list) ? list : [])).catch(() => setResponsaveis([]))
  }, [])

  useEffect(() => {
    setPage(1)
    void load()
  }, [load])

  const sorted = useMemo(
    () =>
      sortRows(rows, (m) => {
        if (sortKey === 'valor') return Number(m.valor)
        if (sortKey === 'id') return m.id
        if (sortKey === 'descricao') return m.descricao
        return String(m.dataMovimento)
      }, sortDir),
    [rows, sortKey, sortDir]
  )
  const totalPages = Math.max(1, Math.ceil(sorted.length / ROWS_PER_PAGE))
  const current = Math.min(page, totalPages)
  const paged = sorted.slice((current - 1) * ROWS_PER_PAGE, current * ROWS_PER_PAGE)
  const reversedIds = new Set(rows.filter((m) => m.estornoDeId != null).map((m) => m.estornoDeId))
  const catsTipo = cats.filter((c) => c.tipo === form.tipo || c.slug === 'estorno')

  function toggleSort(key: typeof sortKey) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir(key === 'descricao' ? 'asc' : 'desc')
    }
  }

  async function guardar() {
    setSaving(true)
    try {
      if (edit) {
        await api.patch(`/api/financeiro/movimentos/${edit.id}`, {
          descricao: form.descricao,
          valor: Number(form.valor),
          dataMovimento: form.dataMovimento,
          metodo: form.metodo,
          referencia: form.referencia,
          observacoes: form.observacoes,
          categoriaSlug: form.categoriaSlug,
        })
        showSuccess('Movimento actualizado.')
      } else {
        await api.post('/api/financeiro/movimentos', {
          ...form,
          valor: Number(form.valor),
          clientId: form.clientId ? Number(form.clientId) : null,
          servidorId: form.servidorId ? Number(form.servidorId) : null,
          salaId: form.salaId ? Number(form.salaId) : null,
        })
        showSuccess('Movimento registado.')
      }
      setOpen(false)
      setEdit(null)
      setForm(emptyForm)
      await load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao guardar movimento')
    } finally {
      setSaving(false)
    }
  }

  async function confirmar(id: number) {
    try {
      await api.post(`/api/financeiro/movimentos/${id}/confirmar`, {})
      showSuccess('Movimento confirmado.')
      await load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao confirmar')
    }
  }

  async function confirmarEstorno() {
    if (!estorno) return
    setSaving(true)
    try {
      await api.post(`/api/financeiro/movimentos/${estorno.id}/estornar`, { motivo: 'Correcção de movimento confirmado' })
      showSuccess('Estorno registado.')
      setEstorno(null)
      await load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao estornar')
    } finally {
      setSaving(false)
    }
  }

  function abrirEditar(m: FinanceMovement) {
    setEdit(m)
    setForm({
      tipo: m.tipo,
      descricao: m.descricao,
      categoriaSlug: m.categoriaSlug,
      valor: String(m.valor),
      dataMovimento: String(m.dataMovimento).slice(0, 10),
      metodo: m.metodo || 'outro',
      referencia: m.referencia || '',
      observacoes: m.observacoes || '',
      clientId: m.clientId ? String(m.clientId) : '',
      servidorId: '',
      salaId: '',
      confirmar: false,
    })
    setOpen(true)
  }

  return (
    <div className="space-y-4">
      <div className="plural-panel p-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="section-kicker mb-2">_ movimentos financeiros</p>
          <p className="text-sm text-white/45">Entradas e saídas reais. Movimentos confirmados só se corrigem por estorno.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEdit(null)
            setForm(emptyForm)
            setOpen(true)
          }}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-white text-black text-sm font-medium"
        >
          <Plus className="w-4 h-4" />
          Registar
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar descrição, cliente ou referência" className="plural-input flex-1 min-w-[200px]" />
        <RoveSelect compact value={periodo} onChange={(e) => setPeriodo(e.target.value as PeriodoFiltro)} title="Período">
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
        <RoveSelect compact value={tipo} onChange={(e) => setTipo(e.target.value)} title="Tipo">
          <option value="">Todos os tipos</option>
          <option value="entrada">Entrada</option>
          <option value="saida">Saída</option>
        </RoveSelect>
        <RoveSelect compact value={categoria} onChange={(e) => setCategoria(e.target.value)} title="Categoria">
          <option value="">Todas as categorias</option>
          {cats.map((c) => (
            <option key={c.slug} value={c.slug}>{c.nome}</option>
          ))}
        </RoveSelect>
        <RoveSelect compact value={estado} onChange={(e) => setEstado(e.target.value)} title="Estado">
          <option value="">Todos os estados</option>
          <option value="pendente">Pendente</option>
          <option value="confirmado">Confirmado</option>
          <option value="cancelado">Cancelado</option>
        </RoveSelect>
        <RoveSelect compact value={responsavel} onChange={(e) => setResponsavel(e.target.value)} title="Responsável">
          <option value="">Todos os responsáveis</option>
          {responsaveis.map((r) => (
            <option key={r.id} value={r.id}>{r.nome}</option>
          ))}
        </RoveSelect>
      </div>

      <PluralTableShell>
        {loading ? (
          <div className="p-12 text-center text-sm text-gray-400">A carregar...</div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center text-sm text-gray-400">Ainda não há movimentos neste filtro. O histórico começa a partir desta implementação.</div>
        ) : (
          <>
            <table className="plural-table plural-table--cards-md plural-table--dense">
              <thead>
                <tr>
                  <th className="text-left py-2 px-3"><button type="button" onClick={() => toggleSort('id')}>ID</button></th>
                  <th className="text-left py-2 px-3"><button type="button" onClick={() => toggleSort('dataMovimento')}>Data</button></th>
                  <th className="text-left py-2 px-3"><button type="button" onClick={() => toggleSort('descricao')}>Descrição</button></th>
                  <th className="text-left py-2 px-3">Tipo</th>
                  <th className="text-left py-2 px-3">Categoria</th>
                  <th className="text-left py-2 px-3">Associação</th>
                  <th className="text-left py-2 px-3">Responsável</th>
                  <th className="text-right py-2 px-3"><button type="button" onClick={() => toggleSort('valor')}>Valor</button></th>
                  <th className="text-left py-2 px-3">Estado</th>
                  <th className="text-right py-2 px-3">Ações</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 px-3" data-label="ID">{m.id}</td>
                    <td className="py-2 px-3" data-label="Data">{String(m.dataMovimento).slice(0, 10)}</td>
                    <td className="py-2 px-3 text-white" data-label="Descrição">
                      {m.descricao}
                      {m.referencia && <span className="block text-xs text-white/40">{m.referencia}</span>}
                    </td>
                    <td className="py-2 px-3" data-label="Tipo">{m.tipo === 'entrada' ? 'Entrada' : 'Saída'}</td>
                    <td className="py-2 px-3" data-label="Categoria">{m.categoriaSlug}</td>
                    <td className="py-2 px-3" data-label="Associação">
                      {m.clienteNome || m.servidorNome || m.salaNome || '—'}
                    </td>
                    <td className="py-2 px-3" data-label="Responsável">{m.responsavelNome || '—'}</td>
                    <td className="py-2 px-3 text-right" data-label="Valor">{kz(m.valor)}</td>
                    <td className={`py-2 px-3 ${estadoBadge(m.estado)}`} data-label="Estado">{m.estado}</td>
                    <td className="plural-table-cell-actions py-2 px-3 text-right" data-label="Ações">
                      <div className="flex justify-end gap-1">
                        {m.estado === 'pendente' && (
                          <>
                            <FinanceiroActionBtn icon={Pencil} label="Editar" variant="blue" onClick={() => abrirEditar(m)} />
                            <FinanceiroActionBtn icon={CheckCircle} label="Confirmar" variant="green" onClick={() => void confirmar(m.id)} />
                          </>
                        )}
                        {m.estado === 'confirmado' && !m.estornoDeId && !reversedIds.has(m.id) && (
                          <FinanceiroActionBtn icon={RotateCcw} label="Estornar" variant="amber" onClick={() => setEstorno(m)} />
                        )}
                      </div>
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
        onClose={() => {
          if (!saving) {
            setOpen(false)
            setEdit(null)
          }
        }}
        onConfirm={() => void guardar()}
        icon={edit ? Pencil : Plus}
        title={edit ? 'Editar movimento pendente' : 'Registar movimento'}
        confirmLabel="Guardar"
        confirmDisabled={!form.descricao || Number(form.valor) <= 0}
        loading={saving}
      >
        <div className="space-y-3">
          {!edit && (
            <div>
              <RoveFormLabel>Tipo</RoveFormLabel>
              <RoveSelect
                value={form.tipo}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    tipo: e.target.value,
                    categoriaSlug: e.target.value === 'entrada' ? 'outros_recebimentos' : 'outras_despesas',
                  }))
                }
              >
                <option value="entrada">Entrada</option>
                <option value="saida">Saída</option>
              </RoveSelect>
            </div>
          )}
          <div>
            <RoveFormLabel required>Descrição</RoveFormLabel>
            <input className="plural-input" value={form.descricao} onChange={(e) => setForm((f) => ({ ...f, descricao: e.target.value }))} />
          </div>
          <div>
            <RoveFormLabel>Categoria</RoveFormLabel>
            <RoveSelect value={form.categoriaSlug} onChange={(e) => setForm((f) => ({ ...f, categoriaSlug: e.target.value }))}>
              {catsTipo.map((c) => (
                <option key={c.slug} value={c.slug}>{c.nome}</option>
              ))}
            </RoveSelect>
          </div>
          <div>
            <RoveFormLabel required>Valor (AOA)</RoveFormLabel>
            <input className="plural-input" type="number" min={0} step="0.01" value={form.valor} onChange={(e) => setForm((f) => ({ ...f, valor: e.target.value }))} />
          </div>
          <div>
            <RoveFormLabel>Data</RoveFormLabel>
            <input className="plural-input" type="date" value={form.dataMovimento} onChange={(e) => setForm((f) => ({ ...f, dataMovimento: e.target.value }))} />
          </div>
          <div>
            <RoveFormLabel>Método</RoveFormLabel>
            <RoveSelect value={form.metodo} onChange={(e) => setForm((f) => ({ ...f, metodo: e.target.value }))}>
              <option value="multicaixa_express">Multicaixa Express</option>
              <option value="transferencia">Transferência bancária</option>
              <option value="dinheiro">Dinheiro</option>
              <option value="outro">Outro</option>
            </RoveSelect>
          </div>
          <div>
            <RoveFormLabel>Referência</RoveFormLabel>
            <input className="plural-input" value={form.referencia} onChange={(e) => setForm((f) => ({ ...f, referencia: e.target.value }))} />
          </div>
          {!edit && (
            <>
              <div>
                <RoveFormLabel>Cliente</RoveFormLabel>
                <RoveSelect value={form.clientId} onChange={(e) => setForm((f) => ({ ...f, clientId: e.target.value }))}>
                  <option value="">Sem cliente</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>{c.nome}</option>
                  ))}
                </RoveSelect>
              </div>
              <div>
                <RoveFormLabel>Servidor</RoveFormLabel>
                <RoveSelect value={form.servidorId} onChange={(e) => setForm((f) => ({ ...f, servidorId: e.target.value }))}>
                  <option value="">Sem servidor</option>
                  {servidores.map((s) => (
                    <option key={s.id} value={s.id}>{s.nome}</option>
                  ))}
                </RoveSelect>
              </div>
              <div>
                <RoveFormLabel>Sala</RoveFormLabel>
                <RoveSelect value={form.salaId} onChange={(e) => setForm((f) => ({ ...f, salaId: e.target.value }))}>
                  <option value="">Sem sala</option>
                  {salas.map((s) => (
                    <option key={s.id} value={s.id}>{s.nome}</option>
                  ))}
                </RoveSelect>
              </div>
            </>
          )}
          <div>
            <RoveFormLabel>Observações</RoveFormLabel>
            <input className="plural-input" value={form.observacoes} onChange={(e) => setForm((f) => ({ ...f, observacoes: e.target.value }))} />
          </div>
        </div>
      </FinanceiroConfirmModal>

      <FinanceiroConfirmModal
        open={!!estorno}
        onClose={() => !saving && setEstorno(null)}
        onConfirm={() => void confirmarEstorno()}
        icon={RotateCcw}
        variant="amber"
        title="Estornar movimento"
        description={estorno ? `O movimento #${estorno.id} permanece no histórico. Será criado um estorno de ${kz(estorno.valor)}.` : undefined}
        confirmLabel="Criar estorno"
        loading={saving}
      />
    </div>
  )
}
