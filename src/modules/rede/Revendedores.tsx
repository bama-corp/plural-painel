import { useEffect, useMemo, useState } from 'react'
import { RoveModalOverlay } from '../../components/RoveModalOverlay'
import { motion } from 'framer-motion'
import { Plus, Edit2, Trash2, Store, AlertTriangle, CheckCircle, Search, RefreshCw } from 'lucide-react'
import { RoveSelect } from '../../components/RoveSelect'
import { WhatsappAoInput } from '../../components/WhatsappAoInput'
import { RoveWhatsappLink } from '../../components/RoveWhatsappLink'
import { ROVE_FORM_INPUT_SM, RoveFormLabel } from '../../components/roveFormUi'
import { emptyWhatsapp, formatWhatsapp, isWhatsappValid } from '../../utils/whatsapp'
import { api } from '../../api/client'
import { useAlert } from '../../contexts/AlertContext'
import { TablePagination, ROWS_PER_PAGE } from '../../components/TablePagination'
import { PluralTableShell } from '../../components/PluralTableShell'
import { PluralPageHeader } from '../../components/PluralPageHeader'
import { PluralConfirmModal } from '../../components/PluralConfirmModal'
import { PluralStat } from '../../components/PluralStat'

interface Servidor {
  id: number
  nome: string
  tipo?: string
  status?: string
}

interface Revendedor {
  id: number
  nome: string
  contacto: string
  servidorId: number | null
  servidor: Servidor | null
  observacoes: string | null
  status: string
  totalClientes: number
  totalClientesVinculados?: number
}

