import { prisma } from './prisma.js'
import { notifyPanelUsers, formatDateBr } from './whatsappNotify.js'

export const SUPPORT_FEEDBACK_MARKER = 'O seu feedback é importante'
export const SUPPORT_FEEDBACK_TEXT =
  'O seu feedback é importante: responda com uma nota de 1 a 5 (1 = mau, 5 = excelente) e, se quiser, um comentário breve.'

export type SupportFollowUpRow = {
  id: number
  clientId: number
  dueAt: string
  note: string | null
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

function parseDay(input: string | Date): Date {
  if (input instanceof Date) return startOfDay(input)
  const s = String(input).slice(0, 10)
  const [y, m, day] = s.split('-').map(Number)
  if (!y || !m || !day) throw new Error('Data inválida')
  return startOfDay(new Date(y, m - 1, day))
}

export async function ensureSupportFollowUpsTable(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS support_follow_ups (
      id SERIAL PRIMARY KEY,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      due_at TIMESTAMP NOT NULL,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'pendente',
      created_by_id INTEGER,
      notified_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `)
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
  client_id: number
  due_at: Date
  note: string | null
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

function mapRow(r: DbRow): SupportFollowUpRow {
  const row: SupportFollowUpRow = {
    id: r.id,
    clientId: r.client_id,
    dueAt: startOfDay(new Date(r.due_at)).toISOString(),
    note: r.note,
    status: r.status,
    createdById: r.created_by_id,
    notifiedAt: r.notified_at ? new Date(r.notified_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  }
  if (r.client_nome != null) {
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
    `SELECT f.*, c.nome AS client_nome, c.whatsapp AS client_whatsapp,
            c.servico AS client_servico, c.status AS client_status
     FROM support_follow_ups f
     JOIN clients c ON c.id = f.client_id
     WHERE f.due_at >= $1 AND f.due_at <= $2
     ORDER BY f.due_at ASC, f.id ASC`,
    startOfDay(from),
    startOfDay(to)
  )
  return rows.map(mapRow)
}

/** Pendentes com dueAt <= fim do dia de hoje. */
export async function listDueFollowUps(): Promise<SupportFollowUpRow[]> {
  await ensureSupportFollowUpsTable()
  const endToday = startOfDay(new Date())
  endToday.setHours(23, 59, 59, 999)
  const rows = await prisma.$queryRawUnsafe<DbRow[]>(
    `SELECT f.*, c.nome AS client_nome, c.whatsapp AS client_whatsapp,
            c.servico AS client_servico, c.status AS client_status
     FROM support_follow_ups f
     JOIN clients c ON c.id = f.client_id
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
  clientId: number
  dueAt: string | Date
  note?: string | null
  createdById?: number | null
}): Promise<SupportFollowUpRow> {
  await ensureSupportFollowUpsTable()
  const due = parseDay(opts.dueAt)
  const note = opts.note?.trim() || null
  const rows = await prisma.$queryRawUnsafe<DbRow[]>(
    `INSERT INTO support_follow_ups (client_id, due_at, note, status, created_by_id, created_at, updated_at)
     VALUES ($1, $2, $3, 'pendente', $4, NOW(), NOW())
     RETURNING *`,
    opts.clientId,
    due,
    note,
    opts.createdById ?? null
  )
  const created = rows[0]
  const client = await prisma.client.findUnique({
    where: { id: opts.clientId },
    select: { id: true, nome: true, whatsapp: true, servico: true, status: true },
  })
  const mapped = mapRow(created)
  if (client) mapped.client = client
  return mapped
}

export async function updateFollowUp(
  id: number,
  patch: { status?: string; dueAt?: string | Date; note?: string | null }
): Promise<SupportFollowUpRow | null> {
  await ensureSupportFollowUpsTable()
  const existing = await prisma.$queryRawUnsafe<DbRow[]>(
    'SELECT * FROM support_follow_ups WHERE id = $1',
    id
  ).then((r) => r[0] ?? null)
  if (!existing) return null

  const status =
    patch.status != null && ['pendente', 'feito', 'cancelado'].includes(patch.status)
      ? patch.status
      : existing.status
  const dueAt = patch.dueAt != null ? parseDay(patch.dueAt) : existing.due_at
  const note =
    patch.note !== undefined ? (patch.note?.trim() || null) : existing.note

  const rows = await prisma.$queryRawUnsafe<DbRow[]>(
    `UPDATE support_follow_ups
     SET status = $1, due_at = $2, note = $3, updated_at = NOW(),
         notified_at = CASE WHEN $1 <> 'pendente' THEN notified_at
                            WHEN $2::date > CURRENT_DATE THEN NULL
                            ELSE notified_at END
     WHERE id = $4
     RETURNING *`,
    status,
    dueAt,
    note,
    id
  )
  const updated = rows[0]
  if (!updated) return null
  const mapped = mapRow(updated)
  const client = await prisma.client.findUnique({
    where: { id: updated.client_id },
    select: { id: true, nome: true, whatsapp: true, servico: true, status: true },
  })
  if (client) mapped.client = client
  return mapped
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
      const nome = f.client?.nome ?? `#${f.clientId}`
      const dia = formatDateBr(new Date(f.dueAt))
      const nota = f.note ? ` — ${f.note.slice(0, 80)}` : ''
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
