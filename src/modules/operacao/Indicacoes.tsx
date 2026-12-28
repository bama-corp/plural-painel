import { useEffect, useMemo, useState } from 'react'
import { RoveModalOverlay } from '../../components/RoveModalOverlay'
import { motion } from 'framer-motion'
import { Plus, Gift, Check, Edit2, Trash2, RotateCcw, Search, RefreshCw } from 'lucide-react'
import { RoveSelect } from '../../components/RoveSelect'
import { WhatsappAoInput } from '../../components/WhatsappAoInput'
import { RoveWhatsappLink } from '../../components/RoveWhatsappLink'
import {
  ROVE_FORM_INPUT_SM,
  ROVE_FORM_LOCKED_SM,
  RoveFormLabel,
  RoveLockedBadge,
} from '../../components/roveFormUi'
import { emptyWhatsapp, formatWhatsapp, isWhatsappValid, nationalDigitsFromWhatsapp } from '../../utils/whatsapp'
import { api } from '../../api/client'
import { useAlert } from '../../contexts/AlertContext'
import { TablePagination, ROWS_PER_PAGE } from '../../components/TablePagination'
import { PluralTableShell } from '../../components/PluralTableShell'
import { PluralPageHeader } from '../../components/PluralPageHeader'
import { PluralConfirmModal } from '../../components/PluralConfirmModal'
import { PluralStat } from '../../components/PluralStat'

const emptyForm = () => ({
  id: 0,
  indicadorRoveId: '',
  indicadoNome: '',
  indicadoWhatsapp: emptyWhatsapp(),
  status: 'pendente',
})

interface Indicacao {
  id: number
  indicadorId: number
  indicadoNome: string
  indicadoWhatsapp: string
  status: string
  createdAt: string
  indicador: { id: number; roveId?: string | null; nome: string; whatsapp: string }
}

interface Client {
  id: number
  roveId?: string | null
  nome: string
}