export default function Revendedores() {
  const { showError, showWarning, showSuccess } = useAlert()
  const [list, setList] = useState<Revendedor[]>([])
  const [servidores, setServidores] = useState<Servidor[]>([])
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState<'new' | 'edit' | null>(null)
  const [revendedorSuspender, setRevendedorSuspender] = useState<Revendedor | null>(null)
  const [revendedorAtivar, setRevendedorAtivar] = useState<Revendedor | null>(null)
  const [revendedorToDelete, setRevendedorToDelete] = useState<Revendedor | null>(null)
  const [form, setForm] = useState<Partial<Revendedor>>({
    nome: '',
    contacto: emptyWhatsapp(),
    servidorId: null,
    observacoes: '',
  })
  const [tablePage, setTablePage] = useState(1)
  const [filter, setFilter] = useState({ status: '', servidorId: '' })
  const [search, setSearch] = useState('')
  const [searchDebounced, setSearchDebounced] = useState('')
  const servidoresPrincipais = servidores.filter((s) => (s.tipo || 'principal') === 'principal')
  const servidoresPrincipaisForm = servidoresPrincipais.filter(
    (s) => s.status === 'online' || s.status == null || s.id === form.servidorId
  )

  const filteredList = useMemo(() => {
    const q = searchDebounced.trim().toLowerCase()
    return list.filter((r) => {
      if (filter.status && (r.status || 'ativo') !== filter.status) return false
      if (filter.servidorId && String(r.servidorId ?? '') !== filter.servidorId) return false
      if (!q) return true
      const hay = [r.nome, r.contacto, r.servidor?.nome, r.observacoes].filter(Boolean).join(' ').toLowerCase()
      return hay.includes(q)
    })
  }, [list, filter, searchDebounced])

  const totalTablePages = Math.max(1, Math.ceil(filteredList.length / ROWS_PER_PAGE))
  const tablePageClamped = Math.min(tablePage, totalTablePages)
  const pagedList = filteredList.slice((tablePageClamped - 1) * ROWS_PER_PAGE, tablePageClamped * ROWS_PER_PAGE)

  function load() {
    setLoading(true)
    Promise.all([
      api.get<Revendedor[]>('/api/revendedores'),
      api.get<Servidor[]>('/api/servidores'),
    ])
      .then(([rev, serv]) => {
        setList(Array.isArray(rev) ? rev : [])
        setServidores(Array.isArray(serv) ? serv : [])
      })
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
    const nome = (form.nome ?? '').trim()
    if (!nome) {
      showWarning('Nome é obrigatório.')
      return
    }
    if (!isWhatsappValid(form.contacto || '')) {
      showWarning('Contacto inválido (+244, +351 ou +55 com número completo).')
      return
    }
    if (!form.servidorId) {
      showWarning('Servidor principal é obrigatório.')
      return
    }
    try {
      if (modal === 'new') {
        await api.post('/api/revendedores', {
          nome,
          contacto: form.contacto,
          servidorId: form.servidorId || null,
          observacoes: form.observacoes || null,
        })
        showSuccess(`Revendedor «${nome}» criado com sucesso.`)
      } else if (form.id) {
        await api.patch(`/api/revendedores/${form.id}`, {
          nome,
          contacto: form.contacto,
          servidorId: form.servidorId ?? null,
          observacoes: form.observacoes ?? null,
          status: form.status ?? 'ativo',
        })
        showSuccess(`Revendedor «${nome}» actualizado.`)
      }
      setModal(null)
      setForm({ nome: '', contacto: emptyWhatsapp(), servidorId: null, observacoes: '' })
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao guardar')
    }
  }

  async function confirmarSuspender() {
    if (!revendedorSuspender) return
    try {
      await api.post(`/api/revendedores/${revendedorSuspender.id}/suspender`, {})
      showSuccess(`Revendedor «${revendedorSuspender.nome}» suspenso.`)
      setRevendedorSuspender(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro')
    }
  }

  async function confirmarAtivar() {
    if (!revendedorAtivar) return
    try {
      await api.post(`/api/revendedores/${revendedorAtivar.id}/ativar`, {})
      showSuccess(`Revendedor «${revendedorAtivar.nome}» activado.`)
      setRevendedorAtivar(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro')
    }
  }

  async function confirmarExcluir() {
    if (!revendedorToDelete) return
    try {
      await api.delete(`/api/revendedores/${revendedorToDelete.id}`)
      showSuccess(`Revendedor «${revendedorToDelete.nome}» eliminado.`)
      setRevendedorToDelete(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro')
    }
  }

  const stats = {
    total: filteredList.length,
    ativos: filteredList.filter((r) => (r.status || 'ativo') === 'ativo').length,
    suspensos: filteredList.filter((r) => r.status === 'suspenso').length,
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
      <div className="flex flex-col gap-4">
        <PluralPageHeader
          kicker="iptv"
          title="Revendedores"
          description="Gestão de revendedores do serviço de IPTV."
          actions={
            <button
              type="button"
              onClick={() => {
                setForm({ nome: '', contacto: emptyWhatsapp(), servidorId: null, observacoes: '' })
                setModal('new')
              }}
              className="btn-primary w-full !py-2.5 !px-5 sm:w-auto"
            >
              <Plus className="mr-2 h-4 w-4" />
              Novo revendedor
            </button>
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          <PluralStat value={stats.total}>total</PluralStat>
          <PluralStat value={stats.ativos}>ativos</PluralStat>
          <PluralStat value={stats.suspensos} strong>
            suspensos
          </PluralStat>
        </div>
      </div>

      <div className="plural-filter-bar">
        <div className="plural-filter-field sm:w-48">
          <RoveSelect
            compact
            value={filter.servidorId}
            onChange={(e) => setFilter((f) => ({ ...f, servidorId: e.target.value }))}
            placeholder="Todos os servidores"
            title="Filtrar por servidor"
          >
            <option value="">Todos os servidores</option>
            {servidoresPrincipais.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nome}
              </option>
            ))}
          </RoveSelect>
        </div>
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
          </RoveSelect>
        </div>
        <div className="plural-filter-search">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
          <input
            type="text"
            placeholder="Nome, contacto, servidor..."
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
                  <th className="px-4 py-3 font-medium">Revendedor</th>
                  <th className="px-4 py-3 font-medium">Contacto</th>
                  <th className="px-4 py-3 font-medium">Servidor</th>
                  <th className="px-4 py-3 font-medium text-center">Ativos</th>
                  <th className="px-4 py-3 font-medium">Estado</th>
                  <th className="px-4 py-3 font-medium">Observações</th>
                  <th className="px-4 py-3 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-netflix-border/80 text-gray-200">
                {pagedList.map((r, idx) => (
                  <tr key={r.id} className="hover:bg-netflix-hover/80 transition-colors">
                    <td className="plural-table-cell-num px-4 py-3 text-center text-gray-400 text-sm" data-label="Nº">{(tablePageClamped - 1) * ROWS_PER_PAGE + idx + 1}</td>
                    <td className="px-4 py-3" data-label="Revendedor">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded-md bg-primary-600/20 text-primary-400">
                          <Store className="w-4 h-4" />
                        </div>
                        <span className="font-medium text-white">{r.nome}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3" data-label="Contacto">
                      <RoveWhatsappLink value={r.contacto} />
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-400" data-label="Servidor">
                      {r.servidor ? r.servidor.nome : '—'}
                    </td>
                    <td className="px-4 py-3 text-center" data-label="Ativos">
                      <span className="font-medium text-white">{r.totalClientes}</span>
                    </td>
                    <td className="px-4 py-3" data-label="Estado">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${
                          (r.status || 'ativo') === 'ativo' ? 'bg-green-900/50 text-green-300' : 'bg-amber-900/50 text-amber-300'
                        }`}
                      >
                        {(r.status || 'ativo') === 'ativo' ? 'Ativo' : 'Suspenso'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-400 max-w-[12rem] truncate" title={r.observacoes || undefined} data-label="Observações">
                      {r.observacoes || '—'}
                    </td>
                    <td className="plural-table-cell-actions px-4 py-3" data-label="Ações">
                      <div className="plural-actions">
                        {(r.status || 'ativo') === 'ativo' ? (
                          <button
                            type="button"
                            onClick={() => setRevendedorSuspender(r)}
                            title="Suspender"
                            className="plural-action"
                          >
                            <AlertTriangle className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setRevendedorAtivar(r)}
                            title="Ativar"
                            className="plural-action"
                          >
                            <CheckCircle className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setForm({
                              id: r.id,
                              nome: r.nome,
                              contacto: formatWhatsapp(r.contacto),
                              servidorId: r.servidorId,
                              observacoes: r.observacoes ?? '',
                              status: r.status,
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
                          onClick={() => setRevendedorToDelete(r)}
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
          <TablePagination totalItems={filteredList.length} currentPage={tablePageClamped} onPageChange={setTablePage} />
          </>
        )}
        {!loading && filteredList.length === 0 && (
          <div className="p-8 text-center text-gray-400">
            {list.length === 0 ? 'Nenhum revendedor. Adicione o primeiro.' : 'Nenhum revendedor corresponde aos filtros.'}
          </div>
        )}
      </PluralTableShell>

      {revendedorSuspender && (
        <PluralConfirmModal
          onClose={() => setRevendedorSuspender(null)}
          onConfirm={confirmarSuspender}
          icon={AlertTriangle}
          title="Suspender revendedor"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja suspender{' '}
              <span className="font-medium text-white">{revendedorSuspender.nome}</span>?
            </>
          }
          detail='O revendedor ficará com estado "Suspenso" e pode ser ativado novamente a qualquer momento.'
          confirmLabel="Suspender"
        />
      )}

      {revendedorToDelete && (
        <PluralConfirmModal
          onClose={() => setRevendedorToDelete(null)}
          onConfirm={confirmarExcluir}
          icon={Trash2}
          tone="danger"
          title="Excluir revendedor"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja excluir{' '}
              <span className="font-medium text-white">{revendedorToDelete.nome}</span>?
            </>
          }
          detail={
            <>
              Os clientes vinculados ficarão sem revendedor. Esta ação não pode ser desfeita.
              {(revendedorToDelete.totalClientesVinculados ?? revendedorToDelete.totalClientes) > 0 ? (
                <span className="mt-2 block text-accent-400">
                  Atenção: {revendedorToDelete.totalClientesVinculados ?? revendedorToDelete.totalClientes}{' '}
                  {(revendedorToDelete.totalClientesVinculados ?? revendedorToDelete.totalClientes) === 1
                    ? 'cliente está'
                    : 'clientes estão'}{' '}
                  associados a este revendedor.
                </span>
              ) : null}
            </>
          }
          confirmLabel="Excluir"
        />
      )}

      {revendedorAtivar && (
        <PluralConfirmModal
          onClose={() => setRevendedorAtivar(null)}
          onConfirm={confirmarAtivar}
          icon={CheckCircle}
          title="Ativar revendedor"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja ativar <span className="font-medium text-white">{revendedorAtivar.nome}</span>?
            </>
          }
          detail='O revendedor ficará com estado "Ativo" e poderá ser atribuído a novos clientes.'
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
                    {modal === 'new' ? 'Novo revendedor' : 'Editar revendedor'}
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
                  placeholder="Nome do revendedor"
                  className={ROVE_FORM_INPUT_SM}
                />
              </div>

              <div>
                <RoveFormLabel required>Contacto (WhatsApp)</RoveFormLabel>
                <WhatsappAoInput
                  value={form.contacto || ''}
                  onChange={(contacto) => setForm((f) => ({ ...f, contacto }))}
                  required
                  aria-required="true"
                />
              </div>

              <div className="border-t border-netflix-border/60 pt-3">
                <p className="text-sm font-medium uppercase tracking-wide text-gray-500 mb-2.5">
                  Servidor & notas
                </p>
                <div className="space-y-3">
                  <div>
                    <RoveFormLabel required>Servidor principal</RoveFormLabel>
                    <RoveSelect
                      required
                      value={form.servidorId ?? ''}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, servidorId: e.target.value ? Number(e.target.value) : null }))
                      }
                    >
                      <option value="">Selecione o servidor principal</option>
                      {servidoresPrincipaisForm.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.nome}
                          {s.status && s.status !== 'online' ? ` (${s.status})` : ''}
                        </option>
                      ))}
                    </RoveSelect>
                  </div>
                  <div>
                    <RoveFormLabel>Observações</RoveFormLabel>
                    <textarea
                      value={form.observacoes || ''}
                      onChange={(e) => setForm((f) => ({ ...f, observacoes: e.target.value }))}
                      className={`${ROVE_FORM_INPUT_SM} min-h-[4.5rem] resize-none`}
                      rows={2}
                      placeholder="Notas opcionais"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex gap-2 p-4 pt-2 border-t border-netflix-border/80 shrink-0">
              <button
                type="button"
                onClick={() => setModal(null)}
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
