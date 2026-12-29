import { Router } from 'express'
import { prisma } from '../lib/prisma.js'
import {
  authMiddleware,
  canAccessServico,
  canAccessSuporte,
  getRoleServicoFilter,
} from '../middleware/auth.js'
import type { AuthPayload } from '../middleware/auth.js'
import { auditLog } from '../middleware/audit.js'
import {
  createFollowUp,
  deleteFollowUp,
  ensureSupportFollowUpsTable,
  listDueFollowUps,
  listFollowUpsInRange,
  updateFollowUp,
} from '../lib/supportFollowUps.js'
import {
  MAX_BULK_RECIPIENTS,
  MAX_SUPPORT_MESSAGE_LEN,
  sendSupportWhatsAppToClient,
} from '../lib/supportMessage.js'
import { parseSupportImage } from '../lib/supportImage.js'
import {
  createSupportMessageRule,
  deleteSupportMessageRule,
  getSupportMessageRule,
  listSupportMessageRules,
  previewSupportMessageRule,
  processSupportMessageRules,
  updateSupportMessageRule,
  type SupportRuleInput,
} from '../lib/supportMessageRules.js'

const router = Router()
const MAX_MESSAGE_LEN = MAX_SUPPORT_MESSAGE_LEN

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
    const kind = req.body?.kind === 'global' || req.body?.global === true ? 'global' : 'cliente'
    const dueRaw = req.body?.dueAt
    if (dueRaw == null || String(dueRaw).trim() === '') {
      return res.status(400).json({ error: 'Data do follow-up obrigatória' })
    }
    const clientId = Number(req.body?.clientId)
    if (kind === 'cliente') {
      if (!Number.isFinite(clientId) || clientId < 1) {
        return res.status(400).json({ error: 'Cliente inválido' })
      }
      const client = await prisma.client.findUnique({
        where: { id: clientId },
        select: { id: true, servico: true },
      })
      if (!client) return res.status(404).json({ error: 'Cliente não encontrado' })
      if (!canAccessServico(user.role, client.servico)) {
        return res.status(403).json({ error: 'Sem acesso a este cliente' })
      }
    }
    const message = req.body?.message != null ? String(req.body.message).trim() : ''
    if (kind === 'global' && !message) {
      return res.status(400).json({ error: 'Mensagem global obrigatória' })
    }
    if (message.length > MAX_MESSAGE_LEN) {
      return res.status(400).json({
        error: `Mensagem demasiado longa (máx. ${MAX_MESSAGE_LEN} caracteres)`,
      })
    }
    try {
      const parsedImage = parseSupportImage(req.body?.image)
      if (!parsedImage.ok) {
        return res.status(400).json({ error: parsedImage.error })
      }
      const created = await createFollowUp({
        clientId: kind === 'cliente' ? clientId : null,
        kind,
        dueAt: String(dueRaw),
        note: req.body?.note != null ? String(req.body.note) : null,
        message: message || null,
        includeFeedback: req.body?.includeFeedback === true,
        image: parsedImage.image
          ? {
              mimeType: parsedImage.image.mimeType,
              base64: parsedImage.image.base64,
              name: req.body?.image?.name != null ? String(req.body.image.name) : 'imagem',
            }
          : null,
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
        .$queryRawUnsafe<Array<{ id: number; client_id: number | null }>>(
          'SELECT id, client_id FROM support_follow_ups WHERE id = $1',
          id
        )
        .then((r) => r[0] ?? null)
      if (!existing) return res.status(404).json({ error: 'Follow-up não encontrado' })
      if (existing.client_id != null) {
        const client = await prisma.client.findUnique({
          where: { id: existing.client_id },
          select: { servico: true },
        })
        if (client && !canAccessServico(user.role, client.servico)) {
          return res.status(403).json({ error: 'Sem acesso a este cliente' })
        }
      }
      const patch: {
        status?: string
        dueAt?: string
        note?: string | null
        message?: string | null
        includeFeedback?: boolean
        image?: { mimeType: string; base64: string; name?: string | null } | null
      } = {}
      if (req.body?.status != null) patch.status = String(req.body.status)
      if (req.body?.dueAt != null) patch.dueAt = String(req.body.dueAt)
      if (req.body?.note !== undefined) {
        patch.note = req.body.note == null ? null : String(req.body.note)
      }
      if (req.body?.message !== undefined) {
        const message = req.body.message == null ? '' : String(req.body.message)
        if (message.length > MAX_MESSAGE_LEN) {
          return res.status(400).json({
            error: `Mensagem demasiado longa (máx. ${MAX_MESSAGE_LEN} caracteres)`,
          })
        }
        patch.message = message
      }
      if (req.body?.includeFeedback !== undefined) {
        patch.includeFeedback = req.body.includeFeedback === true
      }
      if (req.body?.image !== undefined) {
        if (req.body.image == null) {
          patch.image = null
        } else {
          const parsedImage = parseSupportImage(req.body.image)
          if (!parsedImage.ok) {
            return res.status(400).json({ error: parsedImage.error })
          }
          patch.image = parsedImage.image
            ? {
                mimeType: parsedImage.image.mimeType,
                base64: parsedImage.image.base64,
                name: req.body.image?.name != null ? String(req.body.image.name) : 'imagem',
              }
            : null
        }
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

router.delete(
  '/follow-ups/:id',
  auditLog('delete_support_followup', 'client'),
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
        .$queryRawUnsafe<Array<{ id: number; client_id: number | null }>>(
          'SELECT id, client_id FROM support_follow_ups WHERE id = $1',
          id
        )
        .then((r) => r[0] ?? null)
      if (!existing) return res.status(404).json({ error: 'Follow-up não encontrado' })
      if (existing.client_id != null) {
        const client = await prisma.client.findUnique({
          where: { id: existing.client_id },
          select: { servico: true },
        })
        if (client && !canAccessServico(user.role, client.servico)) {
          return res.status(403).json({ error: 'Sem acesso a este cliente' })
        }
      }
      const deleted = await deleteFollowUp(id)
      if (!deleted) return res.status(404).json({ error: 'Follow-up não encontrado' })
      res.status(204).send()
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Erro ao eliminar follow-up'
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
    const parsedImage = parseSupportImage(req.body?.image)
    if (!parsedImage.ok) {
      return res.status(400).json({ error: parsedImage.error })
    }
    const includeFeedback = req.body?.includeFeedback === true

    const client = await prisma.client.findUnique({
      where: { id: clientId },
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
    })
    if (!client) return res.status(404).json({ error: 'Cliente não encontrado' })
    if (!canAccessServico(user.role, client.servico)) {
      return res.status(403).json({ error: 'Sem acesso a este cliente' })
    }

    const result = await sendSupportWhatsAppToClient(
      client,
      rawMessage,
      parsedImage.image,
      includeFeedback
    )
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

    res.json({
      ok: true,
      sent: true,
      clientId: client.id,
      nome: client.nome,
      whatsapp: client.whatsapp,
      excerpt: result.excerpt,
      feedbackIncluded: includeFeedback,
    })
  }
)

/**
 * Envio em massa: body { message, clientIds?: number[], selectAll?: boolean, global?: boolean, filters?: { servico?, status?, q? } }
 * selectAll usa os filtros (respeitando o perfil do operador).
 * global envia a todos os clientes acessíveis, excepto cancelados. Máx. MAX_BULK_RECIPIENTS.
 */
router.post(
  '/send-bulk',
  auditLog('send_support_bulk', 'client'),
  async (req, res) => {
    const user = (req as unknown as { user: AuthPayload }).user
    if (!canAccessSuporte(user.role)) {
      return res.status(403).json({ error: 'Sem acesso ao centro de suporte' })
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
    const parsedImage = parseSupportImage(req.body?.image)
    if (!parsedImage.ok) {
      return res.status(400).json({ error: parsedImage.error })
    }
    const includeFeedback = req.body?.includeFeedback === true

    const isGlobal = req.body?.global === true
    const selectAll = req.body?.selectAll === true
    const filters = (req.body?.filters ?? {}) as {
      servico?: string
      status?: string
      q?: string
    }
    const roleFilter = getRoleServicoFilter(user.role)

    let clients: Array<{
      id: number
      nome: string
      whatsapp: string
      servico: string
      plano: string
      dataFim: Date
      status: string
      valor: number | { toString(): string }
    }> = []

    if (isGlobal || selectAll) {
      const where: Record<string, unknown> = {}
      if (roleFilter) where.servico = roleFilter
      else if (!isGlobal && (filters.servico === 'netflix' || filters.servico === 'iptv')) {
        where.servico = filters.servico
      }
      if (isGlobal) {
        where.status = { notIn: ['cancelado', 'desativado'] }
      } else if (
        filters.status === 'ativo' ||
        filters.status === 'vencido' ||
        filters.status === 'cancelado'
      ) {
        where.status = filters.status
      }
      const q = !isGlobal && typeof filters.q === 'string' ? filters.q.trim() : ''
      if (q) {
        where.OR = [
          { nome: { contains: q, mode: 'insensitive' } },
          { whatsapp: { contains: q } },
        ]
      }
      clients = await prisma.client.findMany({
        where: where as never,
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
        take: MAX_BULK_RECIPIENTS + 1,
      })
    } else {
      const rawIds: unknown[] = Array.isArray(req.body?.clientIds) ? req.body.clientIds : []
      const parsedIds = rawIds
        .map((x) => Number(x))
        .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
      const ids: number[] = [...new Set<number>(parsedIds)]
      if (ids.length === 0) {
        return res.status(400).json({ error: 'Seleccione pelo menos um cliente' })
      }
      if (ids.length > MAX_BULK_RECIPIENTS) {
        return res.status(400).json({
          error: `Máximo de ${MAX_BULK_RECIPIENTS} destinatários por envio`,
        })
      }
      const found = await prisma.client.findMany({
        where: { id: { in: ids } },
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
      })
      clients = found.filter((c) => canAccessServico(user.role, c.servico))
    }

    if (clients.length === 0) {
      return res.status(400).json({ error: 'Nenhum destinatário válido' })
    }
    if (clients.length > MAX_BULK_RECIPIENTS) {
      return res.status(400).json({
        error: `Demasiados destinatários (${clients.length}). Máximo ${MAX_BULK_RECIPIENTS} — refine os filtros.`,
      })
    }

    const results: Array<{
      clientId: number
      nome: string
      ok: boolean
      error?: string
    }> = []
    let sent = 0
    let failed = 0

    for (const client of clients) {
      const r = await sendSupportWhatsAppToClient(
        client,
        rawMessage,
        parsedImage.image,
        includeFeedback
      )
      if (r.ok) {
        sent++
        results.push({ clientId: client.id, nome: client.nome, ok: true })
      } else {
        failed++
        results.push({
          clientId: client.id,
          nome: client.nome,
          ok: false,
          error: r.error,
        })
      }
      // Pequena pausa para reduzir risco de rate-limit na API WhatsApp
      await new Promise((resolve) => setTimeout(resolve, 120))
    }

    res.json({
      ok: failed === 0,
      total: clients.length,
      sent,
      failed,
      feedbackIncluded: includeFeedback,
      results,
    })
  }
)

function parseRuleImage(body: unknown):
  | { ok: true; image: { mimeType: string; base64: string; name?: string | null } | null | undefined }
  | { ok: false; error: string } {
  if (body === undefined) return { ok: true, image: undefined }
  if (body == null) return { ok: true, image: null }
  const parsed = parseSupportImage(body)
  if (!parsed.ok) return parsed
  if (!parsed.image) return { ok: true, image: null }
  const name =
    typeof body === 'object' && body && 'name' in body && (body as { name?: unknown }).name != null
      ? String((body as { name?: unknown }).name)
      : 'imagem'
  return {
    ok: true,
    image: { mimeType: parsed.image.mimeType, base64: parsed.image.base64, name },
  }
}

function ruleBody(reqBody: Record<string, unknown> | undefined): SupportRuleInput {
  const body = reqBody ?? {}
  return {
    nome: body.nome != null ? String(body.nome) : undefined,
    kind: body.kind != null ? String(body.kind) : undefined,
    enabled: body.enabled !== undefined ? body.enabled === true : undefined,
    message: body.message != null ? String(body.message) : undefined,
    includeFeedback: body.includeFeedback !== undefined ? body.includeFeedback === true : undefined,
    sendHour: body.sendHour != null ? Number(body.sendHour) : undefined,
    sendMinute: body.sendMinute != null ? Number(body.sendMinute) : undefined,
    recurrence: body.recurrence != null ? String(body.recurrence) : body.recurrence === null ? null : undefined,
    weekday: body.weekday != null ? Number(body.weekday) : body.weekday === null ? null : undefined,
    monthDay: body.monthDay != null ? Number(body.monthDay) : body.monthDay === null ? null : undefined,
    daysBefore: body.daysBefore,
    audience: body.audience != null ? String(body.audience) : undefined,
    servico: body.servico !== undefined ? (body.servico == null ? null : String(body.servico)) : undefined,
  }
}

function canSeeRule(
  role: string,
  servico: string | null
): boolean {
  const scope = getRoleServicoFilter(role)
  if (!scope) return true
  return !servico || servico === scope
}

router.get('/regras', async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessSuporte(user.role)) {
    return res.status(403).json({ error: 'Sem acesso ao centro de suporte' })
  }
  try {
    void processSupportMessageRules().catch((e) => {
      console.error('[suporte] processSupportMessageRules:', e)
    })
    const items = await listSupportMessageRules({ servico: getRoleServicoFilter(user.role) })
    res.json({ items })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro ao listar regras'
    res.status(500).json({ error: msg })
  }
})

router.post('/regras/preview', async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessSuporte(user.role)) {
    return res.status(403).json({ error: 'Sem acesso ao centro de suporte' })
  }
  try {
    const preview = await previewSupportMessageRule(
      ruleBody(req.body as Record<string, unknown>),
      getRoleServicoFilter(user.role)
    )
    res.json(preview)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro ao pré-visualizar regra'
    res.status(400).json({ error: msg })
  }
})

