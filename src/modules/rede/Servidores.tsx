import { useEffect, useMemo, useState } from 'react'
import { RoveModalOverlay } from '../../components/RoveModalOverlay'
import { motion } from 'framer-motion'
import { Plus, Edit2, Trash2, Server, AlertTriangle, RefreshCw, Search, Coins, PowerOff, CheckCircle } from 'lucide-react'
import { RoveDatePicker } from '../../components/RoveDatePicker'
import { RoveMensalidadeInput } from '../../components/RoveMensalidadeInput'
import { RoveSelect } from '../../components/RoveSelect'
import {
  ROVE_FORM_INPUT_SM,
  ROVE_FORM_LOCKED_SM,
  RoveFormLabel,
  RoveLockedBadge,
  mesesPagamentoLabel,
} from '../../components/roveFormUi'
import { api } from '../../api/client'
import { useAlert } from '../../contexts/AlertContext'
import { PluralPageHeader } from '../../components/PluralPageHeader'
import { PluralConfirmModal } from '../../components/PluralConfirmModal'

interface Servidor {
  id: number
  nome: string
  tipo: string
  status: string
  totalClientes: number
  mensalidade?: number | null
  dataPagamento?: string | null
  servidorId?: number | null
  servidor?: { id: number; nome: string } | null
  /** true = créditos não terminam; false = saldo limitado */
  creditosInfinitos?: boolean
  creditos?: number
  valorCredito?: number | null
}

const EMPTY_SERVIDOR_FORM: Partial<Servidor> = {
  nome: '',
  tipo: 'principal',
  status: 'online',
  servidorId: null,
  mensalidade: null,
  dataPagamento: null,
  creditosInfinitos: true,
  creditos: 0,
  valorCredito: null,
}

const VALOR_CREDITO_PRESETS = [500, 1000, 1500, 2000, 2500, 3000, 5000, 7500]

function isLimitado(s: { creditosInfinitos?: boolean }): boolean {
  return s.creditosInfinitos === false
}

