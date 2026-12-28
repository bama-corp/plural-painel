import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Save,
  Trash2,
  X,
  ImagePlus,
} from 'lucide-react'
import { api } from '../../api/client'
import { useAlert } from '../../contexts/AlertContext'
import { useAuth } from '../../contexts/AuthContext'
import { RoveSelect } from '../../components/RoveSelect'
import { ROVE_FORM_INPUT_SM, RoveFormLabel } from '../../components/roveFormUi'
import { FinanceiroConfirmModal } from '../gestao/financeiro/FinanceiroConfirmModal'
import { SUPPORT_PLACEHOLDERS, SUPPORT_TEMPLATES } from '../../lib/supportTemplates'

const MAX_MESSAGE_LEN = 2000
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const DAY_OPTIONS = [7, 5, 4, 3, 2, 1, 0]
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))
const WEEKDAYS = [
  { id: 1, label: 'Segunda' },
  { id: 2, label: 'Terça' },
  { id: 3, label: 'Quarta' },
  { id: 4, label: 'Quinta' },
  { id: 5, label: 'Sexta' },
  { id: 6, label: 'Sábado' },
  { id: 7, label: 'Domingo' },
]

type RuleKind = 'antes_fim' | 'recorrente'
type Recurrence = 'diaria' | 'semanal' | 'mensal'
type Audience = 'ativos' | 'ativos_vencidos'

type SupportImageDraft = {
  mimeType: string
  dataUrl: string
  name: string
}

type SupportRule = {
  id: number
  nome: string
  kind: RuleKind
  enabled: boolean
  message: string
  includeFeedback: boolean
  hasImage: boolean
  image: SupportImageDraft | null
  sendHour: number
  sendMinute: number
  recurrence: Recurrence | null
  weekday: number | null
  monthDay: number | null
  daysBefore: number[]
  audience: Audience
  servico: 'netflix' | 'iptv' | null
  enviadosHoje: number
}

type PreviewResult = {
  count: number
  clients: Array<{ id: number; nome: string; servico: string; status: string; dias: number }>
}

type RuleDraft = {
  nome: string
  kind: RuleKind
  enabled: boolean
  message: string
  includeFeedback: boolean
  image: SupportImageDraft | null
  sendHour: string
  sendMinute: string
  recurrence: Recurrence
  weekday: number
  monthDay: number
  daysBefore: number[]
  audience: Audience
  servico: '' | 'netflix' | 'iptv'
}

const DEFAULT_ANTES_FIM_MESSAGE =
  SUPPORT_TEMPLATES.find((t) => t.id === 'renovacao')?.body ??
  'Olá, {{nome}}.\n\nO plano {{plano}} termina em {{dias}} dia(s), a {{dataFim}}.'

