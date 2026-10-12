import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Headphones,
  Search,
  Send,
  Wifi,
  WifiOff,
  User,
  MessageSquare,
  QrCode,
  RefreshCw,
  ExternalLink,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Check,
  X,
  Plus,
} from 'lucide-react'
import { api } from '../api/client'
import { useAlert } from '../contexts/AlertContext'
import { useAuth } from '../contexts/AuthContext'
import { RoveSelect } from '../components/RoveSelect'
import { RoveWhatsappLink } from '../components/RoveWhatsappLink'
import { RoveDatePicker } from '../components/RoveDatePicker'
import { ROVE_FORM_INPUT_SM, RoveFormLabel } from '../components/roveFormUi'
import { FinanceiroConfirmModal } from './financeiro/FinanceiroConfirmModal'
import { formatWhatsapp } from '../utils/whatsapp'

interface SupportClient {
  id: number
  nome: string
  whatsapp: string
  servico: string
  plano: string
  status: string
  dataFim: string
  valor?: number
  sala?: { id: number; nome: string } | null
  servidor?: { id: number; nome: string } | null
}

interface WhatsappStatus {
  configured: boolean
  connected: boolean
  awaitingQr?: boolean
  message?: string
  pairUrl?: string
}

interface FollowUpItem {
  id: number
  clientId: number
  dueAt: string
  note: string | null
  status: string
  client?: {
    id: number
    nome: string
    whatsapp: string
    servico: string
    status: string
  }
}

const MAX_MESSAGE_LEN = 2000

const SHORTCUTS: { id: string; label: string; body: string }[] = [
  {
    id: 'saudacao',
    label: 'Saudação',
    body: 'Olá {{nome}}! Em que podemos ajudar?',
  },
  {
    id: 'renovacao',
    label: 'Lembrete renovação',
    body: 'Olá {{nome}}! Passamos para lembrar a renovação da sua subscrição Rove+. Quando puder, confirme o pagamento para manter o acesso sem interrupções.',
  },
  {
    id: 'pagamento',
    label: 'Pedido pagamento',
    body: 'Olá {{nome}}! Ainda não registámos o pagamento da renovação. Assim que pagar, diga-nos para reativarmos/confirmarmos o serviço.',
  },
  {
    id: 'manutencao',
    label: 'Manutenção',
    body: 'Olá {{nome}}! Estamos com uma manutenção temporária no serviço. Pedimos desculpa pelo inconveniente — assim que estiver resolvido avisamos.',
  },
  {
    id: 'credenciais',
    label: 'Credenciais',
    body: 'Olá {{nome}}! As suas credenciais de acesso foram actualizadas. Se precisar de ajuda para entrar, responda a esta mensagem.',
  },
  {
    id: 'contacto',
    label: 'Contactar suporte',
    body: 'Olá {{nome}}! Recebemos o seu pedido. A equipa de suporte vai analisar e responde o mais breve possível.',
  },
]

function formatDate(s: string) {
  try {
    return new Date(s).toLocaleDateString('pt-BR')
  } catch {
    return s
  }
}

function ymd(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1)
}

function endOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0)
}

function tomorrowYmd(): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + 1)
  return ymd(d)
}

function dayKeyFromIso(iso: string): string {
  const d = new Date(iso)
  return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate()))
}

const statusColors: Record<string, string> = {
  ativo: 'bg-green-900/50 text-green-300',
  vencido: 'bg-red-900/50 text-red-300',
  cancelado: 'bg-gray-700 text-gray-300',
}

const WEEKDAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