export default function Servidores() {
  const { showError, showWarning, showSuccess } = useAlert()
  const [list, setList] = useState<Servidor[]>([])
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState<'new' | 'edit' | null>(null)
  const [servidorToRenovar, setServidorToRenovar] = useState<Servidor | null>(null)
  const [renovarMeses, setRenovarMeses] = useState<number | ''>('')
  const [servidorToCreditos, setServidorToCreditos] = useState<Servidor | null>(null)
  const [creditosAdd, setCreditosAdd] = useState<number | ''>('')
  const [servidorToSuspender, setServidorToSuspender] = useState<Servidor | null>(null)
  const [servidorToDesativar, setServidorToDesativar] = useState<Servidor | null>(null)
  const [servidorToReativar, setServidorToReativar] = useState<Servidor | null>(null)
  const [servidorToDelete, setServidorToDelete] = useState<Servidor | null>(null)
  const [form, setForm] = useState<Partial<Servidor>>({ ...EMPTY_SERVIDOR_FORM })
  const [filter, setFilter] = useState({ tipo: '', status: '' })
  const [search, setSearch] = useState('')
  const [searchDebounced, setSearchDebounced] = useState('')

  function load() {
    setLoading(true)
    api
      .get<Servidor[]>('/api/servidores')
      .then(setList)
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

  function matchesTipo(s: Servidor, tipo: string): boolean {
    if (!tipo) return true
    if (tipo === 'secundario') return s.tipo === 'secundario' || s.tipo === 'backup'
    return s.tipo === tipo
  }

  const filteredList = useMemo(() => {
    const q = searchDebounced.trim().toLowerCase()
    return list.filter((s) => {
      if (!matchesTipo(s, filter.tipo)) return false
      if (!filter.status && s.status === 'desativado') return false
      if (filter.status && s.status !== filter.status) return false
      if (!q) return true
      const hay = [s.nome, s.servidor?.nome].filter(Boolean).join(' ').toLowerCase()
      return hay.includes(q)
    })
  }, [list, filter, searchDebounced])

  async function save() {
    const nome = (form.nome ?? '').trim()
    if (!nome) {
      showWarning('Nome do servidor é obrigatório.')
      return
    }
    if (form.tipo === 'secundario' && !form.servidorId) {
      showWarning('Selecione o servidor primário para um servidor secundário.')
      return
    }
    try {
      const infinito = form.creditosInfinitos !== false
      const payload = {
        ...form,
        nome,
        mensalidade: infinito && form.tipo === 'principal' ? (form.mensalidade ?? null) : null,
        dataPagamento: infinito && form.tipo === 'principal' ? (form.dataPagamento || null) : null,
        creditosInfinitos: infinito,
        creditos: infinito ? 0 : Number(form.creditos ?? 0),
        valorCredito: infinito ? null : (form.valorCredito ?? null),
      }
      if (modal === 'new') {
        await api.post('/api/servidores', payload)
        showSuccess(`Servidor «${nome}» criado com sucesso.`)
      } else if (form.id) {
        await api.patch(`/api/servidores/${form.id}`, payload)
        showSuccess(`Servidor «${nome}» actualizado.`)
      }
      setModal(null)
      setForm({ ...EMPTY_SERVIDOR_FORM })
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao guardar')
    }
  }

  async function confirmarExcluir() {
    if (!servidorToDelete) return
    try {
      await api.delete(`/api/servidores/${servidorToDelete.id}`)
      showSuccess(`Servidor «${servidorToDelete.nome}» eliminado.`)
      setServidorToDelete(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro')
    }
  }

  async function confirmarSuspender() {
    if (!servidorToSuspender) return
    try {
      await api.post(`/api/servidores/${servidorToSuspender.id}/suspender`, {})
      showSuccess(`Servidor «${servidorToSuspender.nome}» suspenso.`)
      setServidorToSuspender(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao suspender servidor')
    }
  }

  async function confirmarDesativar() {
    if (!servidorToDesativar) return
    try {
      await api.post(`/api/servidores/${servidorToDesativar.id}/desativar`, {})
      showSuccess(`Servidor «${servidorToDesativar.nome}» desativado. Saiu das estatísticas.`)
      setServidorToDesativar(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao desativar servidor')
    }
  }

  async function confirmarReativar() {
    if (!servidorToReativar) return
    try {
      await api.post(`/api/servidores/${servidorToReativar.id}/reativar`, {})
      showSuccess(`Servidor «${servidorToReativar.nome}» reativado.`)
      setServidorToReativar(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao reativar servidor')
    }
  }

  async function confirmarAdicionarCreditos() {
    if (!servidorToCreditos) return
    if (creditosAdd === '' || creditosAdd < 1) {
      showWarning('Indique quantos créditos deseja adicionar.')
      return
    }
    try {
      await api.post(`/api/servidores/${servidorToCreditos.id}/adicionar-creditos`, {
        creditos: creditosAdd,
      })
      showSuccess(`+${creditosAdd} crédito(s) em «${servidorToCreditos.nome}».`)
      setServidorToCreditos(null)
      setCreditosAdd('')
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao adicionar créditos')
    }
  }

  async function confirmarRenovar() {
    if (!servidorToRenovar) return
    if (renovarMeses === '') {
      showWarning('Selecione quantos meses deseja renovar.')
      return
    }
    const meses = Math.min(24, Math.max(1, renovarMeses))
    try {
      await api.post(`/api/servidores/${servidorToRenovar.id}/pagar-mes-principal`, { meses })
      showSuccess(`Pagamento de ${meses} mês(es) registado: «${servidorToRenovar.nome}».`)
      setServidorToRenovar(null)
      setRenovarMeses('')
      load()
    } catch (e) {
      showError(
        e instanceof Error ? e.message : `Erro ao registar pagamento do servidor "${servidorToRenovar.nome}"`
      )
    }
  }

  const statusClass: Record<string, string> = {
    online: 'bg-green-900/50 text-green-300',
    instável: 'bg-amber-900/50 text-amber-300',
    offline: 'bg-red-900/50 text-red-300',
    desativado: 'bg-gray-800 text-gray-400',
  }
  const tipoLabel: Record<string, string> = {
    principal: 'Principal',
    secundario: 'Secundário',
    backup: 'Secundário',
  }

  const principais = list.filter(
    (s) =>
      s.tipo === 'principal' &&
      s.id !== form.id &&
      (s.status === 'online' || s.id === form.servidorId)
  )

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
      <PluralPageHeader
        kicker="iptv"
        title="Servidores"
        description="Servidores do serviço IPTV. Principal e secundário. Associe clientes a cada servidor."
        actions={
          <button
            type="button"
            onClick={() => {
              setForm({ ...EMPTY_SERVIDOR_FORM })
              setModal('new')
            }}
            className="btn-primary w-full !py-2.5 !px-5 sm:w-auto"
          >
            <Plus className="mr-2 h-4 w-4" />
            Novo servidor
          </button>
        }
      />

      <div className="plural-filter-bar">
        <div className="plural-filter-field-sm">
          <RoveSelect
            compact
            value={filter.tipo}
            onChange={(e) => setFilter((f) => ({ ...f, tipo: e.target.value }))}
            placeholder="Todos os tipos"
            title="Filtrar por tipo"
          >
            <option value="">Todos os tipos</option>
            <option value="principal">Principal</option>
            <option value="secundario">Secundário</option>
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
            <option value="online">Online</option>
            <option value="instável">Instável</option>
            <option value="offline">Offline</option>
            <option value="desativado">Desativado</option>
          </RoveSelect>
        </div>
        <div className="plural-filter-search">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
          <input
            type="text"
            placeholder="Nome ou servidor primário..."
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {loading ? (
          <div className="col-span-full p-8 text-center text-gray-400">A carregar...</div>
        ) : filteredList.length === 0 ? (
          <div className="col-span-full p-8 text-center text-gray-400">Nenhum servidor corresponde aos filtros.</div>
        ) : (
          filteredList.map((s) => (
            <div
              key={s.id}
              className={`plural-panel p-4 sm:p-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between ${
                s.status === 'offline' || s.status === 'desativado'
                  ? 'border-white/40'
                  : s.status === 'instável'
                    ? 'border-white/25'
                    : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="rounded-sm border border-white/10 p-2 text-white/70">
                  <Server className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-white">{s.nome}</h3>
                  <p className="text-sm text-gray-500">
                    {tipoLabel[s.tipo] ?? s.tipo}
                    {s.tipo === 'secundario' && s.servidor && (
                      <span className="text-gray-400"> → {s.servidor.nome}</span>
                    )}
                  </p>
                  <p className="text-sm text-gray-400 mt-1">
                    <span className="font-medium">{s.totalClientes}</span> ativos
                  </p>
                  <p className="text-sm text-gray-400 mt-1">
                    Créditos:{' '}
                    {s.creditosInfinitos !== false ? (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-sky-900/40 text-sky-300">
                        Infinitos
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium tabular-nums ${
                          (s.creditos ?? 0) <= 0
                            ? 'bg-red-900/50 text-red-300'
                            : (s.creditos ?? 0) <= 5
                              ? 'bg-amber-900/40 text-amber-200'
                              : 'bg-emerald-900/40 text-emerald-300'
                        }`}
                      >
                        {s.creditos ?? 0} disponíveis
                      </span>
                    )}
                  </p>
                  {isLimitado(s) ? (
                    <p className="text-sm text-gray-400 mt-1">
                      Valor por crédito:{' '}
                      <span className="text-white font-medium">
                        {s.valorCredito != null ? `${Number(s.valorCredito).toFixed(2)} kz` : '—'}
                      </span>
                    </p>
                  ) : s.tipo === 'principal' ? (
                    <>
                      <p className="text-sm text-gray-400 mt-1">
                        Mensalidade:{' '}
                        <span className="text-white font-medium">{Number(s.mensalidade ?? 0).toFixed(2)} kz</span>
                      </p>
                      <p className="text-sm text-gray-400">
                        Pagamento:{' '}
                        <span className="text-white font-medium">
                          {s.dataPagamento ? new Date(s.dataPagamento).toLocaleDateString('pt-BR') : '—'}
                        </span>
                      </p>
                    </>
                  ) : null}
                  <span
                    className={`inline-flex mt-2 px-2 py-0.5 rounded text-xs font-medium ${statusClass[s.status] || 'bg-gray-700 text-gray-300'}`}
                  >
                    {s.status}
                  </span>
                </div>
              </div>
              <div className="plural-actions flex-wrap self-stretch sm:self-auto sm:shrink-0">
                {s.status !== 'desativado' && isLimitado(s) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCreditosAdd('')
                      setServidorToCreditos(s)
                    }}
                    className="plural-action"
                    title="Adicionar créditos"
                  >
                    <Coins className="w-4 h-4" />
                  </button>
                ) : s.status !== 'desativado' && s.tipo === 'principal' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRenovarMeses('')
                      setServidorToRenovar(s)
                    }}
                    className="plural-action"
                    title="Renovar (+1 mês)"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                ) : null}
                {s.status !== 'offline' && s.status !== 'desativado' && (
                  <button
                    type="button"
                    onClick={() => setServidorToSuspender(s)}
                    className="plural-action"
                    title="Suspender servidor"
                  >
                    <AlertTriangle className="w-4 h-4" />
                  </button>
                )}
                {s.status !== 'desativado' ? (
                  <button
                    type="button"
                    onClick={() => setServidorToDesativar(s)}
                    className="plural-action"
                    title="Desativar (sai das estatísticas)"
                  >
                    <PowerOff className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setServidorToReativar(s)}
                    className="plural-action"
                    title="Reativar servidor"
                  >
                    <CheckCircle className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setForm({
                      ...s,
                      creditosInfinitos: s.creditosInfinitos !== false,
                      creditos: s.creditos ?? 0,
                      valorCredito: s.valorCredito ?? null,
                    })
                    setModal('edit')
                  }}
                  className="plural-action"
                  title="Editar"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setServidorToDelete(s)}
                  className="plural-action plural-action-danger"
                  title="Excluir"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {servidorToCreditos && (
        <PluralConfirmModal
          onClose={() => {
            setServidorToCreditos(null)
            setCreditosAdd('')
          }}
          onConfirm={confirmarAdicionarCreditos}
          icon={Coins}
          title="Adicionar créditos"
          subtitle={<span className="font-medium text-white">{servidorToCreditos.nome}</span>}
          detail={
            <>
              Saldo actual: {servidorToCreditos.creditos ?? 0} crédito(s).
              {servidorToCreditos.valorCredito != null && creditosAdd !== ''
                ? ` Custo: ${(Number(creditosAdd) * Number(servidorToCreditos.valorCredito)).toLocaleString('pt-PT')} kz`
                : servidorToCreditos.valorCredito != null
                  ? ` Valor por crédito: ${Number(servidorToCreditos.valorCredito).toLocaleString('pt-PT')} kz`
                  : ''}
            </>
          }
          confirmLabel="Adicionar"
          confirmDisabled={creditosAdd === '' || creditosAdd < 1}
          maxWidth="max-w-sm"
        >
          <div>
            <RoveFormLabel required>Créditos a adicionar</RoveFormLabel>
            <input
              type="number"
              min={1}
              step={1}
              value={creditosAdd}
              onChange={(e) =>
                setCreditosAdd(e.target.value === '' ? '' : Math.max(1, Math.trunc(Number(e.target.value))))
              }
              className={ROVE_FORM_INPUT_SM}
              placeholder="Ex: 10"
            />
          </div>
        </PluralConfirmModal>
      )}

      {servidorToRenovar && (
        <PluralConfirmModal
          onClose={() => {
            setServidorToRenovar(null)
            setRenovarMeses('')
          }}
          onConfirm={confirmarRenovar}
          icon={RefreshCw}
          title="Renovar servidor"
          subtitle={<span className="font-medium text-white">{servidorToRenovar.nome}</span>}
          detail={
            <>
              A data de pagamento será prolongada a partir da data atual ou da próxima data registada. Mensalidade:{' '}
              {Number(servidorToRenovar.mensalidade ?? 0).toLocaleString('pt-PT')} kz
            </>
          }
          confirmLabel="Renovar"
          confirmDisabled={renovarMeses === ''}
          maxWidth="max-w-sm"
        >
          <div>
            <RoveFormLabel required>Meses de pagamento</RoveFormLabel>
            <RoveSelect
              required
              value={renovarMeses === '' ? '' : String(renovarMeses)}
              onChange={(e) => setRenovarMeses(e.target.value === '' ? '' : Number(e.target.value))}
              placeholder="Selecione os meses"
              title="Quantos meses de pagamento registar"
            >
              <option value="">Selecione os meses</option>
              {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {mesesPagamentoLabel(n)}
                </option>
              ))}
            </RoveSelect>
          </div>
        </PluralConfirmModal>
      )}

      {servidorToSuspender && (
        <PluralConfirmModal
          onClose={() => setServidorToSuspender(null)}
          onConfirm={confirmarSuspender}
          icon={AlertTriangle}
          title="Suspender servidor"
          subtitle={
            <>
              O servidor <span className="font-medium text-white">{servidorToSuspender.nome}</span> passará a estado{' '}
              <span className="font-medium text-white">offline</span>.
            </>
          }
          description="Tem a certeza que deseja suspender este servidor?"
          confirmLabel="Suspender"
        />
      )}

      {servidorToDesativar && (
        <PluralConfirmModal
          onClose={() => setServidorToDesativar(null)}
          onConfirm={confirmarDesativar}
          icon={PowerOff}
          title="Desativar servidor"
          subtitle={
            <>
              O servidor <span className="font-medium text-white">{servidorToDesativar.nome}</span> sai das estatísticas.
            </>
          }
          description="Deixa de contar nos custos, alertas e totais. Pode reativá-lo mais tarde."
          confirmLabel="Desativar"
        />
      )}

      {servidorToReativar && (
        <PluralConfirmModal
          onClose={() => setServidorToReativar(null)}
          onConfirm={confirmarReativar}
          icon={CheckCircle}
          title="Reativar servidor"
          subtitle={
            <>
              O servidor <span className="font-medium text-white">{servidorToReativar.nome}</span> volta a estado{' '}
              <span className="font-medium text-white">online</span>.
            </>
          }
          description="O servidor volta a entrar nas estatísticas e nos alertas."
          confirmLabel="Reativar"
        />
      )}

      {servidorToDelete && (
        <PluralConfirmModal
          onClose={() => setServidorToDelete(null)}
          onConfirm={confirmarExcluir}
          icon={Trash2}
          tone="danger"
          title="Excluir servidor"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja excluir o servidor{' '}
              <span className="font-medium text-white">{servidorToDelete.nome}</span>?
            </>
          }
          detail="Clientes vinculados ficarão sem servidor. Esta ação não pode ser desfeita."
          confirmLabel="Excluir"
        />
      )}

      {modal && (
        <RoveModalOverlay>
          <div className="plural-modal-panel">
            <div className="border-b border-netflix-border/80 shrink-0 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold text-white">
                    {modal === 'new' ? 'Novo servidor' : 'Editar servidor'}
                  </h3>
                  <div className="h-0.5 w-10 bg-accent-500 rounded-full mt-2" />
                </div>
                <div className="w-32 shrink-0 sm:w-36">
                  <RoveFormLabel required>Estado</RoveFormLabel>
                  <RoveSelect
                    required
                    value={form.status || 'online'}
                    onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                  >
                    <option value="online">Online</option>
                    <option value="instável">Instável</option>
                    <option value="offline">Offline</option>
                    <option value="desativado">Desativado</option>
                  </RoveSelect>
                </div>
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
                  placeholder="Ex: Servidor 1"
                  className={ROVE_FORM_INPUT_SM}
                />
              </div>

              <div className="border-t border-netflix-border/60 pt-3">
                <p className="text-sm font-medium uppercase tracking-wide text-gray-500 mb-2.5">
                  Tipo & ligação
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <RoveFormLabel required>Tipo</RoveFormLabel>
                    <RoveSelect
                      required
                      value={form.tipo || 'principal'}
                      onChange={(e) => {
                        const tipo = e.target.value
                        setForm((f) => ({
                          ...f,
                          tipo,
                          servidorId: tipo === 'secundario' ? f.servidorId : null,
                        }))
                      }}
                    >
                      <option value="principal">Principal</option>
                      <option value="secundario">Secundário</option>
                    </RoveSelect>
                  </div>
                  <div>
                    <RoveFormLabel required={form.tipo === 'secundario'}>Servidor primário</RoveFormLabel>
                    {form.tipo === 'secundario' ? (
                      <RoveSelect
                        required
                        value={form.servidorId ?? ''}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            servidorId: e.target.value ? Number(e.target.value) : null,
                          }))
                        }
                      >
                        <option value="">Selecione o primário</option>
                        {principais.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.nome}
                          </option>
                        ))}
                      </RoveSelect>
                    ) : (
                      <div className={ROVE_FORM_LOCKED_SM}>
                        <span className="text-gray-400">Apenas no Secundário</span>
                        <RoveLockedBadge label="Principal" />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="border-t border-netflix-border/60 pt-3">
                <p className="text-sm font-medium uppercase tracking-wide text-gray-500 mb-2.5">
                  Créditos do painel
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <RoveFormLabel required>Tipo de créditos</RoveFormLabel>
                    <RoveSelect
                      required
                      value={form.creditosInfinitos === false ? 'limitado' : 'infinito'}
                      onChange={(e) => {
                        const infinito = e.target.value === 'infinito'
                        setForm((f) => ({
                          ...f,
                          creditosInfinitos: infinito,
                          creditos: infinito ? f.creditos ?? 0 : f.creditos ?? 0,
                        }))
                      }}
                    >
                      <option value="infinito">Infinitos (não terminam)</option>
                      <option value="limitado">Limitados (saldo)</option>
                    </RoveSelect>
                  </div>
                  <div>
                    <RoveFormLabel required={form.creditosInfinitos === false}>
                      Créditos disponíveis
                    </RoveFormLabel>
                    {form.creditosInfinitos === false ? (
                      <input
                        type="number"
                        required
                        step={1}
                        value={form.creditos ?? 0}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            creditos: e.target.value === '' ? 0 : Math.trunc(Number(e.target.value)),
                          }))
                        }
                        className={ROVE_FORM_INPUT_SM}
                        placeholder="0"
                        title="Saldo de créditos do painel"
                      />
                    ) : (
                      <div className={ROVE_FORM_LOCKED_SM}>
                        <span className="text-gray-400">Sem limite</span>
                        <RoveLockedBadge label="Infinito" />
                      </div>
                    )}
                  </div>
                </div>
                <p className="text-sm text-gray-500 mt-1.5">
                  Em painéis limitados, cada mês renovado num cliente IPTV gasta 1 crédito (não bloqueia se
                  faltar — só avisa). Estes painéis não usam data de pagamento.
                </p>
              </div>

              {form.creditosInfinitos === false ? (
                <div className="border-t border-netflix-border/60 pt-3">
                  <p className="text-sm font-medium uppercase tracking-wide text-gray-500 mb-2.5">
                    Valor por crédito
                  </p>
                  <RoveFormLabel>Valor por crédito (kz)</RoveFormLabel>
                  <RoveMensalidadeInput
                    value={form.valorCredito ?? null}
                    onChange={(valorCredito) => setForm((f) => ({ ...f, valorCredito }))}
                    placeholder="Definir valor por crédito"
                    title="Valor pago por cada crédito em kz"
                    presets={VALOR_CREDITO_PRESETS}
                    panelTitle="Valor por crédito"
                    panelHint="Preço de cada crédito em kwanzas (kz)"
                  />
                </div>
              ) : (
                <div className="border-t border-netflix-border/60 pt-3">
                  <p className="text-sm font-medium uppercase tracking-wide text-gray-500 mb-2.5">Pagamento</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <RoveFormLabel>Mensalidade (kz)</RoveFormLabel>
                      {form.tipo === 'principal' ? (
                        <RoveMensalidadeInput
                          value={form.mensalidade ?? null}
                          onChange={(mensalidade) => setForm((f) => ({ ...f, mensalidade }))}
                          placeholder="Definir mensalidade"
                          title="Valor mensal do servidor em kz"
                        />
                      ) : (
                        <div className={ROVE_FORM_LOCKED_SM}>
                          <span className="font-semibold tabular-nums text-primary-50">
                            {form.mensalidade != null
                              ? `${Number(form.mensalidade).toLocaleString('pt-PT')} kz`
                              : '—'}
                          </span>
                          <RoveLockedBadge label="Principal" />
                        </div>
                      )}
                    </div>
                    <div>
                      <RoveFormLabel>Data de pagamento</RoveFormLabel>
                      {form.tipo === 'principal' ? (
                        <RoveDatePicker
                          value={form.dataPagamento ? String(form.dataPagamento).slice(0, 10) : ''}
                          onChange={(dataPagamento) =>
                            setForm((f) => ({ ...f, dataPagamento: dataPagamento || null }))
                          }
                          placeholder="Selecionar data"
                          title="Data do próximo pagamento"
                        />
                      ) : (
                        <div className={ROVE_FORM_LOCKED_SM}>
                          <span className="font-medium text-primary-50">
                            {form.dataPagamento
                              ? new Date(String(form.dataPagamento).slice(0, 10)).toLocaleDateString('pt-PT')
                              : '—'}
                          </span>
                          <RoveLockedBadge label="Principal" />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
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