function emptyDraft(servicoFixo: '' | 'netflix' | 'iptv'): RuleDraft {
  return {
    nome: 'Lembrete antes do fim',
    kind: 'antes_fim',
    enabled: true,
    message: DEFAULT_ANTES_FIM_MESSAGE,
    includeFeedback: false,
    image: null,
    sendHour: '09',
    sendMinute: '00',
    recurrence: 'diaria',
    weekday: 1,
    monthDay: 1,
    daysBefore: [5, 4, 3, 2, 1],
    audience: 'ativos',
    servico: servicoFixo,
  }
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

function timeLabel(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

function ruleSummary(rule: SupportRule): string {
  const hora = timeLabel(rule.sendHour, rule.sendMinute)
  if (rule.kind === 'antes_fim') {
    const dias = [...rule.daysBefore].sort((a, b) => b - a).join(', ')
    return `Envia ${dias} dia(s) antes do fim · ${hora}`
  }
  if (rule.recurrence === 'semanal') {
    const dia = WEEKDAYS.find((d) => d.id === rule.weekday)?.label ?? 'semana'
    return `Todas as ${dia.toLowerCase()}s · ${hora}`
  }
  if (rule.recurrence === 'mensal') {
    return `Todo o dia ${rule.monthDay} · ${hora}`
  }
  return `Todos os dias · ${hora}`
}

function draftPayload(draft: RuleDraft) {
  return {
    nome: draft.nome.trim(),
    kind: draft.kind,
    enabled: draft.enabled,
    message: draft.message.trim(),
    includeFeedback: draft.includeFeedback,
    sendHour: Number(draft.sendHour),
    sendMinute: Number(draft.sendMinute),
    recurrence: draft.kind === 'recorrente' ? draft.recurrence : null,
    weekday: draft.kind === 'recorrente' && draft.recurrence === 'semanal' ? draft.weekday : null,
    monthDay: draft.kind === 'recorrente' && draft.recurrence === 'mensal' ? draft.monthDay : null,
    daysBefore: draft.kind === 'antes_fim' ? draft.daysBefore : [],
    audience: draft.kind === 'antes_fim' ? 'ativos' : draft.audience,
    servico: draft.servico || null,
    image: draft.image
      ? { mimeType: draft.image.mimeType, data: draft.image.dataUrl, name: draft.image.name }
      : null,
  }
}

export function SupportRulesPanel() {
  const { user } = useAuth()
  const { showError, showWarning, showSuccess } = useAlert()
  const servicoFixo = user?.role === 'netflix' ? 'netflix' : user?.role === 'iptv' ? 'iptv' : ''
  const [rules, setRules] = useState<SupportRule[]>([])
  const [loading, setLoading] = useState(true)
  const [editingId, setEditingId] = useState<number | 'new' | null>(null)
  const [draft, setDraft] = useState<RuleDraft>(() => emptyDraft(servicoFixo))
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<PreviewResult | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [ruleToDelete, setRuleToDelete] = useState<SupportRule | null>(null)
  const [deleting, setDeleting] = useState(false)
  const imageInputRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await api.get<{ items: SupportRule[] }>('/api/suporte/regras')
      setRules(Array.isArray(r.items) ? r.items : [])
    } catch (e) {
      setRules([])
      showError(e instanceof Error ? e.message : 'Erro ao carregar regras')
    } finally {
      setLoading(false)
    }
  }, [showError])

  useEffect(() => {
    void load()
  }, [load])

  function openNew() {
    setEditingId('new')
    setDraft(emptyDraft(servicoFixo))
    setPreview(null)
  }

  async function openEdit(rule: SupportRule) {
    try {
      const full = await api.get<SupportRule>(`/api/suporte/regras/${rule.id}`)
      setEditingId(rule.id)
      setDraft({
        nome: full.nome,
        kind: full.kind,
        enabled: full.enabled,
        message: full.message,
        includeFeedback: full.includeFeedback,
        image: full.image,
        sendHour: String(full.sendHour).padStart(2, '0'),
        sendMinute: String(full.sendMinute).padStart(2, '0'),
        recurrence: full.recurrence ?? 'diaria',
        weekday: full.weekday ?? 1,
        monthDay: full.monthDay ?? 1,
        daysBefore: full.daysBefore.length ? full.daysBefore : [5, 4, 3, 2, 1],
        audience: full.audience,
        servico: full.servico ?? servicoFixo,
      })
      setPreview(null)
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao abrir regra')
    }
  }

  function toggleDay(day: number) {
    setDraft((d) => ({
      ...d,
      daysBefore: d.daysBefore.includes(day)
        ? d.daysBefore.filter((n) => n !== day)
        : [...d.daysBefore, day].sort((a, b) => b - a),
    }))
  }

  async function runPreview() {
    setPreviewing(true)
    try {
      const result = await api.post<PreviewResult>('/api/suporte/regras/preview', draftPayload(draft))
      setPreview(result)
    } catch (e) {
      setPreview(null)
      showError(e instanceof Error ? e.message : 'Erro ao pré-visualizar')
    } finally {
      setPreviewing(false)
    }
  }

  async function saveRule() {
    if (!draft.nome.trim()) {
      showWarning('Indique o nome da regra.')
      return
    }
    if (!draft.message.trim()) {
      showWarning('Escreva a mensagem.')
      return
    }
    if (draft.kind === 'antes_fim' && draft.daysBefore.length === 0) {
      showWarning('Escolha pelo menos um dia antes do fim.')
      return
    }
    setSaving(true)
    try {
      const payload = draftPayload(draft)
      if (editingId === 'new') {
        await api.post('/api/suporte/regras', payload)
        showSuccess('Regra criada.')
      } else if (typeof editingId === 'number') {
        await api.patch(`/api/suporte/regras/${editingId}`, payload)
        showSuccess('Regra guardada.')
      }
      setEditingId(null)
      await load()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao guardar regra')
    } finally {
      setSaving(false)
    }
  }

  async function toggleEnabled(rule: SupportRule) {
    try {
      await api.patch(`/api/suporte/regras/${rule.id}`, { enabled: !rule.enabled })
      setRules((prev) =>
        prev.map((r) => (r.id === rule.id ? { ...r, enabled: !rule.enabled } : r))
      )
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao actualizar regra')
    }
  }

  async function confirmDelete() {
    if (!ruleToDelete) return
    setDeleting(true)
    try {
      await api.delete(`/api/suporte/regras/${ruleToDelete.id}`)
      setRules((prev) => prev.filter((r) => r.id !== ruleToDelete.id))
      if (editingId === ruleToDelete.id) setEditingId(null)
      setRuleToDelete(null)
      showSuccess('Regra eliminada.')
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao eliminar regra')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="plural-panel p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="section-kicker">_ regras de envio</p>
            <h2 className="text-lg font-semibold text-white">Mensagens programadas</h2>
            <p className="text-xs text-gray-400 mt-1 max-w-2xl leading-relaxed">
              Além do calendário, pode criar regras que enviam sozinhas. Exemplo: 5, 4, 3, 2 e 1
              dias antes de terminar a subscrição. O calendário continua a ser só lembrete.
            </p>
          </div>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-white text-black text-sm font-medium hover:bg-gray-200"
          >
            <Plus className="w-4 h-4" />
            Nova regra
          </button>
        </div>
        <p className="text-[11px] text-amber-200/80">
          O painel já envia lembretes automáticos a 7, 3, 1 e 0 dias. Se repetir esses dias numa
          regra, o cliente pode receber as duas mensagens.
        </p>
      </div>

      {editingId != null ? (
        <div className="plural-panel p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-white">
              {editingId === 'new' ? 'Nova regra' : 'Editar regra'}
            </h3>
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-netflix-border text-gray-400 hover:text-white"
              title="Fechar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <RoveFormLabel required>Nome</RoveFormLabel>
              <input
                value={draft.nome}
                onChange={(e) => setDraft((d) => ({ ...d, nome: e.target.value.slice(0, 80) }))}
                className={ROVE_FORM_INPUT_SM}
                placeholder="Ex.: Lembrete 5 a 1 dias"
              />
            </div>
            <div>
              <RoveFormLabel required>Tipo</RoveFormLabel>
              <RoveSelect
                value={draft.kind}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    kind: e.target.value === 'recorrente' ? 'recorrente' : 'antes_fim',
                    nome:
                      e.target.value === 'recorrente' && d.nome === 'Lembrete antes do fim'
                        ? 'Mensagem recorrente'
                        : d.nome,
                  }))
                }
              >
                <option value="antes_fim">Antes do fim da subscrição</option>
                <option value="recorrente">Mensagem recorrente</option>
              </RoveSelect>
            </div>
          </div>

          {draft.kind === 'antes_fim' ? (
            <div>
              <RoveFormLabel required>Dias antes do fim</RoveFormLabel>
              <div className="flex flex-wrap gap-1.5">
                {DAY_OPTIONS.map((day) => {
                  const active = draft.daysBefore.includes(day)
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleDay(day)}
                      className={`h-8 min-w-[2.4rem] px-2 rounded-md border text-xs ${
                        active
                          ? 'border-white bg-white text-black'
                          : 'border-netflix-border text-gray-300 hover:bg-white/5'
                      }`}
                    >
                      {day === 0 ? 'Hoje' : day}
                    </button>
                  )
                })}
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, daysBefore: [5, 4, 3, 2, 1] }))}
                  className="h-8 px-2.5 rounded-md border border-netflix-border text-xs text-gray-300 hover:bg-white/5"
                >
                  5 a 1
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <RoveFormLabel required>Recorrência</RoveFormLabel>
                <RoveSelect
                  value={draft.recurrence}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      recurrence:
                        e.target.value === 'semanal' || e.target.value === 'mensal'
                          ? e.target.value
                          : 'diaria',
                    }))
                  }
                >
                  <option value="diaria">Todos os dias</option>
                  <option value="semanal">Todas as semanas</option>
                  <option value="mensal">Todos os meses</option>
                </RoveSelect>
              </div>
              {draft.recurrence === 'semanal' ? (
                <div>
                  <RoveFormLabel required>Dia da semana</RoveFormLabel>
                  <RoveSelect
                    value={String(draft.weekday)}
                    onChange={(e) => setDraft((d) => ({ ...d, weekday: Number(e.target.value) }))}
                  >
                    {WEEKDAYS.map((day) => (
                      <option key={day.id} value={day.id}>
                        {day.label}
                      </option>
                    ))}
                  </RoveSelect>
                </div>
              ) : null}
              {draft.recurrence === 'mensal' ? (
                <div>
                  <RoveFormLabel required>Dia do mês</RoveFormLabel>
                  <RoveSelect
                    value={String(draft.monthDay)}
                    onChange={(e) => setDraft((d) => ({ ...d, monthDay: Number(e.target.value) }))}
                  >
                    {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
                      <option key={day} value={day}>
                        {day}
                      </option>
                    ))}
                  </RoveSelect>
                </div>
              ) : null}
              <div>
                <RoveFormLabel>Destinatários</RoveFormLabel>
                <RoveSelect
                  value={draft.audience}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      audience: e.target.value === 'ativos_vencidos' ? 'ativos_vencidos' : 'ativos',
                    }))
                  }
                >
                  <option value="ativos">Só activos</option>
                  <option value="ativos_vencidos">Activos e vencidos</option>
                </RoveSelect>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <RoveFormLabel required>Hora</RoveFormLabel>
              <div className="flex items-center gap-1">
                <RoveSelect
                  value={draft.sendHour}
                  onChange={(e) => setDraft((d) => ({ ...d, sendHour: e.target.value }))}
                >
                  {HOURS.map((hour) => (
                    <option key={hour} value={hour}>
                      {hour}
                    </option>
                  ))}
                </RoveSelect>
                <span className="text-gray-400">:</span>
                <RoveSelect
                  value={draft.sendMinute}
                  onChange={(e) => setDraft((d) => ({ ...d, sendMinute: e.target.value }))}
                >
                  {MINUTES.map((minute) => (
                    <option key={minute} value={minute}>
                      {minute}
                    </option>
                  ))}
                </RoveSelect>
              </div>
            </div>
            {!servicoFixo ? (
              <div>
                <RoveFormLabel>Serviço</RoveFormLabel>
                <RoveSelect
                  value={draft.servico}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      servico:
                        e.target.value === 'netflix' || e.target.value === 'iptv'
                          ? e.target.value
                          : '',
                    }))
                  }
                >
                  <option value="">Todos</option>
                  <option value="iptv">IPTV</option>
                  <option value="netflix">Netflix</option>
                </RoveSelect>
              </div>
            ) : null}
            <label className="inline-flex items-center gap-2 text-xs text-gray-300 mt-6">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => setDraft((d) => ({ ...d, enabled: e.target.checked }))}
                className="rounded border-netflix-border"
              />
              Regra activa
            </label>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <RoveFormLabel required>Mensagem</RoveFormLabel>
              <RoveSelect
                value=""
                onChange={(e) => {
                  const tpl = SUPPORT_TEMPLATES.find((t) => t.id === e.target.value)
                  if (tpl) setDraft((d) => ({ ...d, message: tpl.body }))
                }}
              >
                <option value="">Modelo…</option>
                {SUPPORT_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </RoveSelect>
            </div>
            <textarea
              value={draft.message}
              onChange={(e) =>
                setDraft((d) => ({ ...d, message: e.target.value.slice(0, MAX_MESSAGE_LEN) }))
              }
              rows={6}
              className={`${ROVE_FORM_INPUT_SM} resize-y`}
            />
            <p className="text-[11px] text-gray-500 mt-1">
              {SUPPORT_PLACEHOLDERS.map((p) => p.key).join(' · ')}
            </p>
          </div>

          <label className="inline-flex items-center gap-2 text-[11px] text-gray-400 select-none cursor-pointer">
            <input
              type="checkbox"
              checked={draft.includeFeedback}
              onChange={(e) => setDraft((d) => ({ ...d, includeFeedback: e.target.checked }))}
              className="rounded border-netflix-border"
            />
            Incluir pedido de feedback
          </label>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <RoveFormLabel>Imagem</RoveFormLabel>
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-netflix-border text-xs text-gray-300 hover:bg-white/5"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                {draft.image ? 'Trocar imagem' : 'Adicionar imagem'}
              </button>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  void readImageFile(file)
                    .then((image) => setDraft((d) => ({ ...d, image })))
                    .catch((err) =>
                      showError(err instanceof Error ? err.message : 'Imagem inválida')
                    )
                }}
              />
              {draft.image ? (
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, image: null }))}
                  className="text-xs text-gray-400 hover:text-white"
                >
                  Remover
                </button>
              ) : null}
            </div>
            {draft.image ? (
              <img
                src={draft.image.dataUrl}
                alt="Pré-visualização da imagem"
                className="max-h-28 rounded-md border border-netflix-border object-contain bg-black/30"
              />
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void runPreview()}
              disabled={previewing}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-netflix-border text-sm text-gray-200 hover:bg-white/5 disabled:opacity-50"
            >
              {previewing ? 'A calcular…' : 'Ver quem recebe hoje'}
            </button>
            <button
              type="button"
              onClick={() => void saveRule()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-white text-black text-sm font-medium hover:bg-gray-200 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'A guardar…' : 'Guardar'}
            </button>
          </div>
          {preview ? (
            <div className="rounded-md border border-netflix-border/70 p-3 space-y-1">
              <p className="text-sm text-white">
                Hoje esta regra apanha {preview.count} cliente{preview.count === 1 ? '' : 's'}.
              </p>
              {preview.clients.length > 0 ? (
                <p className="text-xs text-gray-400">
                  {preview.clients
                    .slice(0, 8)
                    .map((c) => `${c.nome} (${c.dias}d)`)
                    .join(', ')}
                  {preview.count > 8 ? '…' : ''}
                </p>
              ) : (
                <p className="text-xs text-gray-500">Ninguém corresponde à regra neste dia.</p>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="plural-panel overflow-hidden">
        {loading ? (
          <p className="p-4 text-sm text-gray-500">A carregar regras…</p>
        ) : rules.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <Repeat className="w-6 h-6 text-gray-500 mx-auto" />
            <p className="text-sm text-gray-400">Ainda não há regras programadas.</p>
          </div>
        ) : (
          <ul className="divide-y divide-netflix-border/60">
            {rules.map((rule) => (
              <li key={rule.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-white">{rule.nome}</p>
                    <span
                      className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium ${
                        rule.enabled ? 'bg-green-900/50 text-green-300' : 'bg-gray-700 text-gray-300'
                      }`}
                    >
                      {rule.enabled ? 'activa' : 'pausada'}
                    </span>
                    {rule.servico ? (
                      <span className="text-[10px] text-gray-500 uppercase">{rule.servico}</span>
                    ) : null}
                  </div>
                  <p className="text-xs text-gray-400 mt-1">{ruleSummary(rule)}</p>
                  <p className="text-[11px] text-gray-500 mt-1">
                    {rule.enviadosHoje} envio{rule.enviadosHoje === 1 ? '' : 's'} hoje
                    {rule.hasImage ? ' · com imagem' : ''}
                    {rule.includeFeedback ? ' · com feedback' : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void toggleEnabled(rule)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-netflix-border text-gray-300 hover:bg-white/5"
                    title={rule.enabled ? 'Pausar' : 'Activar'}
                  >
                    {rule.enabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void openEdit(rule)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-netflix-border text-gray-300 hover:bg-white/5"
                    title="Editar"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRuleToDelete(rule)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-netflix-border text-gray-300 hover:bg-white/5"
                    title="Eliminar"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <FinanceiroConfirmModal
        open={ruleToDelete != null}
        onClose={() => !deleting && setRuleToDelete(null)}
        onConfirm={() => void confirmDelete()}
        icon={Trash2}
        variant="red"
        title="Eliminar regra"
        description={
          ruleToDelete
            ? `Tem a certeza que deseja eliminar a regra “${ruleToDelete.nome}”?`
            : undefined
        }
        detail="A regra deixa de enviar mensagens. Esta acção não pode ser revertida."
        confirmLabel={deleting ? 'A eliminar…' : 'Eliminar'}
        loading={deleting}
        maxWidth="max-w-sm"
      />
    </div>
  )
}
