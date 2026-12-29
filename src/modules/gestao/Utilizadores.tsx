import { useEffect, useMemo, useState } from 'react'
import { RoveModalOverlay } from '../../components/RoveModalOverlay'
import { RoveWhatsappLink } from '../../components/RoveWhatsappLink'
import { Link, Navigate } from 'react-router-dom'
import {
  Edit2,
  Trash2,
  KeyRound,
  UserCog,
  AlertTriangle,
  CheckCircle,
  Check,
  Smartphone,
  ExternalLink,
  Search,
  Eye,
  EyeOff,
  RefreshCw,
  Plus,
  Bell,
  Send,
  Users,
} from 'lucide-react'
import { RoveSelect } from '../../components/RoveSelect'
import { WhatsappAoInput } from '../../components/WhatsappAoInput'
import { RoveFormLabel } from '../../components/roveFormUi'
import { emptyWhatsapp, formatWhatsapp, isWhatsappValid, nationalDigitsFromWhatsapp } from '../../utils/whatsapp'
import { useAuth } from '../../contexts/AuthContext'
import { useAlert } from '../../contexts/AlertContext'
import { api } from '../../api/client'
import { TablePagination, ROWS_PER_PAGE } from '../../components/TablePagination'
import { PluralTableShell } from '../../components/PluralTableShell'
import { PluralPageHeader } from '../../components/PluralPageHeader'
import { PluralConfirmModal } from '../../components/PluralConfirmModal'
import { PluralStat } from '../../components/PluralStat'
import {
  PANEL_ALERT_CATEGORIES,
  PANEL_ALERT_META,
  defaultAlertScopesForRole,
  formatAlertScopesSummary,
  type PanelAlertCategory,
} from '../../lib/panelAlertPrefs'

export interface UserRow {
  id: number
  nome: string
  email: string
  whatsapp?: string | null
  role: string
  status?: string
  createdAt: string
  /** Última senha definida no painel (texto plano, só admin) */
  passwordPlain?: string | null
  /** null = padrão do perfil */
  alertScopes?: PanelAlertCategory[] | null
  alertScopesEffective?: PanelAlertCategory[]
}

interface ClientAccessRow {
  id: number
  nome: string
  whatsapp: string
  servico: string
  status: string
  areaClienteAtiva?: boolean
  /** Só com ?includePortalPin=1: último PIN em texto (painel, recuperação ou troca em /cliente) */
  portalPinPlain?: string | null
}

const ROLES_OPERADORES = [
  { value: 'geral', label: 'Geral' },
  { value: 'netflix', label: 'Netflix' },
  { value: 'iptv', label: 'IPTV' },
  { value: 'financeiro', label: 'Financeiro' },
]

const ROLE_STYLES: Record<
  string,
  { label: string; chip: string; pill: string }
> = {
  admin: {
    label: 'Administrador',
    chip: 'bg-amber-100 text-amber-900',
    pill: 'bg-amber-500/20 text-amber-200 border border-amber-400/40',
  },
  geral: {
    label: 'Geral',
    chip: 'bg-sky-500/15 text-sky-200',
    pill: 'bg-sky-500/15 text-sky-200 border border-sky-400/40',
  },
  netflix: {
    label: 'Netflix',
    chip: 'bg-red-500/20 text-red-200',
    pill: 'bg-red-500/15 text-red-200 border border-red-400/40',
  },
  iptv: {
    label: 'IPTV',
    chip: 'bg-violet-500/20 text-violet-200',
    pill: 'bg-violet-500/15 text-violet-200 border border-violet-400/40',
  },
  suporte: {
    label: 'Suporte',
    chip: 'bg-emerald-500/15 text-emerald-200',
    pill: 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/40',
  },
  financeiro: {
    label: 'Financeiro',
    chip: 'bg-lime-500/15 text-lime-200',
    pill: 'bg-lime-500/15 text-lime-200 border border-lime-400/40',
  },
}

function formatDate(date: string) {
  return new Date(date).toLocaleDateString('pt-BR')
}

const SERVICO_LABEL: Record<string, string> = {
  iptv: 'IPTV',
  netflix: 'Netflix',
}

function renderClientPortalPin(c: ClientAccessRow, showPins: boolean) {
  if (!c.areaClienteAtiva) return '—'
  if (!showPins) return '••••'
  if (c.portalPinPlain) return c.portalPinPlain
  return (
    <span className="text-xs text-gray-400 font-sans font-normal">
      Sem PIN em texto — use «PIN» para redefinir
    </span>
  )
}

function renderOperadorPassword(u: UserRow, showPins: boolean) {
  if (!showPins) return '••••'
  if (u.passwordPlain) return u.passwordPlain
  return (
    <span className="text-xs text-gray-400 font-sans font-normal">
      Sem senha em texto — use «Redefinir senha» para voltar a ver
    </span>
  )
}

type AlertFormState = {
  mode: 'role_default' | 'custom'
  scopes: PanelAlertCategory[]
}

