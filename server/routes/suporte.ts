import { Router } from 'express'
import { prisma } from '../lib/prisma.js'
import {
  authMiddleware,
  canAccessServico,
  canAccessSuporte,
} from '../middleware/auth.js'
import type { AuthPayload } from '../middleware/auth.js'
import { auditLog } from '../middleware/audit.js'
import {
  formatClientMessage,
  sendWhatsAppMessageDetailed,
} from '../services/whatsapp.js'
import {
  appendSupportFeedback,
  createFollowUp,
  ensureSupportFollowUpsTable,
  listDueFollowUps,
  listFollowUpsInRange,
  updateFollowUp,
} from '../lib/supportFollowUps.js'

const router = Router()
const MAX_MESSAGE_LEN = 2000

router.use(authMiddleware)

function parseRangeDate(raw: unknown, fallback: Date): Date {
  if (typeof raw !== 'string' || !raw.trim()) return fallback
  const s = raw.trim().slice(0, 10)
  const [y, m, d] = s.split('-').map(Number)
  if (!y || !m || !d) return fallback
  const dt = new Date(y, m - 1, d)
  dt.setHours(0, 0, 0, 0)
  return dt
}

/** Pendentes vencidos / hoje — banner de avisos. */
router.get('/follow-ups/due', async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessSuporte(user.role)) {
    return res.status(403).json({ error: 'Sem acesso ao centro de suporte' })
  }
  try {
    await ensureSupportFollowUpsTable()
    const items = await listDueFollowUps()
    const filtered = items.filter((f) => {
      const servico = f.client?.servico
      return !servico || canAccessServico(user.role, servico)
    })
    res.json({ count: filtered.length, items: filtered })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro ao listar follow-ups'
    res.status(500).json({ error: msg })
  }
})

/** Lista no intervalo (calendário). Query: from, to (YYYY-MM-DD). */
router.get('/follow-ups', async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessSuporte(user.role)) {
    return res.status(403).json({ error: 'Sem acesso ao centro de suporte' })
  }
  try {
    const now = new Date()
    const defaultFrom = new Date(now.getFullYear(), now.getMonth(), 1)
    const defaultTo = new Date(now.getFullYear(), now.getMonth() + 1, 0)
    const from = parseRangeDate(req.query.from, defaultFrom)
    const to = parseRangeDate(req.query.to, defaultTo)
    if (to < from) {
      return res.status(400).json({ error: 'Intervalo de datas inválido' })
    }
    await ensureSupportFollowUpsTable()
    const items = await listFollowUpsInRange(from, to)
    const filtered = items.filter((f) => {
      const servico = f.client?.servico
      return !servico || canAccessServico(user.role, servico)
    })
    res.json({ from: from.toISOString(), to: to.toISOString(), items: filtered })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro ao listar follow-ups'
    res.status(500).json({ error: msg })
  }
})

router.post(
  '/follow-ups',
  auditLog('create_support_followup', 'client', (req) => {
    const id = Number(req.body?.clientId)
    return Number.isFinite(id) && id > 0 ? id : undefined
  }),
  async (req, res) => {
    const user = (req as unknown as { user: AuthPayload }).user
    if (!canAccessSuporte(user.role)) {
      return res.status(403).json({ error: 'Sem acesso ao centro de suporte' })
    }
    const clientId = Number(req.body?.clientId)
    if (!Number.isFinite(clientId) || clientId < 1) {
      return res.status(400).json({ error: 'Cliente inválido' })
    }
    const dueRaw = req.body?.dueAt
    if (dueRaw == null || String(dueRaw).trim() === '') {
      return res.status(400).json({ error: 'Data do follow-up obrigatória' })
    }
    const client = await prisma.client.findUnique({
      where: { id: clientId },
      select: { id: true, servico: true },
    })
    if (!client) return res.status(404).json({ error: 'Cliente não encontrado' })
    if (!canAccessServico(user.role, client.servico)) {
      return res.status(403).json({ error: 'Sem acesso a este cliente' })
    }
    try {
      const created = await createFollowUp({
        clientId,
        dueAt: String(dueRaw),
        note: req.body?.note != null ? String(req.body.note) : null,
        createdById: user.userId,
      })
      res.status(201).json(created)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Erro ao criar follow-up'
      res.status(400).json({ error: msg })
    }
  }
)