export default function Indicacoes() {
  const { showError, showWarning, showSuccess } = useAlert()
  const [list, setList] = useState<Indicacao[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState({ status: '' })
  const [search, setSearch] = useState('')
  const [searchDebounced, setSearchDebounced] = useState('')
  const [modal, setModal] = useState<'new' | 'edit' | null>(null)
  const [indicacaoToDelete, setIndicacaoToDelete] = useState<Indicacao | null>(null)
  const [indicacaoToConfirmar, setIndicacaoToConfirmar] = useState<Indicacao | null>(null)
  const [indicacaoToReverter, setIndicacaoToReverter] = useState<Indicacao | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [tablePage, setTablePage] = useState(1)

  function load() {
    setLoading(true)
    api
      .get<Indicacao[]>('/api/indicacoes')
      .then(setList)
      .catch(() => setList([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  useEffect(() => {
    api.get<Client[]>('/api/clients').then((c) => setClients(c)).catch(() => setClients([]))
  }, [])

  useEffect(() => {
    const t = window.setTimeout(() => setSearchDebounced(search), 300)
    return () => window.clearTimeout(t)
  }, [search])

  useEffect(() => {
    setTablePage(1)
  }, [filter, searchDebounced])

  const filtered = useMemo(() => {
    const q = searchDebounced.trim().toLowerCase()
    return list.filter((i) => {
      if (filter.status && i.status !== filter.status) return false
      if (!q) return true
      const hay = [
        i.indicadoNome,
        i.indicadoWhatsapp,
        i.indicador.nome,
        i.indicador.roveId,
        i.indicador.whatsapp,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [list, filter, searchDebounced])

  const totalTablePages = Math.max(1, Math.ceil(filtered.length / ROWS_PER_PAGE))
  const tablePageClamped = Math.min(tablePage, totalTablePages)
  const pagedIndicacoes = filtered.slice((tablePageClamped - 1) * ROWS_PER_PAGE, tablePageClamped * ROWS_PER_PAGE)

  const stats = {
    total: filtered.length,
    pendentes: filtered.filter((i) => i.status === 'pendente').length,
    confirmadas: filtered.filter((i) => i.status === 'confirmada').length,
  }

  async function save() {
    const nome = (form.indicadoNome ?? '').trim()
    const whatsapp = (form.indicadoWhatsapp ?? '').trim()
    const isEdit = !!form.id
    const whatsappPreenchido = nationalDigitsFromWhatsapp(whatsapp).length > 0
    if (!isEdit && !form.indicadorRoveId) {
      showWarning('Selecione o cliente que indicou.')
      return
    }
    if (!nome) {
      showWarning('Nome do indicado é obrigatório.')
      return
    }
    if (whatsappPreenchido && !isWhatsappValid(whatsapp)) {
      showWarning('WhatsApp inválido (+244, +351 ou +55 com número completo).')
      return
    }
    try {
      if (isEdit) {
        await api.patch(`/api/indicacoes/${form.id}`, {
          indicadoNome: nome,
          indicadoWhatsapp: whatsappPreenchido ? whatsapp : '',
          status: form.status || 'pendente',
        })
        showSuccess(`Indicação de «${nome}» actualizada.`)
      } else {
        await api.post('/api/indicacoes', {
          indicadorRoveId: form.indicadorRoveId,
          indicadoNome: nome,
          indicadoWhatsapp: whatsappPreenchido ? whatsapp : undefined,
        })
        showSuccess(`Indicação de «${nome}» registada.`)
      }
      setModal(null)
      setForm(emptyForm())
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao guardar')
    }
  }

  async function confirmarAprovar() {
    if (!indicacaoToConfirmar) return
    try {
      await api.patch(`/api/indicacoes/${indicacaoToConfirmar.id}`, { status: 'confirmada' })
      showSuccess(`Indicação de «${indicacaoToConfirmar.indicadoNome}» confirmada.`)
      setIndicacaoToConfirmar(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao confirmar indicação')
    }
  }

  async function confirmarReverter() {
    if (!indicacaoToReverter) return
    try {
      await api.patch(`/api/indicacoes/${indicacaoToReverter.id}`, { status: 'pendente' })
      showSuccess(`Indicação de «${indicacaoToReverter.indicadoNome}» reposta como pendente.`)
      setIndicacaoToReverter(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao reverter indicação')
    }
  }

  async function confirmarExcluir() {
    if (!indicacaoToDelete) return
    try {
      await api.delete(`/api/indicacoes/${indicacaoToDelete.id}`)
      showSuccess(`Indicação de «${indicacaoToDelete.indicadoNome}» eliminada.`)
      setIndicacaoToDelete(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao excluir')
    }
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
      {/* Header com título, descrição, estatísticas e botão */}
      <div className="flex flex-col gap-4">
        <PluralPageHeader
          kicker="crescimento"
          title="Indicações"
          description="Gestão de indicações de clientes. Acompanhe quem indicou, quem foi indicado e o estado."
          actions={
            <button
              type="button"
              onClick={() => {
                setForm(emptyForm())
                setModal('new')
              }}
              className="btn-primary w-full !py-2.5 !px-5 sm:w-auto"
            >
              <Plus className="mr-2 h-4 w-4" />
              Nova indicação
            </button>
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          <PluralStat value={stats.total}>total</PluralStat>
          <PluralStat value={stats.pendentes} strong>
            pendentes
          </PluralStat>
          <PluralStat value={stats.confirmadas}>confirmadas</PluralStat>
        </div>
      </div>

      {/* Barra de filtros */}
      <div className="plural-filter-bar">
        <div className="plural-filter-field">
          <RoveSelect
            compact
            value={filter.status}
            onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value }))}
            placeholder="Todos os estados"
            title="Filtrar por estado"
          >
            <option value="">Todos os estados</option>
            <option value="pendente">Pendentes</option>
            <option value="confirmada">Confirmadas</option>
          </RoveSelect>
        </div>
        <div className="plural-filter-search">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
          <input
            type="text"
            placeholder="Indicado, indicador, WhatsApp, ID ROVE..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="plural-input plural-input-sm pl-10"
          />
        </div>
        <button
          type="button"
          onClick={() => load()}
          className="plural-icon-btn"
          title="Atualizar lista"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {/* Tabela */}
      <PluralTableShell>
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3 text-gray-400">
            <div className="animate-spin rounded-full h-10 w-10 border-2 border-accent-500 border-t-transparent" />
            <span className="text-sm">A carregar indicações...</span>
          </div>
        ) : (
          <>
            <table className="plural-table plural-table--cards-md plural-table--dense">
              <thead>
                <tr>
                  <th className="px-4 py-3.5 font-medium w-12 text-center">Nº</th>
                  <th className="px-4 py-3.5 font-medium">Indicado</th>
                  <th className="px-4 py-3.5 font-medium">WhatsApp indicado</th>
                  <th className="px-4 py-3.5 font-medium">Quem indicou</th>
                  <th className="px-4 py-3.5 font-medium">Data</th>
                  <th className="px-4 py-3.5 font-medium">Estado</th>
                  <th className="px-4 py-3.5 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-netflix-border/80 text-gray-200">
                {pagedIndicacoes.map((i, idx) => (
                  <tr key={i.id} className="hover:bg-netflix-hover/80 transition-colors">
                    <td className="plural-table-cell-num px-4 py-3 text-center text-gray-400 text-sm" data-label="Nº">{(tablePageClamped - 1) * ROWS_PER_PAGE + idx + 1}</td>
                    <td className="px-4 py-3" data-label="Indicado">
                      <span className="font-medium text-white">{i.indicadoNome}</span>
                    </td>
                    <td className="px-4 py-3" data-label="WhatsApp indicado">
                      <RoveWhatsappLink value={i.indicadoWhatsapp} />
                    </td>
                    <td className="px-4 py-3" data-label="Quem indicou">
                      <span className="text-gray-200 text-sm">{i.indicador.nome}</span>
                      <span className="text-accent-400 text-xs block">{i.indicador.roveId || 'Sem ID ROVE'}</span>
                      <RoveWhatsappLink value={i.indicador.whatsapp} compact hideWhenEmpty className="mt-0.5" />
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-400" data-label="Data">
                      {new Date(i.createdAt).toLocaleDateString('pt-BR')}
                    </td>
                    <td className="px-4 py-3" data-label="Estado">
                      <span
                        className={`plural-badge ${
                          i.status === 'confirmada'
                            ? 'bg-green-900/50 text-green-300'
                            : 'bg-amber-900/50 text-amber-300'
                        }`}
                      >
                        {i.status}
                      </span>
                    </td>
                    <td className="plural-table-cell-actions px-4 py-3" data-label="Ações">
                      <div className="plural-actions">
                        {i.status === 'pendente' && (
                          <button
                            type="button"
                            onClick={() => setIndicacaoToConfirmar(i)}
                            title="Confirmar indicação"
                            className="plural-action"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        )}
                        {i.status === 'confirmada' && (
                          <button
                            type="button"
                            onClick={() => setIndicacaoToReverter(i)}
                            title="Reverter para pendente"
                            className="plural-action"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setForm({
                              id: i.id,
                              indicadorRoveId: i.indicador.roveId ?? '',
                              indicadoNome: i.indicadoNome,
                              indicadoWhatsapp: i.indicadoWhatsapp
                                ? formatWhatsapp(i.indicadoWhatsapp)
                                : emptyWhatsapp(),
                              status: i.status,
                            })
                            setModal('edit')
                          }}
                          title="Editar"
                          className="plural-action"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setIndicacaoToDelete(i)}
                          title="Excluir"
                          className="plural-action plural-action-danger"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          <TablePagination totalItems={filtered.length} currentPage={tablePageClamped} onPageChange={setTablePage} />
          </>
        )}
        {!loading && filtered.length === 0 && (
          <div className="p-12 text-center text-gray-400 flex flex-col items-center gap-2">
            <Gift className="w-10 h-10 text-gray-500" />
            Nenhuma indicação encontrada.
          </div>
        )}
      </PluralTableShell>

      {indicacaoToConfirmar && (
        <PluralConfirmModal
          onClose={() => setIndicacaoToConfirmar(null)}
          onConfirm={confirmarAprovar}
          icon={Check}
          title="Confirmar indicação"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja confirmar a indicação de{' '}
              <span className="font-medium text-white">{indicacaoToConfirmar.indicadoNome}</span>?
            </>
          }
          detail={
            <>
              Indicado por {indicacaoToConfirmar.indicador.nome}
              {indicacaoToConfirmar.indicador.roveId ? ` · ${indicacaoToConfirmar.indicador.roveId}` : ''}. O estado
              passará a confirmada.
            </>
          }
          confirmLabel="Confirmar"
        />
      )}

      {indicacaoToReverter && (
        <PluralConfirmModal
          onClose={() => setIndicacaoToReverter(null)}
          onConfirm={confirmarReverter}
          icon={RotateCcw}
          title="Reverter para pendente"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja reverter a indicação de{' '}
              <span className="font-medium text-white">{indicacaoToReverter.indicadoNome}</span> para pendente?
            </>
          }
          detail="O estado passará de confirmada para pendente. O contador de indicações do cliente indicador será atualizado."
          confirmLabel="Reverter"
        />
      )}

      {indicacaoToDelete && (
        <PluralConfirmModal
          onClose={() => setIndicacaoToDelete(null)}
          onConfirm={confirmarExcluir}
          icon={Trash2}
          tone="danger"
          title="Excluir indicação"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja excluir a indicação de{' '}
              <span className="font-medium text-white">{indicacaoToDelete.indicadoNome}</span>?
            </>
          }
          detail="O contador de indicações do cliente que indicou será atualizado."
          confirmLabel="Excluir"
        />
      )}

      {/* Modal nova / editar indicação */}
      {modal && (
        <RoveModalOverlay>
          <div className="plural-modal-panel">
            <div className="border-b border-netflix-border/80 shrink-0 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold text-white">
                    {modal === 'edit' ? 'Editar indicação' : 'Nova indicação'}
                  </h3>
                  <p className="text-sm text-gray-500 mt-1">
                    {modal === 'edit'
                      ? 'Altere os dados do indicado ou o estado.'
                      : 'Registe um novo cliente indicado.'}
                  </p>
                  <div className="h-0.5 w-10 bg-accent-500 rounded-full mt-2" />
                </div>
                {modal === 'edit' && (
                  <div className="w-32 shrink-0 sm:w-36">
                    <RoveFormLabel required>Estado</RoveFormLabel>
                    <RoveSelect
                      required
                      value={form.status || 'pendente'}
                      onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                    >
                      <option value="pendente">Pendente</option>
                      <option value="confirmada">Confirmada</option>
                    </RoveSelect>
                  </div>
                )}
              </div>
            </div>

            <div className="plural-modal-body space-y-3">
              <p className="text-sm text-gray-500 pb-0.5">
                Campos com <span className="text-accent-500">*</span> são obrigatórios.
              </p>

              <div className="border-t border-netflix-border/60 pt-3">
                <p className="text-sm font-medium uppercase tracking-wide text-gray-500 mb-2.5">
                  Quem indicou
                </p>
                {modal === 'edit' ? (
                  <div>
                    <RoveFormLabel>Cliente (ID ROVE)</RoveFormLabel>
                    <div className={ROVE_FORM_LOCKED_SM}>
                      <span className="min-w-0 truncate font-medium">
                        {clients.find((c) => c.roveId === form.indicadorRoveId)?.nome ?? '—'}
                        {form.indicadorRoveId ? (
                          <span className="text-accent-400"> · {form.indicadorRoveId}</span>
                        ) : null}
                      </span>
                      <RoveLockedBadge label="Fixo" />
                    </div>
                  </div>
                ) : (
                  <div>
                    <RoveFormLabel required>Cliente (ID ROVE)</RoveFormLabel>
                    <RoveSelect
                      required
                      value={form.indicadorRoveId}
                      onChange={(e) => setForm((f) => ({ ...f, indicadorRoveId: e.target.value }))}
                    >
                      <option value="">Selecione o cliente pelo ID ROVE</option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.roveId ?? ''} disabled={!c.roveId}>
                          {c.roveId ? `${c.roveId} - ${c.nome}` : `${c.nome} (sem ID ROVE)`}
                        </option>
                      ))}
                    </RoveSelect>
                  </div>
                )}
              </div>

              <div className="border-t border-netflix-border/60 pt-3">
                <p className="text-sm font-medium uppercase tracking-wide text-gray-500 mb-2.5">
                  Dados do indicado
                </p>
                <div className="space-y-3">
                  <div>
                    <RoveFormLabel required>Nome</RoveFormLabel>
                    <input
                      type="text"
                      required
                      value={form.indicadoNome}
                      onChange={(e) => setForm((f) => ({ ...f, indicadoNome: e.target.value }))}
                      className={ROVE_FORM_INPUT_SM}
                      placeholder="Nome da pessoa indicada"
                    />
                  </div>
                  <div>
                    <RoveFormLabel>WhatsApp</RoveFormLabel>
                    <WhatsappAoInput
                      value={form.indicadoWhatsapp}
                      onChange={(indicadoWhatsapp) => setForm((f) => ({ ...f, indicadoWhatsapp }))}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex gap-2 p-4 pt-2 border-t border-netflix-border/80 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setModal(null)
                  setForm(emptyForm())
                }}
                className="btn-ghost !py-1.5 !px-3 !text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={save}
                className="btn-primary flex-1 !py-1.5 !px-3 !text-xs"
              >
                Guardar
              </button>
            </div>
          </div>
        </RoveModalOverlay>
      )}
    </motion.div>
  )
}