router.get('/regras/:id', async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessSuporte(user.role)) {
    return res.status(403).json({ error: 'Sem acesso ao centro de suporte' })
  }
  const id = Number(req.params.id)
  if (!Number.isFinite(id) || id < 1) return res.status(400).json({ error: 'Regra inválida' })
  try {
    const rule = await getSupportMessageRule(id)
    if (!rule) return res.status(404).json({ error: 'Regra não encontrada' })
    if (!canSeeRule(user.role, rule.servico)) {
      return res.status(403).json({ error: 'Sem acesso a esta regra' })
    }
    res.json(rule)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro ao carregar regra'
    res.status(500).json({ error: msg })
  }
})

router.post(
  '/regras',
  auditLog('create_support_rule', 'client'),
  async (req, res) => {
    const user = (req as unknown as { user: AuthPayload }).user
    if (!canAccessSuporte(user.role)) {
      return res.status(403).json({ error: 'Sem acesso ao centro de suporte' })
    }
    const parsedImage = parseRuleImage(req.body?.image)
    if (!parsedImage.ok) return res.status(400).json({ error: parsedImage.error })
    const input = ruleBody(req.body as Record<string, unknown>)
    const scope = getRoleServicoFilter(user.role)
    if (scope) input.servico = scope
    input.image = parsedImage.image ?? null
    try {
      const created = await createSupportMessageRule(input, user.userId)
      res.status(201).json(created)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Erro ao criar regra'
      res.status(400).json({ error: msg })
    }
  }
)

