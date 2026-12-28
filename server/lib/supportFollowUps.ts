import { prisma } from './prisma.js'
import { notifyPanelUsers, formatDateBr } from './whatsappNotify.js'

export const SUPPORT_FEEDBACK_MARKER = 'Como correu este atendimento'
export const SUPPORT_FEEDBACK_TEXT =
  '*Como correu este atendimento?*\nResponda com uma nota de 1 a 5 (1 = mau, 5 = excelente) e, se quiser, um comentário curto. A sua opinião ajuda-nos a melhorar o suporte.'

export type SupportFollowUpKind = 'cliente' | 'global'

export type SupportFollowUpRow = {
  id: number
  clientId: number | null
  kind: SupportFollowUpKind
  dueAt: string
  note: string | null
  message: string | null
  includeFeedback: boolean
  image: { mimeType: string; dataUrl: string; name: string } | null
  status: string
  createdById: number | null
  notifiedAt: string | null
  createdAt: string
  updatedAt: string
  client?: { id: number; nome: string; whatsapp: string; servico: string; status: string }
}

function startOfDay(d: Date): Date {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

function endOfDay(d: Date): Date {
  const x = startOfDay(d)
  x.setHours(23, 59, 59, 999)
  return x
}

function parseDateTime(input: string | Date): Date {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) throw new Error('Data inválida')
    return input
  }
  const raw = String(input).trim()
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?/)
  if (!match) throw new Error('Data inválida')
  const y = Number(match[1])
  const m = Number(match[2])
  const day = Number(match[3])
  const hh = match[4] != null ? Number(match[4]) : 9
  const mm = match[5] != null ? Number(match[5]) : 0
  if (!y || !m || !day) throw new Error('Data inválida')
  if (hh > 23 || mm > 59) throw new Error('Hora inválida')
  const dt = new Date(y, m - 1, day, hh, mm, 0, 0)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== day) {
    throw new Error('Data inválida')
  }
  return dt
}

function formatDueLabel(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${formatDateBr(d)} ${hh}:${mm}`
}

export async function ensureSupportFollowUpsTable(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS support_follow_ups (
      id SERIAL PRIMARY KEY,
      client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
      due_at TIMESTAMP NOT NULL,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'pendente',
      created_by_id INTEGER,
      notified_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
      kind TEXT NOT NULL DEFAULT 'cliente',
      message TEXT,
      include_feedback BOOLEAN NOT NULL DEFAULT FALSE
    )
  `)
  await prisma.$executeRawUnsafe(`
    ALTER TABLE support_follow_ups ALTER COLUMN client_id DROP NOT NULL
  `).catch(() => {})
  await prisma.$executeRawUnsafe(`
    ALTER TABLE support_follow_ups ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'cliente'
  `).catch(() => {})
  await prisma.$executeRawUnsafe(`
    ALTER TABLE support_follow_ups ADD COLUMN IF NOT EXISTS message TEXT
  `).catch(() => {})
  await prisma.$executeRawUnsafe(`
    ALTER TABLE support_follow_ups ADD COLUMN IF NOT EXISTS include_feedback BOOLEAN NOT NULL DEFAULT FALSE
  `).catch(() => {})
  await prisma.$executeRawUnsafe(`
    ALTER TABLE support_follow_ups ADD COLUMN IF NOT EXISTS image_mime TEXT
  `).catch(() => {})
  await prisma.$executeRawUnsafe(`
    ALTER TABLE support_follow_ups ADD COLUMN IF NOT EXISTS image_data TEXT
  `).catch(() => {})
  await prisma.$executeRawUnsafe(`
    ALTER TABLE support_follow_ups ADD COLUMN IF NOT EXISTS image_name TEXT
  `).catch(() => {})
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS support_follow_ups_due_status_idx
    ON support_follow_ups (due_at, status)
  `).catch(() => {})
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS support_follow_ups_client_idx
    ON support_follow_ups (client_id)
  `).catch(() => {})
}

/** Acrescenta pedido de feedback se ainda não estiver no texto. */
export function appendSupportFeedback(message: string): string {
  const body = message.trim()
  if (!body) return body
  if (body.includes(SUPPORT_FEEDBACK_MARKER)) return body
  return `${body}\n\n${SUPPORT_FEEDBACK_TEXT}`
}

type DbRow = {
  id: number
  client_id: number | null
  kind?: string | null
  due_at: Date
  note: string | null
  message?: string | null
  include_feedback?: boolean | null
  image_mime?: string | null
  image_data?: string | null
  image_name?: string | null
  status: string
  created_by_id: number | null
  notified_at: Date | null
  created_at: Date
  updated_at: Date
  client_nome?: string
  client_whatsapp?: string
  client_servico?: string
  client_status?: string
}

const FOLLOW_UP_COLUMNS = `id, client_id, kind, due_at, note, message, include_feedback,
  image_mime, image_data, image_name, status, created_by_id, notified_at, created_at, updated_at`