function AlertScopesEditor({
  role,
  value,
  onChange,
  compactHeader = false,
}: {
  role: string
  value: AlertFormState
  onChange: (next: AlertFormState) => void
  compactHeader?: boolean
}) {
  const roleDefaults = defaultAlertScopesForRole(role)

  const groups: Array<{
    key: string
    title: string
    items: PanelAlertCategory[]
  }> = [
    {
      key: 'clientes',
      title: 'Clientes',
      items: ['clientes_netflix', 'clientes_iptv'],
    },
    {
      key: 'infra',
      title: 'Infraestrutura',
      items: ['salas', 'servidores'],
    },
    {
      key: 'operacao',
      title: 'Operação',
      items: ['financeiro', 'indicacoes'],
    },
    {
      key: 'sistema',
      title: 'Sistema',
      items: ['utilizadores', 'resumo'],
    },
  ]

  const toggleScope = (cat: PanelAlertCategory) => {
    const set = new Set(value.scopes)
    if (set.has(cat)) set.delete(cat)
    else set.add(cat)
    onChange({ mode: 'custom', scopes: PANEL_ALERT_CATEGORIES.filter((c) => set.has(c)) })
  }

  return (
    <div className="space-y-3">
      <div className={`flex flex-wrap items-center justify-between gap-2 ${compactHeader ? '' : ''}`}>
        {!compactHeader && (
          <div>
            <p className="text-[10px] font-medium uppercase tracking-wide text-gray-500">
              Alertas ntfy
            </p>
            <p className="mt-0.5 text-[10px] text-gray-600">
              Categorias de referência. Os alertas do painel vão para o tópico ntfy da equipa.
            </p>
          </div>
        )}
        <div className={`flex flex-wrap gap-1.5 ${compactHeader ? 'w-full justify-end' : ''}`}>
          <button
            type="button"
            onClick={() => onChange({ mode: 'role_default', scopes: roleDefaults })}
            className={`rounded border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              value.mode === 'role_default'
                ? 'border-primary-500/50 bg-primary-500/15 text-primary-200'
                : 'border-netflix-border/60 text-gray-400 hover:text-gray-200'
            }`}
          >
            Padrão do perfil
          </button>
          <button
            type="button"
            onClick={() => onChange({ mode: 'custom', scopes: [...PANEL_ALERT_CATEGORIES] })}
            className="rounded border border-netflix-border/60 px-2.5 py-1.5 text-xs font-medium text-gray-400 transition-colors hover:text-gray-200"
          >
            Todos
          </button>
          <button
            type="button"
            onClick={() => onChange({ mode: 'custom', scopes: [] })}
            className="rounded border border-netflix-border/60 px-2.5 py-1.5 text-xs font-medium text-gray-400 transition-colors hover:text-gray-200"
          >
            Nenhum
          </button>
        </div>
      </div>

      {value.mode === 'role_default' ? (
        <p className="rounded-md border border-netflix-border/50 bg-netflix-panel/40 px-3 py-2 text-sm text-gray-400">
          Usa o padrão do perfil{' '}
          <span className="text-gray-300">{ROLE_STYLES[role]?.label ?? role}</span>:{' '}
          {roleDefaults.map((c) => PANEL_ALERT_META[c].label).join(', ')}
        </p>
      ) : (
        <div className="space-y-3">
          {groups.map((g) => (
            <div key={g.key}>
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-gray-500">
                {g.title}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {g.items.map((cat) => {
                  const meta = PANEL_ALERT_META[cat]
                  const checked = value.scopes.includes(cat)
                  return (
                    <label
                      key={cat}
                      className={`group flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 transition-all ${
                        checked
                          ? 'border-white/25 bg-white/[0.08] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.04)]'
                          : 'border-netflix-border/50 bg-black/20 hover:border-white/15 hover:bg-netflix-hover/40'
                      }`}
                    >
                      <span className="relative mt-0.5 inline-flex shrink-0">
                        <input
                          type="checkbox"
                          className="peer sr-only"
                          checked={checked}
                          onChange={() => toggleScope(cat)}
                        />
                        <span
                          aria-hidden
                          className={`flex h-4 w-4 items-center justify-center rounded-[5px] border transition-all ${
                            checked
                              ? 'border-white bg-white text-black shadow-sm shadow-black/40'
                              : 'border-white/25 bg-transparent group-hover:border-white/45'
                          }`}
                        >
                          <Check
                            className={`h-3 w-3 transition-opacity ${checked ? 'opacity-100' : 'opacity-0'}`}
                            strokeWidth={3}
                          />
                        </span>
                      </span>
                      <span className="min-w-0">
                        <span
                          className={`block text-sm font-medium transition-colors ${
                            checked ? 'text-white' : 'text-gray-200'
                          }`}
                        >
                          {meta.label}
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug text-gray-500">
                          {meta.description}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {value.mode === 'custom' && value.scopes.length === 0 && (
        <p className="text-sm text-amber-400/90">Seleccione pelo menos uma categoria.</p>
      )}
    </div>
  )
}

export default function Utilizadores() {
  const { user } = useAuth()
  const { showError, showWarning, showSuccess } = useAlert()
  const [section, setSection] = useState<'operadores' | 'clientes'>('operadores')
  const [users, setUsers] = useState<UserRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [modal, setModal] = useState<'create' | 'edit' | null>(null)
  const [editing, setEditing] = useState<UserRow | null>(null)
  const [form, setForm] = useState<{
    nome: string
    email: string
    whatsapp: string
    password: string
    role: string
    alerts: AlertFormState
  }>({
    nome: '',
    email: '',
    whatsapp: emptyWhatsapp(),
    password: '',
    role: 'geral',
    alerts: { mode: 'role_default', scopes: defaultAlertScopesForRole('geral') },
  })
  const [submitLoading, setSubmitLoading] = useState(false)
  const [userToDelete, setUserToDelete] = useState<UserRow | null>(null)
  const [userForAlerts, setUserForAlerts] = useState<UserRow | null>(null)
  const [alertsForm, setAlertsForm] = useState<AlertFormState>({
    mode: 'role_default',
    scopes: defaultAlertScopesForRole('geral'),
  })
  const [userToSuspender, setUserToSuspender] = useState<UserRow | null>(null)
  const [userToAtivar, setUserToAtivar] = useState<UserRow | null>(null)
  const [userToResetPassword, setUserToResetPassword] = useState<UserRow | null>(null)
  const [resetPasswordForm, setResetPasswordForm] = useState({ password: '', confirm: '' })
  const [tablePage, setTablePage] = useState(1)
  const [operadorFilter, setOperadorFilter] = useState({ role: '', status: '' })
  const [operadorSearch, setOperadorSearch] = useState('')
  const [operadorSearchDebounced, setOperadorSearchDebounced] = useState('')

  const [clients, setClients] = useState<ClientAccessRow[]>([])
  const [clientsLoading, setClientsLoading] = useState(false)
  const [clientSearch, setClientSearch] = useState('')
  const [clientSearchDebounced, setClientSearchDebounced] = useState('')
  const [serviceFilter, setServiceFilter] = useState<'todos' | 'iptv' | 'netflix'>('todos')
  const [portalFilter, setPortalFilter] = useState<'todos' | 'com' | 'sem'>('todos')
  const [clientTablePage, setClientTablePage] = useState(1)
  const [clientForPin, setClientForPin] = useState<ClientAccessRow | null>(null)
  const [pinForm, setPinForm] = useState({ pin: '', confirm: '' })
  const [clientToRevoke, setClientToRevoke] = useState<ClientAccessRow | null>(null)
  const [clientToSendAccess, setClientToSendAccess] = useState<ClientAccessRow | null>(null)
  const [checkedClientIds, setCheckedClientIds] = useState<Set<number>>(() => new Set())
  const [bulkAccessOpen, setBulkAccessOpen] = useState(false)
  const [showPins, setShowPins] = useState(false)

  const filteredUsers = useMemo(() => {
    const q = operadorSearchDebounced.trim().toLowerCase()
    return users.filter((u) => {
      if (operadorFilter.role) {
        const role = u.role === 'suporte' ? 'geral' : u.role
        if (role !== operadorFilter.role) return false
      }
      if (operadorFilter.status && (u.status || 'ativo') !== operadorFilter.status) return false
      if (!q) return true
      const hay = [u.nome, u.email, u.whatsapp].filter(Boolean).join(' ').toLowerCase()
      return hay.includes(q)
    })
  }, [users, operadorFilter, operadorSearchDebounced])

  const totalOperadorPages = Math.max(1, Math.ceil(filteredUsers.length / ROWS_PER_PAGE))
  const operadorPageClamped = Math.min(tablePage, totalOperadorPages)
  const pagedUsers = filteredUsers.slice(
    (operadorPageClamped - 1) * ROWS_PER_PAGE,
    operadorPageClamped * ROWS_PER_PAGE
  )

  const load = () => {
    setLoading(true)
    api
      .get<UserRow[]>('/api/users')
      .then(setUsers)
      .catch((e) => setError(e instanceof Error ? e.message : 'Erro ao carregar'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  useEffect(() => {
    const t = window.setTimeout(() => setOperadorSearchDebounced(operadorSearch), 300)
    return () => window.clearTimeout(t)
  }, [operadorSearch])

  useEffect(() => {
    const t = window.setTimeout(() => setClientSearchDebounced(clientSearch), 300)
    return () => window.clearTimeout(t)
  }, [clientSearch])

  useEffect(() => {
    setTablePage(1)
  }, [operadorFilter, operadorSearchDebounced])

  useEffect(() => {
    setClientTablePage(1)
    setCheckedClientIds(new Set())
  }, [clientSearchDebounced, serviceFilter, portalFilter])

  useEffect(() => {
    if (section !== 'clientes') return
    let cancelled = false

    const loadClients = (opts: { withLoading: boolean }) => {
      if (opts.withLoading) setClientsLoading(true)
      return api
        .get<ClientAccessRow[]>('/api/clients?includePortalPin=1')
        .then((data) => {
          if (cancelled) return
          setClients(data)
        })
        .catch((e) => {
          if (!cancelled) showError(e instanceof Error ? e.message : 'Erro ao carregar clientes')
        })
        .finally(() => {
          if (!cancelled && opts.withLoading) setClientsLoading(false)
        })
    }

    void loadClients({ withLoading: true })

    const refetch = () => {
      if (document.visibilityState !== 'visible') return
      void loadClients({ withLoading: false })
    }
    const onWindowFocus = () => {
      void loadClients({ withLoading: false })
    }
    const poll = window.setInterval(() => {
      void loadClients({ withLoading: false })
    }, 20_000)

    document.addEventListener('visibilitychange', refetch)
    window.addEventListener('focus', onWindowFocus)

    return () => {
      cancelled = true
      window.clearInterval(poll)
      document.removeEventListener('visibilitychange', refetch)
      window.removeEventListener('focus', onWindowFocus)
    }
  }, [section, showError])

  const filteredClients = useMemo(() => {
    const q = clientSearchDebounced.trim().toLowerCase()
    return clients.filter((c) => {
      if (serviceFilter !== 'todos' && c.servico !== serviceFilter) return false
      if (portalFilter === 'com' && !c.areaClienteAtiva) return false
      if (portalFilter === 'sem' && c.areaClienteAtiva) return false
      if (!q) return true
      return (
        c.nome.toLowerCase().includes(q) ||
        String(c.whatsapp).toLowerCase().includes(q)
      )
    })
  }, [clients, clientSearchDebounced, serviceFilter, portalFilter])

  const totalClientPages = Math.max(1, Math.ceil(filteredClients.length / ROWS_PER_PAGE))
  const clientPageClamped = Math.min(clientTablePage, totalClientPages)
  const pagedClients = filteredClients.slice(
    (clientPageClamped - 1) * ROWS_PER_PAGE,
    clientPageClamped * ROWS_PER_PAGE
  )
  const sendableFilteredClients = filteredClients.filter(
    (c) => c.areaClienteAtiva && c.status !== 'cancelado' && c.status !== 'desativado'
  )
  const selectedSendableIds = sendableFilteredClients
    .filter((c) => checkedClientIds.has(c.id))
    .map((c) => c.id)
  const bulkAccessIds =
    selectedSendableIds.length > 0 ? selectedSendableIds : sendableFilteredClients.map((c) => c.id)
  const allSendableSelected =
    sendableFilteredClients.length > 0 &&
    sendableFilteredClients.every((c) => checkedClientIds.has(c.id))

  async function confirmarPinCliente() {
    if (!clientForPin) return
    const p = pinForm.pin.trim()
    const c = pinForm.confirm.trim()
    if (p.length < 4) {
      showWarning('O PIN da área cliente deve ter pelo menos 4 caracteres.')
      return
    }
    if (p !== c) {
      showWarning('Os PINs não coincidem.')
      return
    }
    setSubmitLoading(true)
    try {
      await api.patch(`/api/clients/${clientForPin.id}`, { portalPin: p })
      setClients((prev) =>
        prev.map((x) =>
          x.id === clientForPin.id ? { ...x, areaClienteAtiva: true, portalPinPlain: p } : x
        )
      )
      setClientForPin(null)
      setPinForm({ pin: '', confirm: '' })
      showSuccess('PIN da área cliente actualizado.')
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao guardar PIN')
    } finally {
      setSubmitLoading(false)
    }
  }

  async function confirmarEnviarAcesso() {
    if (!clientToSendAccess) return
    setSubmitLoading(true)
    try {
      await api.post(`/api/clients/${clientToSendAccess.id}/enviar-acesso-area`)
      setClientToSendAccess(null)
      showSuccess(`Dados de acesso enviados a «${clientToSendAccess.nome}».`)
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao enviar dados de acesso')
    } finally {
      setSubmitLoading(false)
    }
  }

  function toggleClientChecked(id: number) {
    setCheckedClientIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAllSendable() {
    if (allSendableSelected) {
      setCheckedClientIds(new Set())
      return
    }
    setCheckedClientIds(new Set(sendableFilteredClients.map((c) => c.id)))
  }

  async function confirmarEnviarAcessoMassa() {
    if (bulkAccessIds.length === 0) return
    setSubmitLoading(true)
    try {
      const r = await api.post<{ sent: number; failed: number; total: number }>(
        '/api/clients/enviar-acesso-area-bulk',
        { clientIds: bulkAccessIds }
      )
      setBulkAccessOpen(false)
      setCheckedClientIds(new Set())
      if (r.failed === 0) {
        showSuccess(`Dados de acesso enviados a ${r.sent} cliente(s).`)
      } else {
        showWarning(
          `Enviado a ${r.sent}/${r.total}. Falharam ${r.failed} — redefina o PIN em falta ou verifique o WhatsApp.`
        )
      }
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao enviar dados de acesso')
    } finally {
      setSubmitLoading(false)
    }
  }

  async function confirmarRevogarPortal() {
    if (!clientToRevoke) return
    setSubmitLoading(true)
    try {
      await api.patch(`/api/clients/${clientToRevoke.id}`, { portalPin: '' })
      setClients((prev) =>
        prev.map((x) =>
          x.id === clientToRevoke.id
            ? { ...x, areaClienteAtiva: false, portalPinPlain: null }
            : x
        )
      )
      setClientToRevoke(null)
      showSuccess('Acesso à área cliente revogado.')
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao revogar')
    } finally {
      setSubmitLoading(false)
    }
  }

  const openCreate = () => {
    setForm({
      nome: '',
      email: '',
      whatsapp: emptyWhatsapp(),
      password: '',
      role: 'geral',
      alerts: { mode: 'role_default', scopes: defaultAlertScopesForRole('geral') },
    })
    setEditing(null)
    setModal('create')
  }

  const openEdit = (u: UserRow) => {
    const role = u.role === 'admin' ? 'geral' : u.role
    const hasCustom = Array.isArray(u.alertScopes) && u.alertScopes.length > 0
    setForm({
      nome: u.nome,
      email: u.email,
      whatsapp: u.whatsapp ? formatWhatsapp(u.whatsapp) : emptyWhatsapp(),
      password: '',
      role: u.role === 'admin' ? 'geral' : u.role,
      alerts: hasCustom
        ? { mode: 'custom', scopes: u.alertScopes! }
        : { mode: 'role_default', scopes: defaultAlertScopesForRole(role) },
    })
    setEditing(u)
    setModal('edit')
  }

  const openAlertsModal = (u: UserRow) => {
    const hasCustom = Array.isArray(u.alertScopes) && u.alertScopes.length > 0
    setAlertsForm(
      hasCustom
        ? { mode: 'custom', scopes: u.alertScopes! }
        : { mode: 'role_default', scopes: defaultAlertScopesForRole(u.role) }
    )
    setUserForAlerts(u)
  }

  const closeModal = () => {
    setModal(null)
    setEditing(null)
    setForm({
      nome: '',
      email: '',
      whatsapp: emptyWhatsapp(),
      password: '',
      role: 'geral',
      alerts: { mode: 'role_default', scopes: defaultAlertScopesForRole('geral') },
    })
  }

  function buildAlertPayload(alerts: AlertFormState, forCreate = false) {
    if (alerts.mode === 'role_default') {
      return forCreate ? {} : { useRoleAlertDefaults: true }
    }
    if (alerts.scopes.length === 0) return null
    return { alertScopes: alerts.scopes }
  }

  function validateWhatsappOptional(whatsapp: string): boolean {
    const wa = whatsapp.trim()
    const filled = nationalDigitsFromWhatsapp(wa).length > 0
    if (filled && !isWhatsappValid(wa)) {
      showWarning('WhatsApp inválido (+244, +351 ou +55 com número completo).')
      return false
    }
    return true
  }

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.nome.trim() || !form.email.trim() || !form.password) {
      setError('Preencha nome, email e senha.')
      return
    }
    if (!validateWhatsappOptional(form.whatsapp)) return
    const alertPayload = buildAlertPayload(form.alerts, true)
    if (alertPayload === null) {
      showWarning('Seleccione pelo menos uma categoria de alerta.')
      return
    }
    setSubmitLoading(true)
    setError(null)
    api
      .post<UserRow>('/api/users', {
        ...form,
        whatsapp: form.whatsapp?.trim() || undefined,
        nome: form.nome.trim(),
        email: form.email.trim(),
        password: form.password,
        role: form.role,
        ...alertPayload,
      })
      .then(() => {
        showSuccess(`Utilizador «${form.nome.trim()}» criado com sucesso.`)
        closeModal()
        load()
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Erro ao criar'))
      .finally(() => setSubmitLoading(false))
  }

  const handleEdit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!editing || !form.nome.trim() || !form.email.trim()) return
    if (!validateWhatsappOptional(form.whatsapp)) return
    const alertPayload = buildAlertPayload(form.alerts)
    if (alertPayload === null) {
      showWarning('Seleccione pelo menos uma categoria de alerta.')
      return
    }
    setSubmitLoading(true)
    setError(null)
    api
      .patch<UserRow>(`/api/users/${editing.id}`, {
        nome: form.nome.trim(),
        email: form.email.trim(),
        whatsapp: form.whatsapp?.trim() || null,
        role: form.role,
        ...alertPayload,
      })
      .then(() => {
        showSuccess(`Utilizador «${form.nome.trim()}» actualizado.`)
        closeModal()
        load()
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Erro ao guardar'))
      .finally(() => setSubmitLoading(false))
  }

  async function confirmarAlertas() {
    if (!userForAlerts) return
    const alertPayload = buildAlertPayload(alertsForm)
    if (alertPayload === null) {
      showWarning('Seleccione pelo menos uma categoria de alerta.')
      return
    }
    setSubmitLoading(true)
    try {
      await api.patch(`/api/users/${userForAlerts.id}`, alertPayload)
      setUserForAlerts(null)
      load()
      showSuccess('Preferências de alerta actualizadas.')
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao guardar alertas')
    } finally {
      setSubmitLoading(false)
    }
  }

  async function confirmarExcluir() {
    if (!userToDelete) return
    setSubmitLoading(true)
    setError(null)
    try {
      await api.delete(`/api/users/${userToDelete.id}`)
      showSuccess(`Utilizador «${userToDelete.nome}» eliminado.`)
      setUserToDelete(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao eliminar')
    } finally {
      setSubmitLoading(false)
    }
  }

  async function confirmarSuspender() {
    if (!userToSuspender) return
    setSubmitLoading(true)
    setError(null)
    try {
      await api.post(`/api/users/${userToSuspender.id}/suspender`, {})
      showSuccess(`Utilizador «${userToSuspender.nome}» suspenso.`)
      setUserToSuspender(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao suspender')
    } finally {
      setSubmitLoading(false)
    }
  }

  async function confirmarAtivar() {
    if (!userToAtivar) return
    setSubmitLoading(true)
    setError(null)
    try {
      await api.post(`/api/users/${userToAtivar.id}/ativar`, {})
      showSuccess(`Utilizador «${userToAtivar.nome}» activado.`)
      setUserToAtivar(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao ativar')
    } finally {
      setSubmitLoading(false)
    }
  }

  async function confirmarRedefinirSenha() {
    if (!userToResetPassword) return
    const pwd = resetPasswordForm.password.trim()
    const conf = resetPasswordForm.confirm.trim()
    if (!pwd) {
      showWarning('Introduza a nova senha.')
      return
    }
    if (pwd !== conf) {
      showWarning('As senhas não coincidem.')
      return
    }
    if (pwd.length < 6) {
      showWarning('A senha deve ter pelo menos 6 caracteres.')
      return
    }
    setSubmitLoading(true)
    setError(null)
    try {
      await api.patch(`/api/users/${userToResetPassword.id}`, { password: pwd })
      showSuccess(`Senha de «${userToResetPassword.nome}» redefinida.`)
      setUserToResetPassword(null)
      setResetPasswordForm({ password: '', confirm: '' })
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao redefinir senha')
    } finally {
      setSubmitLoading(false)
    }
  }

  if (user && user.role !== 'admin') {
    return <Navigate to="/clientes" replace />
  }

  const isLastAdmin = (u: UserRow) => {
    if (u.role !== 'admin') return false
    return users.filter((x) => x.role === 'admin').length <= 1
  }

  const stats = {
    total: filteredUsers.length,
    administradores: filteredUsers.filter((u) => u.role === 'admin').length,
    operadores: filteredUsers.filter((u) => u.role !== 'admin').length,
    ativos: filteredUsers.filter((u) => (u.status || 'ativo') === 'ativo').length,
    suspensos: filteredUsers.filter((u) => u.status === 'suspenso').length,
  }

  const clientPortalStats = {
    total: filteredClients.length,
    comPortal: filteredClients.filter((c) => c.areaClienteAtiva).length,
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4">
        <PluralPageHeader
          kicker="acessos"
          title="Utilizadores"
          description={
            section === 'operadores'
              ? 'Gestão dos acessos ao painel interno e da área do cliente final (/cliente). Apenas o administrador pode alterar estas definições.'
              : 'Quem pode entrar em /cliente com WhatsApp + PIN. O PIN é definido aqui ou na ficha do cliente em Clientes.'
          }
          actions={
            section === 'operadores' ? (
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                <button
                  type="button"
                  onClick={() => setShowPins((v) => !v)}
                  className={`btn-ghost w-full !py-2.5 !px-5 sm:w-auto ${showPins ? 'bg-white text-black' : ''}`}
                  title={showPins ? 'Ocultar PIN na tabela' : 'Mostrar PIN na tabela'}
                >
                  {showPins ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
                  {showPins ? 'Ocultar PIN' : 'Mostrar PIN'}
                </button>
                <button
                  type="button"
                  onClick={openCreate}
                  className="btn-primary w-full !py-2.5 !px-5 sm:w-auto"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Novo utilizador
                </button>
              </div>
            ) : (
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                <button
                  type="button"
                  onClick={() => setShowPins((v) => !v)}
                  className={`btn-ghost w-full !py-2.5 !px-5 sm:w-auto ${showPins ? 'bg-white text-black' : ''}`}
                  title={showPins ? 'Ocultar PIN na tabela' : 'Mostrar PIN na tabela'}
                >
                  {showPins ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
                  {showPins ? 'Ocultar PIN' : 'Mostrar PIN'}
                </button>
                <Link to="/clientes" className="btn-ghost w-full !py-2.5 !px-5 sm:w-auto">
                  Abrir CRM Clientes
                  <ExternalLink className="ml-2 h-4 w-4" />
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    if (bulkAccessIds.length === 0) {
                      showWarning('Não há clientes com área cliente activa para enviar.')
                      return
                    }
                    if (bulkAccessIds.length > 150) {
                      showWarning('Máximo de 150 destinatários por envio. Refine os filtros.')
                      return
                    }
                    setBulkAccessOpen(true)
                  }}
                  className="btn-primary w-full !py-2.5 !px-5 sm:w-auto"
                >
                  <Send className="mr-2 h-4 w-4" />
                  {selectedSendableIds.length > 0
                    ? `Enviar seleccionados (${selectedSendableIds.length})`
                    : `Enviar a todos (${sendableFilteredClients.length})`}
                </button>
              </div>
            )
          }
        />

        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
          <button
            type="button"
            onClick={() => setSection('operadores')}
            className={`plural-tab w-full sm:w-auto ${section === 'operadores' ? 'plural-tab-active' : ''}`}
          >
            <UserCog className="w-4 h-4 shrink-0" />
            Operadores do painel
          </button>
          <button
            type="button"
            onClick={() => setSection('clientes')}
            className={`plural-tab w-full sm:w-auto ${section === 'clientes' ? 'plural-tab-active' : ''}`}
          >
            <Smartphone className="w-4 h-4 shrink-0" />
            Acesso clientes
          </button>
        </div>

        {section === 'operadores' ? (
          <div className="flex flex-wrap items-center gap-2">
            <PluralStat value={stats.total}>total</PluralStat>
            <PluralStat value={stats.administradores}>administradores</PluralStat>
            <PluralStat value={stats.operadores}>operadores</PluralStat>
            <PluralStat value={stats.ativos}>ativos</PluralStat>
            <PluralStat value={stats.suspensos} strong>
              suspensos
            </PluralStat>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <PluralStat value={clientPortalStats.total}>clientes</PluralStat>
            <PluralStat value={clientPortalStats.comPortal}>com área /cliente ativa</PluralStat>
          </div>
        )}
      </div>

      {error && section === 'operadores' && (
        <div className="mb-4 p-3 bg-red-900/50 text-red-300 rounded-md border border-red-800" role="alert">
          {error}
        </div>
      )}

      {section === 'operadores' && (
        <div className="plural-filter-bar">
          <div className="plural-filter-field">
            <RoveSelect
              compact
              value={operadorFilter.role}
              onChange={(e) => setOperadorFilter((f) => ({ ...f, role: e.target.value }))}
              placeholder="Todos os perfis"
              title="Filtrar por perfil"
            >
              <option value="">Todos os perfis</option>
              <option value="admin">Administrador</option>
              {ROLES_OPERADORES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </RoveSelect>
          </div>
          <div className="plural-filter-field-sm">
            <RoveSelect
              compact
              value={operadorFilter.status}
              onChange={(e) => setOperadorFilter((f) => ({ ...f, status: e.target.value }))}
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
              placeholder="Nome, email ou WhatsApp..."
              value={operadorSearch}
              onChange={(e) => setOperadorSearch(e.target.value)}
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
      )}

      {section === 'operadores' &&
        (loading ? (
          <div className="flex justify-center py-12">
            <div className="animate-spin rounded-full h-10 w-10 border-2 border-accent-500 border-t-transparent" />
          </div>
        ) : (
          <PluralTableShell>
            <table className="plural-table plural-table--cards-md plural-table--dense">
              <thead>
                <tr>
                  <th className="px-4 py-3 text-center text-xs font-medium text-gray-400 uppercase tracking-wide w-12">
                    Nº
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">
                    Utilizador
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">
                    WhatsApp
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">
                    Perfil
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">
                    Estado
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">
                    Alertas
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">
                    Senha
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">
                    Criado em
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-400 uppercase tracking-wide">
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-netflix-border/80">
                {pagedUsers.map((u, idx) => {
                  const roleStyle = ROLE_STYLES[u.role] ?? ROLE_STYLES.geral
                  return (
                    <tr key={u.id} className="hover:bg-netflix-hover/80 transition-colors">
                      <td className="plural-table-cell-num px-4 py-3 text-center text-gray-400 text-sm" data-label="Nº">
                        {(operadorPageClamped - 1) * ROWS_PER_PAGE + idx + 1}
                      </td>
                      <td className="px-4 py-3 text-sm text-white" data-label="Utilizador">
                        <div className="flex flex-col">
                          <span className="font-medium">{u.nome}</span>
                          <span className="text-xs text-gray-400">{u.email}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3" data-label="WhatsApp">
                        <RoveWhatsappLink value={u.whatsapp} />
                      </td>
                      <td className="px-4 py-3" data-label="Perfil">
                        <span
                          className={`inline-flex items-center gap-2 px-2.5 py-1 text-xs font-medium rounded-full ${roleStyle.pill}`}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-white/80" />
                          {roleStyle.label}
                        </span>
                      </td>
                      <td className="px-4 py-3" data-label="Estado">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${
                            (u.status || 'ativo') === 'ativo'
                              ? 'bg-green-900/50 text-green-300'
                              : 'bg-amber-900/50 text-amber-300'
                          }`}
                        >
                          {(u.status || 'ativo') === 'ativo' ? 'Ativo' : 'Suspenso'}
                        </span>
                      </td>
                      <td className="px-4 py-3" data-label="Alertas">
                        <button
                          type="button"
                          onClick={() => openAlertsModal(u)}
                          className="text-left text-xs text-gray-300 hover:text-primary-300 transition-colors"
                          title="Configurar alertas ntfy"
                        >
                          {formatAlertScopesSummary(u.alertScopes, u.role)}
                          {u.alertScopes?.length ? (
                            <span className="block text-[10px] text-gray-500 mt-0.5">Personalizado</span>
                          ) : (
                            <span className="block text-[10px] text-gray-500 mt-0.5">Padrão do perfil</span>
                          )}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-300 font-mono" data-label="Senha">
                        {renderOperadorPassword(u, showPins)}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-400" data-label="Criado em">{formatDate(u.createdAt)}</td>
                      <td className="plural-table-cell-actions px-4 py-3" data-label="Ações">
                        <div className="plural-actions">
                          <button
                            type="button"
                            onClick={() => openAlertsModal(u)}
                            title="Alertas ntfy"
                            className="plural-action"
                          >
                            <Bell className="w-4 h-4" />
                          </button>
                          {(u.status || 'ativo') === 'ativo' && u.role !== 'admin' && !isLastAdmin(u) && (
                            <button
                              type="button"
                              onClick={() => setUserToSuspender(u)}
                              title="Suspender"
                              className="plural-action"
                            >
                              <AlertTriangle className="w-4 h-4" />
                            </button>
                          )}
                          {(u.status || 'ativo') === 'suspenso' && (
                            <button
                              type="button"
                              onClick={() => setUserToAtivar(u)}
                              title="Ativar"
                              className="plural-action"
                            >
                              <CheckCircle className="w-4 h-4" />
                            </button>
                          )}
                          {u.role !== 'admin' && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(u)}
                                title="Editar"
                                className="plural-action"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setUserToResetPassword(u)
                                  setResetPasswordForm({ password: '', confirm: '' })
                                }}
                                title="Redefinir senha"
                                className="plural-action"
                              >
                                <KeyRound className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          {u.role === 'admin' && (
                            <span className="text-gray-500 text-xs italic px-2">(único admin)</span>
                          )}
                          {!isLastAdmin(u) && (
                            <button
                              type="button"
                              onClick={() => setUserToDelete(u)}
                              title="Eliminar"
                              className="plural-action plural-action-danger"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <TablePagination
              totalItems={filteredUsers.length}
              currentPage={operadorPageClamped}
              onPageChange={setTablePage}
            />
          </PluralTableShell>
        ))}

      {section === 'clientes' &&
        (clientsLoading ? (
          <div className="flex justify-center py-12">
            <div className="animate-spin rounded-full h-10 w-10 border-2 border-accent-500 border-t-transparent" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="plural-filter-bar">
              <div className="plural-filter-field-sm">
                <RoveSelect
                  compact
                  value={serviceFilter}
                  onChange={(e) => setServiceFilter(e.target.value as 'todos' | 'iptv' | 'netflix')}
                  placeholder="Todos os serviços"
                  title="Filtrar por serviço"
                >
                  <option value="todos">Todos os serviços</option>
                  <option value="iptv">Clientes IPTV</option>
                  <option value="netflix">Clientes Netflix</option>
                </RoveSelect>
              </div>
              <div className="plural-filter-field">
                <RoveSelect
                  compact
                  value={portalFilter}
                  onChange={(e) => setPortalFilter(e.target.value as 'todos' | 'com' | 'sem')}
                  placeholder="Área cliente"
                  title="Filtrar por área cliente"
                >
                  <option value="todos">Área cliente: todos</option>
                  <option value="com">Com acesso ativo</option>
                  <option value="sem">Sem acesso</option>
                </RoveSelect>
              </div>
              <div className="plural-filter-search">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                <input
                  type="text"
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                  placeholder="Nome ou WhatsApp..."
                  className="plural-input plural-input-sm pl-10"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setClientsLoading(true)
                  api
                    .get<ClientAccessRow[]>('/api/clients?includePortalPin=1')
                    .then(setClients)
                    .catch((e) => showError(e instanceof Error ? e.message : 'Erro ao carregar clientes'))
                    .finally(() => setClientsLoading(false))
                }}
                className="plural-icon-btn"
                title="Atualizar lista"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={toggleSelectAllSendable}
                disabled={sendableFilteredClients.length === 0}
                className="inline-flex w-full items-center justify-center gap-1.5 h-9 px-3 rounded-md border border-netflix-border text-xs text-gray-300 hover:bg-white/5 disabled:opacity-40 sm:w-auto"
              >
                <Users className="w-3.5 h-3.5" />
                {allSendableSelected ? 'Limpar selecção' : 'Seleccionar todos'}
              </button>
              {checkedClientIds.size > 0 ? (
                <span className="text-xs text-gray-400">{checkedClientIds.size} seleccionado(s)</span>
              ) : null}
            </div>
            <PluralTableShell>
              <table className="plural-table plural-table--cards-md plural-table--dense">
                <thead>
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide w-10">
                      <span className="sr-only">Seleccionar</span>
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">Cliente</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">WhatsApp</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">Serviço</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">Estado</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">Área /cliente</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wide">PIN /cliente</th>
                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-400 uppercase tracking-wide">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-netflix-border/80">
                  {pagedClients.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-sm text-gray-500">
                        Nenhum cliente corresponde aos filtros.
                      </td>
                    </tr>
                  ) : (
                    pagedClients.map((c) => (
                      <tr key={c.id} className="hover:bg-netflix-hover/80 transition-colors">
                        <td className="px-4 py-3" data-label="Seleccionar">
                          <input
                            type="checkbox"
                            checked={checkedClientIds.has(c.id)}
                            disabled={!c.areaClienteAtiva || c.status === 'cancelado' || c.status === 'desativado'}
                            onChange={() => toggleClientChecked(c.id)}
                            className="rounded border-netflix-border"
                            aria-label={`Seleccionar ${c.nome}`}
                          />
                        </td>
                        <td className="px-4 py-3 text-sm text-white font-medium" data-label="Cliente">{c.nome}</td>
                        <td className="px-4 py-3" data-label="WhatsApp">
                          <RoveWhatsappLink value={c.whatsapp} />
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-300" data-label="Serviço">{SERVICO_LABEL[c.servico] ?? c.servico}</td>
                        <td className="px-4 py-3" data-label="Estado">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${
                              c.status === 'ativo'
                                ? 'bg-green-900/50 text-green-300'
                                : c.status === 'vencido'
                                  ? 'bg-red-900/50 text-red-300'
                                  : 'bg-gray-700 text-gray-300'
                            }`}
                          >
                            {c.status}
                          </span>
                        </td>
                        <td className="px-4 py-3" data-label="Área /cliente">
                          {c.areaClienteAtiva ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                              <span className="h-2 w-2 rounded-full bg-emerald-400" />
                              Ativo
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-400">
                              <span className="h-2 w-2 rounded-full bg-gray-500" />
                              Desativo
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-300 font-mono" data-label="PIN /cliente">
                          {renderClientPortalPin(c, showPins)}
                        </td>
                        <td className="plural-table-cell-actions px-4 py-3" data-label="Ações">
                          <div className="plural-actions flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                setClientForPin(c)
                                setPinForm({ pin: '', confirm: '' })
                              }}
                              className="plural-action plural-action-label"
                            >
                              <KeyRound className="w-3.5 h-3.5 mr-1" />
                              PIN
                            </button>
                            {c.areaClienteAtiva && c.status !== 'cancelado' && c.status !== 'desativado' && (
                              <button
                                type="button"
                                onClick={() => setClientToSendAccess(c)}
                                className="plural-action plural-action-label"
                              >
                                <Send className="w-3.5 h-3.5 mr-1" />
                                Enviar
                              </button>
                            )}
                            {c.areaClienteAtiva && (
                              <button
                                type="button"
                                onClick={() => setClientToRevoke(c)}
                                className="plural-action plural-action-label"
                              >
                                Revogar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <TablePagination
                totalItems={filteredClients.length}
                currentPage={clientPageClamped}
                onPageChange={setClientTablePage}
              />
            </PluralTableShell>
          </div>
        ))}

      {userToSuspender && (
        <PluralConfirmModal
          onClose={() => setUserToSuspender(null)}
          onConfirm={confirmarSuspender}
          icon={AlertTriangle}
          title="Suspender utilizador"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja suspender <span className="font-medium text-white">{userToSuspender.nome}</span>?
            </>
          }
          detail='O utilizador ficará com estado "Suspenso" e não poderá fazer login até ser ativado novamente.'
          confirmLabel={submitLoading ? 'A suspender…' : 'Suspender'}
          loading={submitLoading}
        />
      )}

      {userToAtivar && (
        <PluralConfirmModal
          onClose={() => setUserToAtivar(null)}
          onConfirm={confirmarAtivar}
          icon={CheckCircle}
          title="Ativar utilizador"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja ativar <span className="font-medium text-white">{userToAtivar.nome}</span>?
            </>
          }
          detail='O utilizador ficará com estado "Ativo" e poderá fazer login novamente.'
          confirmLabel={submitLoading ? 'A ativar…' : 'Ativar'}
          loading={submitLoading}
        />
      )}

      {userToDelete && (
        <PluralConfirmModal
          onClose={() => setUserToDelete(null)}
          onConfirm={confirmarExcluir}
          icon={Trash2}
          tone="danger"
          title="Eliminar utilizador"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja eliminar <span className="font-medium text-white">{userToDelete.nome}</span>?
            </>
          }
          detail="O utilizador deixará de ter acesso ao painel. Esta ação não pode ser revertida."
          confirmLabel={submitLoading ? 'A eliminar…' : 'Eliminar'}
          loading={submitLoading}
        />
      )}

      {userToResetPassword && (
        <PluralConfirmModal
          onClose={() => {
            setUserToResetPassword(null)
            setResetPasswordForm({ password: '', confirm: '' })
          }}
          onConfirm={confirmarRedefinirSenha}
          icon={KeyRound}
          title="Redefinir senha"
          subtitle={userToResetPassword.nome}
          confirmLabel={submitLoading ? 'A guardar…' : 'Redefinir'}
          loading={submitLoading}
          maxWidth="max-w-sm"
        >
          <div className="space-y-4">
            <div>
              <label className="mb-0.5 block text-sm font-medium text-white/70">Nova senha</label>
              <input
                type="password"
                value={resetPasswordForm.password}
                onChange={(e) => setResetPasswordForm((f) => ({ ...f, password: e.target.value }))}
                placeholder="Mín. 6 caracteres"
                className="plural-input"
              />
            </div>
            <div>
              <label className="mb-0.5 block text-sm font-medium text-white/70">Confirmar senha</label>
              <input
                type="password"
                value={resetPasswordForm.confirm}
                onChange={(e) => setResetPasswordForm((f) => ({ ...f, confirm: e.target.value }))}
                placeholder="Repita a senha"
                className="plural-input"
              />
            </div>
          </div>
        </PluralConfirmModal>
      )}

      {clientForPin && (
        <PluralConfirmModal
          onClose={() => {
            setClientForPin(null)
            setPinForm({ pin: '', confirm: '' })
          }}
          onConfirm={confirmarPinCliente}
          icon={KeyRound}
          title="PIN área /cliente"
          subtitle={clientForPin.nome}
          detail="O cliente entra com este WhatsApp no login e o PIN que definir (mín. 4 caracteres). O PIN anterior deixa de ser válido."
          confirmLabel={submitLoading ? 'A guardar…' : 'Guardar PIN'}
          loading={submitLoading}
          maxWidth="max-w-sm"
        >
          <div className="space-y-4">
            <div>
              <label className="mb-0.5 block text-sm font-medium text-white/70">Novo PIN</label>
              <input
                type="password"
                autoComplete="new-password"
                value={pinForm.pin}
                onChange={(e) => setPinForm((f) => ({ ...f, pin: e.target.value }))}
                placeholder="Mín. 4 caracteres"
                className="plural-input"
              />
            </div>
            <div>
              <label className="mb-0.5 block text-sm font-medium text-white/70">Confirmar PIN</label>
              <input
                type="password"
                autoComplete="new-password"
                value={pinForm.confirm}
                onChange={(e) => setPinForm((f) => ({ ...f, confirm: e.target.value }))}
                placeholder="Repita o PIN"
                className="plural-input"
              />
            </div>
          </div>
        </PluralConfirmModal>
      )}

      {clientToSendAccess && (
        <PluralConfirmModal
          onClose={() => !submitLoading && setClientToSendAccess(null)}
          onConfirm={confirmarEnviarAcesso}
          icon={Send}
          title="Enviar dados de acesso"
          subtitle={clientToSendAccess.nome}
          description="Será enviada uma mensagem WhatsApp com o link da área cliente, o WhatsApp de login e o PIN actual."
          confirmLabel={submitLoading ? 'A enviar…' : 'Enviar'}
          loading={submitLoading}
          maxWidth="max-w-sm"
        />
      )}

      {bulkAccessOpen && (
        <PluralConfirmModal
          onClose={() => !submitLoading && setBulkAccessOpen(false)}
          onConfirm={confirmarEnviarAcessoMassa}
          icon={Send}
          title="Enviar dados de acesso"
          subtitle={`${bulkAccessIds.length} cliente(s)`}
          description="Será enviada uma mensagem WhatsApp a cada cliente seleccionado com o link da área cliente, o WhatsApp de login e o PIN actual."
          confirmLabel={submitLoading ? 'A enviar…' : `Enviar a ${bulkAccessIds.length}`}
          loading={submitLoading}
          maxWidth="max-w-sm"
        />
      )}

      {clientToRevoke && (
        <PluralConfirmModal
          onClose={() => setClientToRevoke(null)}
          onConfirm={confirmarRevogarPortal}
          icon={AlertTriangle}
          title="Revogar acesso /cliente"
          subtitle={clientToRevoke.nome}
          description="Remover o PIN impede o login na área do cliente até ser definido um novo PIN."
          confirmLabel={submitLoading ? 'A revogar…' : 'Revogar'}
          loading={submitLoading}
          maxWidth="max-w-sm"
        />
      )}

      {userForAlerts && (
        <PluralConfirmModal
          onClose={() => setUserForAlerts(null)}
          onConfirm={confirmarAlertas}
          icon={Bell}
          title="Alertas ntfy"
          subtitle={userForAlerts.nome}
          confirmLabel={submitLoading ? 'A guardar…' : 'Guardar alertas'}
          loading={submitLoading}
          maxWidth="max-w-lg"
        >
          <AlertScopesEditor
            role={userForAlerts.role}
            value={alertsForm}
            onChange={setAlertsForm}
          />
        </PluralConfirmModal>
      )}

      {modal && (
        <RoveModalOverlay dimClassName="bg-black/70">
          <div className="plural-form-panel">
            <div className="shrink-0 border-b border-white/10 px-5 py-5 sm:px-6">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="plural-confirm-icon">
                    {modal === 'create' ? <Plus className="h-5 w-5" /> : <Edit2 className="h-5 w-5" />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xl font-semibold tracking-tight text-white">
                      {modal === 'create' ? 'Novo utilizador' : 'Editar utilizador'}
                    </h3>
                    <p className="mt-0.5 truncate text-sm text-white/50">
                      {modal === 'edit' && form.nome ? form.nome : 'Acesso ao painel'}
                    </p>
                  </div>
                </div>
                <p className="shrink-0 pt-1 text-sm text-white/45">
                  Campos com <span className="text-accent-500">*</span> são obrigatórios.
                </p>
              </div>
              <div className="mt-4 h-px w-12 bg-accent-500" />
            </div>

            <form
              onSubmit={modal === 'create' ? handleCreate : handleEdit}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="plural-modal-body">
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-0">
                <section className="space-y-3 lg:pr-6">
                  <p className="text-sm font-medium uppercase tracking-wide text-white/45">
                    Dados do utilizador
                  </p>

                  <div>
                    <RoveFormLabel required>Nome</RoveFormLabel>
                    <input
                      type="text"
                      required
                      value={form.nome}
                      onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
                      placeholder="Nome completo"
                      className="plural-input"
                    />
                  </div>

                  <div>
                    <RoveFormLabel required>Email</RoveFormLabel>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="email@exemplo.com"
                      className="plural-input"
                    />
                  </div>

                  <div>
                    <RoveFormLabel>WhatsApp</RoveFormLabel>
                    <WhatsappAoInput
                      value={form.whatsapp}
                      onChange={(whatsapp) => setForm((f) => ({ ...f, whatsapp }))}
                    />
                    <p className="mt-1 text-sm text-white/40">
                      Necessário para contacto / área do cliente (não para alertas do painel).
                    </p>
                  </div>

                  <div>
                    <RoveFormLabel required>Perfil</RoveFormLabel>
                    <RoveSelect
                      required
                      value={form.role}
                      onChange={(e) => {
                        const role = e.target.value
                        setForm((f) => ({
                          ...f,
                          role,
                          alerts:
                            f.alerts.mode === 'role_default'
                              ? { mode: 'role_default', scopes: defaultAlertScopesForRole(role) }
                              : f.alerts,
                        }))
                      }}
                    >
                      {ROLES_OPERADORES.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </RoveSelect>
                  </div>

                  {modal === 'create' ? (
                    <div className="border-t border-netflix-border/60 pt-3">
                      <p className="mb-2.5 text-sm font-medium uppercase tracking-wide text-white/45">
                        Acesso ao painel
                      </p>
                      <div>
                        <RoveFormLabel required>Senha</RoveFormLabel>
                        <input
                          type="password"
                          required
                          autoComplete="new-password"
                          value={form.password}
                          onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                          placeholder="Mín. 6 caracteres"
                          className="plural-input"
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="border-t border-white/10 pt-3 text-sm text-white/45">
                      Para alterar a senha, use a ação &quot;Redefinir senha&quot; na tabela.
                    </p>
                  )}
                </section>

                <section className="space-y-3 border-t border-white/10 pt-6 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                  <div>
                    <p className="text-sm font-medium uppercase tracking-wide text-white/45">
                      Alertas ntfy
                    </p>
                    <p className="mt-0.5 text-sm text-white/40">
                      Categorias de referência. Envio real: tópico ntfy da equipa.
                    </p>
                  </div>
                  <AlertScopesEditor
                    compactHeader
                    role={form.role}
                    value={form.alerts}
                    onChange={(alerts) => setForm((f) => ({ ...f, alerts }))}
                  />
                </section>
                </div>
              </div>

              <div className="flex shrink-0 gap-3 border-t border-white/10 px-5 py-4 sm:px-6">
                <button
                  type="button"
                  onClick={closeModal}
                  className="btn-ghost flex-1 !px-4 !py-2.5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitLoading}
                  className="flex-1 rounded-sm bg-white px-4 py-2.5 text-sm font-medium text-black transition-colors hover:bg-neutral-200 disabled:opacity-50"
                >
                  {submitLoading ? 'A guardar…' : modal === 'create' ? 'Criar utilizador' : 'Guardar'}
                </button>
              </div>
            </form>
          </div>
        </RoveModalOverlay>
      )}
    </div>
  )
}