router.patch(
  '/regras/:id',
  auditLog('update_support_rule', 'client'),
  async (req, res) => {
    const user = (req as unknown as { user: AuthPayload }).user
    if (!canAccessSuporte(user.role)) {
      return res.status(403).json({ error: 'Sem acesso ao centro de suporte' })
    }
    const id = Number(req.params.id)
    if (!Number.isFinite(id) || id < 1) return res.status(400).json({ error: 'Regra inválida' })
    try {
      const existing = await getSupportMessageRule(id)
      if (!existing) return res.status(404).json({ error: 'Regra não encontrada' })
      if (!canSeeRule(user.role, existing.servico)) {
        return res.status(403).json({ error: 'Sem acesso a esta regra' })
      }
      const parsedImage = parseRuleImage(req.body?.image)
      if (!parsedImage.ok) return res.status(400).json({ error: parsedImage.error })
      const input = ruleBody(req.body as Record<string, unknown>)
      const scope = getRoleServicoFilter(user.role)
      if (scope) input.servico = scope
      if (parsedImage.image !== undefined) input.image = parsedImage.image
      const updated = await updateSupportMessageRule(id, input)
      if (!updated) return res.status(404).json({ error: 'Regra não encontrada' })
      res.json(updated)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Erro ao actualizar regra'
      res.status(400).json({ error: msg })
    }
  }
)

router.delete(
  '/regras/:id',
  auditLog('delete_support_rule', 'client'),
  async (req, res) => {
    const user = (req as unknown as { user: AuthPayload }).user
    if (!canAccessSuporte(user.role)) {
      return res.status(403).json({ error: 'Sem acesso ao centro de suporte' })
    }
    const id = Number(req.params.id)
    if (!Number.isFinite(id) || id < 1) return res.status(400).json({ error: 'Regra inválida' })
    try {
      const existing = await getSupportMessageRule(id)
      if (!existing) return res.status(404).json({ error: 'Regra não encontrada' })
      if (!canSeeRule(user.role, existing.servico)) {
        return res.status(403).json({ error: 'Sem acesso a esta regra' })
      }
      const deleted = await deleteSupportMessageRule(id)
      if (!deleted) return res.status(404).json({ error: 'Regra não encontrada' })
      res.status(204).send()
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Erro ao eliminar regra'
      res.status(400).json({ error: msg })
    }
  }
)

export default router
