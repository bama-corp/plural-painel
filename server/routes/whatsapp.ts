import { Router } from 'express'
import {
  authMiddleware,
  requireAdmin,
  canAccessSuporte,
} from '../middleware/auth.js'
import { auditLog } from '../middleware/audit.js'
import type { AuthPayload } from '../middleware/auth.js'
import {
  sendWhatsAppMessageDetailed,
  getBusinessPhone,
  formatClientMessage,
} from '../services/whatsapp.js'
import {
  isWhatsappPanelEnabled,
  setWhatsappPanelEnabled,
} from '../lib/panelSettings.js'

const router = Router()

router.use(authMiddleware)

type WhatsappHealth = {
  ok?: boolean
  enabled?: boolean
  whatsapp?: boolean
  awaitingQr?: boolean
  initError?: string
  media?: boolean
}

function apiConfig() {
  const apiUrl = process.env.WHATSAPP_API_URL?.replace(/\/$/, '')
  const token = process.env.WHATSAPP_TOKEN
  return { apiUrl, token }
}

function pairUrlFor(apiUrl: string, token: string) {
  return `${apiUrl}/pair?token=${encodeURIComponent(token)}`
}

async function fetchWhatsappHealth(apiUrl: string) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10_000)
  try {
    const healthRes = await fetch(`${apiUrl}/health`, { signal: controller.signal })
    return (await healthRes.json().catch(() => ({}))) as WhatsappHealth
  } finally {
    clearTimeout(timeout)
  }
}

async function postWhatsappApi(
  apiUrl: string,
  token: string,
  path: string,
  timeoutMs = 45_000
) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${apiUrl}${path}`, {
      method: 'POST',
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}` },
    })
    const body = (await res.json().catch(() => ({}))) as {
      error?: string
      message?: string
      connected?: boolean
      awaitingQr?: boolean
    }
    return { res, body }
  } finally {
    clearTimeout(timeout)
  }
}

function statusMessage(opts: {
  enabled: boolean
  connected: boolean
  awaitingQr: boolean
  initError?: string
}) {
  if (!opts.enabled) {
    return 'WhatsApp desactivado no painel. Os envios estão bloqueados.'
  }
  if (opts.connected) return 'WhatsApp ligado e pronto a enviar.'
  if (opts.initError) return `WhatsApp não online: ${opts.initError}`
  if (opts.awaitingQr) {
    return 'Aguarda QR Code — abra «Escanear QR» e ligue o dispositivo.'
  }
  return 'WhatsApp não está online na API.'
}