const FOLLOW_UP_SELECT = `f.id, f.client_id, f.kind, f.due_at, f.note, f.message, f.include_feedback,
            f.image_mime, f.image_data, f.image_name, f.status, f.created_by_id, f.notified_at,
            f.created_at, f.updated_at, c.nome AS client_nome, c.whatsapp AS client_whatsapp,
            c.servico AS client_servico, c.status AS client_status`

function mapRow(r: DbRow): SupportFollowUpRow {
  const kind: SupportFollowUpKind = r.kind === 'global' ? 'global' : 'cliente'
  const row: SupportFollowUpRow = {
    id: r.id,
    clientId: r.client_id,
    kind,
    dueAt: new Date(r.due_at).toISOString(),
    note: r.note,
    message: r.message ?? null,
    includeFeedback: r.include_feedback === true,
    image:
      r.image_mime && r.image_data
        ? {
            mimeType: r.image_mime,
            dataUrl: `data:${r.image_mime};base64,${r.image_data}`,
            name: r.image_name || 'imagem',
          }
        : null,
    status: r.status,
    createdById: r.created_by_id,
    notifiedAt: r.notified_at ? new Date(r.notified_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  }
  if (r.client_id != null && r.client_nome != null) {
    row.client = {
      id: r.client_id,
      nome: r.client_nome,
      whatsapp: r.client_whatsapp ?? '',
      servico: r.client_servico ?? '',
      status: r.client_status ?? '',
    }
  }
  return row
}

export async function listFollowUpsInRange(
  from: Date,
  to: Date
): Promise<SupportFollowUpRow[]> {
  await ensureSupportFollowUpsTable()
  const rows = await prisma.$queryRawUnsafe<DbRow[]>(
    `SELECT ${FOLLOW_UP_SELECT}
     FROM support_follow_ups f
     LEFT JOIN clients c ON c.id = f.client_id
     WHERE f.due_at >= $1 AND f.due_at <= $2
     ORDER BY f.due_at ASC, f.id ASC`,
    startOfDay(from),
    endOfDay(to)
  )
  return rows.map(mapRow)
}

/** Pendentes com dueAt <= fim do dia de hoje. */
export async function listDueFollowUps(): Promise<SupportFollowUpRow[]> {
  await ensureSupportFollowUpsTable()
  const endToday = startOfDay(new Date())
  endToday.setHours(23, 59, 59, 999)
  const rows = await prisma.$queryRawUnsafe<DbRow[]>(
    `SELECT ${FOLLOW_UP_SELECT}
     FROM support_follow_ups f
     LEFT JOIN clients c ON c.id = f.client_id
     WHERE f.status = 'pendente' AND f.due_at <= $1
     ORDER BY f.due_at ASC, f.id ASC`,
    endToday
  )
  return rows.map(mapRow)
}

export async function countDueFollowUps(): Promise<number> {
  await ensureSupportFollowUpsTable()
  const endToday = startOfDay(new Date())
  endToday.setHours(23, 59, 59, 999)
  const rows = await prisma.$queryRawUnsafe<Array<{ n: bigint | number }>>(
    `SELECT COUNT(*)::int AS n FROM support_follow_ups
     WHERE status = 'pendente' AND due_at <= $1`,
    endToday
  ).catch(() => [{ n: 0 }])
  return Number(rows[0]?.n ?? 0)
}

export async function createFollowUp(opts: {
  clientId?: number | null
  kind?: SupportFollowUpKind
  dueAt: string | Date
  note?: string | null
  message?: string | null
  includeFeedback?: boolean
  image?: { mimeType: string; base64: string; name?: string | null } | null
  createdById?: number | null
}): Promise<SupportFollowUpRow> {
  await ensureSupportFollowUpsTable()
  const kind: SupportFollowUpKind = opts.kind === 'global' ? 'global' : 'cliente'
  const clientId = kind === 'global' ? null : opts.clientId ?? null
  if (kind === 'cliente' && (clientId == null || clientId < 1)) {
    throw new Error('Cliente inválido')
  }
  const due = parseDateTime(opts.dueAt)
  const note = opts.note?.trim() || null
  const message = opts.message?.trim() || null
  if (kind === 'global' && !message) {
    throw new Error('Mensagem global obrigatória')
  }
  const rows = await prisma.$queryRawUnsafe<DbRow[]>(
    `INSERT INTO support_follow_ups
      (client_id, kind, due_at, note, message, include_feedback, image_mime, image_data, image_name, status, created_by_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pendente', $10, NOW(), NOW())
     RETURNING ${FOLLOW_UP_COLUMNS}`,
    clientId,
    kind,
    due,
    note,
    message,
    opts.includeFeedback === true,
    opts.image?.mimeType ?? null,
    opts.image?.base64 ?? null,
    opts.image?.name?.trim() || (opts.image ? 'imagem' : null),
    opts.createdById ?? null
  )
  const created = rows[0]
  const mapped = mapRow(created)
  if (clientId != null) {
    const client = await prisma.client.findUnique({
      where: { id: clientId },
      select: { id: true, nome: true, whatsapp: true, servico: true, status: true },
    })
    if (client) mapped.client = client
  }
  return mapped
}

export async function updateFollowUp(
  id: number,
  patch: {
    status?: string
    dueAt?: string | Date
    note?: string | null
    message?: string | null
    includeFeedback?: boolean
    image?: { mimeType: string; base64: string; name?: string | null } | null
  }
): Promise<SupportFollowUpRow | null> {
  await ensureSupportFollowUpsTable()
  const existing = await prisma.$queryRawUnsafe<DbRow[]>(
    `SELECT ${FOLLOW_UP_COLUMNS} FROM support_follow_ups WHERE id = $1`,
    id
  ).then((r) => r[0] ?? null)
  if (!existing) return null

  const status =
    patch.status != null && ['pendente', 'feito', 'cancelado'].includes(patch.status)
      ? patch.status
      : existing.status
  const dueAt = patch.dueAt != null ? parseDateTime(patch.dueAt) : existing.due_at
  const note =
    patch.note !== undefined ? (patch.note?.trim() || null) : existing.note
  const message =
    patch.message !== undefined ? (patch.message?.trim() || null) : existing.message ?? null
  const includeFeedback =
    patch.includeFeedback !== undefined
      ? patch.includeFeedback === true
      : existing.include_feedback === true
  const imageMime =
    patch.image !== undefined ? patch.image?.mimeType ?? null : existing.image_mime ?? null
  const imageData =
    patch.image !== undefined ? patch.image?.base64 ?? null : existing.image_data ?? null
  const imageName =
    patch.image !== undefined
      ? patch.image
        ? patch.image.name?.trim() || 'imagem'
        : null
      : existing.image_name ?? null
  const kind = existing.kind === 'global' ? 'global' : 'cliente'
  if (kind === 'global' && !message) {
    throw new Error('Mensagem global obrigatória')
  }

  const rows = await prisma.$queryRawUnsafe<DbRow[]>(
    `UPDATE support_follow_ups
     SET status = $1, due_at = $2, note = $3, message = $4, include_feedback = $5,
         image_mime = $6, image_data = $7, image_name = $8, updated_at = NOW(),
         notified_at = CASE WHEN $1 <> 'pendente' THEN notified_at
                            WHEN $2 > NOW() THEN NULL
                            ELSE notified_at END
     WHERE id = $9
     RETURNING ${FOLLOW_UP_COLUMNS}`,
    status,
    dueAt,
    note,
    message,
    includeFeedback,
    imageMime,
    imageData,
    imageName,
    id
  )
  const updated = rows[0]
  if (!updated) return null
  const mapped = mapRow(updated)
  if (updated.client_id != null) {
    const client = await prisma.client.findUnique({
      where: { id: updated.client_id },
      select: { id: true, nome: true, whatsapp: true, servico: true, status: true },
    })
    if (client) mapped.client = client
  }
  return mapped
}

export async function deleteFollowUp(id: number): Promise<boolean> {
  await ensureSupportFollowUpsTable()
  const deleted = await prisma.$executeRawUnsafe(
    'DELETE FROM support_follow_ups WHERE id = $1',
    id
  )
  return Number(deleted) > 0
}

/**
 * Cron: ntfy para follow-ups pendentes due hoje/atrasados ainda sem notifiedAt.
 * Devolve contagem total de due (para digest) e quantos acabaram de notificar.
 */
export async function notifyDueSupportFollowUps(): Promise<{
  dueCount: number
  newlyNotified: number
}> {
  await ensureSupportFollowUpsTable()
  const due = await listDueFollowUps()
  const pendingNotify = due.filter((f) => !f.notifiedAt)
  if (pendingNotify.length > 0) {
    const lines = pendingNotify.slice(0, 12).map((f) => {
      const nome = f.kind === 'global' ? 'Mensagem global' : f.client?.nome ?? `#${f.clientId}`
      const dia = formatDueLabel(f.dueAt)
      const nota = (f.message || f.note) ? ` — ${(f.message || f.note || '').slice(0, 80)}` : ''
      return `• ${nome} (${dia})${nota}`
    })
    const more =
      pendingNotify.length > 12 ? `\n… e mais ${pendingNotify.length - 12}` : ''
    void notifyPanelUsers(
      'resumo',
      `Follow-ups de suporte (${pendingNotify.length}):\n${lines.join('\n')}${more}`
    )
    const ids = pendingNotify.map((f) => f.id)
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(', ')
    await prisma.$executeRawUnsafe(
      `UPDATE support_follow_ups SET notified_at = NOW(), updated_at = NOW()
       WHERE id IN (${placeholders})`,
      ...ids
    )
  }
  return { dueCount: due.length, newlyNotified: pendingNotify.length }
}
