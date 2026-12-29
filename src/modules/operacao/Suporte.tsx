import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Search,
  Send,
  Wifi,
  WifiOff,
  User,
  MessageSquare,
  QrCode,
  RefreshCw,
  ExternalLink,
  Power,
  PowerOff,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Check,
  X,
  Plus,
  Users,
  Eye,
  Megaphone,
  ImagePlus,
  Trash2,
  Pencil,
  Save,
  Repeat,
  KeyRound,
} from 'lucide-react'
import { api } from '../../api/client'
import { useAlert } from '../../contexts/AlertContext'
import { useAuth } from '../../contexts/AuthContext'
import { RoveSelect } from '../../components/RoveSelect'
import { RoveWhatsappLink } from '../../components/RoveWhatsappLink'
import { RoveDatePicker } from '../../components/RoveDatePicker'
import { ROVE_FORM_INPUT_SM, RoveFormLabel } from '../../components/roveFormUi'
import { FinanceiroConfirmModal } from '../gestao/financeiro/FinanceiroConfirmModal'
import { formatWhatsapp } from '../../utils/whatsapp'
import {
  SUPPORT_FEEDBACK_PREVIEW,
  SUPPORT_PLACEHOLDERS,
  SUPPORT_TEMPLATES,
  previewSupportTemplate,
} from '../../lib/supportTemplates'
import { PluralPageHeader } from '../../components/PluralPageHeader'
import { SupportRulesPanel } from './SupportRulesPanel'
import { usePlanos } from '../../contexts/PlanosContext'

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
  enabled?: boolean
  connected: boolean
  awaitingQr?: boolean
  message?: string
  pairUrl?: string
  media?: boolean
}

const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

type SupportImageDraft = {
  mimeType: string
  dataUrl: string
  name: string
}

function inferImageMime(file: File): string {
  const raw = (file.type || '').trim().toLowerCase()
  if (raw === 'image/jpg') return 'image/jpeg'
  if (IMAGE_TYPES.includes(raw)) return raw
  const name = (file.name || '').toLowerCase()
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg'
  if (name.endsWith('.png')) return 'image/png'
  if (name.endsWith('.webp')) return 'image/webp'
  return raw
}

function readImageFile(file: File): Promise<SupportImageDraft> {
  const mimeType = inferImageMime(file)
  if (!IMAGE_TYPES.includes(mimeType)) {
    return Promise.reject(new Error('Use uma imagem JPEG, PNG ou WEBP.'))
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return Promise.reject(new Error('Imagem demasiado grande (máx. 4 MB).'))
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      resolve({
        mimeType,
        dataUrl: String(reader.result || ''),
        name: file.name || 'imagem',
      })
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem.'))
    reader.readAsDataURL(file)
  })
}

function imageFileFromClipboard(data: DataTransfer | null): File | null {
  if (!data) return null
  const fromFiles = [...data.files].find((file) => inferImageMime(file) && IMAGE_TYPES.includes(inferImageMime(file)))
  if (fromFiles) return fromFiles
  const item = [...data.items].find((entry) => entry.kind === 'file' && entry.type.startsWith('image/'))
  return item?.getAsFile() ?? null
}

interface FollowUpItem {
  id: number
  clientId: number | null
  kind?: 'cliente' | 'global'
  dueAt: string
  note: string | null
  message?: string | null
  includeFeedback?: boolean
  image?: { mimeType: string; dataUrl: string; name: string } | null
  status: string
  client?: {
    id: number
    nome: string
    whatsapp: string
    servico: string
    status: string
  }
}

function isGlobalFollowUp(f: FollowUpItem) {
  return f.kind === 'global' || f.clientId == null
}

const MAX_MESSAGE_LEN = 2000
const MAX_BULK = 150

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

const DEFAULT_FOLLOW_UP_TIME = '09:00'

function hmFromIso(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return DEFAULT_FOLLOW_UP_TIME
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function formatFollowUpTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })
}

function normalizeTime(value: string): string | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})/)
  if (!match) return null
  const hh = Number(match[1])
  const mm = Number(match[2])
  if (hh > 23 || mm > 59) return null
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

function dueAtLocal(date: string, time: string): string {
  return `${date}T${time}`
}

const FOLLOW_UP_HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const FOLLOW_UP_MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))

function followUpImageDraft(
  image?: FollowUpItem['image']
): SupportImageDraft | null {
  if (!image?.dataUrl) return null
  return {
    mimeType: image.mimeType,
    dataUrl: image.dataUrl,
    name: image.name || 'imagem',
  }
}

function FollowUpImageField({
  image,
  inputRef,
  onPick,
  onClear,
  onError,
}: {
  image: SupportImageDraft | null
  inputRef: { current: HTMLInputElement | null }
  onPick: (image: SupportImageDraft) => void
  onClear: () => void
  onError: (message: string) => void
}) {
  function handleFile(file: File | null | undefined) {
    if (!file) return
    void readImageFile(file)
      .then(onPick)
      .catch((err) => onError(err instanceof Error ? err.message : 'Imagem inválida'))
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <RoveFormLabel>Imagem</RoveFormLabel>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-netflix-border text-xs text-gray-300 hover:bg-white/5 hover:text-white"
        >
          <ImagePlus className="w-3.5 h-3.5" />
          {image ? 'Trocar imagem' : 'Adicionar imagem'}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            handleFile(file)
          }}
        />
      </div>
      {image ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-netflix-border text-xs text-gray-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
              Remover imagem
            </button>
            <span className="text-[11px] text-gray-500 truncate max-w-[12rem]">{image.name}</span>
          </div>
          <img
            src={image.dataUrl}
            alt="Pré-visualização da imagem"
            className="max-h-32 rounded-md border border-netflix-border object-contain bg-black/30"
          />
        </>
      ) : (
        <p className="text-[11px] text-gray-500">JPEG, PNG ou WEBP até 4 MB.</p>
      )}
    </div>
  )
}

