import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { RoveModalOverlay } from '../../components/RoveModalOverlay'
import { motion } from 'framer-motion'
import {
  Plus,
  Search,
  RefreshCw,
  Edit2,
  UserPlus,
  Trash2,
  AlertTriangle,
  LayoutGrid,
  Tv,
  Film,
  MessageCircle,
  CheckCircle,
  PowerOff,
  Lock,
  Check,
  Eye,
  EyeOff,
  ChevronDown,
  KeyRound,
} from 'lucide-react'
import { RoveDatePicker } from '../../components/RoveDatePicker'
import { RoveSelect } from '../../components/RoveSelect'
import { WhatsappAoInput } from '../../components/WhatsappAoInput'
import { RoveWhatsappLink } from '../../components/RoveWhatsappLink'
import { mesesPagamentoLabel, RoveFormLabel } from '../../components/roveFormUi'
import { emptyWhatsapp, formatWhatsapp, isWhatsappValid } from '../../utils/whatsapp'
import { api } from '../../api/client'
import { useAuth } from '../../contexts/AuthContext'
import { useAlert } from '../../contexts/AlertContext'
import { TablePagination, ROWS_PER_PAGE } from '../../components/TablePagination'
import { PluralTableShell } from '../../components/PluralTableShell'
import { PluralPageHeader } from '../../components/PluralPageHeader'
import { PluralConfirmModal } from '../../components/PluralConfirmModal'
import { PluralStat } from '../../components/PluralStat'
import { PLANOS_IPTV, PLANOS_NETFLIX, planosActivosIptv, planosActivosNetflix } from '../../lib/planos'
import { usePlanos } from '../../contexts/PlanosContext'
import { mensagemClienteVencido } from '../../lib/supportTemplates'

interface Client {
  id: number
  roveId?: string | null
  nome: string
  whatsapp: string
  localizacao: string | null
  servico: string
  plano: string
  servidorId: number | null
  revendedorId: number | null
  perfil: string | null
  pin?: string | null
  dataInicio: string
  dataFim: string
  valor: number
  inscricaoPaga?: boolean | null
  salaId?: number | null
  sala?: { id: number; nome: string } | null
  status: string
  indicacoes: number
  servidor?: { id: number; nome: string } | null
  revendedor?: { id: number; nome: string } | null
  areaClienteAtiva?: boolean
  iptvAccounts?: IptvAccountRow[]
  iptvAccountsCount?: number
}

interface IptvAccountRow {
  id?: number | null
  label?: string | null
  username: string
  password?: string | null
  passwordSet?: boolean
  mac?: string | null
  m3u?: string | null
  servidorId?: number | null
  servidor?: { id: number; nome: string; status?: string } | null
}

type IptvAccountForm = {
  key: string
  id: number | null
  label: string
  username: string
  password: string
  mac: string
  m3u: string
  servidorId: number | null
  passwordSet?: boolean
}

function emptyIptvAccount(partial?: Partial<IptvAccountForm>): IptvAccountForm {
  return {
    key: `new-${Math.random().toString(36).slice(2, 9)}`,
    id: null,
    label: '',
    username: '',
    password: '',
    mac: '',
    m3u: '',
    servidorId: null,
    ...partial,
  }
}

function accountsFromClient(c: Partial<Client>): IptvAccountForm[] {
  if (Array.isArray(c.iptvAccounts) && c.iptvAccounts.length > 0) {
    return c.iptvAccounts.map((a) =>
      emptyIptvAccount({
        key: a.id ? `id-${a.id}` : undefined,
        id: a.id ?? null,
        label: a.label ?? '',
        username: a.username ?? '',
        password: a.password ?? '',
        mac: a.mac ?? '',
        m3u: a.m3u ?? '',
        servidorId: a.servidorId ?? null,
        passwordSet: a.passwordSet || !!a.password,
      })
    )
  }
  if (c.perfil || (c as { iptvUser?: string }).iptvUser) {
    return [
      emptyIptvAccount({
        username: c.perfil || (c as { iptvUser?: string }).iptvUser || '',
        servidorId: c.servidorId ?? null,
      }),
    ]
  }
  return [emptyIptvAccount()]
}

interface Servidor {
  id: number
  nome: string
  tipo?: string
  status?: string
  totalClientes: number
  servidor?: { id: number; nome: string } | null
}

interface Revendedor {
  id: number
  nome: string
}

interface Sala {
  id: number
  nome: string
  dataFim?: string | null
  totalClientes?: number
  status?: string
}

const statusColors: Record<string, string> = {
  ativo: 'bg-green-900/50 text-green-300',
  vencido: 'bg-red-900/50 text-red-300',
  cancelado: 'bg-gray-700 text-gray-300',
  desativado: 'bg-gray-800 text-gray-400',
}

function planoPredefinido(servico: 'iptv' | 'netflix'): { plano: string; valor: number } {
  const lista = servico === 'netflix' ? planosActivosNetflix() : planosActivosIptv()
  const p = lista[0] || (servico === 'netflix' ? PLANOS_NETFLIX[0] : PLANOS_IPTV[0])
  return { plano: p.id, valor: p.valor }
}

const NEW_CLIENT_INPUT = 'plural-input'

const NEW_CLIENT_INPUT_SM = 'plural-input'

const NEW_CLIENT_LOCKED =
  'flex min-h-[42px] w-full items-center justify-between gap-2 rounded-sm border border-white/15 bg-white/[0.04] px-3 py-2.5 text-sm text-white/90'

const NEW_CLIENT_LOCKED_SM =
  'flex min-h-[42px] w-full items-center justify-between gap-2 rounded-sm border border-white/15 bg-white/[0.04] px-3 py-2.5 text-sm text-white/90'

function LockedFieldBadge({ label = 'Automático' }: { label?: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-white/15 bg-white/[0.06] px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white/70">
      <Lock className="h-3 w-3" />
      {label}
    </span>
  )
}

function RequiredMark() {
  return (
    <span className="text-accent-500 font-normal" aria-hidden>
      {' '}
      *
    </span>
  )
}

function isPlanoValorManual(servico: string | undefined, plano: string | undefined): boolean {
  if (!plano || plano === 'Outro') return true
  const lista = servico === 'netflix' ? PLANOS_NETFLIX : PLANOS_IPTV
  return !lista.some((p) => p.id === plano)
}

function formatDate(s: string) {
  return new Date(s).toLocaleDateString('pt-BR')
}

function daysUntil(date: string) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.ceil((d.getTime() - today.getTime()) / (24 * 60 * 60 * 1000))
}

