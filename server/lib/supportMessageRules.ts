import { prisma } from './prisma.js'
import { isWhatsappPanelEnabled } from './panelSettings.js'
import { sendSupportWhatsAppToClient } from './supportMessage.js'
import { markExpiredClientsStatus } from './whatsappNotify.js'

export type SupportRuleKind = 'antes_fim' | 'recorrente'
export type SupportRuleRecurrence = 'diaria' | 'semanal' | 'mensal'
export type SupportRuleAudience = 'ativos' | 'ativos_vencidos'

export type SupportMessageRuleRow = {
  id: number
  nome: string
  kind: SupportRuleKind
  enabled: boolean
  message: string
  includeFeedback: boolean
  hasImage: boolean
  image: { mimeType: string; dataUrl: string; name: string } | null
  sendHour: number
  sendMinute: number
  recurrence: SupportRuleRecurrence | null
  weekday: number | null
  monthDay: number | null
  daysBefore: number[]
  audience: SupportRuleAudience
  servico: 'netflix' | 'iptv' | null
  createdById: number | null
  createdAt: string
  updatedAt: string
  enviadosHoje: number
}

export type SupportRuleInput = {
  nome?: string
  kind?: string
  enabled?: boolean
  message?: string
  includeFeedback?: boolean
  image?: { mimeType: string; base64: string; name?: string | null } | null
  sendHour?: number
  sendMinute?: number
  recurrence?: string | null
  weekday?: number | null
  monthDay?: number | null
  daysBefore?: unknown
  audience?: string
  servico?: string | null
}

type DbRule = {
  id: number
  nome: string
  kind: string
  enabled: boolean
  message: string
  include_feedback: boolean
  image_mime: string | null
  image_data: string | null
  image_name: string | null
  send_hour: number
  send_minute: number
  recurrence: string | null
  weekday: number | null
  month_day: number | null
  days_before: string | null
  audience: string
  servico: string | null
  created_by_id: number | null
  created_at: Date
  updated_at: Date
  has_image?: boolean
  enviados_hoje?: number | bigint | null
}

const RULE_COLUMNS = `id, nome, kind, enabled, message, include_feedback, image_mime, image_data, image_name,
  send_hour, send_minute, recurrence, weekday, month_day, days_before, audience, servico,
  created_by_id, created_at, updated_at`

let processing = false

function startOfDay(d = new Date()): Date {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

function ymd(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function isoWeekday(d: Date): number {
  const n = d.getDay()
  return n === 0 ? 7 : n
}

function daysUntil(dataFim: Date, today: Date): number {
  const end = new Date(dataFim)
  end.setHours(0, 0, 0, 0)
  return Math.round((end.getTime() - today.getTime()) / (24 * 60 * 60 * 1000))
}

export function parseDaysBefore(raw: unknown): number[] {
  const values = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,\s]+/)
      : []
  const days = [
    ...new Set(
      values
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 30)
    ),
  ]
  days.sort((a, b) => b - a)
  return days
}

function parseKind(raw: unknown): SupportRuleKind {
  return raw === 'recorrente' ? 'recorrente' : 'antes_fim'
}

function parseRecurrence(raw: unknown): SupportRuleRecurrence | null {
  if (raw === 'diaria' || raw === 'semanal' || raw === 'mensal') return raw
  return null
}

function parseAudience(raw: unknown): SupportRuleAudience {
  return raw === 'ativos_vencidos' ? 'ativos_vencidos' : 'ativos'
}

function parseServico(raw: unknown): 'netflix' | 'iptv' | null {
  if (raw === 'netflix' || raw === 'iptv') return raw
  return null
}

function clampHour(n: unknown, fallback = 9): number {
  const v = Number(n)
  if (!Number.isInteger(v) || v < 0 || v > 23) return fallback
  return v
}

function clampMinute(n: unknown, fallback = 0): number {
  const v = Number(n)
  if (!Number.isInteger(v) || v < 0 || v > 59) return fallback
  return v
}