function FollowUpTimeFields({
  value,
  onChange,
}: {
  value: string
  onChange: (value: string) => void
}) {
  const normalized = normalizeTime(value) || DEFAULT_FOLLOW_UP_TIME
  const [hh, mm] = normalized.split(':')
  return (
    <div className="flex items-center gap-1">
      <RoveSelect value={hh} onChange={(e) => onChange(`${e.target.value}:${mm}`)}>
        {FOLLOW_UP_HOURS.map((hour) => (
          <option key={hour} value={hour}>
            {hour}
          </option>
        ))}
      </RoveSelect>
      <span className="text-gray-400">:</span>
      <RoveSelect value={mm} onChange={(e) => onChange(`${hh}:${e.target.value}`)}>
        {FOLLOW_UP_MINUTES.map((minute) => (
          <option key={minute} value={minute}>
            {minute}
          </option>
        ))}
      </RoveSelect>
    </div>
  )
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
  usePlanos()
  const [tab, setTab] = useState<'mensagens' | 'global' | 'calendario' | 'regras'>('mensagens')
  const [clients, setClients] = useState<SupportClient[]>([])
  const [globalClients, setGlobalClients] = useState<SupportClient[]>([])
  const [loading, setLoading] = useState(true)
  const [globalLoading, setGlobalLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [searchDebounced, setSearchDebounced] = useState('')
  const [filterServico, setFilterServico] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [checkedIds, setCheckedIds] = useState<Set<number>>(() => new Set())
  const [message, setMessage] = useState('')
  const [attachedImage, setAttachedImage] = useState<SupportImageDraft | null>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const [includeFeedback, setIncludeFeedback] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const [sending, setSending] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [accessConfirmOpen, setAccessConfirmOpen] = useState(false)
  const [accessSending, setAccessSending] = useState(false)
  const [waStatus, setWaStatus] = useState<WhatsappStatus | null>(null)
  const [waRefreshing, setWaRefreshing] = useState(false)
  const [waRestarting, setWaRestarting] = useState(false)
  const [waToggling, setWaToggling] = useState(false)
  const [waDisableOpen, setWaDisableOpen] = useState(false)

  const [monthCursor, setMonthCursor] = useState(() => startOfMonth(new Date()))
  const [followUps, setFollowUps] = useState<FollowUpItem[]>([])
  const [dueItems, setDueItems] = useState<FollowUpItem[]>([])
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [calLoading, setCalLoading] = useState(false)

  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [scheduleKind, setScheduleKind] = useState<'cliente' | 'global'>('cliente')
  const [scheduleClientId, setScheduleClientId] = useState<number | ''>('')
  const [scheduleDue, setScheduleDue] = useState(tomorrowYmd())
  const [scheduleTime, setScheduleTime] = useState(DEFAULT_FOLLOW_UP_TIME)
  const [scheduleNote, setScheduleNote] = useState('')
  const [scheduleMessage, setScheduleMessage] = useState('')
  const [scheduleIncludeFeedback, setScheduleIncludeFeedback] = useState(false)
  const [scheduleImage, setScheduleImage] = useState<SupportImageDraft | null>(null)
  const scheduleImageInputRef = useRef<HTMLInputElement>(null)
  const [scheduleSaving, setScheduleSaving] = useState(false)
  const [followUpToDelete, setFollowUpToDelete] = useState<FollowUpItem | null>(null)
  const [followUpDeleting, setFollowUpDeleting] = useState(false)
  const [editingFollowUpId, setEditingFollowUpId] = useState<number | null>(null)
  const [editDue, setEditDue] = useState('')
  const [editTime, setEditTime] = useState(DEFAULT_FOLLOW_UP_TIME)
  const [editNote, setEditNote] = useState('')
  const [editMessage, setEditMessage] = useState('')
  const [editIncludeFeedback, setEditIncludeFeedback] = useState(false)
  const [editImage, setEditImage] = useState<SupportImageDraft | null>(null)
  const editImageInputRef = useRef<HTMLInputElement>(null)
  const [followUpSaving, setFollowUpSaving] = useState(false)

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
    if (tab !== 'global') return
    setGlobalLoading(true)
    api
      .get<SupportClient[]>('/api/clients')
      .then((rows) => setGlobalClients(Array.isArray(rows) ? rows : []))
      .catch((e) => {
        setGlobalClients([])
        showError(e instanceof Error ? e.message : 'Erro ao carregar clientes')
      })
      .finally(() => setGlobalLoading(false))
  }, [tab, showError])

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

  async function enableWhatsapp() {
    if (user?.role !== 'admin') return
    setWaToggling(true)
    try {
      const r = await api.post<{
        ok: boolean
        pairUrl?: string
        message?: string
        connected?: boolean
        awaitingQr?: boolean
      }>('/api/whatsapp/enable', {})
      if (r.pairUrl && !r.connected) {
        window.open(r.pairUrl, '_blank', 'noopener,noreferrer')
      }
      showSuccess(r.message || 'WhatsApp activado.')
      await refreshWaStatus()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Falha ao activar o WhatsApp')
    } finally {
      setWaToggling(false)
    }
  }

  async function disableWhatsapp() {
    if (user?.role !== 'admin') return
    setWaToggling(true)
    try {
      const r = await api.post<{ ok: boolean; message?: string }>('/api/whatsapp/disable', {})
      setWaDisableOpen(false)
      showSuccess(r.message || 'WhatsApp desactivado.')
      await refreshWaStatus()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Falha ao desactivar o WhatsApp')
    } finally {
      setWaToggling(false)
    }
  }

  const isGlobal = tab === 'global'

  const selected = useMemo(
    () => clients.find((c) => c.id === selectedId) ?? null,
    [clients, selectedId]
  )

  const globalRecipients = useMemo(
    () => globalClients.filter((c) => c.status !== 'cancelado' && c.status !== 'desativado'),
    [globalClients]
  )

  const recipientIds = useMemo(() => {
    if (isGlobal) return globalRecipients.map((c) => c.id)
    if (checkedIds.size > 0) return [...checkedIds]
    if (selectedId != null) return [selectedId]
    return []
  }, [isGlobal, globalRecipients, checkedIds, selectedId])

  const previewClient = isGlobal ? globalRecipients[0] ?? null : selected
  const recipientPool = isGlobal ? globalRecipients : clients

  const allFilteredSelected =
    clients.length > 0 && clients.every((c) => checkedIds.has(c.id))

  useEffect(() => {
    if (selectedId != null && !clients.some((c) => c.id === selectedId)) {
      setSelectedId(null)
    }
    setCheckedIds((prev) => {
      const valid = new Set(clients.map((c) => c.id))
      const next = new Set<number>()
      for (const id of prev) {
        if (valid.has(id)) next.add(id)
      }
      return next.size === prev.size ? prev : next
    })
  }, [clients, selectedId])

  function toggleChecked(id: number) {
    setCheckedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function selectAllFiltered() {
    if (clients.length > MAX_BULK) {
      showWarning(
        `Há ${clients.length} clientes no filtro (máx. ${MAX_BULK}). Refine a pesquisa ou o filtro.`
      )
      return
    }
    setCheckedIds(new Set(clients.map((c) => c.id)))
  }

  function clearSelection() {
    setCheckedIds(new Set())
  }

  function applyTemplate(body: string) {
    setMessage(body)
    setShowPreview(true)
  }

  function insertPlaceholder(token: string) {
    setMessage((prev) => (prev ? `${prev}${prev.endsWith(' ') ? '' : ' '}${token}` : token))
  }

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

  function openConfirm() {
    if (recipientIds.length === 0) {
      showWarning(
        isGlobal
          ? 'Não há clientes activos ou vencidos para a mensagem global.'
          : 'Seleccione pelo menos um cliente (checkbox ou lista).'
      )
      return
    }
    if (recipientIds.length > MAX_BULK) {
      showWarning(`Máximo de ${MAX_BULK} destinatários por envio.`)
      return
    }
    const trimmed = message.trim()
    if (!trimmed) {
      showWarning('Escreva a mensagem ou escolha uma mensagem pronta.')
      return
    }
    if (trimmed.length > MAX_MESSAGE_LEN) {
      showWarning(`Mensagem demasiado longa (máx. ${MAX_MESSAGE_LEN}).`)
      return
    }
    if (waStatus && waStatus.enabled === false) {
      showWarning('WhatsApp desactivado no painel. Os envios estão bloqueados.')
    } else if (waStatus && !waStatus.connected) {
      showWarning(waStatus.message || 'WhatsApp não está ligado.')
    }
    setConfirmOpen(true)
  }

  async function confirmarEnvio() {
    if (recipientIds.length === 0) return
    setSending(true)
    try {
      if (!isGlobal && recipientIds.length === 1) {
        await api.post('/api/suporte/send', {
          clientId: recipientIds[0],
          message: message.trim(),
          image: attachedImage
            ? { mimeType: attachedImage.mimeType, data: attachedImage.dataUrl }
            : undefined,
          includeFeedback,
        })
        const nome =
          clients.find((c) => c.id === recipientIds[0])?.nome ?? 'cliente'
        showSuccess(
          includeFeedback
            ? `Mensagem enviada a ${nome} (com pedido de feedback).`
            : `Mensagem enviada a ${nome}.`
        )
      } else {
        const allFiltered =
          checkedIds.size > 0 &&
          clients.length > 0 &&
          clients.every((c) => checkedIds.has(c.id)) &&
          checkedIds.size === clients.length
        const r = await api.post<{
          sent: number
          failed: number
          total: number
        }>('/api/suporte/send-bulk', {
          message: message.trim(),
          image: attachedImage
            ? { mimeType: attachedImage.mimeType, data: attachedImage.dataUrl }
            : undefined,
          includeFeedback,
          ...(isGlobal
            ? { global: true }
            : allFiltered
              ? {
                  selectAll: true,
                  filters: {
                    servico: filterServico || undefined,
                    status: filterStatus || undefined,
                    q: searchDebounced.trim() || undefined,
                  },
                }
              : { clientIds: recipientIds }),
        })
        if (r.failed === 0) {
          showSuccess(
            isGlobal
              ? includeFeedback
                ? `Mensagem global enviada a ${r.sent} cliente(s) (com pedido de feedback).`
                : `Mensagem global enviada a ${r.sent} cliente(s).`
              : includeFeedback
                ? `Enviado a ${r.sent} cliente(s) (com pedido de feedback).`
                : `Enviado a ${r.sent} cliente(s).`
          )
        } else {
          showWarning(
            `Enviado a ${r.sent}/${r.total}. Falharam ${r.failed} — verifique o WhatsApp.`
          )
        }
      }
      setMessage('')
      setAttachedImage(null)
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

  function openAccessConfirm() {
    if (recipientIds.length === 0) {
      showWarning(
        isGlobal
          ? 'Não há clientes activos ou vencidos para enviar os dados de acesso.'
          : 'Seleccione pelo menos um cliente (checkbox ou lista).'
      )
      return
    }
    if (recipientIds.length > MAX_BULK) {
      showWarning(`Máximo de ${MAX_BULK} destinatários por envio.`)
      return
    }
    if (waStatus && waStatus.enabled === false) {
      showWarning('WhatsApp desactivado no painel. Os envios estão bloqueados.')
    } else if (waStatus && !waStatus.connected) {
      showWarning(waStatus.message || 'WhatsApp não está ligado.')
    }
    setAccessConfirmOpen(true)
  }

  async function confirmarEnvioAcesso() {
    if (recipientIds.length === 0) return
    setAccessSending(true)
    try {
      if (recipientIds.length === 1) {
        const nome = recipientPool.find((c) => c.id === recipientIds[0])?.nome ?? 'cliente'
        await api.post(`/api/clients/${recipientIds[0]}/enviar-acesso-area`)
        showSuccess(`Dados de acesso enviados a ${nome}.`)
      } else {
        const r = await api.post<{ sent: number; failed: number; total: number }>(
          '/api/clients/enviar-acesso-area-bulk',
          { clientIds: recipientIds }
        )
        if (r.failed === 0) {
          showSuccess(`Dados de acesso enviados a ${r.sent} cliente(s).`)
        } else {
          showWarning(
            `Enviado a ${r.sent}/${r.total}. Falharam ${r.failed} — redefina o PIN em falta ou verifique o WhatsApp.`
          )
        }
      }
      setAccessConfirmOpen(false)
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao enviar dados de acesso')
    } finally {
      setAccessSending(false)
    }
  }

  const previewText = useMemo(() => {
    if (!message.trim()) return ''
    const personalized = previewSupportTemplate(message, {
      nome: previewClient?.nome,
      plano: previewClient?.plano,
      servico: previewClient?.servico,
      dataFim: previewClient?.dataFim ? formatDate(previewClient.dataFim) : undefined,
      whatsapp: previewClient?.whatsapp,
      valor: previewClient?.valor,
      areaUrl: `${window.location.origin}/cliente`,
    })
    if (!includeFeedback) return personalized
    if (personalized.includes('Como correu este atendimento')) return personalized
    return `${personalized}\n\n${SUPPORT_FEEDBACK_PREVIEW}`
  }, [message, previewClient, includeFeedback])

  function openSchedule(opts?: {
    clientId?: number
    dueAt?: string
    kind?: 'cliente' | 'global'
    message?: string
    includeFeedback?: boolean
  }) {
    const kind = opts?.kind ?? 'cliente'
    setScheduleKind(kind)
    setScheduleClientId(kind === 'global' ? '' : opts?.clientId ?? selectedId ?? '')
    setScheduleDue(opts?.dueAt || tomorrowYmd())
    setScheduleTime(DEFAULT_FOLLOW_UP_TIME)
    setScheduleNote('')
    setScheduleMessage(opts?.message ?? (kind === 'global' ? message : ''))
    setScheduleIncludeFeedback(opts?.includeFeedback ?? (kind === 'global' ? includeFeedback : false))
    setScheduleImage(null)
    setScheduleOpen(true)
  }

  function openScheduledFollowUp(f: FollowUpItem) {
    setMessage(f.message || '')
    setIncludeFeedback(f.includeFeedback === true)
    setAttachedImage(followUpImageDraft(f.image))
    setShowPreview(true)
    if (isGlobalFollowUp(f)) {
      setTab('global')
      return
    }
    if (f.clientId != null) setSelectedId(f.clientId)
    setTab('mensagens')
  }

  function attachImageFile(file: File | null | undefined) {
    if (!file) return
    void readImageFile(file)
      .then((img) => {
        setAttachedImage(img)
        setShowPreview(true)
      })
      .catch((err) => showError(err instanceof Error ? err.message : 'Imagem inválida'))
  }

  async function saveSchedule() {
    if (scheduleKind === 'cliente' && scheduleClientId === '') {
      showWarning('Seleccione o cliente.')
      return
    }
    if (scheduleKind === 'global' && !scheduleMessage.trim()) {
      showWarning('Escreva a mensagem global.')
      return
    }
    if (!scheduleDue) {
      showWarning('Indique a data do follow-up.')
      return
    }
    const time = normalizeTime(scheduleTime)
    if (!time) {
      showWarning('Indique a hora do follow-up.')
      return
    }
    setScheduleSaving(true)
    try {
      await api.post('/api/suporte/follow-ups', {
        kind: scheduleKind,
        clientId: scheduleKind === 'cliente' ? Number(scheduleClientId) : undefined,
        dueAt: dueAtLocal(scheduleDue, time),
        note: scheduleNote.trim() || null,
        message: scheduleKind === 'global' ? scheduleMessage.trim() : undefined,
        includeFeedback: scheduleKind === 'global' ? scheduleIncludeFeedback : false,
        image: scheduleImage
          ? { mimeType: scheduleImage.mimeType, data: scheduleImage.dataUrl, name: scheduleImage.name }
          : null,
      })
      showSuccess(scheduleKind === 'global' ? 'Mensagem global agendada.' : 'Follow-up agendado.')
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
      setFollowUps((prev) => prev.map((f) => (f.id === id ? { ...f, status } : f)))
      setDueItems((prev) =>
        status === 'pendente' ? prev : prev.filter((f) => f.id !== id)
      )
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

  async function deleteFollowUp() {
    if (!followUpToDelete) return
    const id = followUpToDelete.id
    setFollowUpDeleting(true)
    try {
      await api.delete(`/api/suporte/follow-ups/${id}`)
      setFollowUps((prev) => prev.filter((f) => f.id !== id))
      setDueItems((prev) => prev.filter((f) => f.id !== id))
      showSuccess('Follow-up eliminado.')
      setFollowUpToDelete(null)
      if (editingFollowUpId === id) setEditingFollowUpId(null)
      await loadDue()
      await loadMonth()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao eliminar follow-up')
    } finally {
      setFollowUpDeleting(false)
    }
  }

  function startEditFollowUp(f: FollowUpItem) {
    setEditingFollowUpId(f.id)
    setEditDue(dayKeyFromIso(f.dueAt))
    setEditTime(hmFromIso(f.dueAt))
    setEditNote(f.note || '')
    setEditMessage(f.message || '')
    setEditIncludeFeedback(f.includeFeedback === true)
    setEditImage(followUpImageDraft(f.image))
  }

  function cancelEditFollowUp() {
    if (followUpSaving) return
    setEditingFollowUpId(null)
  }

  async function saveFollowUpEdit(f: FollowUpItem) {
    if (!editDue) {
      showWarning('Indique a data do follow-up.')
      return
    }
    const time = normalizeTime(editTime)
    if (!time) {
      showWarning('Indique a hora do follow-up.')
      return
    }
    if (isGlobalFollowUp(f) && !editMessage.trim()) {
      showWarning('Escreva a mensagem global.')
      return
    }
    setFollowUpSaving(true)
    try {
      const updated = await api.patch<FollowUpItem>(`/api/suporte/follow-ups/${f.id}`, {
        dueAt: dueAtLocal(editDue, time),
        note: editNote,
        message: editMessage,
        includeFeedback: editIncludeFeedback,
        image: editImage
          ? { mimeType: editImage.mimeType, data: editImage.dataUrl, name: editImage.name }
          : null,
      })
      setFollowUps((prev) => prev.map((row) => (row.id === f.id ? { ...row, ...updated } : row)))
      setEditingFollowUpId(null)
      showSuccess('Follow-up guardado.')
      if (editDue !== selectedDay) setSelectedDay(editDue)
      const [year, month] = editDue.split('-').map(Number)
      if (year && month) setMonthCursor(startOfMonth(new Date(year, month - 1, 1)))
      await loadDue()
      await loadMonth()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao guardar follow-up')
    } finally {
      setFollowUpSaving(false)
    }
  }

  const monthLabel = monthCursor.toLocaleDateString('pt-PT', {
    month: 'long',
    year: 'numeric',
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <PluralPageHeader
          kicker="atendimento"
          title="Suporte"
          description="Mensagens prontas personalizadas, envio individual, em massa ou global, follow-ups, regras e feedback."
        />
        <div className="flex flex-col items-stretch sm:items-end gap-2">
          <div
            className={`inline-flex items-center gap-2 rounded-md border px-3 py-2 text-xs ${
              waStatus?.enabled === false
                ? 'border-white/15 bg-white/5 text-gray-300'
                : waStatus?.connected
                  ? 'border-green-500/40 bg-green-900/20 text-green-300'
                  : 'border-amber-500/40 bg-amber-900/20 text-amber-200'
            }`}
          >
            {waStatus?.connected ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
            <span>{waStatus?.message ?? 'A verificar WhatsApp…'}</span>
          </div>
          <div className="flex flex-wrap gap-2 justify-start sm:justify-end">
            <button
              type="button"
              onClick={() => void refreshWaStatus()}
              disabled={waRefreshing}
              className="inline-flex items-center gap-1.5 rounded-md border border-netflix-border px-2.5 py-1.5 text-xs text-gray-300 hover:bg-netflix-hover disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${waRefreshing ? 'animate-spin' : ''}`} />
              Actualizar estado
            </button>
            {user?.role === 'admin' && waStatus?.enabled === false ? (
              <button
                type="button"
                onClick={() => void enableWhatsapp()}
                disabled={waToggling}
                className="inline-flex items-center gap-1.5 rounded-sm bg-accent-500 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-accent-400 disabled:opacity-50"
              >
                <Power className="w-3.5 h-3.5" />
                {waToggling ? 'A activar…' : 'Activar WhatsApp'}
              </button>
            ) : null}
            {user?.role === 'admin' && waStatus && waStatus.enabled !== false ? (
              <button
                type="button"
                onClick={() => setWaDisableOpen(true)}
                disabled={waToggling}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-500/40 px-2.5 py-1.5 text-xs text-red-200 hover:bg-red-950/40 disabled:opacity-50"
              >
                <PowerOff className="w-3.5 h-3.5" />
                Desactivar WhatsApp
              </button>
            ) : null}
            {waStatus?.enabled !== false && !waStatus?.connected && waStatus?.pairUrl ? (
              <a
                href={waStatus.pairUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-sm bg-accent-500 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-accent-400"
              >
                <QrCode className="w-3.5 h-3.5" />
                Escanear QR
                <ExternalLink className="w-3 h-3 opacity-80" />
              </a>
            ) : null}
            {user?.role === 'admin' && waStatus?.enabled !== false && !waStatus?.connected ? (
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
              .map((f) => {
                const nome = isGlobalFollowUp(f) ? 'Mensagem global' : f.client?.nome ?? `#${f.clientId}`
                const hora = formatFollowUpTime(f.dueAt)
                return hora ? `${nome} ${hora}` : nome
              })
              .join(' · ')}
            {dueItems.length > 3 ? ` · +${dueItems.length - 3}` : ''} — abrir calendário
          </p>
        </button>
      ) : null}

      {waStatus?.enabled === false ? (
        <div className="rounded-md border border-white/10 bg-white/5 px-4 py-3 text-sm text-gray-200">
          <p className="font-medium">WhatsApp desactivado</p>
          <p className="text-gray-400 mt-1 text-xs leading-relaxed">
            O painel não envia mensagens a clientes enquanto estiver desactivado. Um administrador
            pode voltar a activar aqui no Suporte.
          </p>
        </div>
      ) : !waStatus?.connected && waStatus?.configured !== false ? (
        <div className="rounded-md border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-sm text-amber-100">
          <p className="font-medium">WhatsApp desligado na API</p>
          <p className="text-amber-200/90 mt-1 text-xs leading-relaxed">
            No telemóvel do número <strong>+244 933623143</strong>: WhatsApp →{' '}
            <strong>Dispositivos ligados</strong> → Ligar dispositivo → escaneie o QR na página que
            abrir. Depois clique em «Actualizar estado».
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('mensagens')}
          className={`plural-tab ${tab === 'mensagens' ? 'plural-tab-active' : ''}`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          Mensagens
        </button>
        <button
          type="button"
          onClick={() => setTab('global')}
          className={`plural-tab ${tab === 'global' ? 'plural-tab-active' : ''}`}
        >
          <Megaphone className="w-3.5 h-3.5" />
          Global
        </button>
        <button
          type="button"
          onClick={() => setTab('calendario')}
          className={`plural-tab ${tab === 'calendario' ? 'plural-tab-active' : ''}`}
        >
          <CalendarDays className="w-3.5 h-3.5" />
          Calendário
          {dueItems.length > 0 ? (
            <span className="ml-0.5 inline-flex min-w-[1.1rem] justify-center rounded-full bg-amber-500/90 px-1 text-[10px] text-black">
              {dueItems.length}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          onClick={() => setTab('regras')}
          className={`plural-tab ${tab === 'regras' ? 'plural-tab-active' : ''}`}
        >
          <Repeat className="w-3.5 h-3.5" />
          Regras
        </button>
      </div>

      {tab === 'regras' ? <SupportRulesPanel /> : null}

      {tab === 'mensagens' || tab === 'global' ? (
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 min-h-[28rem]">
        <div className="lg:col-span-2 plural-panel flex flex-col overflow-hidden">
          {isGlobal ? (
            <>
              <div className="p-3 border-b border-netflix-border space-y-2">
                <p className="section-kicker">_ destinatários</p>
                <p className="text-sm text-white font-medium">
                  {globalLoading ? 'A carregar…' : `${globalRecipients.length} cliente(s)`}
                </p>
                <p className="text-xs text-gray-400 leading-relaxed">
                  {`A mensagem global vai para todos os clientes activos e vencidos${
                    operadorNetflix ? ' de Netflix' : operadorIptv ? ' de IPTV' : ''
                  }. Os cancelados ficam de fora. Cada um recebe o seu nome, plano e valor.`}
                </p>
              </div>
              <div className="flex-1 overflow-y-auto max-h-[32rem]">
                {globalLoading ? (
                  <p className="p-4 text-sm text-gray-500">A carregar…</p>
                ) : globalRecipients.length === 0 ? (
                  <p className="p-4 text-sm text-gray-500">Nenhum cliente elegível.</p>
                ) : (
                  <ul className="divide-y divide-netflix-border/60">
                    {globalRecipients.map((c) => (
                      <li key={c.id} className="px-3 py-2.5">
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
                          {c.servico === 'netflix' ? 'Netflix' : 'IPTV'} · {c.plano || '—'} ·{' '}
                          {formatWhatsapp(c.whatsapp)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          ) : (
          <>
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
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={selectAllFiltered}
                disabled={clients.length === 0}
                className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-netflix-border text-[11px] text-gray-300 hover:bg-white/5 disabled:opacity-40"
              >
                <Users className="w-3 h-3" />
                {allFilteredSelected ? 'Todos filtrados' : 'Seleccionar todos'}
              </button>
              {checkedIds.size > 0 ? (
                <button
                  type="button"
                  onClick={clearSelection}
                  className="inline-flex items-center h-7 px-2 rounded-md text-[11px] text-gray-500 hover:text-white"
                >
                  Limpar ({checkedIds.size})
                </button>
              ) : null}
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
                  const checked = checkedIds.has(c.id)
                  return (
                    <li key={c.id}>
                      <div
                        className={`flex items-stretch gap-0 ${
                          active
                            ? 'bg-accent-500/15 border-l-2 border-accent-500'
                            : 'border-l-2 border-transparent hover:bg-white/5'
                        }`}
                      >
                        <label className="flex items-center px-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleChecked(c.id)}
                            className="rounded border-netflix-border"
                            aria-label={`Seleccionar ${c.nome}`}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(c.id)
                            if (checkedIds.size === 0) {
                              setCheckedIds(new Set([c.id]))
                            }
                          }}
                          className="flex-1 min-w-0 text-left px-1 py-2.5 transition-colors"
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
                            {c.servico === 'netflix' ? 'Netflix' : 'IPTV'} ·{' '}
                            {formatWhatsapp(c.whatsapp)}
                          </p>
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
          </>
          )}
        </div>

        <div className="lg:col-span-3 plural-panel flex flex-col overflow-hidden">
          {!isGlobal && recipientIds.length === 0 && !selected ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-md border border-white/10 bg-white/[0.04] text-accent-400">
                <MessageSquare className="h-5 w-5" />
              </div>
              <p className="section-kicker">_ mensagem</p>
              <p className="max-w-sm text-sm leading-relaxed text-white/55">
                Seleccione clientes à esquerda ou clique num nome para escrever e enviar.
              </p>
            </div>
          ) : (
            <>
              <div className="p-4 border-b border-netflix-border space-y-2">
                {isGlobal ? (
                  <div className="flex items-start gap-3">
                    <div className="rounded-md bg-primary-600/20 p-2 text-primary-300">
                      <Megaphone className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-lg font-semibold text-white">Mensagem global</h2>
                      <p className="text-xs text-gray-400 mt-1">
                        Envio a <strong className="text-white">{globalRecipients.length}</strong>{' '}
                        cliente(s) activos e vencidos.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openSchedule({
                          kind: 'global',
                          message,
                          includeFeedback,
                        })
                      }
                      className="shrink-0 inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-netflix-border text-xs text-gray-300 hover:bg-white/5 hover:text-white"
                    >
                      <CalendarDays className="w-3.5 h-3.5" />
                      Agendar no calendário
                    </button>
                  </div>
                ) : selected ? (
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
                            Servidor:{' '}
                            <span className="text-gray-300">{selected.servidor.nome}</span>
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
                ) : (
                  <div className="flex items-center gap-2 text-sm text-gray-300">
                    <Users className="w-5 h-5 text-primary-300" />
                    <span>
                      <strong className="text-white">{recipientIds.length}</strong> destinatário(s)
                      seleccionado(s)
                    </span>
                  </div>
                )}
                {isGlobal || recipientIds.length > 1 ? (
                  <p className="text-xs text-amber-200/90">
                    {isGlobal ? 'Envio global' : 'Envio em massa'}: cada cliente recebe a mensagem
                    com o seu próprio{' '}
                    <code className="text-amber-100/80">{'{{nome}}'}</code>, plano e valor.
                  </p>
                ) : null}
              </div>

              <div className="p-4 flex-1 flex flex-col gap-3">
                <div>
                  <RoveFormLabel>Mensagens prontas</RoveFormLabel>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {SUPPORT_TEMPLATES.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => applyTemplate(s.body)}
                        title={s.body}
                        className="inline-flex items-center h-7 px-2.5 rounded-md border border-netflix-border text-[11px] text-gray-300 hover:bg-white/5 hover:text-white transition-colors"
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {SUPPORT_PLACEHOLDERS.map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => insertPlaceholder(p.key)}
                        title={p.hint}
                        className="inline-flex items-center h-6 px-1.5 rounded border border-netflix-border/80 text-[10px] font-mono text-sky-300/90 hover:bg-sky-500/10"
                      >
                        {p.key}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex-1 flex flex-col min-h-[10rem]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <RoveFormLabel required>Mensagem</RoveFormLabel>
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-netflix-border text-xs text-gray-300 hover:bg-white/5 hover:text-white"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      {attachedImage ? 'Trocar imagem' : 'Adicionar imagem'}
                    </button>
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ''
                        attachImageFile(file)
                      }}
                    />
                  </div>
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value.slice(0, MAX_MESSAGE_LEN))}
                    onPaste={(e) => {
                      const file = imageFileFromClipboard(e.clipboardData)
                      if (!file) return
                      e.preventDefault()
                      attachImageFile(file)
                    }}
                    onDragOver={(e) => {
                      if ([...e.dataTransfer.types].includes('Files')) e.preventDefault()
                    }}
                    onDrop={(e) => {
                      const file = imageFileFromClipboard(e.dataTransfer)
                      if (!file) return
                      e.preventDefault()
                      attachImageFile(file)
                    }}
                    rows={10}
                    placeholder={
                      selected
                        ? `Olá {{nome}}, …`
                        : isGlobal
                          ? 'Escreva a mensagem global ou escolha uma mensagem pronta…'
                          : 'Escreva ou escolha uma mensagem pronta…'
                    }
                    className={`${ROVE_FORM_INPUT_SM} flex-1 min-h-[14rem] resize-y`}
                  />
                  <p className="mt-1 text-[11px] text-gray-500">
                    Pode escolher um ficheiro, largar a imagem na mensagem ou colar com Ctrl+V.
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-2 text-[11px] text-gray-400 select-none cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeFeedback}
                          onChange={(e) => setIncludeFeedback(e.target.checked)}
                          className="rounded border-netflix-border"
                        />
                        Incluir pedido de feedback
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowPreview((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] text-gray-400 hover:text-white"
                      >
                        <Eye className="w-3 h-3" />
                        {showPreview ? 'Ocultar pré-visualização' : 'Pré-visualizar'}
                      </button>
                    </div>
                    <p className="text-[10px] text-gray-600 text-right">
                      {message.length}/{MAX_MESSAGE_LEN}
                    </p>
                  </div>
                  {attachedImage ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setAttachedImage(null)}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-netflix-border text-xs text-gray-400 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                        Remover imagem
                      </button>
                      <span className="text-[11px] text-gray-500 truncate max-w-[12rem]">
                        {attachedImage.name}
                      </span>
                    </div>
                  ) : null}
                  {waStatus?.connected && waStatus.media !== true ? (
                    <p className="mt-1.5 text-[11px] text-amber-200/90">
                      A API WhatsApp actual ainda não envia imagens. Actualize o serviço para usar
                      este anexo.
                    </p>
                  ) : null}
                  {attachedImage ? (
                    <img
                      src={attachedImage.dataUrl}
                      alt="Pré-visualização da imagem"
                      className="mt-2 max-h-40 rounded-md border border-netflix-border object-contain bg-black/30"
                    />
                  ) : null}
                  {showPreview && previewText ? (
                    <div className="mt-2 rounded-md border border-netflix-border/70 bg-black/20 px-3 py-2 text-xs text-gray-300 whitespace-pre-wrap">
                      <p className="text-[10px] uppercase tracking-wide text-gray-500 mb-1">
                        Pré-visualização
                        {previewClient
                          ? ` · ${previewClient.nome}${isGlobal ? ' (exemplo)' : ''}`
                          : ' · (primeiro cliente como exemplo)'}
                      </p>
                      {attachedImage ? (
                        <img
                          src={attachedImage.dataUrl}
                          alt=""
                          className="mb-2 max-h-36 rounded border border-netflix-border/70 object-contain"
                        />
                      ) : null}
                      {previewText}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:flex-wrap sm:justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setMessage('')
                      setAttachedImage(null)
                    }}
                    disabled={(!message.trim() && !attachedImage) || sending}
                    className="h-10 w-full px-3 rounded-md border border-netflix-border text-sm text-gray-400 hover:text-white disabled:opacity-40 sm:h-9 sm:w-auto"
                  >
                    Limpar
                  </button>
                  <button
                    type="button"
                    onClick={openAccessConfirm}
                    disabled={sending || accessSending || recipientIds.length === 0}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 px-3 rounded-md border border-netflix-border text-sm text-gray-300 hover:bg-white/5 hover:text-white disabled:opacity-40 sm:h-9 sm:w-auto"
                  >
                    <KeyRound className="w-4 h-4" />
                    {recipientIds.length > 1
                      ? `Dados de acesso (${recipientIds.length})`
                      : 'Dados de acesso'}
                  </button>
                  <button
                    type="button"
                    onClick={openConfirm}
                    disabled={!message.trim() || sending || recipientIds.length === 0}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 px-4 rounded-sm bg-accent-500 hover:bg-accent-400 text-sm font-medium text-black disabled:opacity-40 sm:h-9 sm:w-auto"
                  >
                    <Send className="w-4 h-4" />
                    {isGlobal
                      ? `Enviar a todos (${recipientIds.length})`
                      : recipientIds.length > 1
                        ? `Enviar a ${recipientIds.length}`
                        : 'Enviar WhatsApp'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      ) : tab === 'calendario' ? (
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 min-h-[28rem]">
        <div className="lg:col-span-3 plural-panel p-4 space-y-3">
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
                onClick={() => openSchedule({ kind: 'global', dueAt: selectedDay ?? undefined })}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-netflix-border text-xs text-gray-300 hover:bg-white/5"
              >
                <Megaphone className="w-3.5 h-3.5" />
                Global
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
                      ? 'border-accent-500 bg-accent-500/15'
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

        <div className="lg:col-span-2 plural-panel flex flex-col overflow-hidden">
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
                <div className="flex flex-wrap gap-1.5">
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
                  <button
                    type="button"
                    onClick={() => openSchedule({ kind: 'global', dueAt: selectedDay })}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-netflix-border text-xs text-gray-300 hover:bg-white/5"
                  >
                    <Megaphone className="w-3.5 h-3.5" />
                    Agendar global
                  </button>
                </div>
              </div>
            ) : (
              dayItems.map((f) => {
                const editing = editingFollowUpId === f.id
                return (
                <div
                  key={f.id}
                  className="rounded-md border border-netflix-border/80 bg-netflix-panel/40 p-2.5 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">
                        {isGlobalFollowUp(f)
                          ? 'Mensagem global'
                          : f.client?.nome ?? `Cliente #${f.clientId}`}
                      </p>
                      <p className="text-[11px] text-gray-500">
                        {formatFollowUpTime(f.dueAt)} ·{' '}
                        {isGlobalFollowUp(f)
                          ? 'Todos os clientes'
                          : f.client?.servico === 'netflix'
                            ? 'Netflix'
                            : 'IPTV'}{' '}
                        ·{' '}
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
                    <div className="flex flex-wrap justify-end gap-1 shrink-0">
                      {editing ? (
                        <>
                          <button
                            type="button"
                            title="Guardar"
                            disabled={followUpSaving}
                            onClick={() => void saveFollowUpEdit(f)}
                            className="plural-action h-7 min-w-7"
                          >
                            <Save className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Cancelar edição"
                            disabled={followUpSaving}
                            onClick={cancelEditFollowUp}
                            className="plural-action h-7 min-w-7"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          {f.status === 'pendente' ? (
                            <button
                              type="button"
                              title="Marcar feito"
                              onClick={() => void setFollowUpStatus(f.id, 'feito')}
                              className="plural-action h-7 min-w-7"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            title="Editar"
                            onClick={() => startEditFollowUp(f)}
                            className="plural-action h-7 min-w-7"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {f.status === 'pendente' ? (
                            <button
                              type="button"
                              title="Cancelar"
                              onClick={() => void setFollowUpStatus(f.id, 'cancelado')}
                              className="plural-action h-7 min-w-7"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            title="Eliminar"
                            onClick={() => setFollowUpToDelete(f)}
                            className="plural-action plural-action-danger h-7 min-w-7"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {editing ? (
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-[1fr_9.5rem] gap-2">
                        <div>
                          <RoveFormLabel required>Data</RoveFormLabel>
                          <RoveDatePicker
                            value={editDue}
                            onChange={(v) => setEditDue(v || editDue)}
                            placeholder="Data do follow-up"
                          />
                        </div>
                        <div>
                          <RoveFormLabel required>Hora</RoveFormLabel>
                          <FollowUpTimeFields value={editTime} onChange={setEditTime} />
                        </div>
                      </div>
                      {isGlobalFollowUp(f) || f.message ? (
                        <div>
                          <RoveFormLabel required={isGlobalFollowUp(f)}>Mensagem</RoveFormLabel>
                          <textarea
                            value={editMessage}
                            onChange={(e) => setEditMessage(e.target.value.slice(0, MAX_MESSAGE_LEN))}
                            rows={4}
                            className={`${ROVE_FORM_INPUT_SM} resize-y`}
                          />
                        </div>
                      ) : null}
                      <div>
                        <RoveFormLabel>Nota</RoveFormLabel>
                        <textarea
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value.slice(0, 500))}
                          rows={2}
                          className={`${ROVE_FORM_INPUT_SM} resize-y`}
                          placeholder="Opcional — lembrete interno"
                        />
                      </div>
                      <FollowUpImageField
                        image={editImage}
                        inputRef={editImageInputRef}
                        onPick={setEditImage}
                        onClear={() => setEditImage(null)}
                        onError={showError}
                      />
                      <label className="inline-flex items-center gap-2 text-[11px] text-gray-400 select-none cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editIncludeFeedback}
                          onChange={(e) => setEditIncludeFeedback(e.target.checked)}
                          className="rounded border-netflix-border"
                        />
                        Incluir pedido de feedback
                      </label>
                    </div>
                  ) : (
                    <>
                      {f.message ? (
                        <p className="text-xs text-gray-400 whitespace-pre-wrap">{f.message}</p>
                      ) : null}
                      {f.note ? (
                        <p className="text-xs text-gray-400 whitespace-pre-wrap">{f.note}</p>
                      ) : null}
                      {f.image?.dataUrl ? (
                        <img
                          src={f.image.dataUrl}
                          alt="Imagem do follow-up"
                          className="max-h-28 rounded-md border border-netflix-border object-contain bg-black/30"
                        />
                      ) : null}
                      {f.includeFeedback ? (
                        <p className="text-[11px] text-amber-200/80">Inclui pedido de feedback</p>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => openScheduledFollowUp(f)}
                        className="text-[11px] text-primary-300 hover:text-primary-200"
                      >
                        {isGlobalFollowUp(f) ? 'Abrir no Global' : 'Abrir em mensagens'}
                      </button>
                    </>
                  )}
                </div>
                )
              })
            )}
          </div>
        </div>
      </div>
      ) : null}

      <FinanceiroConfirmModal
        open={confirmOpen}
        onClose={() => !sending && setConfirmOpen(false)}
        onConfirm={confirmarEnvio}
        icon={Send}
        variant="primary"
        title={
          isGlobal
            ? 'Enviar mensagem global'
            : recipientIds.length > 1
              ? 'Enviar em massa'
              : 'Enviar mensagem'
        }
        subtitle={
          isGlobal || recipientIds.length > 1 ? (
            <>
              Para{' '}
              <span className="text-white font-medium">
                {isGlobal ? `todos os ${recipientIds.length} clientes` : `${recipientIds.length} clientes`}
              </span>
              <span className="block text-xs text-gray-500 mt-0.5">
                Cada um recebe a mensagem personalizada (
                {recipientPool
                  .filter((c) => recipientIds.includes(c.id))
                  .slice(0, 3)
                  .map((c) => c.nome)
                  .join(', ')}
                {recipientIds.length > 3 ? '…' : ''})
              </span>
            </>
          ) : selected ? (
            <>
              Para <span className="text-white font-medium">{selected.nome}</span>
              <span className="block text-xs text-gray-500 mt-0.5">
                {formatWhatsapp(selected.whatsapp)}
              </span>
            </>
          ) : undefined
        }
        description={
          [
            'WhatsApp da Rove+ com cabeçalho e rodapé.',
            includeFeedback ? 'Inclui pedido de feedback.' : null,
            attachedImage ? 'Inclui a imagem anexada.' : null,
            'Variáveis {{nome}}, {{plano}}, etc. são substituídas por cliente.',
          ]
            .filter(Boolean)
            .join(' ')
        }
        detail={
          message.trim()
            ? message.trim().length > 160
              ? `${message.trim().slice(0, 157)}…`
              : message.trim()
            : undefined
        }
        confirmLabel={
          isGlobal
            ? `Enviar a todos (${recipientIds.length})`
            : recipientIds.length > 1
              ? `Enviar a ${recipientIds.length}`
              : 'Enviar'
        }
        loading={sending}
        maxWidth="max-w-md"
      />

      <FinanceiroConfirmModal
        open={accessConfirmOpen}
        onClose={() => !accessSending && setAccessConfirmOpen(false)}
        onConfirm={() => void confirmarEnvioAcesso()}
        icon={KeyRound}
        variant="primary"
        title="Enviar dados de acesso"
        subtitle={
          recipientIds.length > 1 ? (
            <>
              Para <span className="text-white font-medium">{recipientIds.length} clientes</span>
            </>
          ) : selected ? (
            <>
              Para <span className="text-white font-medium">{selected.nome}</span>
            </>
          ) : undefined
        }
        description="Será enviada uma mensagem WhatsApp com o link da área cliente, o WhatsApp de login e o PIN actual de cada cliente."
        confirmLabel={
          accessSending
            ? 'A enviar…'
            : recipientIds.length > 1
              ? `Enviar a ${recipientIds.length}`
              : 'Enviar'
        }
        loading={accessSending}
        maxWidth="max-w-md"
      />

      <FinanceiroConfirmModal
        open={waDisableOpen}
        onClose={() => !waToggling && setWaDisableOpen(false)}
        onConfirm={() => void disableWhatsapp()}
        icon={PowerOff}
        variant="red"
        title="Desactivar WhatsApp"
        description="O painel deixa de enviar mensagens a clientes. A sessão WhatsApp é desligada até voltar a activar."
        confirmLabel="Desactivar"
        loading={waToggling}
        maxWidth="max-w-md"
      />

      <FinanceiroConfirmModal
        open={followUpToDelete != null}
        onClose={() => !followUpDeleting && setFollowUpToDelete(null)}
        onConfirm={() => void deleteFollowUp()}
        icon={Trash2}
        variant="red"
        title="Eliminar follow-up"
        description={
          followUpToDelete
            ? `Tem a certeza que deseja eliminar o follow-up de ${
                isGlobalFollowUp(followUpToDelete)
                  ? 'mensagem global'
                  : followUpToDelete.client?.nome ?? `cliente #${followUpToDelete.clientId}`
              }?`
            : undefined
        }
        detail="O follow-up sai do calendário. Esta acção não pode ser revertida."
        confirmLabel={followUpDeleting ? 'A eliminar…' : 'Eliminar'}
        loading={followUpDeleting}
        maxWidth="max-w-sm"
      />

      <FinanceiroConfirmModal
        open={scheduleOpen}
        onClose={() => !scheduleSaving && setScheduleOpen(false)}
        onConfirm={saveSchedule}
        icon={CalendarDays}
        variant="primary"
        title={scheduleKind === 'global' ? 'Agendar mensagem global' : 'Agendar follow-up'}
        description={
          scheduleKind === 'global'
            ? 'No dia, o calendário lembra o envio a todos os clientes activos e vencidos.'
            : 'Será avisado no dia (e enquanto estiver pendente/atrasado).'
        }
        confirmLabel="Agendar"
        loading={scheduleSaving}
        maxWidth="max-w-md"
      >
        <div className="space-y-3 text-left">
          <div>
            <RoveFormLabel required>Tipo</RoveFormLabel>
            <RoveSelect
              value={scheduleKind}
              onChange={(e) =>
                setScheduleKind(e.target.value === 'global' ? 'global' : 'cliente')
              }
            >
              <option value="cliente">Cliente</option>
              <option value="global">Mensagem global</option>
            </RoveSelect>
          </div>
          {scheduleKind === 'cliente' ? (
            <div>
              <RoveFormLabel required>Cliente</RoveFormLabel>
              <RoveSelect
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
          ) : (
            <>
              <div>
                <RoveFormLabel required>Mensagem global</RoveFormLabel>
                <textarea
                  value={scheduleMessage}
                  onChange={(e) => setScheduleMessage(e.target.value.slice(0, MAX_MESSAGE_LEN))}
                  rows={5}
                  className={`${ROVE_FORM_INPUT_SM} resize-y`}
                  placeholder="Texto a enviar a todos os clientes…"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-[11px] text-gray-400 select-none cursor-pointer">
                <input
                  type="checkbox"
                  checked={scheduleIncludeFeedback}
                  onChange={(e) => setScheduleIncludeFeedback(e.target.checked)}
                  className="rounded border-netflix-border"
                />
                Incluir pedido de feedback
              </label>
            </>
          )}
          <div className="grid grid-cols-[1fr_9.5rem] gap-2">
            <div>
              <RoveFormLabel required>Data</RoveFormLabel>
              <RoveDatePicker
                value={scheduleDue}
                onChange={(v) => setScheduleDue(v || tomorrowYmd())}
                placeholder="Data do follow-up"
              />
            </div>
            <div>
              <RoveFormLabel required>Hora</RoveFormLabel>
              <FollowUpTimeFields value={scheduleTime} onChange={setScheduleTime} />
            </div>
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
          <FollowUpImageField
            image={scheduleImage}
            inputRef={scheduleImageInputRef}
            onPick={setScheduleImage}
            onClear={() => setScheduleImage(null)}
            onError={showError}
          />
        </div>
      </FinanceiroConfirmModal>
    </div>
  )
}