export default function Clientes() {
  const { user } = useAuth()
  const [searchParams] = useSearchParams()
  const { showError, showWarning, showSuccess } = useAlert()
  usePlanos()
  const role = user?.role
  const operadorNetflix = role === 'netflix'
  const operadorIptv = role === 'iptv'
  const servicoFixo = operadorNetflix ? 'netflix' : operadorIptv ? 'iptv' : null

  const [clients, setClients] = useState<Client[]>([])
  const [servidores, setServidores] = useState<Servidor[]>([])
  const [revendedores, setRevendedores] = useState<Revendedor[]>([])
  const [salas, setSalas] = useState<Sala[]>([])
  const [loading, setLoading] = useState(true)
  const urlStatus = searchParams.get('status')
  const urlVencendo = searchParams.get('vencendo')
  const urlServico = searchParams.get('servico')
  const initialServico =
    servicoFixo ?? (urlServico === 'netflix' || urlServico === 'iptv' ? urlServico : 'iptv')
  const [tab, setTab] = useState<'iptv' | 'netflix'>(initialServico)
  const [filter, setFilter] = useState({
    servico: initialServico,
    servidorId: '',
    revendedorId: '',
    salaId: '' as string,
    status: urlStatus === 'ativo' || urlStatus === 'vencido' || urlStatus === 'cancelado' || urlStatus === 'desativado' ? urlStatus : '',
    vencendo: urlVencendo === 'hoje' || urlVencendo === '3dias' || urlVencendo === '7dias' ? urlVencendo : '',
  })
  const loadSeq = useRef(0)
  const [search, setSearch] = useState('')
  const [searchDebounced, setSearchDebounced] = useState('')
  const [showNetflixPins, setShowNetflixPins] = useState(false)
  const [modal, setModal] = useState<'new' | 'edit' | 'sala' | null>(null)
  const [clientSala, setClientSala] = useState<Client | null>(null)
  const [salaIdSelect, setSalaIdSelect] = useState<number | ''>('')
  const [clientSuspender, setClientSuspender] = useState<Client | null>(null)
  const [clientDesativar, setClientDesativar] = useState<Client | null>(null)
  const [clientReativar, setClientReativar] = useState<Client | null>(null)
  const [clientAvisar, setClientAvisar] = useState<Client | null>(null)
  const [avisarLoading, setAvisarLoading] = useState(false)
  const [clientAcesso, setClientAcesso] = useState<Client | null>(null)
  const [acessoLoading, setAcessoLoading] = useState(false)
  const [clientAtivar, setClientAtivar] = useState<Client | null>(null)
  const [clientToDelete, setClientToDelete] = useState<Client | null>(null)
  const [clientRenovar, setClientRenovar] = useState<Client | null>(null)
  const [renovarMeses, setRenovarMeses] = useState<number | ''>('')
  const [tablePage, setTablePage] = useState(1)
  const servicoInicial = (servicoFixo ?? 'iptv') as 'iptv' | 'netflix'
  const planoInicial = planoPredefinido(servicoInicial)
  const [form, setForm] = useState<
    Partial<Client> & {
      portalPin?: string
      removerPinPortal?: boolean
      iptvAccountsForm?: IptvAccountForm[]
    }
  >({
    nome: '',
    whatsapp: emptyWhatsapp(),
    localizacao: '',
    servico: servicoInicial,
    plano: planoInicial.plano,
    valor: planoInicial.valor,
    dataFim: '',
    portalPin: '',
    removerPinPortal: false,
    iptvAccountsForm: servicoInicial === 'iptv' ? [emptyIptvAccount()] : [],
  })
  /** Accordion: só uma conta IPTV aberta de cada vez (null = todas minimizadas). */
  const [iptvAccountOpenKey, setIptvAccountOpenKey] = useState<string | null>(
    () => form.iptvAccountsForm?.[0]?.key ?? null
  )

  function load(searchQuery = searchDebounced) {
    const seq = ++loadSeq.current
    setLoading(true)
    const params = new URLSearchParams()
    if (filter.servico) params.set('servico', filter.servico)
    if (filter.servidorId) params.set('servidorId', filter.servidorId)
    if (filter.revendedorId) params.set('revendedorId', filter.revendedorId)
    if (filter.salaId) params.set('salaId', filter.salaId)
    if (filter.status) params.set('status', filter.status)
    if (filter.vencendo) params.set('vencendo', filter.vencendo)
    if (showNetflixPins) params.set('includeCredenciais', '1')
    const q = searchQuery.trim()
    if (q) params.set('q', q)
    api
      .get<Client[]>(`/api/clients?${params}`)
      .then((rows) => {
        if (seq !== loadSeq.current) return
        setClients(rows)
      })
      .catch((e) => {
        if (seq !== loadSeq.current) return
        setClients([])
        showError(e instanceof Error ? e.message : 'Erro ao carregar clientes')
      })
      .finally(() => {
        if (seq === loadSeq.current) setLoading(false)
      })
  }

  useEffect(() => {
    const t = window.setTimeout(() => setSearchDebounced(search), 300)
    return () => window.clearTimeout(t)
  }, [search])

  useEffect(() => {
    const status = searchParams.get('status')
    const vencendo = searchParams.get('vencendo')
    const servico = searchParams.get('servico')
    const statusOk = status === 'ativo' || status === 'vencido' || status === 'cancelado' || status === 'desativado'
    const vencendoOk = vencendo === 'hoje' || vencendo === '3dias' || vencendo === '7dias'
    const servicoOk = servico === 'iptv' || servico === 'netflix'
    if (!statusOk && !vencendoOk && !servicoOk) return
    if (servicoOk && !servicoFixo) setTab(servico)
    setFilter((f) => ({
      ...f,
      status: statusOk ? status : f.status,
      vencendo: vencendoOk ? vencendo : f.vencendo,
      servico: servicoOk && !servicoFixo ? servico : f.servico,
    }))
  }, [searchParams, servicoFixo])

  useEffect(() => {
    load()
  }, [filter.servico, filter.servidorId, filter.revendedorId, filter.salaId, filter.status, filter.vencendo, searchDebounced, showNetflixPins])

  useEffect(() => {
    setTablePage(1)
  }, [filter, searchDebounced, tab])

  useEffect(() => {
    if (operadorNetflix) return
    api.get<Servidor[]>('/api/servidores').then((rows) => setServidores(Array.isArray(rows) ? rows : [])).catch(() => setServidores([]))
    api.get<Revendedor[]>('/api/revendedores').then(setRevendedores).catch(() => setRevendedores([]))
  }, [operadorNetflix])

  useEffect(() => {
    if (operadorIptv) return
    api.get<Sala[]>('/api/salas').then((rows) => setSalas((Array.isArray(rows) ? rows : []).filter((s) => s.status !== 'desativado' && s.status !== 'suspenso'))).catch(() => setSalas([]))
  }, [operadorIptv])

  /** Deep link: /clientes?id=123 abre o modal de edição. */
  useEffect(() => {
    const idParam = new URLSearchParams(window.location.search).get('id')
    if (!idParam) return
    const id = Number(idParam)
    if (!Number.isFinite(id) || id <= 0) return
    let cancelled = false
    ;(async () => {
      try {
        const detail = await api.get<Client>(`/api/clients/${id}`)
        if (cancelled) return
        const accounts = accountsFromClient(detail)
        setForm({
          ...detail,
          whatsapp: formatWhatsapp(detail.whatsapp || ''),
          portalPin: '',
          removerPinPortal: false,
          iptvAccountsForm: accounts,
        })
        setIptvAccountOpenKey(accounts[0]?.key ?? null)
        setModal('edit')
        const url = new URL(window.location.href)
        url.searchParams.delete('id')
        window.history.replaceState({}, '', url.pathname + url.search + url.hash)
      } catch (e) {
        if (!cancelled) {
          showError(e instanceof Error ? e.message : 'Cliente do link não encontrado')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const totalTablePages = Math.max(1, Math.ceil(clients.length / ROWS_PER_PAGE))
  const tablePageClamped = Math.min(tablePage, totalTablePages)
  const pagedClientes = clients.slice((tablePageClamped - 1) * ROWS_PER_PAGE, tablePageClamped * ROWS_PER_PAGE)

  const showIptvTab = !operadorNetflix
  const showNetflixTab = !operadorIptv

  function switchTab(newTab: 'iptv' | 'netflix') {
    setTab(newTab)
    setFilter((f) => ({ ...f, servico: newTab }))
    if (newTab !== 'netflix') setShowNetflixPins(false)
  }

  const stats = {
    total: clients.length,
    ativos: clients.filter((c) => c.status === 'ativo' && daysUntil(c.dataFim) >= 0).length,
    vencidos: clients.filter(
      (c) => c.status === 'vencido' || (c.status === 'ativo' && daysUntil(c.dataFim) < 0)
    ).length,
    vencendo: clients.filter((c) => {
      const d = daysUntil(c.dataFim)
      return c.status === 'ativo' && d >= 0 && d <= 7
    }).length,
  }

  function validateNewClient(): string | null {
    if (!(form.nome ?? '').trim()) return 'Nome é obrigatório.'
    if (!isWhatsappValid(form.whatsapp ?? '')) {
      return 'WhatsApp inválido (+244, +351 ou +55 com número completo).'
    }
    if (!(form.portalPin ?? '').trim()) return 'PIN da área cliente é obrigatório.'
    if (String(form.portalPin).trim().length < 4) return 'PIN da área cliente deve ter pelo menos 4 caracteres.'
    if (!form.plano || !String(form.plano).trim()) {
      return form.servico === 'iptv' ? 'Selecione o plano IPTV.' : 'Selecione o plano Netflix.'
    }
    if (isPlanoValorManual(form.servico, form.plano) && (!form.valor || Number(form.valor) <= 0)) {
      return 'Valor mensal é obrigatório.'
    }
    if (form.servico === 'iptv') {
      const accounts = (form.iptvAccountsForm ?? []).filter((a) => a.username.trim())
      if (accounts.length === 0) return 'Adicione pelo menos uma conta IPTV com nome de utilizador.'
      if (!form.dataFim || !String(form.dataFim).trim()) return 'Data fim é obrigatória.'
    }
    if (form.servico === 'netflix') {
      if (!(form.perfil ?? '').trim()) return 'Perfil é obrigatório.'
      if (!(form.pin ?? '').trim()) return 'PIN Netflix é obrigatório.'
      if (!form.dataFim || !String(form.dataFim).trim()) return 'Data fim é obrigatória.'
      if (form.plano === 'Plano Room' && !form.salaId) return 'Selecione a sala (conta) Netflix.'
    }
    return null
  }

  function validateEditClient(): string | null {
    if (!(form.nome ?? '').trim()) return 'Nome é obrigatório.'
    if (!isWhatsappValid(form.whatsapp ?? '')) {
      return 'WhatsApp inválido (+244, +351 ou +55 com número completo).'
    }
    if ((form.portalPin ?? '').trim() && String(form.portalPin).trim().length < 4) {
      return 'PIN da área cliente deve ter pelo menos 4 caracteres.'
    }
    if (!form.plano || !String(form.plano).trim()) {
      return form.servico === 'iptv' ? 'Selecione o plano IPTV.' : 'Selecione o plano Netflix.'
    }
    if (isPlanoValorManual(form.servico, form.plano) && (!form.valor || Number(form.valor) <= 0)) {
      return 'Valor mensal é obrigatório.'
    }
    if (form.servico === 'iptv') {
      const accounts = (form.iptvAccountsForm ?? []).filter((a) => a.username.trim())
      if (accounts.length === 0) return 'Adicione pelo menos uma conta IPTV com nome de utilizador.'
      if (!form.dataFim || !String(form.dataFim).trim()) return 'Data fim é obrigatória.'
    }
    if (form.servico === 'netflix') {
      if (!(form.perfil ?? '').trim()) return 'Perfil é obrigatório.'
      if (!(form.pin ?? '').trim()) return 'PIN Netflix é obrigatório.'
      if (!form.dataFim || !String(form.dataFim).trim()) return 'Data fim é obrigatória.'
      if (form.plano === 'Plano Room' && !form.salaId) return 'Selecione a sala (conta) Netflix.'
    }
    return null
  }

  async function saveClient() {
    if (modal === 'new') {
      const err = validateNewClient()
      if (err) {
        showWarning(err)
        return
      }
    } else {
      const err = validateEditClient()
      if (err) {
        showWarning(err)
        return
      }
    }
    try {
      const nomeCliente = (form.nome ?? '').trim()
      const iptvAccountsPayload =
        form.servico === 'iptv'
          ? (form.iptvAccountsForm ?? [])
              .filter((a) => a.username.trim())
              .map((a, i) => ({
                id: a.id ?? undefined,
                label: a.label.trim() || null,
                username: a.username.trim(),
                password: a.password.trim() || null,
                mac: a.mac.trim() || null,
                m3u: a.m3u.trim() || null,
                servidorId: a.servidorId,
                sortOrder: i,
              }))
          : undefined
      if (modal === 'new') {
        const body: Record<string, unknown> = {
          ...form,
          dataFim: form.dataFim || undefined,
          servidorId: iptvAccountsPayload?.[0]?.servidorId ?? form.servidorId ?? null,
          revendedorId: form.revendedorId || null,
          localizacao: form.localizacao || null,
          salaId: form.salaId ?? null,
          perfil:
            form.servico === 'iptv'
              ? iptvAccountsPayload?.[0]?.username ?? null
              : form.perfil,
        }
        delete body.areaClienteAtiva
        delete body.removerPinPortal
        delete body.iptvAccountsForm
        if (iptvAccountsPayload) body.iptvAccounts = iptvAccountsPayload
        body.portalPin = String(form.portalPin).trim()
        await api.post<Client>('/api/clients', body)
        showSuccess(`Cliente «${nomeCliente}» criado com sucesso.`)
      } else if (form.id) {
        const patch: Record<string, unknown> = { ...form, salaId: form.salaId ?? null }
        delete patch.areaClienteAtiva
        delete patch.removerPinPortal
        delete patch.portalPin
        delete patch.iptvAccountsForm
        if (iptvAccountsPayload) {
          patch.iptvAccounts = iptvAccountsPayload
          patch.perfil = iptvAccountsPayload[0]?.username ?? form.perfil
          patch.servidorId = iptvAccountsPayload[0]?.servidorId ?? null
        }
        if (form.removerPinPortal) patch.portalPin = ''
        else if (form.portalPin?.trim() && form.portalPin.trim().length >= 4) patch.portalPin = form.portalPin.trim()
        await api.patch(`/api/clients/${form.id}`, patch)
        showSuccess(`Cliente «${nomeCliente}» actualizado.`)
      }
      setModal(null)
      {
        const serv = (servicoFixo ?? tab) as 'iptv' | 'netflix'
        const defs = planoPredefinido(serv)
        const nextAccounts = serv === 'iptv' ? [emptyIptvAccount()] : []
        setForm({
          nome: '',
          whatsapp: emptyWhatsapp(),
          localizacao: '',
          servico: serv,
          plano: defs.plano,
          valor: defs.valor,
          dataFim: '',
          revendedorId: null,
          portalPin: '',
          removerPinPortal: false,
          iptvAccountsForm: nextAccounts,
        })
        setIptvAccountOpenKey(nextAccounts[0]?.key ?? null)
      }
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao guardar')
    }
  }

  async function confirmarRenovar() {
    if (!clientRenovar) return
    if (renovarMeses === '') {
      showWarning('Selecione quantos meses estão a ser pagos.')
      return
    }
    const meses = Math.min(24, Math.max(1, renovarMeses))
    try {
      const result = await api.post<{
        creditosWarning?: string
        creditosGastos?: unknown[]
      }>(`/api/clients/${clientRenovar.id}/renovar`, { meses })
      showSuccess(`Renovação de ${meses} mês(es) registada para «${clientRenovar.nome}». A validade actualiza após o pagamento.`)
      if (result?.creditosWarning) {
        showWarning(result.creditosWarning)
      }
      setClientRenovar(null)
      setRenovarMeses('')
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao renovar cliente')
    }
  }

  async function confirmarSuspender() {
    if (!clientSuspender) return
    try {
      await api.post(`/api/clients/${clientSuspender.id}/suspender`)
      showSuccess(`Cliente «${clientSuspender.nome}» suspenso.`)
      setClientSuspender(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro')
    }
  }

  async function confirmarDesativar() {
    if (!clientDesativar) return
    try {
      await api.post(`/api/clients/${clientDesativar.id}/desativar`)
      showSuccess(`Cliente «${clientDesativar.nome}» desativado. Saiu das estatísticas.`)
      setClientDesativar(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao desativar cliente')
    }
  }

  async function confirmarReativar() {
    if (!clientReativar) return
    try {
      await api.post(`/api/clients/${clientReativar.id}/reativar`)
      showSuccess(`Cliente «${clientReativar.nome}» reativado.`)
      setClientReativar(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao reativar cliente')
    }
  }

  async function confirmarAvisar() {
    if (!clientAvisar) return
    setAvisarLoading(true)
    try {
      await api.post(`/api/clients/${clientAvisar.id}/avisar-vencimento`)
      showSuccess(`Mensagem enviada a «${clientAvisar.nome}».`)
      setClientAvisar(null)
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao enviar mensagem')
    } finally {
      setAvisarLoading(false)
    }
  }

  async function confirmarEnviarAcesso() {
    if (!clientAcesso) return
    setAcessoLoading(true)
    try {
      await api.post(`/api/clients/${clientAcesso.id}/enviar-acesso-area`)
      showSuccess(`Dados de acesso enviados a «${clientAcesso.nome}».`)
      setClientAcesso(null)
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao enviar dados de acesso')
    } finally {
      setAcessoLoading(false)
    }
  }

  async function confirmarAtivar() {
    if (!clientAtivar) return
    try {
      await api.post(`/api/clients/${clientAtivar.id}/ativar`)
      showSuccess(`Cliente «${clientAtivar.nome}» reactivado.`)
      setClientAtivar(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro')
    }
  }

  async function atribuirSala() {
    if (!clientSala) return
    try {
      await api.patch(`/api/clients/${clientSala.id}`, { salaId: salaIdSelect === '' ? null : salaIdSelect })
      showSuccess(`Sala atribuída a «${clientSala.nome}».`)
      setModal(null)
      setClientSala(null)
      setSalaIdSelect('')
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao guardar sala')
    }
  }

  async function confirmarExcluir() {
    if (!clientToDelete) return
    try {
      await api.delete(`/api/clients/${clientToDelete.id}`)
      showSuccess(`Cliente «${clientToDelete.nome}» eliminado.`)
      setClientToDelete(null)
      load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro')
    }
  }

  const compactClientForm = false

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
      <PluralPageHeader
        kicker="clientes"
        title="Clientes"
        description="Alterna entre IPTV e Netflix. Filtre por servidor ou revendedor (IPTV), sala (Netflix) e estado."
        actions={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            {tab === 'netflix' && (
              <button
                type="button"
                onClick={() => setShowNetflixPins((v) => !v)}
                className={`btn-ghost w-full !py-2.5 !px-5 sm:w-auto ${
                  showNetflixPins ? 'bg-white text-black' : ''
                }`}
                title={showNetflixPins ? 'Ocultar PIN Netflix na tabela' : 'Mostrar PIN Netflix na tabela'}
              >
                {showNetflixPins ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
                {showNetflixPins ? 'Ocultar PIN' : 'Mostrar PIN'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const defs = planoPredefinido(tab)
                const nextAccounts = tab === 'iptv' ? [emptyIptvAccount()] : []
                setForm({
                  nome: '',
                  whatsapp: emptyWhatsapp(),
                  localizacao: '',
                  servico: tab,
                  plano: defs.plano,
                  valor: defs.valor,
                  dataFim: '',
                  revendedorId: null,
                  portalPin: '',
                  removerPinPortal: false,
                  iptvAccountsForm: nextAccounts,
                })
                setIptvAccountOpenKey(nextAccounts[0]?.key ?? null)
                setModal('new')
              }}
              className="btn-primary w-full !py-2.5 !px-5 sm:w-auto"
            >
              <Plus className="mr-2 h-4 w-4" />
              Novo cliente
            </button>
          </div>
        }
      />

      <div className="plural-toolbar">
        {(showIptvTab || showNetflixTab) && (
          <div className="flex flex-wrap items-center gap-2">
            {showIptvTab && (
              <button
                type="button"
                onClick={() => switchTab('iptv')}
                className={`plural-tab ${tab === 'iptv' ? 'plural-tab-active' : ''}`}
              >
                <Tv className="h-4 w-4 shrink-0" />
                IPTV
              </button>
            )}
            {showNetflixTab && (
              <button
                type="button"
                onClick={() => switchTab('netflix')}
                className={`plural-tab ${tab === 'netflix' ? 'plural-tab-active' : ''}`}
              >
                <Film className="h-4 w-4 shrink-0" />
                NETFLIX
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <PluralStat value={stats.total}>total</PluralStat>
          <PluralStat value={stats.ativos}>ativos</PluralStat>
          <PluralStat value={stats.vencendo}>
            <span className="sm:hidden">a vencer</span>
            <span className="hidden sm:inline">a vencer (7 dias)</span>
          </PluralStat>
          <PluralStat value={stats.vencidos} strong>
            vencidos
          </PluralStat>
        </div>
      </div>

      {/* Barra de filtros */}
      <div className="plural-filter-bar">
        {tab === 'iptv' && (
          <>
            <div className="plural-filter-field sm:w-48">
              <RoveSelect
                compact
                value={filter.servidorId}
                onChange={(e) => setFilter((f) => ({ ...f, servidorId: e.target.value }))}
                placeholder="Todos os servidores"
                title="Filtrar por servidor"
              >
                <option value="">Todos os servidores</option>
                {servidores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.tipo === 'secundario' && s.servidor
                      ? `${s.nome} (Secundário → ${s.servidor.nome})`
                      : s.nome}
                  </option>
                ))}
              </RoveSelect>
            </div>
            <div className="plural-filter-field sm:w-48">
              <RoveSelect
                compact
                value={filter.revendedorId}
                onChange={(e) => setFilter((f) => ({ ...f, revendedorId: e.target.value }))}
                placeholder="Todos os revendedores"
                title="Filtrar por revendedor"
              >
                <option value="">Todos os revendedores</option>
                {revendedores.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nome}
                  </option>
                ))}
              </RoveSelect>
            </div>
          </>
        )}
        {tab === 'netflix' && (
          <div className="plural-filter-field sm:w-48">
            <RoveSelect
              compact
              value={filter.salaId ?? ''}
              onChange={(e) => setFilter((f) => ({ ...f, salaId: e.target.value }))}
              placeholder="Todas as salas"
              title="Filtrar por sala"
            >
              <option value="">Todas as salas</option>
              {salas.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </RoveSelect>
          </div>
        )}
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
            <option value="vencido">Vencido</option>
            <option value="cancelado">Cancelado</option>
            <option value="desativado">Desativado</option>
          </RoveSelect>
        </div>
        <div className="plural-filter-field">
          <RoveSelect
            compact
            value={filter.vencendo}
            onChange={(e) => setFilter((f) => ({ ...f, vencendo: e.target.value }))}
            placeholder="Qualquer vencimento"
            title="Filtrar por vencimento"
          >
            <option value="">Qualquer vencimento</option>
            <option value="hoje">Vence hoje</option>
            <option value="3dias">Vence em 3 dias</option>
            <option value="7dias">Vence em 7 dias</option>
          </RoveSelect>
        </div>
        <div className="plural-filter-search">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
          <input
            type="text"
            placeholder="Nome, WhatsApp, ID ROVE, plano..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="plural-input plural-input-sm pl-10"
          />
        </div>
        <button
          type="button"
          onClick={() => load(search)}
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
            <span className="text-sm">A carregar clientes...</span>
          </div>
        ) : (
          <>
            <table className="plural-table plural-table--cards-md plural-table--dense">
              <thead>
                <tr>
                  <th className="px-4 py-3.5 font-medium w-12 text-center">Nº</th>
                  <th className="px-4 py-3.5 font-medium">Cliente</th>
                  <th className="px-4 py-3.5 font-medium">Contacto</th>
                  {tab === 'netflix' && <th className="px-4 py-3.5 font-medium">Perfil</th>}
                  {tab === 'netflix' && <th className="px-4 py-3.5 font-medium">PIN</th>}
                  <th className="px-4 py-3.5 font-medium">Localização</th>
                  {tab === 'iptv' && (
                    <>
                      <th className="px-4 py-3.5 font-medium">Contas</th>
                      <th className="px-4 py-3.5 font-medium">Servidor</th>
                      <th className="px-4 py-3.5 font-medium">Revendedor</th>
                    </>
                  )}
                  {tab === 'netflix' && <th className="px-4 py-3.5 font-medium">Sala</th>}
                  <th className="px-4 py-3.5 font-medium">Plano</th>
                  {tab === 'iptv' && <th className="px-4 py-3.5 font-medium">Data fim</th>}
                  {tab === 'netflix' && <th className="px-4 py-3.5 font-medium">Data renovação</th>}
                  <th className="px-4 py-3.5 font-medium">Valor</th>
                  <th className="px-4 py-3.5 font-medium">Estado</th>
                  <th className="px-4 py-3.5 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-netflix-border/80 text-gray-200">
                {pagedClientes.map((c, idx) => {
                  const days = daysUntil(c.dataFim)
                  const alert = c.status === 'ativo' && days <= 7 && days >= 0
                  const urgent = c.status === 'ativo' && days <= 3 && days >= 0
                  const expired = c.status === 'ativo' && days < 0
                  const rowNum = (tablePageClamped - 1) * ROWS_PER_PAGE + idx + 1
                  return (
                    <tr
                      key={c.id}
                      className={`hover:bg-netflix-hover/80 transition-colors ${
                        urgent ? 'bg-amber-900/25' : alert ? 'bg-amber-900/15' : expired ? 'bg-red-900/15' : ''
                      }`}
                    >
                      <td className="plural-table-cell-num px-4 py-3 text-center text-gray-400 text-sm" data-label="Nº">{rowNum}</td>
                      <td className="px-4 py-3" data-label="Cliente">
                        <div className="font-medium text-white">{c.nome}</div>
                        <div className="text-xs text-accent-400 mt-0.5">
                          {c.roveId || 'A gerar ID ROVE...'}
                        </div>
                      </td>
                      <td className="px-4 py-3" data-label="Contacto">
                        <RoveWhatsappLink value={c.whatsapp} />
                      </td>
                      {tab === 'netflix' && (
                        <td className="px-4 py-3 text-sm text-gray-300" data-label="Perfil">{c.perfil || '—'}</td>
                      )}
                      {tab === 'netflix' && (
                        <td className="px-4 py-3 text-sm text-gray-300 font-mono" data-label="PIN">
                          {!c.pin && !(c as Client & { pinSet?: boolean }).pinSet
                            ? '—'
                            : showNetflixPins && c.pin
                              ? c.pin
                              : '••••'}
                        </td>
                      )}
                      <td className="px-4 py-3 text-sm text-gray-400" data-label="Localização">{c.localizacao || '—'}</td>
                      {tab === 'iptv' && (
                        <>
                          <td className="px-4 py-3 text-sm text-gray-300" data-label="Contas">
                            {(() => {
                              const n = c.iptvAccountsCount ?? c.iptvAccounts?.length ?? (c.perfil ? 1 : 0)
                              const first =
                                c.iptvAccounts?.[0]?.username || c.perfil || '—'
                              return n > 1 ? (
                                <span>
                                  {first}{' '}
                                  <span className="text-xs text-accent-400">+{n - 1}</span>
                                </span>
                              ) : (
                                first
                              )
                            })()}
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-400" data-label="Servidor">
                            {c.iptvAccounts?.[0]?.servidor?.nome ?? c.servidor?.nome ?? '—'}
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-400" data-label="Revendedor">{c.revendedor?.nome ?? '—'}</td>
                        </>
                      )}
                      {tab === 'netflix' && (
                        <td className="px-4 py-3 text-sm text-gray-400" data-label="Sala">
                          {c.plano === 'Plano Room' ? (c.sala?.nome ?? '—') : '—'}
                        </td>
                      )}
                      <td className="px-4 py-3 text-sm" data-label="Plano">{c.plano}</td>
                      {tab === 'iptv' && (
                        <td className="px-4 py-3" data-label="Data fim">
                          <span className={`text-sm ${urgent ? 'text-amber-300 font-semibold' : alert ? 'text-amber-400 font-medium' : expired ? 'text-red-400 font-medium' : 'text-gray-300'}`}>
                            {formatDate(c.dataFim)}
                            {c.status === 'ativo' && (
                              <span className="text-gray-500 text-xs ml-1">
                                ({days > 0 ? `${days}d` : days === 0 ? 'hoje' : 'vencido'})
                              </span>
                            )}
                          </span>
                        </td>
                      )}
                      {tab === 'netflix' && (
                        <td className="px-4 py-3" data-label="Data renovação">
                          <span className={`text-sm ${urgent ? 'text-amber-300 font-semibold' : alert ? 'text-amber-400 font-medium' : expired ? 'text-red-400 font-medium' : 'text-gray-300'}`}>
                            {formatDate(c.dataFim)}
                            {c.status === 'ativo' && (
                              <span className="text-gray-500 text-xs ml-1">
                                ({days > 0 ? `${days}d` : days === 0 ? 'hoje' : 'vencido'})
                              </span>
                            )}
                          </span>
                        </td>
                      )}
                      <td className="px-4 py-3 text-sm font-medium text-white" data-label="Valor">{Number(c.valor).toFixed(2)} kz</td>
                      <td className="px-4 py-3" data-label="Estado">
                        <span className={`plural-badge ${statusColors[c.status] || 'bg-gray-700 text-gray-300'}`}>
                          {c.status}
                        </span>
                      </td>
                      <td className="plural-table-cell-actions px-4 py-3 relative" data-label="Ações">
                        <div className="plural-actions">
                          {c.status === 'ativo' && c.servico === 'netflix' && c.plano === 'Plano Room' && (
                            <button
                              type="button"
                              onClick={() => {
                                setClientSala(c)
                                setSalaIdSelect(c.salaId ?? '')
                                setModal('sala')
                              }}
                              title="Atribuir sala"
                              className="plural-action"
                            >
                              <LayoutGrid className="w-4 h-4" />
                            </button>
                          )}
                          {c.status === 'ativo' && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const detail = await api.get<Client>(`/api/clients/${c.id}`)
                                  const accounts = accountsFromClient(detail)
                                  setForm({
                                    ...detail,
                                    whatsapp: formatWhatsapp(detail.whatsapp || ''),
                                    portalPin: '',
                                    removerPinPortal: false,
                                    iptvAccountsForm: accounts,
                                  })
                                  setIptvAccountOpenKey(accounts[0]?.key ?? null)
                                  setModal('edit')
                                } catch (e) {
                                  showError(e instanceof Error ? e.message : 'Erro ao carregar cliente')
                                }
                              }}
                              title="Editar"
                              className="plural-action"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          {c.status === 'ativo' && (
                            <button
                              type="button"
                              onClick={() => {
                                setClientRenovar(c)
                                setRenovarMeses('')
                              }}
                              title="Renovar (validade após pagamento)"
                              className="plural-action"
                            >
                              <RefreshCw className="w-4 h-4" />
                            </button>
                          )}
                          {c.status === 'ativo' && (
                            <button
                              type="button"
                              onClick={() => setClientSuspender(c)}
                              title="Suspender"
                              className="plural-action"
                            >
                              <AlertTriangle className="w-4 h-4" />
                            </button>
                          )}
                          {c.areaClienteAtiva && c.status !== 'cancelado' && c.status !== 'desativado' && (
                            <button
                              type="button"
                              onClick={() => setClientAcesso(c)}
                              title="Enviar dados de acesso da área cliente"
                              className="plural-action"
                            >
                              <KeyRound className="w-4 h-4" />
                            </button>
                          )}
                          {c.status !== 'desativado' && c.status !== 'cancelado' && (
                            <button
                              type="button"
                              onClick={() => setClientDesativar(c)}
                              title="Desativar (sai das estatísticas)"
                              className="plural-action"
                            >
                              <PowerOff className="w-4 h-4" />
                            </button>
                          )}
                          {c.status === 'desativado' && (
                            <button
                              type="button"
                              onClick={() => setClientReativar(c)}
                              title="Reativar"
                              className="plural-action"
                            >
                              <CheckCircle className="w-4 h-4" />
                            </button>
                          )}
                          {c.status === 'vencido' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setClientAvisar(c)}
                                title="Enviar mensagem"
                                className="plural-action"
                              >
                                <MessageCircle className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setClientAtivar(c)}
                                title="Ativar"
                                className="plural-action"
                              >
                                <CheckCircle className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setClientToDelete(c)}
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
          <TablePagination
            totalItems={clients.length}
            currentPage={tablePageClamped}
            onPageChange={setTablePage}
          />
          </>
        )}
        {!loading && clients.length === 0 && (
          <div className="p-12 text-center text-gray-400">
            {tab === 'iptv' ? 'Nenhum cliente IPTV encontrado.' : 'Nenhum cliente Netflix encontrado.'} Ajuste os filtros ou adicione um novo cliente.
          </div>
        )}
      </PluralTableShell>

      {clientSuspender && (
        <PluralConfirmModal
          onClose={() => setClientSuspender(null)}
          onConfirm={confirmarSuspender}
          icon={AlertTriangle}
          title="Suspender cliente"
          subtitle={
            <>
              O cliente <span className="font-medium text-white">{clientSuspender.nome}</span> passará a estado{' '}
              <span className="font-medium text-white">vencido</span>.
            </>
          }
          description="Tem a certeza que deseja suspender este cliente?"
          confirmLabel="Suspender"
        />
      )}

      {clientDesativar && (
        <PluralConfirmModal
          onClose={() => setClientDesativar(null)}
          onConfirm={confirmarDesativar}
          icon={PowerOff}
          title="Desativar cliente"
          subtitle={
            <>
              O cliente <span className="font-medium text-white">{clientDesativar.nome}</span> sai das estatísticas.
            </>
          }
          description="O cliente deixa de contar como ativo ou vencido. Pode reativá-lo mais tarde."
          confirmLabel="Desativar"
        />
      )}

      {clientReativar && (
        <PluralConfirmModal
          onClose={() => setClientReativar(null)}
          onConfirm={confirmarReativar}
          icon={CheckCircle}
          title="Reativar cliente"
          subtitle={
            <>
              O cliente <span className="font-medium text-white">{clientReativar.nome}</span> volta às estatísticas.
            </>
          }
          description="Se a data fim ainda não passou, fica ativo. Caso contrário, fica vencido."
          confirmLabel="Reativar"
        />
      )}

      {clientToDelete && (
        <PluralConfirmModal
          onClose={() => setClientToDelete(null)}
          onConfirm={confirmarExcluir}
          icon={Trash2}
          tone="danger"
          title="Excluir cliente"
          maxWidth="max-w-sm"
          description={
            <>
              Tem a certeza que deseja excluir{' '}
              <span className="font-medium text-white">{clientToDelete.nome}</span>
              {clientToDelete.roveId ? <span className="text-white/45"> ({clientToDelete.roveId})</span> : null}?
            </>
          }
          detail={
            <>
              Todos os dados do cliente serão removidos permanentemente. Esta ação não pode ser desfeita.
              {clientToDelete.indicacoes > 0 ? (
                <span className="mt-2 block text-accent-400">
                  Atenção: este cliente tem {clientToDelete.indicacoes}{' '}
                  {clientToDelete.indicacoes === 1 ? 'indicação registada' : 'indicações registadas'}.
                </span>
              ) : null}
            </>
          }
          confirmLabel="Excluir"
        />
      )}

      {clientAvisar && (
        <PluralConfirmModal
          onClose={() => !avisarLoading && setClientAvisar(null)}
          onConfirm={confirmarAvisar}
          icon={MessageCircle}
          title="Enviar mensagem"
          subtitle={<span className="font-medium text-white">{clientAvisar.nome}</span>}
          description="Será enviada uma mensagem WhatsApp a avisar que a subscrição está vencida."
          detail={mensagemClienteVencido(clientAvisar.nome, formatDate(clientAvisar.dataFim))}
          confirmLabel={avisarLoading ? 'A enviar…' : 'Enviar'}
          loading={avisarLoading}
        />
      )}

      {clientAcesso && (
        <PluralConfirmModal
          onClose={() => !acessoLoading && setClientAcesso(null)}
          onConfirm={confirmarEnviarAcesso}
          icon={KeyRound}
          title="Enviar dados de acesso"
          subtitle={<span className="font-medium text-white">{clientAcesso.nome}</span>}
          description="Será enviada uma mensagem WhatsApp com o link da área cliente, o WhatsApp de login e o PIN actual."
          confirmLabel={acessoLoading ? 'A enviar…' : 'Enviar'}
          loading={acessoLoading}
        />
      )}

      {clientAtivar && (
        <PluralConfirmModal
          onClose={() => setClientAtivar(null)}
          onConfirm={confirmarAtivar}
          icon={CheckCircle}
          title="Ativar cliente"
          subtitle={
            <>
              O cliente <span className="font-medium text-white">{clientAtivar.nome}</span> passará a estado{' '}
              <span className="font-medium text-white">ativo</span>.
            </>
          }
          description="Tem a certeza que deseja ativar este cliente?"
          confirmLabel="Ativar"
        />
      )}

      {clientRenovar && (
        <PluralConfirmModal
          onClose={() => {
            setClientRenovar(null)
            setRenovarMeses('')
          }}
          onConfirm={confirmarRenovar}
          icon={RefreshCw}
          title="Renovar cliente"
          subtitle={<span className="font-medium text-white">{clientRenovar.nome}</span>}
          detail="A cobrança fica em aberto. A validade só avança depois do pagamento confirmado."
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
              title="Quantos meses de pagamento atribuir"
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

      {modal === 'sala' && clientSala && (
        <PluralConfirmModal
          onClose={() => {
            setModal(null)
            setClientSala(null)
            setSalaIdSelect('')
          }}
          onConfirm={atribuirSala}
          icon={LayoutGrid}
          title="Atribuir sala"
          subtitle={
            <>
              Cliente: <span className="font-medium text-white">{clientSala.nome}</span>
            </>
          }
          detail="Selecione a conta em que este cliente está no Plano Room."
          confirmLabel="Guardar"
        >
          <div>
            <RoveFormLabel>Sala (conta)</RoveFormLabel>
            <RoveSelect
              value={salaIdSelect === '' ? '' : String(salaIdSelect)}
              onChange={(e) => setSalaIdSelect(e.target.value === '' ? '' : Number(e.target.value))}
              placeholder="Selecione a sala"
              title="Sala Netflix (Plano Room)"
            >
              <option value="">— Nenhuma —</option>
              {salas.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </RoveSelect>
          </div>
        </PluralConfirmModal>
      )}

      {modal && modal !== 'sala' && (
        <RoveModalOverlay dimClassName="bg-black/70">
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="plural-form-panel"
          >
            <div className="shrink-0 border-b border-white/10 px-5 py-5 sm:px-6">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="plural-confirm-icon">
                    {modal === 'new' ? <UserPlus className="h-5 w-5" /> : <Edit2 className="h-5 w-5" />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xl font-semibold tracking-tight text-white">
                      {modal === 'new' ? 'Novo cliente' : 'Editar cliente'}
                    </h3>
                    <p className="mt-0.5 truncate text-sm text-white/50">
                      {modal === 'edit' && form.nome
                        ? form.nome
                        : form.servico === 'netflix'
                          ? 'Netflix'
                          : 'IPTV'}
                    </p>
                  </div>
                </div>
                <p className="shrink-0 pt-1 text-sm text-white/45">
                  Campos com <span className="text-accent-500">*</span> são obrigatórios.
                </p>
              </div>
              <div className="mt-4 h-px w-12 bg-accent-500" />
            </div>

            {(modal === 'new' || modal === 'edit') &&
            (form.servico === 'iptv' || form.servico === 'netflix') ? (
              <div className="plural-modal-body">
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-0">
                <section className="space-y-3 lg:pr-6">
                  <p className="text-sm font-medium uppercase tracking-wide text-white/45">
                    Dados do cliente
                  </p>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-white/75">
                      Nome
                      <RequiredMark />
                    </label>
                    <input
                      type="text"
                      required
                      value={form.nome || ''}
                      onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
                      className={NEW_CLIENT_INPUT_SM}
                      placeholder="Ex: Maria António"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-white/75">
                      WhatsApp
                      <RequiredMark />
                    </label>
                    <WhatsappAoInput
                      value={form.whatsapp || ''}
                      onChange={(whatsapp) => setForm((f) => ({ ...f, whatsapp }))}
                      required
                      aria-required="true"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-white/75">
                      PIN área cliente
                      {modal === 'new' ? (
                        <RequiredMark />
                      ) : (
                        <span className="font-normal text-white/40"> (opcional)</span>
                      )}
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      required={modal === 'new'}
                      value={form.portalPin || ''}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          portalPin: e.target.value,
                          ...(modal === 'edit' ? { removerPinPortal: false } : {}),
                        }))
                      }
                      className={NEW_CLIENT_INPUT_SM}
                      placeholder={
                        modal === 'edit'
                          ? 'Novo PIN, ou vazio para manter'
                          : 'Mín. 4 caracteres'
                      }
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-white/75">
                      Localização
                    </label>
                    <input
                      type="text"
                      value={form.localizacao ?? ''}
                      onChange={(e) => setForm((f) => ({ ...f, localizacao: e.target.value }))}
                      className={NEW_CLIENT_INPUT_SM}
                      placeholder="Ex: Luanda, Benguela..."
                    />
                  </div>
                  {modal === 'edit' && (
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-white/75">
                        Estado
                        <RequiredMark />
                      </label>
                      <RoveSelect
                        required
                        value={form.status || 'ativo'}
                        onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                      >
                        <option value="ativo">Ativo</option>
                        <option value="vencido">Vencido</option>
                        <option value="cancelado">Cancelado</option>
                        <option value="desativado">Desativado</option>
                      </RoveSelect>
                    </div>
                  )}
                  {modal === 'edit' && form.areaClienteAtiva && (
                    <label className="flex cursor-pointer items-center gap-2 text-sm text-white/55">
                      <input
                        type="checkbox"
                        checked={!!form.removerPinPortal}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            removerPinPortal: e.target.checked,
                            portalPin: e.target.checked ? '' : f.portalPin,
                          }))
                        }
                      />
                      Remover acesso à área cliente
                    </label>
                  )}
                </section>

                <section className="space-y-3 border-t border-white/10 pt-6 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                  <p className="text-sm font-medium uppercase tracking-wide text-white/45">
                    {form.servico === 'iptv' ? 'Plano, servidor e pagamento' : 'Plano, sala e pagamento'}
                  </p>
                  <div
                    className={
                      form.servico === 'netflix' ? 'grid grid-cols-1 gap-2 sm:grid-cols-2' : 'space-y-3'
                    }
                  >
                    <div>
                      <label
                        className={`block font-medium text-gray-300 ${compactClientForm ? 'text-xs mb-1' : 'text-sm mb-0.5'}`}
                      >
                        Plano
                        <RequiredMark />
                      </label>
                      {form.servico === 'iptv' ? (
                        <RoveSelect
                          compact={compactClientForm}
                          required
                          value={
                            PLANOS_IPTV.some((p) => p.id === form.plano)
                              ? form.plano!
                              : form.plano
                                ? 'outro'
                                : ''
                          }
                          onChange={(e) => {
                            const v = e.target.value
                            if (v === 'outro') {
                              setForm((f) => ({ ...f, plano: 'Outro', valor: f.valor || 0 }))
                            } else {
                              const p = PLANOS_IPTV.find((x) => x.id === v)
                              if (p) setForm((f) => ({ ...f, plano: p.id, valor: p.valor }))
                            }
                          }}
                        >
                          <option value="" disabled>
                            Selecione o plano IPTV
                          </option>
                          {planosActivosIptv(form.plano).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}{p.ativo === false ? ' (inactivo)' : ''}
                            </option>
                          ))}
                          <option value="outro">Outro (a especificar)</option>
                        </RoveSelect>
                      ) : (
                        <RoveSelect
                          compact={compactClientForm}
                          required
                          value={
                            PLANOS_NETFLIX.some((p) => p.id === form.plano)
                              ? form.plano!
                              : form.plano
                                ? 'outro'
                                : ''
                          }
                          onChange={(e) => {
                            const v = e.target.value
                            if (v === 'outro') {
                              setForm((f) => ({ ...f, plano: 'Outro', valor: f.valor || 0 }))
                            } else {
                              const p = PLANOS_NETFLIX.find((x) => x.id === v)
                              if (p) setForm((f) => ({ ...f, plano: p.id, valor: p.valor }))
                            }
                          }}
                        >
                          <option value="" disabled>
                            Selecione o plano Netflix
                          </option>
                          {planosActivosNetflix(form.plano).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}{p.ativo === false ? ' (inactivo)' : ''}
                            </option>
                          ))}
                          <option value="outro">Outro (a especificar)</option>
                        </RoveSelect>
                      )}
                    </div>
                    {form.servico === 'netflix' && (
                      <div>
                        <label
                          className={`block font-medium text-gray-300 ${compactClientForm ? 'text-xs mb-1' : 'text-sm mb-0.5'}`}
                        >
                          Sala (conta)
                          {form.plano === 'Plano Room' && <RequiredMark />}
                        </label>
                        {form.plano === 'Plano Room' ? (
                          <RoveSelect
                            compact={compactClientForm}
                            required
                            value={form.salaId ?? ''}
                            onChange={(e) => {
                              const v = e.target.value
                              const id = v === '' ? null : Number(v)
                              setForm((f) => ({
                                ...f,
                                salaId: id,
                              }))
                            }}
                          >
                            <option value="">Selecione a sala Netflix</option>
                            {salas.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.nome}
                              </option>
                            ))}
                          </RoveSelect>
                        ) : (
                          <div className={compactClientForm ? NEW_CLIENT_LOCKED_SM : NEW_CLIENT_LOCKED}>
                            <span className="text-gray-400">Disponível apenas no Plano Room</span>
                            <LockedFieldBadge label="Bloqueado" />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  {form.servico === 'iptv' && (
                    <div className={compactClientForm ? 'mt-2.5' : 'mt-4'}>
                      <div>
                        <label
                          className={`block font-medium text-gray-300 ${compactClientForm ? 'text-xs mb-1' : 'text-sm mb-0.5'}`}
                        >
                          Revendedor
                        </label>
                        <RoveSelect
                          compact={compactClientForm}
                          value={form.revendedorId ?? ''}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, revendedorId: e.target.value ? Number(e.target.value) : null }))
                          }
                        >
                          <option value="">Selecione o revendedor (opcional)</option>
                          {revendedores.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.nome}
                            </option>
                          ))}
                        </RoveSelect>
                      </div>
                    </div>
                  )}

                <div className="border-t border-netflix-border/60 pt-3 space-y-3">
                    {form.servico === 'netflix' ? (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className="mb-1.5 block text-sm font-medium text-white/75">
                            Perfil
                            <RequiredMark />
                          </label>
                          <input
                            type="text"
                            required
                            value={form.perfil || ''}
                            onChange={(e) => setForm((f) => ({ ...f, perfil: e.target.value }))}
                            className={NEW_CLIENT_INPUT_SM}
                            placeholder="Ex: nome do perfil Netflix"
                          />
                        </div>
                        <div>
                          <label className="mb-1.5 block text-sm font-medium text-white/75">
                            PIN
                            <RequiredMark />
                          </label>
                          <input
                            type="text"
                            required
                            value={form.pin || ''}
                            onChange={(e) => setForm((f) => ({ ...f, pin: e.target.value }))}
                            className={NEW_CLIENT_INPUT_SM}
                            placeholder="Ex: 1234"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-medium uppercase tracking-wide text-white/45">
                            Contas IPTV
                            <RequiredMark />
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              const next = emptyIptvAccount()
                              setForm((f) => ({
                                ...f,
                                iptvAccountsForm: [...(f.iptvAccountsForm ?? []), next],
                              }))
                              setIptvAccountOpenKey(next.key)
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-white/15 px-2.5 text-sm text-white/75 hover:bg-white/5 hover:text-white"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Adicionar conta
                          </button>
                        </div>
                        {(form.iptvAccountsForm ?? [emptyIptvAccount()]).map((acc, idx) => {
                          const servidoresConta = servidores.filter(
                            (s) =>
                              s.status === 'online' ||
                              s.status == null ||
                              s.id === acc.servidorId
                          )
                          const isOpen = iptvAccountOpenKey === acc.key
                          const summaryBits = [
                            acc.label?.trim() || null,
                            acc.username?.trim() || null,
                            servidoresConta.find((s) => s.id === acc.servidorId)?.nome ?? null,
                          ].filter(Boolean)
                          return (
                            <div
                              key={acc.key}
                              className="rounded-md border border-netflix-border/80 bg-netflix-panel/40 overflow-hidden"
                            >
                              <div className="flex items-center gap-1.5 px-2.5 py-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setIptvAccountOpenKey((prev) =>
                                      prev === acc.key ? null : acc.key
                                    )
                                  }
                                  className="flex min-w-0 flex-1 items-center gap-2 text-left hover:bg-white/[0.03] rounded-md -ml-1 px-1 py-0.5"
                                  aria-expanded={isOpen}
                                >
                                  <ChevronDown
                                    className={`w-4 h-4 shrink-0 text-gray-400 transition-transform ${
                                      isOpen ? 'rotate-0' : '-rotate-90'
                                    }`}
                                  />
                                  <span className="shrink-0 text-sm font-medium text-white/80">
                                    Conta {idx + 1}
                                  </span>
                                  {!isOpen && summaryBits.length > 0 && (
                                    <span className="truncate text-sm text-white/40">
                                      — {summaryBits.join(' · ')}
                                    </span>
                                  )}
                                </button>
                                {(form.iptvAccountsForm?.length ?? 0) > 1 && (
                                  <button
                                    type="button"
                                    title="Remover conta"
                                    onClick={() => {
                                      const next = (form.iptvAccountsForm ?? []).filter(
                                        (a) => a.key !== acc.key
                                      )
                                      setForm((f) => ({ ...f, iptvAccountsForm: next }))
                                      setIptvAccountOpenKey((open) => {
                                        if (open !== acc.key) return open
                                        return (
                                          next[Math.max(0, idx - 1)]?.key ?? next[0]?.key ?? null
                                        )
                                      })
                                    }}
                                    className="plural-action plural-action-danger h-7 min-w-7 shrink-0"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                              {isOpen && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 px-2.5 pb-2.5 border-t border-netflix-border/50 pt-2">
                                <div>
                                  <label className="mb-1 block text-sm font-medium text-white/60">
                                    Etiqueta
                                  </label>
                                  <input
                                    type="text"
                                    value={acc.label}
                                    onChange={(e) => {
                                      const v = e.target.value
                                      setForm((f) => ({
                                        ...f,
                                        iptvAccountsForm: (f.iptvAccountsForm ?? []).map((a) =>
                                          a.key === acc.key ? { ...a, label: v } : a
                                        ),
                                      }))
                                    }}
                                    className={NEW_CLIENT_INPUT_SM}
                                    placeholder="Ex: Casa, TV sala"
                                  />
                                </div>
                                <div>
                                  <label className="mb-1 block text-sm font-medium text-white/60">
                                    Utilizador
                                    <RequiredMark />
                                  </label>
                                  <input
                                    type="text"
                                    required={isOpen}
                                    value={acc.username}
                                    onChange={(e) => {
                                      const v = e.target.value
                                      setForm((f) => ({
                                        ...f,
                                        iptvAccountsForm: (f.iptvAccountsForm ?? []).map((a) =>
                                          a.key === acc.key ? { ...a, username: v } : a
                                        ),
                                      }))
                                    }}
                                    className={NEW_CLIENT_INPUT_SM}
                                    placeholder="Nome de utilizador da linha"
                                  />
                                </div>
                                <div>
                                  <label className="mb-1 block text-sm font-medium text-white/60">
                                    Senha
                                  </label>
                                  <input
                                    type="text"
                                    value={acc.password}
                                    onChange={(e) => {
                                      const v = e.target.value
                                      setForm((f) => ({
                                        ...f,
                                        iptvAccountsForm: (f.iptvAccountsForm ?? []).map((a) =>
                                          a.key === acc.key ? { ...a, password: v } : a
                                        ),
                                      }))
                                    }}
                                    className={NEW_CLIENT_INPUT_SM}
                                    placeholder={
                                      acc.passwordSet && !acc.password
                                        ? '•••• (mantém se vazio)'
                                        : 'Senha IPTV'
                                    }
                                  />
                                </div>
                                <div>
                                  <label className="mb-1 block text-sm font-medium text-white/60">
                                    Servidor
                                  </label>
                                  <RoveSelect
                                    value={acc.servidorId ?? ''}
                                    onChange={(e) => {
                                      const sid = e.target.value ? Number(e.target.value) : null
                                      setForm((f) => ({
                                        ...f,
                                        iptvAccountsForm: (f.iptvAccountsForm ?? []).map((a) =>
                                          a.key === acc.key ? { ...a, servidorId: sid } : a
                                        ),
                                      }))
                                    }}
                                  >
                                    <option value="">Sem servidor</option>
                                    {servidoresConta.map((s) => (
                                      <option key={s.id} value={s.id}>
                                        {s.tipo === 'secundario' && s.servidor
                                          ? `${s.nome} (Sec. → ${s.servidor.nome})`
                                          : s.nome}
                                        {s.status && s.status !== 'online' ? ` (${s.status})` : ''}
                                      </option>
                                    ))}
                                  </RoveSelect>
                                </div>
                                <div>
                                  <label className="mb-1 block text-sm font-medium text-white/60">
                                    MAC
                                  </label>
                                  <input
                                    type="text"
                                    value={acc.mac}
                                    onChange={(e) => {
                                      const v = e.target.value
                                      setForm((f) => ({
                                        ...f,
                                        iptvAccountsForm: (f.iptvAccountsForm ?? []).map((a) =>
                                          a.key === acc.key ? { ...a, mac: v } : a
                                        ),
                                      }))
                                    }}
                                    className={NEW_CLIENT_INPUT_SM}
                                    placeholder="Opcional"
                                  />
                                </div>
                                <div>
                                  <label className="mb-1 block text-sm font-medium text-white/60">
                                    Lista M3U
                                  </label>
                                  <input
                                    type="text"
                                    value={acc.m3u}
                                    onChange={(e) => {
                                      const v = e.target.value
                                      setForm((f) => ({
                                        ...f,
                                        iptvAccountsForm: (f.iptvAccountsForm ?? []).map((a) =>
                                          a.key === acc.key ? { ...a, m3u: v } : a
                                        ),
                                      }))
                                    }}
                                    className={NEW_CLIENT_INPUT_SM}
                                    placeholder="URL M3U (opcional)"
                                  />
                                </div>
                              </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                    {(() => {
                      const valorBloqueado =
                        (form.servico === 'iptv' && PLANOS_IPTV.some((p) => p.id === form.plano)) ||
                        (form.servico === 'netflix' && PLANOS_NETFLIX.some((p) => p.id === form.plano))
                      const valorObrigatorio = isPlanoValorManual(form.servico, form.plano)

                      return (
                    <div className={`grid grid-cols-1 sm:grid-cols-2 ${compactClientForm ? 'gap-2' : 'gap-3'}`}>
                      <div>
                        <label
                          className={`block font-medium text-gray-300 ${compactClientForm ? 'text-xs mb-1' : 'text-sm mb-0.5'}`}
                        >
                          Valor mensal (kz)
                          {valorObrigatorio && <RequiredMark />}
                        </label>
                        {valorBloqueado ? (
                          <div className={compactClientForm ? NEW_CLIENT_LOCKED_SM : NEW_CLIENT_LOCKED}>
                            <span className="font-semibold tabular-nums">
                              {Number(form.valor ?? 0).toLocaleString('pt-PT')} kz
                            </span>
                            <LockedFieldBadge label="Plano" />
                          </div>
                        ) : (
                          <input
                            type="number"
                            step="0.01"
                            required={valorObrigatorio}
                            min={valorObrigatorio ? 0.01 : undefined}
                            value={form.valor ?? ''}
                            onChange={(e) => setForm((f) => ({ ...f, valor: Number(e.target.value) || 0 }))}
                            placeholder="Indique o valor em kz"
                            className={compactClientForm ? NEW_CLIENT_INPUT_SM : NEW_CLIENT_INPUT}
                          />
                        )}
                      </div>
                      <div>
                        <label
                          className={`block font-medium text-gray-300 ${compactClientForm ? 'text-xs mb-1' : 'text-sm mb-0.5'}`}
                        >
                          Data fim
                          <RequiredMark />
                        </label>
                        <RoveDatePicker
                          compact={compactClientForm}
                          allowPastDates={modal === 'edit'}
                          value={form.dataFim ? String(form.dataFim).slice(0, 10) : ''}
                          onChange={(dataFim) => setForm((f) => ({ ...f, dataFim }))}
                          title="Selecione a data de renovação"
                          placeholder="Selecionar data"
                        />
                      </div>
                    </div>
                      )
                    })()}
                    {form.servico === 'netflix' && (() => {
                      const planoNetflix = PLANOS_NETFLIX.find((p) => p.id === form.plano)
                      const valorInscricao = planoNetflix?.inscricao
                      const inscricaoPaga = form.inscricaoPaga === true
                      return (
                        <div>
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={inscricaoPaga}
                            onClick={() => setForm((f) => ({ ...f, inscricaoPaga: !inscricaoPaga }))}
                            className={`flex w-full items-center text-left transition-all ${
                              compactClientForm ? 'gap-2 rounded-md border px-2.5 py-2' : 'gap-3 rounded-md border px-3 py-3'
                            } ${
                              inscricaoPaga
                                ? 'border-primary-500/55 bg-primary-950/45 shadow-[0_0_0_1px_rgba(255,255,255,0.15)]'
                                : 'border-netflix-border/80 bg-netflix-panel/30 hover:border-primary-600/35 hover:bg-netflix-panel/50'
                            }`}
                          >
                            <span
                              className={`flex shrink-0 items-center justify-center rounded-md border-2 transition-colors ${
                                compactClientForm ? 'h-4 w-4' : 'h-5 w-5'
                              } ${
                                inscricaoPaga
                                  ? 'border-primary-500 bg-white text-black'
                                  : 'border-gray-500 bg-transparent'
                              }`}
                            >
                              {inscricaoPaga && (
                                <Check className={compactClientForm ? 'h-3 w-3' : 'h-3.5 w-3.5'} strokeWidth={3} />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className={`block font-medium text-white ${compactClientForm ? 'text-xs' : 'text-sm'}`}>
                                Inscrição já paga?
                              </span>
                              {valorInscricao != null && (
                                <span
                                  className={`mt-0.5 block text-gray-400 ${compactClientForm ? 'text-[10px]' : 'text-xs'}`}
                                >
                                  Valor da inscrição: {valorInscricao.toLocaleString('pt-PT')} Kz
                                </span>
                              )}
                            </span>
                            {inscricaoPaga && (
                              <span className="shrink-0 rounded-full bg-primary-600/25 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary-200">
                                Sim
                              </span>
                            )}
                          </button>
                        </div>
                      )
                    })()}
                </div>
                </section>
                </div>
              </div>
            ) : null}
            <div className="flex shrink-0 gap-3 border-t border-white/10 px-5 py-4 sm:px-6">
              <button
                type="button"
                onClick={() => setModal(null)}
                className="btn-ghost flex-1 !px-4 !py-2.5"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={saveClient}
                className="flex-1 rounded-sm bg-white px-4 py-2.5 text-sm font-medium text-black transition-colors hover:bg-neutral-200"
              >
                Guardar
              </button>
            </div>
          </motion.div>
        </RoveModalOverlay>
      )}
    </motion.div>
  )
}