function mapRule(r: DbRule, includeImage: boolean): SupportMessageRuleRow {
  const kind = parseKind(r.kind)
  return {
    id: r.id,
    nome: r.nome,
    kind,
    enabled: r.enabled === true,
    message: r.message,
    includeFeedback: r.include_feedback === true,
    hasImage: r.has_image === true || Boolean(r.image_mime && r.image_data),
    image:
      includeImage && r.image_mime && r.image_data
        ? {
            mimeType: r.image_mime,
            dataUrl: `data:${r.image_mime};base64,${r.image_data}`,
            name: r.image_name || 'imagem',
          }
        : null,
    sendHour: Number(r.send_hour),
    sendMinute: Number(r.send_minute),
    recurrence: parseRecurrence(r.recurrence),
    weekday: r.weekday != null ? Number(r.weekday) : null,
    monthDay: r.month_day != null ? Number(r.month_day) : null,
    daysBefore: parseDaysBefore(r.days_before),
    audience: parseAudience(r.audience),
    servico: parseServico(r.servico),
    createdById: r.created_by_id,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    enviadosHoje: Number(r.enviados_hoje ?? 0),
  }
}

export async function ensureSupportMessageRulesTables(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS support_message_rules (
      id SERIAL PRIMARY KEY,
      nome TEXT NOT NULL,
      kind TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      message TEXT NOT NULL,
      include_feedback BOOLEAN NOT NULL DEFAULT FALSE,
      image_mime TEXT,
      image_data TEXT,
      image_name TEXT,
      send_hour INTEGER NOT NULL DEFAULT 9,
      send_minute INTEGER NOT NULL DEFAULT 0,
      recurrence TEXT,
      weekday INTEGER,
      month_day INTEGER,
      days_before TEXT,
      audience TEXT NOT NULL DEFAULT 'ativos',
      servico TEXT,
      created_by_id INTEGER,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `)
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS support_message_rule_sends (
      id SERIAL PRIMARY KEY,
      rule_id INTEGER NOT NULL REFERENCES support_message_rules(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      send_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'enviado',
      error TEXT,
      sent_at TIMESTAMP NOT NULL DEFAULT NOW(),
      UNIQUE (rule_id, client_id, send_key)
    )
  `)
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS support_message_rule_sends_rule_idx
    ON support_message_rule_sends (rule_id, sent_at)
  `).catch(() => {})
}

function normalizeInput(input: SupportRuleInput, existing?: DbRule) {
  const kind = parseKind(input.kind ?? existing?.kind)
  const nome = String(input.nome ?? existing?.nome ?? '').trim()
  const message = String(input.message ?? existing?.message ?? '').trim()
  if (!nome) throw new Error('Nome da regra obrigatório')
  if (!message) throw new Error('Mensagem obrigatória')
  if (message.length > 2000) throw new Error('Mensagem demasiado longa (máx. 2000 caracteres)')

  const sendHour = clampHour(input.sendHour ?? existing?.send_hour, 9)
  const sendMinute = clampMinute(input.sendMinute ?? existing?.send_minute, 0)
  const audience = parseAudience(input.audience ?? existing?.audience)
  const servico = input.servico !== undefined ? parseServico(input.servico) : parseServico(existing?.servico)
  const enabled = input.enabled !== undefined ? input.enabled === true : existing?.enabled !== false
  const includeFeedback =
    input.includeFeedback !== undefined
      ? input.includeFeedback === true
      : existing?.include_feedback === true

  let recurrence = parseRecurrence(input.recurrence ?? existing?.recurrence)
  let weekday = input.weekday !== undefined ? input.weekday : existing?.weekday ?? null
  let monthDay = input.monthDay !== undefined ? input.monthDay : existing?.month_day ?? null
  let daysBefore = parseDaysBefore(
    input.daysBefore !== undefined ? input.daysBefore : existing?.days_before
  )

  if (kind === 'antes_fim') {
    if (daysBefore.length === 0) throw new Error('Escolha pelo menos um dia antes do fim da subscrição')
    recurrence = null
    weekday = null
    monthDay = null
  } else {
    if (!recurrence) throw new Error('Escolha a recorrência: diária, semanal ou mensal')
    daysBefore = []
    if (recurrence === 'semanal') {
      const wd = Number(weekday)
      if (!Number.isInteger(wd) || wd < 1 || wd > 7) throw new Error('Dia da semana inválido')
      weekday = wd
      monthDay = null
    } else if (recurrence === 'mensal') {
      const md = Number(monthDay)
      if (!Number.isInteger(md) || md < 1 || md > 31) throw new Error('Dia do mês inválido')
      monthDay = md
      weekday = null
    } else {
      weekday = null
      monthDay = null
    }
  }

  return {
    nome,
    kind,
    enabled,
    message,
    includeFeedback,
    sendHour,
    sendMinute,
    recurrence,
    weekday,
    monthDay,
    daysBefore,
    audience: kind === 'antes_fim' ? 'ativos' : audience,
    servico,
  }
}

export async function listSupportMessageRules(opts?: {
  servico?: 'netflix' | 'iptv' | null
}): Promise<SupportMessageRuleRow[]> {
  await ensureSupportMessageRulesTables()
  const today = startOfDay()
  const rows = await prisma.$queryRawUnsafe<DbRule[]>(
    `SELECT r.id, r.nome, r.kind, r.enabled, r.message, r.include_feedback,
            r.image_mime, NULL AS image_data, r.image_name, r.send_hour, r.send_minute,
            r.recurrence, r.weekday, r.month_day, r.days_before, r.audience, r.servico,
            r.created_by_id, r.created_at, r.updated_at,
            (r.image_mime IS NOT NULL AND r.image_data IS NOT NULL) AS has_image,
            COALESCE((
              SELECT COUNT(*)::int FROM support_message_rule_sends s
              WHERE s.rule_id = r.id AND s.sent_at >= $1 AND s.status = 'enviado'
            ), 0) AS enviados_hoje
     FROM support_message_rules r
     ORDER BY r.enabled DESC, r.id DESC`,
    today
  )
  return rows
    .filter((r) => !opts?.servico || !r.servico || r.servico === opts.servico)
    .map((r) => mapRule(r, false))
}

export async function getSupportMessageRule(id: number): Promise<SupportMessageRuleRow | null> {
  await ensureSupportMessageRulesTables()
  const rows = await prisma.$queryRawUnsafe<DbRule[]>(
    `SELECT ${RULE_COLUMNS} FROM support_message_rules WHERE id = $1`,
    id
  )
  const row = rows[0]
  return row ? mapRule(row, true) : null
}

export async function createSupportMessageRule(
  input: SupportRuleInput,
  createdById?: number | null
): Promise<SupportMessageRuleRow> {
  await ensureSupportMessageRulesTables()
  const data = normalizeInput(input)
  const rows = await prisma.$queryRawUnsafe<DbRule[]>(
    `INSERT INTO support_message_rules
      (nome, kind, enabled, message, include_feedback, image_mime, image_data, image_name,
       send_hour, send_minute, recurrence, weekday, month_day, days_before, audience, servico,
       created_by_id, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,NOW(),NOW())
     RETURNING ${RULE_COLUMNS}`,
    data.nome,
    data.kind,
    data.enabled,
    data.message,
    data.includeFeedback,
    input.image?.mimeType ?? null,
    input.image?.base64 ?? null,
    input.image ? input.image.name?.trim() || 'imagem' : null,
    data.sendHour,
    data.sendMinute,
    data.recurrence,
    data.weekday,
    data.monthDay,
    data.daysBefore.join(','),
    data.audience,
    data.servico,
    createdById ?? null
  )
  return mapRule(rows[0], true)
}

export async function updateSupportMessageRule(
  id: number,
  input: SupportRuleInput
): Promise<SupportMessageRuleRow | null> {
  await ensureSupportMessageRulesTables()
  const existing = await prisma
    .$queryRawUnsafe<DbRule[]>(`SELECT ${RULE_COLUMNS} FROM support_message_rules WHERE id = $1`, id)
    .then((r) => r[0] ?? null)
  if (!existing) return null
  const data = normalizeInput(input, existing)
  const imageMime =
    input.image !== undefined ? input.image?.mimeType ?? null : existing.image_mime
  const imageData =
    input.image !== undefined ? input.image?.base64 ?? null : existing.image_data
  const imageName =
    input.image !== undefined
      ? input.image
        ? input.image.name?.trim() || 'imagem'
        : null
      : existing.image_name
  const rows = await prisma.$queryRawUnsafe<DbRule[]>(
    `UPDATE support_message_rules
     SET nome = $1, kind = $2, enabled = $3, message = $4, include_feedback = $5,
         image_mime = $6, image_data = $7, image_name = $8, send_hour = $9, send_minute = $10,
         recurrence = $11, weekday = $12, month_day = $13, days_before = $14, audience = $15,
         servico = $16, updated_at = NOW()
     WHERE id = $17
     RETURNING ${RULE_COLUMNS}`,
    data.nome,
    data.kind,
    data.enabled,
    data.message,
    data.includeFeedback,
    imageMime,
    imageData,
    imageName,
    data.sendHour,
    data.sendMinute,
    data.recurrence,
    data.weekday,
    data.monthDay,
    data.daysBefore.join(','),
    data.audience,
    data.servico,
    id
  )
  return rows[0] ? mapRule(rows[0], true) : null
}

export async function deleteSupportMessageRule(id: number): Promise<boolean> {
  await ensureSupportMessageRulesTables()
  const deleted = await prisma.$executeRawUnsafe(
    'DELETE FROM support_message_rules WHERE id = $1',
    id
  )
  return Number(deleted) > 0
}

type MatchClient = {
  id: number
  nome: string
  whatsapp: string
  servico: string
  plano: string
  dataFim: Date
  status: string
  valor: number | string | { toString(): string } | null
}

async function matchClientsForRule(
  rule: Pick<
    SupportMessageRuleRow,
    'kind' | 'daysBefore' | 'audience' | 'servico' | 'recurrence' | 'weekday' | 'monthDay'
  >,
  today: Date
): Promise<Array<MatchClient & { dias: number }>> {
  if (rule.kind === 'recorrente') {
    if (rule.recurrence === 'semanal' && isoWeekday(today) !== rule.weekday) return []
    if (rule.recurrence === 'mensal') {
      const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()
      const target = Math.min(rule.monthDay ?? 1, lastDay)
      if (today.getDate() !== target) return []
    }
  }

  const statusFilter =
    rule.kind === 'antes_fim' || rule.audience === 'ativos'
      ? { status: 'ativo' }
      : { status: { in: ['ativo', 'vencido'] } }

  const clients = await prisma.client.findMany({
    where: {
      ...statusFilter,
      ...(rule.servico ? { servico: rule.servico } : {}),
    },
    select: {
      id: true,
      nome: true,
      whatsapp: true,
      servico: true,
      plano: true,
      dataFim: true,
      status: true,
      valor: true,
    },
    orderBy: { nome: 'asc' },
  })

  return clients
    .map((c) => ({ ...c, dias: daysUntil(c.dataFim, today) }))
    .filter((c) => (rule.kind === 'antes_fim' ? rule.daysBefore.includes(c.dias) : true))
}

export async function previewSupportMessageRule(
  input: SupportRuleInput,
  servicoScope?: 'netflix' | 'iptv' | null
): Promise<{
  count: number
  clients: Array<{ id: number; nome: string; servico: string; status: string; dataFim: string; dias: number }>
}> {
  await markExpiredClientsStatus().catch(() => {})
  const data = normalizeInput({
    nome: input.nome || 'Pré-visualização',
    message: input.message || 'Pré-visualização',
    ...input,
  })
  const today = startOfDay()
  const matched = await matchClientsForRule(
    {
      kind: data.kind,
      daysBefore: data.daysBefore,
      audience: data.audience,
      servico: servicoScope ?? data.servico,
      recurrence: data.recurrence,
      weekday: data.weekday,
      monthDay: data.monthDay,
    },
    today
  )
  return {
    count: matched.length,
    clients: matched.slice(0, 40).map((c) => ({
      id: c.id,
      nome: c.nome,
      servico: c.servico,
      status: c.status,
      dataFim: c.dataFim.toISOString(),
      dias: c.dias,
    })),
  }
}

function sendKeyFor(rule: SupportMessageRuleRow, dias: number, today: Date): string {
  if (rule.kind === 'antes_fim') return `${ymd(today)}:${dias}`
  return ymd(today)
}

function isRuleDueNow(rule: SupportMessageRuleRow, now: Date): boolean {
  if (!rule.enabled) return false
  const minutesNow = now.getHours() * 60 + now.getMinutes()
  const minutesSend = rule.sendHour * 60 + rule.sendMinute
  return minutesNow >= minutesSend
}

async function alreadySent(ruleId: number, clientId: number, sendKey: string): Promise<boolean> {
  const rows = await prisma.$queryRawUnsafe<Array<{ id: number }>>(
    `SELECT id FROM support_message_rule_sends
     WHERE rule_id = $1 AND client_id = $2 AND send_key = $3 AND status = 'enviado'
     LIMIT 1`,
    ruleId,
    clientId,
    sendKey
  )
  return rows.length > 0
}

async function recordSend(
  ruleId: number,
  clientId: number,
  sendKey: string,
  status: 'enviado' | 'falhou',
  error?: string | null
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `INSERT INTO support_message_rule_sends (rule_id, client_id, send_key, status, error, sent_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (rule_id, client_id, send_key)
     DO UPDATE SET status = EXCLUDED.status, error = EXCLUDED.error, sent_at = NOW()`,
    ruleId,
    clientId,
    sendKey,
    status,
    error ?? null
  )
}

/** Envia as regras activas cuja hora já passou e ainda não foram enviadas hoje. */
export async function processSupportMessageRules(): Promise<{ sent: number; failed: number }> {
  if (processing) return { sent: 0, failed: 0 }
  processing = true
  let sent = 0
  let failed = 0
  try {
    await ensureSupportMessageRulesTables()
    if (!(await isWhatsappPanelEnabled())) return { sent: 0, failed: 0 }
    await markExpiredClientsStatus().catch(() => {})

    const now = new Date()
    const today = startOfDay(now)
    const rules = await prisma.$queryRawUnsafe<DbRule[]>(
      `SELECT ${RULE_COLUMNS} FROM support_message_rules WHERE enabled = TRUE ORDER BY id ASC`
    )

    for (const raw of rules) {
      const rule = mapRule(raw, true)
      if (!isRuleDueNow(rule, now)) continue
      const clients = await matchClientsForRule(rule, today)
      for (const client of clients) {
        const key = sendKeyFor(rule, client.dias, today)
        if (await alreadySent(rule.id, client.id, key)) continue
        const image =
          raw.image_mime && raw.image_data
            ? { mimeType: raw.image_mime, base64: raw.image_data }
            : null
        const result = await sendSupportWhatsAppToClient(
          {
            ...client,
            valor:
              client.valor == null
                ? null
                : typeof client.valor === 'object'
                  ? client.valor
                  : Number(client.valor),
          },
          rule.message,
          image,
          rule.includeFeedback
        )
        if (result.ok) {
          await recordSend(rule.id, client.id, key, 'enviado')
          sent++
        } else {
          failed++
          console.error(
            `[support-rules] Falha regra #${rule.id} cliente #${client.id}: ${result.error}`
          )
        }
        await new Promise((resolve) => setTimeout(resolve, 120))
      }
    }
  } finally {
    processing = false
  }
  return { sent, failed }
}
