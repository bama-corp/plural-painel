import { useEffect, useMemo, useState } from 'react'
import { RoveModalOverlay } from '../../components/RoveModalOverlay'
import { motion } from 'framer-motion'
import { Plus, Edit2, Trash2, LayoutGrid, AlertTriangle, CheckCircle, Eye, EyeOff, RefreshCw, Search, PowerOff } from 'lucide-react'
import { RoveDatePicker } from '../../components/RoveDatePicker'
import { RoveSelect } from '../../components/RoveSelect'
import { ROVE_FORM_INPUT_SM, RoveFormLabel } from '../../components/roveFormUi'
import { api } from '../../api/client'
import { useAlert } from '../../contexts/AlertContext'
import { TablePagination, ROWS_PER_PAGE } from '../../components/TablePagination'
import { PluralTableShell } from '../../components/PluralTableShell'
import { PluralPageHeader } from '../../components/PluralPageHeader'
import { PluralConfirmModal } from '../../components/PluralConfirmModal'

interface Sala {
  id: number
  nome: string
  email: string | null
  senha: string | null
  observacoes: string | null
  dataFim: string | null
  status: string
  totalClientes: number
  totalClientesVinculados?: number
}

export default function Salas() {
  const { showError, showWarning, showSuccess } = useAlert()
  const [list, setList] = useState<Sala[]>([])
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState<'new' | 'edit' | null>(null)
  const [salaSuspender, setSalaSuspender] = useState<Sala | null>(null)
  const [salaDesativar, setSalaDesativar] = useState<Sala | null>(null)
  const [salaAtivar, setSalaAtivar] = useState<Sala | null>(null)
  const [salaToRenovar, setSalaToRenovar] = useState<Sala | null>(null)
  const [salaToDelete, setSalaToDelete] = useState<Sala | null>(null)
  const [showSenha, setShowSenha] = useState(false)
  const [tablePage, setTablePage] = useState(1)
  const [filter, setFilter] = useState({ status: '', vencendo: '' })
  const [search, setSearch] = useState('')
  const [searchDebounced, setSearchDebounced] = useState('')
  const [form, setForm] = useState<Partial<Sala>>({ nome: '', email: '', senha: '', observacoes: '', dataFim: '' })

  function daysUntilSala(dateStr: string | null): number | null {
    if (!dateStr) return null
    const d = new Date(dateStr)
    d.setHours(0, 0, 0, 0)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return Math.ceil((d.getTime() - today.getTime()) / (24 * 60 * 60 * 1000))
  }

  const filteredList = useMemo(() => {
    const q = searchDebounced.trim().toLowerCase()
    return list.filter((s) => {
      const salaStatus = s.status || 'ativo'
      if (!filter.status && (salaStatus === 'desativado' || salaStatus === 'suspenso')) return false
      if (filter.status && salaStatus !== filter.status) return false
      const days = daysUntilSala(s.dataFim)
      if (filter.vencendo === 'hoje' && (days !== 0 || (s.status || 'ativo') !== 'ativo')) return false
      if (filter.vencendo === '3dias' && (days === null || days < 0 || days > 3 || (s.status || 'ativo') !== 'ativo')) return false
      if (filter.vencendo === '7dias' && (days === null || days < 0 || days > 7 || (s.status || 'ativo') !== 'ativo')) return false
      if (filter.vencendo === 'vencidas' && !(days !== null && days < 0 && (s.status || 'ativo') === 'ativo')) return false
      if (!q) return true
      const hay = [s.nome, s.email, s.observacoes].filter(Boolean).join(' ').toLowerCase()
      return hay.includes(q)
    })
  }, [list, filter, searchDebounced])

  const totalTablePages = Math.max(1, Math.ceil(filteredList.length / ROWS_PER_PAGE))
  const tablePageClamped = Math.min(tablePage, totalTablePages)
  const pagedList = filteredList.slice((tablePageClamped - 1) * ROWS_PER_PAGE, tablePageClamped * ROWS_PER_PAGE)

  function load() {
    setLoading(true)
    api
      .get<Sala[]>('/api/salas')
      .then((data) => setList(Array.isArray(data) ? data : []))
      .catch(() => setList([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  useEffect(() => {
    const t = window.setTimeout(() => setSearchDebounced(search), 300)
    return () => window.clearTimeout(t)
  }, [search])

  useEffect(() => {
    setTablePage(1)
  }, [filter, searchDebounced])

  async function save() {
    if (!form.nome || !form.nome.trim()) {
      showWarning('Nome da sala é obrigatório.')
      return
    }
    try {
      const nomeSala = form.nome.trim()
      if (modal === 'new') {
        await api.post('/api/salas', {
          nome: nomeSala,
          email: form.email?.trim() || null,
          senha: form.senha || null,
          observacoes: form.observacoes?.trim() || null,
          dataFim: form.dataFim || undefined,
        })
        showSuccess(`Sala «${nomeSala}» criada com sucesso.`)
      } else if (form.id) {
        await api.patch(`/api/salas/${form.id}`, {
          nome: nomeSala,
          email: form.email?.trim() || null,
          senha: form.senha || null,
          observacoes: form.observacoes?.trim() || null,
          dataFim: form.dataFim || null,
          status: form.status ?? 'ativo',
        })
        showSuccess(`Sala «${nomeSala}» actualizada.`)
      }
      setModal(null)
      setShowSenha(false)
      setForm({ nome: '', email: '', senha: '', observacoes: '', dataFim: '' })
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao guardar')
    }
  }

  async function confirmarSuspender() {
    if (!salaSuspender) return
    try {
      await api.post(`/api/salas/${salaSuspender.id}/suspender`, {})
      showSuccess(`Sala «${salaSuspender.nome}» suspensa.`)
      setSalaSuspender(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro')
    }
  }

  async function confirmarDesativar() {
    if (!salaDesativar) return
    try {
      await api.post(`/api/salas/${salaDesativar.id}/desativar`, {})
      showSuccess(`Sala «${salaDesativar.nome}» desativada. Saiu das estatísticas.`)
      setSalaDesativar(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao desativar sala')
    }
  }

  async function confirmarAtivar() {
    if (!salaAtivar) return
    try {
      await api.post(`/api/salas/${salaAtivar.id}/ativar`, {})
      showSuccess(`Sala «${salaAtivar.nome}» activada.`)
      setSalaAtivar(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro')
    }
  }

  async function confirmarExcluir() {
    if (!salaToDelete) return
    try {
      await api.delete(`/api/salas/${salaToDelete.id}`)
      showSuccess(`Sala «${salaToDelete.nome}» eliminada.`)
      setSalaToDelete(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro')
    }
  }

  async function confirmarRenovar() {
    if (!salaToRenovar) return
    try {
      await api.post(`/api/salas/${salaToRenovar.id}/pagar-mes`, {})
      setSalaToRenovar(null)
      showSuccess(`Sala «${salaToRenovar.nome}» renovada por mais 1 mês.`)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao renovar sala')
    }
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
      <PluralPageHeader
        kicker="netflix"
        title="Salas"
        description="Contas (salas) do Plano Room em que os clientes estão."
        actions={
          <button
            type="button"
            onClick={() => {
              setForm({ nome: '', email: '', senha: '', observacoes: '', dataFim: '' })
              setShowSenha(false)
              setModal('new')
            }}
            className="btn-primary w-full !py-2.5 !px-5 sm:w-auto"
          >
            <Plus className="mr-2 h-4 w-4" />
            Nova sala
          </button>
        }
      />

      <div className="plural-filter-bar">
        <div className="plural-filter-field-sm">
          <RoveSelect
            compact
            value={filter.status}
            onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value }))}
            placeholder="Todos os estados"
            title="Filtrar por estado"
          >
            <option value="">Todos os estados</option>
            <option value="ativo">Ativo</option>
            <option value="suspenso">Suspenso</option>
            <option value="desativado">Desativado</option>
          </RoveSelect>
        </div>
        <div className="plural-filter-field">
          <RoveSelect
            compact
            value={filter.vencendo}
            onChange={(e) => setFilter((f) => ({ ...f, vencendo: e.target.value }))}
            placeholder="Qualquer validade"
            title="Filtrar por validade"
          >
            <option value="">Qualquer validade</option>
            <option value="hoje">Vence hoje</option>
            <option value="3dias">Vence em 3 dias</option>
            <option value="7dias">Vence em 7 dias</option>
            <option value="vencidas">Vencidas</option>
          </RoveSelect>
        </div>
        <div className="plural-filter-search">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
          <input
            type="text"
            placeholder="Nome, email, observações..."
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

      <PluralTableShell>
        {loading ? (
          <div className="p-8 text-center text-gray-400">A carregar...</div>
        ) : (
          <>
            <table className="plural-table plural-table--cards-md plural-table--dense">
              <thead>
                <tr>
                  <th className="px-4 py-3 font-medium w-12 text-center">Nº</th>
                  <th className="px-4 py-3 font-medium">Sala</th>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Senha</th>
                  <th className="px-4 py-3 font-medium text-center">Ativos</th>
                  <th className="px-4 py-3 font-medium">Data fim</th>
                  <th className="px-4 py-3 font-medium">Estado</th>
                  <th className="px-4 py-3 font-medium">Observações</th>
                  <th className="px-4 py-3 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-netflix-border/80 text-gray-200">
                {pagedList.map((s, idx) => {
                  const days = daysUntilSala(s.dataFim)
                  const salaVencendo = days !== null && days >= 0 && days <= 7
                  const salaUrgente = days !== null && days >= 0 && days <= 3
                  const salaVencida = days !== null && days < 0 && (s.status || 'ativo') === 'ativo'
                  return (
                  <tr
                    key={s.id}
                    className={`hover:bg-netflix-hover/80 transition-colors ${
                      salaUrgente ? 'bg-amber-900/25' : salaVencendo ? 'bg-amber-900/15' : salaVencida ? 'bg-red-900/15' : ''
                    }`}
                  >
                    <td className="plural-table-cell-num px-4 py-3 text-center text-gray-400 text-sm" data-label="Nº">{(tablePageClamped - 1) * ROWS_PER_PAGE + idx + 1}</td>
                    <td className="px-4 py-3" data-label="Sala">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded-md bg-sky-600/20 text-sky-400">
                          <LayoutGrid className="w-4 h-4" />
                        </div>
                        <span className="font-medium text-white">{s.nome}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-400 max-w-[10rem] truncate" title={s.email || undefined} data-label="Email">
                      {s.email || '—'}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-400 font-mono" data-label="Senha">
                      {s.senha || (s as Sala & { senhaSet?: boolean }).senhaSet ? '••••••••' : '—'}
                    </td>
                    <td className="px-4 py-3 text-center" data-label="Ativos">
                      <span className="font-medium text-white">{s.totalClientes}</span>
                    </td>
                    <td className="px-4 py-3" data-label="Data fim">
                      <span className={`text-sm ${salaUrgente ? 'text-amber-300 font-semibold' : salaVencendo ? 'text-amber-400 font-medium' : salaVencida ? 'text-red-400 font-medium' : 'text-gray-400'}`}>
                        {s.dataFim ? new Date(s.dataFim).toLocaleDateString('pt-BR') : '—'}
                        {days !== null && (s.status || 'ativo') === 'ativo' && (
                          <span className="text-gray-500 text-xs ml-1">
                            ({days > 0 ? `vence em ${days}d` : days === 0 ? 'vence hoje' : 'vencido'})
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-3" data-label="Estado">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${
                          (s.status || 'ativo') === 'ativo' ? 'bg-green-900/50 text-green-300' : 'bg-amber-900/50 text-amber-300'
                        }`}
                      >
                        {(s.status || 'ativo') === 'ativo'
                          ? 'Ativo'
                          : (s.status || 'ativo') === 'desativado'
                            ? 'Desativado'
                            : 'Suspenso'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-400 max-w-[12rem] truncate" title={s.observacoes || undefined} data-label="Observações">
                      {s.observacoes || '—'}
                    </td>
                    <td className="plural-table-cell-actions px-4 py-3" data-label="Ações">
                      <div className="plural-actions">
                        {(s.status || 'ativo') === 'ativo' && (
                        <button
                          type="button"
                          onClick={() => setSalaToRenovar(s)}
                          title="Renovar (+1 mês)"
                          className="plural-action"
                        >
                          <RefreshCw className="w-4 h-4" />
                        </button>
                        )}
                        {(s.status || 'ativo') === 'ativo' ? (
                          <button
                            type="button"
                            onClick={() => setSalaSuspender(s)}
                            title="Suspender"
                            className="plural-action"
                          >
                            <AlertTriangle className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setSalaAtivar(s)}
                            title="Ativar"
                            className="plural-action"
                          >
                            <CheckCircle className="w-4 h-4" />
                          </button>
                        )}
                        {(s.status || 'ativo') !== 'desativado' && (
                          <button
                            type="button"
                            onClick={() => setSalaDesativar(s)}
                            title="Desativar (sai das estatísticas)"
                            className="plural-action"
                          >
                            <PowerOff className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const detail = await api.get<Sala & { senha?: string | null }>(
                                `/api/salas/${s.id}?includeSenha=1`
                              )
                              setForm({
                                id: detail.id,
                                nome: detail.nome,
                                email: detail.email ?? '',
                                senha: detail.senha ?? '',
                                observacoes: detail.observacoes ?? '',
                                dataFim: detail.dataFim ? String(detail.dataFim).slice(0, 10) : '',
                                status: detail.status ?? s.status,
                              })
                              setShowSenha(false)
                              setModal('edit')
                            } catch (e) {
                              showError(e instanceof Error ? e.message : 'Erro ao carregar sala')
                            }
                          }}
                          title="Editar"
                          className="plural-action"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSalaToDelete(s)}
                          title="Excluir"
                          className="plural-action plural-action-danger"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
          <TablePagination totalItems={filteredList.length} currentPage={tablePageClamped} onPageChange={setTablePage} />
          </>
        )}
        {!loading && filteredList.length === 0 && (
          <div className="p-8 text-center text-gray-400">
            {list.length === 0
              ? 'Nenhuma sala. Crie uma para atribuir a clientes do Plano Room.'
              : 'Nenhuma sala corresponde aos filtros.'}
          </div>
        )}
      </PluralTableShell>

      {salaToDelete && (
        <PluralConfirmModal
          onClose={() => setSalaToDelete(null)}
          onConfirm={confirmarExcluir}
          icon={Trash2}
          tone="danger"
          title="Excluir sala"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja excluir a sala{' '}
              <span className="font-medium text-white">{salaToDelete.nome}</span>?
            </>
          }
          detail={
            <>
              Os clientes vinculados ficarão sem sala atribuída. Esta ação não pode ser desfeita.
              {(salaToDelete.totalClientesVinculados ?? salaToDelete.totalClientes) > 0 ? (
                <span className="mt-2 block text-accent-400">
                  Atenção: {salaToDelete.totalClientesVinculados ?? salaToDelete.totalClientes}{' '}
                  {(salaToDelete.totalClientesVinculados ?? salaToDelete.totalClientes) === 1
                    ? 'cliente está'
                    : 'clientes estão'}{' '}
                  associados a esta sala.
                </span>
              ) : null}
            </>
          }
          confirmLabel="Excluir"
        />
      )}

      {salaToRenovar && (
        <PluralConfirmModal
          onClose={() => setSalaToRenovar(null)}
          onConfirm={confirmarRenovar}
          icon={RefreshCw}
          title="Renovar sala"
          subtitle={<span className="font-medium text-white">{salaToRenovar.nome}</span>}
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja renovar esta sala por mais{' '}
              <span className="font-medium text-white">1 mês</span>?
            </>
          }
          detail={
            <>
              A data de renovação da conta Netflix será prolongada
              {salaToRenovar.dataFim
                ? ` (atual: ${new Date(salaToRenovar.dataFim).toLocaleDateString('pt-PT')})`
                : ''}
              . As datas de renovação individuais dos clientes não são alteradas.
              {(salaToRenovar.totalClientesVinculados ?? salaToRenovar.totalClientes) > 0
                ? ` Clientes na sala: ${salaToRenovar.totalClientesVinculados ?? salaToRenovar.totalClientes}.`
                : ''}
            </>
          }
          confirmLabel="Renovar"
        />
      )}

      {salaSuspender && (
        <PluralConfirmModal
          onClose={() => setSalaSuspender(null)}
          onConfirm={confirmarSuspender}
          icon={AlertTriangle}
          title="Suspender sala"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja suspender <span className="font-medium text-white">{salaSuspender.nome}</span>?
            </>
          }
          detail='A sala ficará com estado "Suspenso" e pode ser ativada novamente a qualquer momento.'
          confirmLabel="Suspender"
        />
      )}

      {salaDesativar && (
        <PluralConfirmModal
          onClose={() => setSalaDesativar(null)}
          onConfirm={confirmarDesativar}
          icon={PowerOff}
          title="Desativar sala"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja desativar <span className="font-medium text-white">{salaDesativar.nome}</span>?
            </>
          }
          detail="A sala sai das estatísticas, custos e alertas. Pode ativá-la novamente a qualquer momento."
          confirmLabel="Desativar"
        />
      )}

      {salaAtivar && (
        <PluralConfirmModal
          onClose={() => setSalaAtivar(null)}
          onConfirm={confirmarAtivar}
          icon={CheckCircle}
          title="Ativar sala"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja ativar <span className="font-medium text-white">{salaAtivar.nome}</span>?
            </>
          }
          detail='A sala ficará com estado "Ativo" e poderá ser atribuída a clientes.'
          confirmLabel="Ativar"
        />
      )}

      {modal && (
        <RoveModalOverlay>
          <div className="plural-modal-panel">
            <div className="border-b border-netflix-border/80 shrink-0 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold text-white">
                    {modal === 'new' ? 'Nova sala' : 'Editar sala'}
                  </h3>
                  <div className="h-0.5 w-10 bg-accent-500 rounded-full mt-2" />
                </div>
                {modal === 'edit' && (
                  <div className="w-32 shrink-0 sm:w-36">
                    <RoveFormLabel required>Estado</RoveFormLabel>
                    <RoveSelect
                      required
                      value={form.status || 'ativo'}
                      onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                    >
                      <option value="ativo">Ativo</option>
                      <option value="suspenso">Suspenso</option>
                      <option value="desativado">Desativado</option>
                    </RoveSelect>
                  </div>
                )}
              </div>
            </div>

            <div className="plural-modal-body space-y-3">
              <p className="text-sm text-gray-500 pb-0.5">
                Campos com <span className="text-accent-500">*</span> são obrigatórios.
              </p>

              <div>
                <RoveFormLabel required>Nome</RoveFormLabel>
                <input
                  type="text"
                  required
                  value={form.nome || ''}
                  onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
                  placeholder="Ex: Sala 1, Conta A"
                  className={ROVE_FORM_INPUT_SM}
                />
              </div>

              <div className="border-t border-netflix-border/60 pt-3">
                <p className="text-sm font-medium uppercase tracking-wide text-gray-500 mb-2.5">
                  Conta & acesso
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <RoveFormLabel>Email</RoveFormLabel>
                    <input
                      type="email"
                      value={form.email || ''}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="email@exemplo.com"
                      className={ROVE_FORM_INPUT_SM}
                    />
                  </div>
                  <div>
                    <RoveFormLabel>Senha</RoveFormLabel>
                    <div className="relative">
                      <input
                        type={showSenha ? 'text' : 'password'}
                        value={form.senha || ''}
                        onChange={(e) => setForm((f) => ({ ...f, senha: e.target.value }))}
                        placeholder="••••••••"
                        autoComplete={modal === 'new' ? 'new-password' : 'current-password'}
                        className={`${ROVE_FORM_INPUT_SM} pr-9`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowSenha((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-gray-400 transition-colors hover:bg-white/10 hover:text-white"
                        title={showSenha ? 'Ocultar senha' : 'Ver senha'}
                      >
                        {showSenha ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-t border-netflix-border/60 pt-3">
                <p className="text-sm font-medium uppercase tracking-wide text-gray-500 mb-2.5">
                  Validade & notas
                </p>
                <div className="space-y-3">
                  <div>
                    <RoveFormLabel>Data fim (partilhada pelos 4 utilizadores)</RoveFormLabel>
                    <RoveDatePicker
                      allowPastDates={modal === 'edit'}
                      value={form.dataFim ? String(form.dataFim).slice(0, 10) : ''}
                      onChange={(dataFim) => setForm((f) => ({ ...f, dataFim }))}
                      placeholder="Selecionar data"
                      title="Data de validade da sala"
                    />
                  </div>
                  <div>
                    <RoveFormLabel>Observações</RoveFormLabel>
                    <textarea
                      value={form.observacoes || ''}
                      onChange={(e) => setForm((f) => ({ ...f, observacoes: e.target.value }))}
                      placeholder="Opcional"
                      rows={2}
                      className={`${ROVE_FORM_INPUT_SM} min-h-[4.5rem] resize-none`}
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
                  setShowSenha(false)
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