export default function Suporte() {
  const { user } = useAuth()
  const { showError, showSuccess, showWarning } = useAlert()
  const [tab, setTab] = useState<'mensagens' | 'calendario'>('mensagens')
  const [clients, setClients] = useState<SupportClient[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [searchDebounced, setSearchDebounced] = useState('')
  const [filterServico, setFilterServico] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [waStatus, setWaStatus] = useState<WhatsappStatus | null>(null)
  const [waRefreshing, setWaRefreshing] = useState(false)
  const [waRestarting, setWaRestarting] = useState(false)

  const [monthCursor, setMonthCursor] = useState(() => startOfMonth(new Date()))
  const [followUps, setFollowUps] = useState<FollowUpItem[]>([])
  const [dueItems, setDueItems] = useState<FollowUpItem[]>([])
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [calLoading, setCalLoading] = useState(false)

  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [scheduleClientId, setScheduleClientId] = useState<number | ''>('')
  const [scheduleDue, setScheduleDue] = useState(tomorrowYmd())
  const [scheduleNote, setScheduleNote] = useState('')
  const [scheduleSaving, setScheduleSaving] = useState(false)

  const operadorNetflix = user?.role === 'netflix'
  const operadorIptv = user?.role === 'iptv'

  useEffect(() => {
    const t = window.setTimeout(() => setSearchDebounced(search), 300)
    return () => window.clearTimeout(t)
  }, [search])

  useEffect(() => {
    setLoading(true)
    const params = new URLSearchParams()
    if (searchDebounced.trim()) params.set('q', searchDebounced.trim())
    if (filterServico) params.set('servico', filterServico)
    if (filterStatus) params.set('status', filterStatus)
    api
      .get<SupportClient[]>(`/api/clients?${params}`)
      .then((rows) => setClients(Array.isArray(rows) ? rows : []))
      .catch((e) => {
        setClients([])
        showError(e instanceof Error ? e.message : 'Erro ao carregar clientes')
      })
      .finally(() => setLoading(false))
  }, [searchDebounced, filterServico, filterStatus, showError])

  useEffect(() => {
    api
      .get<WhatsappStatus>('/api/whatsapp/status')
      .then(setWaStatus)
      .catch(() =>
        setWaStatus({
          configured: false,
          connected: false,
          message: 'Não foi possível verificar o WhatsApp.',
        })
      )
  }, [])

  const loadDue = useCallback(async () => {
    try {
      const r = await api.get<{ count: number; items: FollowUpItem[] }>(
        '/api/suporte/follow-ups/due'
      )
      setDueItems(Array.isArray(r.items) ? r.items : [])
    } catch {
      setDueItems([])
    }
  }, [])

  const loadMonth = useCallback(async () => {
    setCalLoading(true)
    try {
      const from = ymd(startOfMonth(monthCursor))
      const to = ymd(endOfMonth(monthCursor))
      const r = await api.get<{ items: FollowUpItem[] }>(
        `/api/suporte/follow-ups?from=${from}&to=${to}`
      )
      setFollowUps(Array.isArray(r.items) ? r.items : [])
    } catch (e) {
      setFollowUps([])
      showError(e instanceof Error ? e.message : 'Erro ao carregar calendário')
    } finally {
      setCalLoading(false)
    }
  }, [monthCursor, showError])

  useEffect(() => {
    void loadDue()
  }, [loadDue])

  useEffect(() => {
    if (tab === 'calendario') void loadMonth()
  }, [tab, loadMonth])

  async function refreshWaStatus() {
    setWaRefreshing(true)
    try {
      const st = await api.get<WhatsappStatus>('/api/whatsapp/status')
      setWaStatus(st)
    } catch {
      setWaStatus({
        configured: false,
        connected: false,
        message: 'Não foi possível verificar o WhatsApp.',
      })
    } finally {
      setWaRefreshing(false)
    }
  }

  async function restartWhatsappApi() {
    if (user?.role !== 'admin') return
    setWaRestarting(true)
    try {
      const r = await api.post<{
        ok: boolean
        pairUrl?: string
        message?: string
        connected?: boolean
      }>('/api/whatsapp/restart', {})
      if (r.pairUrl) {
        window.open(r.pairUrl, '_blank', 'noopener,noreferrer')
      }
      showSuccess(r.message || 'API reiniciada. Escaneie o QR se pedido.')
      await refreshWaStatus()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Falha ao reiniciar a API WhatsApp')
    } finally {
      setWaRestarting(false)
    }
  }

  const selected = useMemo(
    () => clients.find((c) => c.id === selectedId) ?? null,
    [clients, selectedId]
  )

  useEffect(() => {
    if (selectedId != null && !clients.some((c) => c.id === selectedId)) {
      setSelectedId(null)
    }
  }, [clients, selectedId])

  const byDay = useMemo(() => {
    const map = new Map<string, FollowUpItem[]>()
    for (const f of followUps) {
      const key = dayKeyFromIso(f.dueAt)
      const list = map.get(key) ?? []
      list.push(f)
      map.set(key, list)
    }
    return map
  }, [followUps])

  const calendarCells = useMemo(() => {
    const first = startOfMonth(monthCursor)
    // Monday = 0 … Sunday = 6
    const jsDow = (first.getDay() + 6) % 7
    const daysInMonth = endOfMonth(monthCursor).getDate()
    const cells: Array<{ date: Date | null; key: string | null }> = []
    for (let i = 0; i < jsDow; i++) cells.push({ date: null, key: null })
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(monthCursor.getFullYear(), monthCursor.getMonth(), d)
      cells.push({ date, key: ymd(date) })
    }
    while (cells.length % 7 !== 0) cells.push({ date: null, key: null })
    return cells
  }, [monthCursor])

  const dayItems = useMemo(() => {
    if (!selectedDay) return []
    return byDay.get(selectedDay) ?? []
  }, [byDay, selectedDay])

  function applyShortcut(body: string) {
    const text = selected ? body.replace(/\{\{\s*nome\s*\}\}/gi, selected.nome) : body
    setMessage((prev) => (prev.trim() ? `${prev.trim()}\n\n${text}` : text))
  }

  function openConfirm() {
    if (!selected) {
      showWarning('Seleccione um cliente.')
      return
    }
    const trimmed = message.trim()
    if (!trimmed) {
      showWarning('Escreva a mensagem.')
      return
    }
    if (trimmed.length > MAX_MESSAGE_LEN) {
      showWarning(`Mensagem demasiado longa (máx. ${MAX_MESSAGE_LEN}).`)
      return
    }
    if (waStatus && !waStatus.connected) {
      showWarning(waStatus.message || 'WhatsApp não está ligado.')
    }
    setConfirmOpen(true)
  }

  async function confirmarEnvio() {
    if (!selected) return
    setSending(true)
    try {
      await api.post('/api/suporte/send', {
        clientId: selected.id,
        message: message.trim(),
      })
      showSuccess(`Mensagem enviada a ${selected.nome} (com pedido de feedback).`)
      setMessage('')
      setConfirmOpen(false)
      const st = await api.get<WhatsappStatus>('/api/whatsapp/status').catch(() => null)
      if (st) setWaStatus(st)
    } catch (e) {
      const err = e as Error & { pairUrl?: string; hint?: string }
      const msg = err instanceof Error ? err.message : 'Falha ao enviar mensagem'
      showError(err.hint ? `${msg} — ${err.hint}` : msg)
      if (err.pairUrl) {
        window.open(err.pairUrl, '_blank', 'noopener,noreferrer')
      }
    } finally {
      setSending(false)
    }
  }

  function openSchedule(opts?: { clientId?: number; dueAt?: string }) {
    setScheduleClientId(opts?.clientId ?? selectedId ?? '')
    setScheduleDue(opts?.dueAt || tomorrowYmd())
    setScheduleNote('')
    setScheduleOpen(true)
  }

  async function saveSchedule() {
    if (scheduleClientId === '') {
      showWarning('Seleccione o cliente.')
      return
    }
    if (!scheduleDue) {
      showWarning('Indique a data do follow-up.')
      return
    }
    setScheduleSaving(true)
    try {
      await api.post('/api/suporte/follow-ups', {
        clientId: Number(scheduleClientId),
        dueAt: scheduleDue,
        note: scheduleNote.trim() || null,
      })
      showSuccess('Follow-up agendado.')
      setScheduleOpen(false)
      await loadDue()
      if (tab === 'calendario') await loadMonth()
      else {
        setTab('calendario')
        setSelectedDay(scheduleDue)
      }
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao agendar follow-up')
    } finally {
      setScheduleSaving(false)
    }
  }

  async function setFollowUpStatus(id: number, status: 'feito' | 'cancelado' | 'pendente') {
    try {
      await api.patch(`/api/suporte/follow-ups/${id}`, { status })
      showSuccess(
        status === 'feito'
          ? 'Follow-up marcado como feito.'
          : status === 'cancelado'
            ? 'Follow-up cancelado.'
            : 'Follow-up reaberto.'
      )
      await loadDue()
      await loadMonth()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao actualizar follow-up')
    }
  }

  const monthLabel = monthCursor.toLocaleDateString('pt-PT', {
    month: 'long',
    year: 'numeric',
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white flex items-center gap-2">
            <Headphones className="w-7 h-7 text-primary-400" />
            Suporte
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            WhatsApp individual, follow-ups e pedido de feedback em cada envio.
          </p>
        </div>
        <div className="flex flex-col items-stretch sm:items-end gap-2">
          <div
            className={`inline-flex items-center gap-2 rounded-md border px-3 py-2 text-xs ${
              waStatus?.connected
                ? 'border-green-500/40 bg-green-900/20 text-green-300'
                : 'border-amber-500/40 bg-amber-900/20 text-amber-200'
            }`}
          >
            {waStatus?.connected ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
            <span>{waStatus?.message ?? 'A verificar WhatsApp…'}</span>
          </div>
          <div className="flex flex-wrap gap-2 justify-end">
            <button
              type="button"
              onClick={() => void refreshWaStatus()}
              disabled={waRefreshing}
              className="inline-flex items-center gap-1.5 rounded-md border border-netflix-border px-2.5 py-1.5 text-xs text-gray-300 hover:bg-netflix-hover disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${waRefreshing ? 'animate-spin' : ''}`} />
              Actualizar estado
            </button>
            {!waStatus?.connected && waStatus?.pairUrl ? (
              <a
                href={waStatus.pairUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md bg-primary-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-primary-500"
              >
                <QrCode className="w-3.5 h-3.5" />
                Escanear QR
                <ExternalLink className="w-3 h-3 opacity-80" />
              </a>
            ) : null}
            {user?.role === 'admin' && !waStatus?.connected ? (
              <button
                type="button"
                onClick={() => void restartWhatsappApi()}
                disabled={waRestarting}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/50 px-2.5 py-1.5 text-xs text-amber-200 hover:bg-amber-900/30 disabled:opacity-50"
              >
                Reiniciar API
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {dueItems.length > 0 ? (
        <button
          type="button"
          onClick={() => {
            setTab('calendario')
            const first = dueItems[0]
            if (first) setSelectedDay(dayKeyFromIso(first.dueAt))
          }}
          className="w-full text-left rounded-md border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-sm text-amber-100 hover:bg-amber-950/60 transition-colors"
        >
          <p className="font-medium">
            {dueItems.length} follow-up{dueItems.length === 1 ? '' : 's'} para hoje / em atraso
          </p>
          <p className="text-amber-200/90 mt-1 text-xs">
            {dueItems
              .slice(0, 3)
              .map((f) => f.client?.nome ?? `#${f.clientId}`)
              .join(' · ')}
            {dueItems.length > 3 ? ` · +${dueItems.length - 3}` : ''} — abrir calendário
          </p>
        </button>
      ) : null}

      {!waStatus?.connected && waStatus?.configured !== false ? (
        <div className="rounded-md border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-sm text-amber-100">
          <p className="font-medium">WhatsApp desligado na API (Railway)</p>
          <p className="text-amber-200/90 mt-1 text-xs leading-relaxed">
            No telemóvel do número <strong>+244 933623143</strong>: WhatsApp →{' '}
            <strong>Dispositivos ligados</strong> → Ligar dispositivo → escaneie o QR na página que
            abrir. Depois clique em «Actualizar estado».
          </p>
        </div>
      ) : null}

      <div className="inline-flex rounded-md border border-netflix-border p-0.5 bg-netflix-panel/60">
        <button
          type="button"
          onClick={() => setTab('mensagens')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors ${
            tab === 'mensagens'
              ? 'bg-white text-black'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          Mensagens
        </button>
        <button
          type="button"
          onClick={() => setTab('calendario')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors ${
            tab === 'calendario'
              ? 'bg-white text-black'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          <CalendarDays className="w-3.5 h-3.5" />
          Calendário
          {dueItems.length > 0 ? (
            <span className="ml-0.5 inline-flex min-w-[1.1rem] justify-center rounded-full bg-amber-500/90 px-1 text-[10px] text-black">
              {dueItems.length}
            </span>
          ) : null}
        </button>
      </div>

      {tab === 'mensagens' ? (
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 min-h-[28rem]">
        <div className="lg:col-span-2 rounded-md border border-netflix-border bg-netflix-card/80 flex flex-col overflow-hidden">
          <div className="p-3 border-b border-netflix-border space-y-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nome ou WhatsApp…"
                className={`${ROVE_FORM_INPUT_SM} pl-8`}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {!operadorNetflix && !operadorIptv && (
                <RoveSelect
                  compact
                  value={filterServico}
                  onChange={(e) => setFilterServico(e.target.value)}
                  title="Serviço"
                >
                  <option value="">Todos</option>
                  <option value="iptv">IPTV</option>
                  <option value="netflix">Netflix</option>
                </RoveSelect>
              )}
              <div className={!operadorNetflix && !operadorIptv ? undefined : 'col-span-2'}>
                <RoveSelect
                  compact
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  title="Estado"
                >
                  <option value="">Qualquer estado</option>
                  <option value="ativo">Ativo</option>
                  <option value="vencido">Vencido</option>
                  <option value="cancelado">Cancelado</option>
                </RoveSelect>
              </div>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto max-h-[32rem]">
            {loading ? (
              <p className="p-4 text-sm text-gray-500">A carregar…</p>
            ) : clients.length === 0 ? (
              <p className="p-4 text-sm text-gray-500">Nenhum cliente encontrado.</p>
            ) : (
              <ul className="divide-y divide-netflix-border/60">
                {clients.map((c) => {
                  const active = c.id === selectedId
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(c.id)}
                        className={`w-full text-left px-3 py-2.5 transition-colors ${
                          active
                            ? 'bg-primary-600/20 border-l-2 border-primary-500'
                            : 'hover:bg-white/5 border-l-2 border-transparent'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-white truncate">{c.nome}</span>
                          <span
                            className={`shrink-0 inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium ${
                              statusColors[c.status] ?? 'bg-gray-700 text-gray-300'
                            }`}
                          >
                            {c.status}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 mt-0.5 truncate">
                          {c.servico === 'netflix' ? 'Netflix' : 'IPTV'} · {formatWhatsapp(c.whatsapp)}
                        </p>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="lg:col-span-3 rounded-md border border-netflix-border bg-netflix-card/80 flex flex-col overflow-hidden">
          {!selected ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center text-gray-500">
              <MessageSquare className="w-10 h-10 opacity-40" />
              <p className="text-sm">Seleccione um cliente à esquerda para escrever e enviar.</p>
            </div>
          ) : (
            <>
              <div className="p-4 border-b border-netflix-border space-y-2">
                <div className="flex items-start gap-3">
                  <div className="rounded-md bg-primary-600/20 p-2 text-primary-300">
                    <User className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-semibold text-white truncate">{selected.nome}</h2>
                    <RoveWhatsappLink value={selected.whatsapp} compact />
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-400">
                      <span>
                        Serviço:{' '}
                        <span className="text-gray-300">
                          {selected.servico === 'netflix' ? 'Netflix' : 'IPTV'}
                        </span>
                      </span>
                      <span>
                        Plano: <span className="text-gray-300">{selected.plano || '—'}</span>
                      </span>
                      <span>
                        Vencimento:{' '}
                        <span className="text-gray-300">{formatDate(selected.dataFim)}</span>
                      </span>
                      {selected.servidor?.nome && (
                        <span>
                          Servidor: <span className="text-gray-300">{selected.servidor.nome}</span>
                        </span>
                      )}
                      {selected.sala?.nome && (
                        <span>
                          Sala: <span className="text-gray-300">{selected.sala.nome}</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openSchedule({ clientId: selected.id })}
                    className="shrink-0 inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-netflix-border text-xs text-gray-300 hover:bg-white/5 hover:text-white"
                  >
                    <CalendarDays className="w-3.5 h-3.5" />
                    Agendar follow-up
                  </button>
                </div>
              </div>

              <div className="p-4 flex-1 flex flex-col gap-3">
                <div>
                  <RoveFormLabel>Atalhos (inserir no texto)</RoveFormLabel>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {SHORTCUTS.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => applyShortcut(s.body)}
                        className="inline-flex items-center h-7 px-2.5 rounded-md border border-netflix-border text-[11px] text-gray-300 hover:bg-white/5 hover:text-white transition-colors"
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-gray-600 mt-1.5">
                    Use <code className="text-gray-500">{'{{nome}}'}</code> no texto — é substituído
                    pelo nome do cliente no envio.
                  </p>
                </div>

                <div className="flex-1 flex flex-col min-h-[10rem]">
                  <RoveFormLabel required>Mensagem</RoveFormLabel>
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value.slice(0, MAX_MESSAGE_LEN))}
                    rows={8}
                    placeholder={`Olá ${selected.nome}, …`}
                    className={`${ROVE_FORM_INPUT_SM} flex-1 min-h-[10rem] resize-y`}
                  />
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-[11px] text-gray-400 select-none">
                      <input
                        type="checkbox"
                        checked
                        readOnly
                        disabled
                        className="rounded border-netflix-border"
                      />
                      Inclui pedido de feedback (sempre)
                    </label>
                    <p className="text-[10px] text-gray-600 text-right">
                      {message.length}/{MAX_MESSAGE_LEN}
                    </p>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setMessage('')}
                    disabled={!message.trim() || sending}
                    className="h-9 px-3 rounded-md border border-netflix-border text-sm text-gray-400 hover:text-white disabled:opacity-40"
                  >
                    Limpar
                  </button>
                  <button
                    type="button"
                    onClick={openConfirm}
                    disabled={!message.trim() || sending}
                    className="inline-flex items-center gap-2 h-9 px-4 rounded-md bg-primary-600 hover:bg-primary-700 text-sm font-medium text-white disabled:opacity-40"
                  >
                    <Send className="w-4 h-4" />
                    Enviar WhatsApp
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 min-h-[28rem]">
        <div className="lg:col-span-3 rounded-md border border-netflix-border bg-netflix-card/80 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                setMonthCursor(
                  (m) => new Date(m.getFullYear(), m.getMonth() - 1, 1)
                )
              }
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-netflix-border text-gray-300 hover:bg-white/5"
              title="Mês anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h2 className="text-sm font-semibold text-white capitalize">{monthLabel}</h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => openSchedule()}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-netflix-border text-xs text-gray-300 hover:bg-white/5"
              >
                <Plus className="w-3.5 h-3.5" />
                Novo
              </button>
              <button
                type="button"
                onClick={() =>
                  setMonthCursor(
                    (m) => new Date(m.getFullYear(), m.getMonth() + 1, 1)
                  )
                }
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-netflix-border text-gray-300 hover:bg-white/5"
                title="Mês seguinte"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-gray-500 uppercase tracking-wide">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-1">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, idx) => {
              if (!cell.date || !cell.key) {
                return <div key={`e-${idx}`} className="min-h-[3.25rem] rounded-md" />
              }
              const items = byDay.get(cell.key) ?? []
              const pending = items.filter((i) => i.status === 'pendente').length
              const isSelected = selectedDay === cell.key
              const isToday = cell.key === ymd(new Date())
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setSelectedDay(cell.key)}
                  className={`min-h-[3.25rem] rounded-md border p-1.5 text-left transition-colors ${
                    isSelected
                      ? 'border-primary-500 bg-primary-600/20'
                      : 'border-netflix-border/60 hover:bg-white/5'
                  } ${isToday ? 'ring-1 ring-sky-500/50' : ''}`}
                >
                  <span
                    className={`text-xs font-medium ${
                      isToday ? 'text-sky-300' : 'text-gray-300'
                    }`}
                  >
                    {cell.date.getDate()}
                  </span>
                  {pending > 0 ? (
                    <span className="mt-1 block truncate text-[10px] text-amber-300">
                      {pending} pend.
                    </span>
                  ) : items.length > 0 ? (
                    <span className="mt-1 block truncate text-[10px] text-gray-500">
                      {items.length}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
          {calLoading ? (
            <p className="text-xs text-gray-500">A carregar follow-ups…</p>
          ) : null}
        </div>

        <div className="lg:col-span-2 rounded-md border border-netflix-border bg-netflix-card/80 flex flex-col overflow-hidden">
          <div className="p-3 border-b border-netflix-border">
            <h3 className="text-sm font-medium text-white">
              {selectedDay
                ? `Follow-ups · ${formatDate(selectedDay + 'T12:00:00')}`
                : 'Seleccione um dia'}
            </h3>
          </div>
          <div className="flex-1 overflow-y-auto max-h-[28rem] p-3 space-y-2">
            {!selectedDay ? (
              <p className="text-sm text-gray-500">Clique num dia do calendário.</p>
            ) : dayItems.length === 0 ? (
              <div className="space-y-2">
                <p className="text-sm text-gray-500">Sem follow-ups neste dia.</p>
                <button
                  type="button"
                  onClick={() =>
                    openSchedule({
                      clientId: selectedId ?? undefined,
                      dueAt: selectedDay,
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-netflix-border text-xs text-gray-300 hover:bg-white/5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Agendar neste dia
                </button>
              </div>
            ) : (
              dayItems.map((f) => (
                <div
                  key={f.id}
                  className="rounded-md border border-netflix-border/80 bg-netflix-panel/40 p-2.5 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">
                        {f.client?.nome ?? `Cliente #${f.clientId}`}
                      </p>
                      <p className="text-[11px] text-gray-500">
                        {f.client?.servico === 'netflix' ? 'Netflix' : 'IPTV'} ·{' '}
                        <span
                          className={
                            f.status === 'pendente'
                              ? 'text-amber-300'
                              : f.status === 'feito'
                                ? 'text-emerald-300'
                                : 'text-gray-400'
                          }
                        >
                          {f.status}
                        </span>
                      </p>
                    </div>
                    {f.status === 'pendente' ? (
                      <div className="flex gap-1 shrink-0">
                        <button
                          type="button"
                          title="Marcar feito"
                          onClick={() => void setFollowUpStatus(f.id, 'feito')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Cancelar"
                          onClick={() => void setFollowUpStatus(f.id, 'cancelado')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-red-500/40 text-red-300 hover:bg-red-500/20"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                  {f.note ? (
                    <p className="text-xs text-gray-400 whitespace-pre-wrap">{f.note}</p>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(f.clientId)
                      setTab('mensagens')
                    }}
                    className="text-[11px] text-primary-300 hover:text-primary-200"
                  >
                    Abrir em mensagens
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
      )}

      <FinanceiroConfirmModal
        open={confirmOpen}
        onClose={() => !sending && setConfirmOpen(false)}
        onConfirm={confirmarEnvio}
        icon={Send}
        variant="primary"
        title="Enviar mensagem"
        subtitle={
          selected ? (
            <>
              Para <span className="text-white font-medium">{selected.nome}</span>
              <span className="block text-xs text-gray-500 mt-0.5">
                {formatWhatsapp(selected.whatsapp)}
              </span>
            </>
          ) : undefined
        }
        description="A mensagem será enviada pelo WhatsApp da Rove+ (com cabeçalho, rodapé e pedido de feedback)."
        detail={
          message.trim()
            ? message.trim().length > 160
              ? `${message.trim().slice(0, 157)}…`
              : message.trim()
            : undefined
        }
        confirmLabel="Enviar"
        loading={sending}
        maxWidth="max-w-md"
      />

      <FinanceiroConfirmModal
        open={scheduleOpen}
        onClose={() => !scheduleSaving && setScheduleOpen(false)}
        onConfirm={saveSchedule}
        icon={CalendarDays}
        variant="primary"
        title="Agendar follow-up"
        description="Será avisado no dia (e enquanto estiver pendente/atrasado)."
        confirmLabel="Agendar"
        loading={scheduleSaving}
        maxWidth="max-w-md"
      >
        <div className="space-y-3 text-left">
          <div>
            <RoveFormLabel required>Cliente</RoveFormLabel>
            <RoveSelect
              compact
              required
              value={scheduleClientId === '' ? '' : String(scheduleClientId)}
              onChange={(e) =>
                setScheduleClientId(e.target.value ? Number(e.target.value) : '')
              }
            >
              <option value="">Seleccione…</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </RoveSelect>
          </div>
          <div>
            <RoveFormLabel required>Data</RoveFormLabel>
            <RoveDatePicker
              compact
              value={scheduleDue}
              onChange={(v) => setScheduleDue(v || tomorrowYmd())}
              placeholder="Data do follow-up"
            />
          </div>
          <div>
            <RoveFormLabel>Nota</RoveFormLabel>
            <textarea
              value={scheduleNote}
              onChange={(e) => setScheduleNote(e.target.value.slice(0, 500))}
              rows={3}
              className={`${ROVE_FORM_INPUT_SM} resize-y`}
              placeholder="Opcional — lembrete interno"
            />
          </div>
        </div>
      </FinanceiroConfirmModal>
    </div>
  )
}