/** Estado da ligação à API WhatsApp. Roles do centro de suporte. */
router.get('/status', async (req, res) => {
  const user = (req as unknown as { user: AuthPayload }).user
  if (!canAccessSuporte(user.role)) {
    return res.status(403).json({ error: 'Sem permissão' })
  }
  const enabled = await isWhatsappPanelEnabled()
  try {
    const { apiUrl, token } = apiConfig()
    if (!apiUrl || !token) {
      return res.json({
        configured: false,
        enabled,
        connected: false,
        message: enabled
          ? 'Defina WHATSAPP_API_URL e WHATSAPP_TOKEN no .env'
          : 'WhatsApp desactivado no painel. Os envios estão bloqueados.',
      })
    }
    const health = await fetchWhatsappHealth(apiUrl)
    const initError =
      typeof health.initError === 'string' && health.initError.trim()
        ? health.initError.trim()
        : undefined
    const connected = enabled && health.whatsapp === true
    const awaitingQr = enabled && health.awaitingQr === true
    return res.json({
      configured: true,
      enabled,
      apiUrl,
      ok: health.ok === true,
      connected,
      awaitingQr,
      initError,
      media: health.media === true,
      message: statusMessage({ enabled, connected, awaitingQr, initError }),
      pairUrl: enabled ? pairUrlFor(apiUrl, token) : undefined,
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro ao consultar API WhatsApp'
    return res.status(enabled ? 503 : 200).json({
      configured: !!process.env.WHATSAPP_API_URL,
      enabled,
      connected: false,
      message: enabled ? msg : 'WhatsApp desactivado no painel. Os envios estão bloqueados.',
    })
  }
})

/** Envia mensagem de teste (admin). Body: { phone?: string } */
router.post('/test', requireAdmin, async (req, res) => {
  try {
    const raw = req.body?.phone != null ? String(req.body.phone) : getBusinessPhone()
    const phone = raw.replace(/\D/g, '')
    if (phone.length < 8) {
      return res.status(400).json({ error: 'Número inválido para teste.' })
    }
    const msg = formatClientMessage(
      [
        '*Teste de envio*',
        'Esta é uma mensagem de teste do painel Rove+.',
        'Se a recebeu, o WhatsApp está a funcionar correctamente.',
      ].join('\n')
    )
    const result = await sendWhatsAppMessageDetailed(raw, msg)
    if (!result.ok) {
      const { apiUrl, token } = apiConfig()
      const pairUrl = apiUrl && token ? pairUrlFor(apiUrl, token) : undefined
      return res.status(503).json({
        ok: false,
        sent: false,
        phone,
        error: result.error,
        pairUrl,
        hint: pairUrl
          ? 'Abra o link pairUrl, escaneie o QR no telemóvel (+244 933623143) e tente de novo.'
          : 'Configure WHATSAPP_API_URL e WHATSAPP_TOKEN; depois escaneie o QR em /pair.',
      })
    }
    res.json({ ok: true, sent: true, phone, message: 'Mensagem de teste enviada. Verifique o WhatsApp.' })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro ao enviar teste WhatsApp'
    res.status(500).json({ error: 'Erro ao enviar teste', detail: msg })
  }
})

/** Reinicia o cliente WhatsApp na API. Admin — útil antes de novo QR. */
router.post('/restart', requireAdmin, async (req, res) => {
  try {
    if (!(await isWhatsappPanelEnabled())) {
      return res.status(409).json({ error: 'Active o WhatsApp no painel antes de reiniciar.' })
    }
    const { apiUrl, token } = apiConfig()
    if (!apiUrl || !token) {
      return res.status(400).json({ error: 'WHATSAPP_API_URL ou WHATSAPP_TOKEN em falta' })
    }
    const { res: restartRes, body } = await postWhatsappApi(apiUrl, token, '/restart')
    if (!restartRes.ok) {
      return res.status(restartRes.status).json({
        ok: false,
        error: body.error || restartRes.statusText,
      })
    }
    const health = await fetchWhatsappHealth(apiUrl)
    res.json({
      ok: true,
      message: 'API reiniciada. Se ainda não estiver ligado, abra o QR e escaneie.',
      pairUrl: pairUrlFor(apiUrl, token),
      connected: health.whatsapp === true,
      awaitingQr: health.awaitingQr === true,
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro ao reiniciar WhatsApp'
    res.status(500).json({ error: msg })
  }
})

/** Activa o WhatsApp no painel e pede à API para ligar a sessão. */
router.post('/enable', requireAdmin, auditLog('enable_whatsapp', 'whatsapp'), async (_req, res) => {
  try {
    await setWhatsappPanelEnabled(true)
    const { apiUrl, token } = apiConfig()
    if (!apiUrl || !token) {
      return res.json({
        ok: true,
        enabled: true,
        connected: false,
        message: 'WhatsApp activado no painel. Falta configurar a API.',
      })
    }

    let start = await postWhatsappApi(apiUrl, token, '/start')
    if (start.res.status === 404) {
      const current = await fetchWhatsappHealth(apiUrl).catch(() => ({} as WhatsappHealth))
      if (current.whatsapp !== true) {
        start = await postWhatsappApi(apiUrl, token, '/restart')
      }
    }
    if (!start.res.ok && start.res.status !== 404) {
      return res.status(start.res.status).json({
        ok: false,
        enabled: true,
        error: start.body.error || start.res.statusText,
      })
    }

    await new Promise((r) => setTimeout(r, 1500))
    const health = await fetchWhatsappHealth(apiUrl).catch(() => ({} as WhatsappHealth))
    const connected = health.whatsapp === true
    const awaitingQr = health.awaitingQr === true
    res.json({
      ok: true,
      enabled: true,
      connected,
      awaitingQr,
      pairUrl: pairUrlFor(apiUrl, token),
      message: connected
        ? 'WhatsApp activado e ligado.'
        : awaitingQr
          ? 'WhatsApp activado. Escaneie o QR para ligar.'
          : 'WhatsApp activado. A sessão está a ligar.',
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro ao activar WhatsApp'
    res.status(500).json({ error: msg })
  }
})

/** Desactiva o WhatsApp no painel e pede à API para desligar a sessão. */
router.post('/disable', requireAdmin, auditLog('disable_whatsapp', 'whatsapp'), async (_req, res) => {
  try {
    await setWhatsappPanelEnabled(false)
    const { apiUrl, token } = apiConfig()
    let sessionStopped = false
    if (apiUrl && token) {
      try {
        const stop = await postWhatsappApi(apiUrl, token, '/stop')
        sessionStopped = stop.res.ok
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        console.error('[WhatsApp] Falha ao desligar sessão na API:', msg)
      }
    }
    res.json({
      ok: true,
      enabled: false,
      connected: false,
      sessionStopped,
      message: sessionStopped
        ? 'WhatsApp desactivado. A sessão foi desligada e os envios estão bloqueados.'
        : 'WhatsApp desactivado no painel. Os envios estão bloqueados.',
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro ao desactivar WhatsApp'
    res.status(500).json({ error: msg })
  }
})

export default router