router.patch(
  '/follow-ups/:id',
  auditLog('update_support_followup', 'client'),
  async (req, res) => {
    const user = (req as unknown as { user: AuthPayload }).user
    if (!canAccessSuporte(user.role)) {
      return res.status(403).json({ error: 'Sem acesso ao centro de suporte' })
    }
    const id = Number(req.params.id)
    if (!Number.isFinite(id) || id < 1) {
      return res.status(400).json({ error: 'Follow-up inválido' })
    }
    try {
      await ensureSupportFollowUpsTable()
      const existing = await prisma
        .$queryRawUnsafe<Array<{ id: number; client_id: number }>>(
          'SELECT id, client_id FROM support_follow_ups WHERE id = $1',
          id
        )
        .then((r) => r[0] ?? null)
      if (!existing) return res.status(404).json({ error: 'Follow-up não encontrado' })
      const client = await prisma.client.findUnique({
        where: { id: existing.client_id },
        select: { servico: true },
      })
      if (client && !canAccessServico(user.role, client.servico)) {
        return res.status(403).json({ error: 'Sem acesso a este cliente' })
      }
      const patch: { status?: string; dueAt?: string; note?: string | null } = {}
      if (req.body?.status != null) patch.status = String(req.body.status)
      if (req.body?.dueAt != null) patch.dueAt = String(req.body.dueAt)
      if (req.body?.note !== undefined) {
        patch.note = req.body.note == null ? null : String(req.body.note)
      }
      if (Object.keys(patch).length === 0) {
        return res.status(400).json({ error: 'Nada para atualizar' })
      }
      const updated = await updateFollowUp(id, patch)
      if (!updated) return res.status(404).json({ error: 'Follow-up não encontrado' })
      res.json(updated)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Erro ao atualizar follow-up'
      res.status(400).json({ error: msg })
    }
  }
)

router.post(
  '/send',
  auditLog('send_support_message', 'client', (req) => {
    const id = Number(req.body?.clientId)
    return Number.isFinite(id) && id > 0 ? id : undefined
  }),
  async (req, res) => {
    const user = (req as unknown as { user: AuthPayload }).user
    if (!canAccessSuporte(user.role)) {
      return res.status(403).json({ error: 'Sem acesso ao centro de suporte' })
    }

    const clientId = Number(req.body?.clientId)
    if (!Number.isFinite(clientId) || clientId < 1) {
      return res.status(400).json({ error: 'Cliente inválido' })
    }

    const rawMessage = req.body?.message != null ? String(req.body.message).trim() : ''
    if (!rawMessage) {
      return res.status(400).json({ error: 'Mensagem obrigatória' })
    }
    if (rawMessage.length > MAX_MESSAGE_LEN) {
      return res.status(400).json({
        error: `Mensagem demasiado longa (máx. ${MAX_MESSAGE_LEN} caracteres)`,
      })
    }

    const client = await prisma.client.findUnique({
      where: { id: clientId },
      select: {
        id: true,
        nome: true,
        whatsapp: true,
        servico: true,
        status: true,
      },
    })
    if (!client) return res.status(404).json({ error: 'Cliente não encontrado' })
    if (!canAccessServico(user.role, client.servico)) {
      return res.status(403).json({ error: 'Sem acesso a este cliente' })
    }

    const phoneDigits = client.whatsapp.replace(/\D/g, '')
    if (phoneDigits.length < 8) {
      return res.status(400).json({ error: 'Cliente sem WhatsApp válido' })
    }

    const withNome = rawMessage.replace(/\{\{\s*nome\s*\}\}/gi, client.nome)
    const withFeedback = appendSupportFeedback(withNome)
    const message = formatClientMessage(withFeedback)
    const result = await sendWhatsAppMessageDetailed(client.whatsapp, message)
    if (!result.ok) {
      const detail = result.error || 'WhatsApp não ligado'
      const apiUrl = process.env.WHATSAPP_API_URL?.replace(/\/$/, '')
      const token = process.env.WHATSAPP_TOKEN
      const pairUrl =
        apiUrl && token ? `${apiUrl}/pair?token=${encodeURIComponent(token)}` : undefined
      return res.status(503).json({
        ok: false,
        sent: false,
        error: detail,
        pairUrl,
        hint: pairUrl
          ? 'WhatsApp desligado — abra pairUrl, escaneie o QR e envie de novo.'
          : 'Confirme WHATSAPP_API_URL e WHATSAPP_TOKEN no servidor.',
      })
    }

    const excerpt = withNome.length > 120 ? `${withNome.slice(0, 117)}…` : withNome
    res.json({
      ok: true,
      sent: true,
      clientId: client.id,
      nome: client.nome,
      whatsapp: client.whatsapp,
      excerpt,
      feedbackIncluded: true,
    })
  }
)

export default router
