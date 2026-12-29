import { appendSupportFeedback } from './supportFollowUps.js'
import { tratamentoNome } from './tratamento.js'
import {
  formatValorKz,
  refreshPlanosCatalogo,
  servicoPagamentoLabel,
  valorMensalidadePlano,
} from './planos.js'
import {
  formatClientMessage,
  sendWhatsAppMessageDetailed,
  type WhatsAppImagePayload,
} from '../services/whatsapp.js'
import { prisma } from './prisma.js'
import { getPortalPinPlainMap } from './portalPinPlain.js'
import { clientAreaUrl } from './whatsappNotify.js'
import { messageNeedsAreaUrl, messageNeedsPortalPin } from './portalAccessSend.js'

const MAX_IMAGE_CAPTION_LEN = 1024

export const MAX_SUPPORT_MESSAGE_LEN = 2000
export const MAX_BULK_RECIPIENTS = 150

export type SupportMessageClient = {
  id: number
  nome: string
  whatsapp: string
  servico: string
  plano: string
  dataFim: Date | string
  status?: string
  valor?: number | string | { toString(): string } | null
  portalPin?: string | null
  areaUrl?: string | null
}

function daysUntilDate(dataFim: Date | string): number {
  const end = dataFim instanceof Date ? new Date(dataFim) : new Date(dataFim)
  end.setHours(0, 0, 0, 0)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((end.getTime() - today.getTime()) / (24 * 60 * 60 * 1000))
}

/** Substitui {{nome}}, {{plano}}, {{servico}}, {{dataFim}}, {{whatsapp}}, {{valor}}, {{dias}}, {{areaUrl}}, {{pin}}. */
export function personalizeSupportMessage(
  template: string,
  client: SupportMessageClient
): string {
  const dataFim =
    client.dataFim instanceof Date
      ? client.dataFim.toLocaleDateString('pt-BR')
      : new Date(client.dataFim).toLocaleDateString('pt-BR')
  const servicoLabel = client.servico === 'netflix' ? 'Netflix' : 'IPTV'
  const valorPlano = valorMensalidadePlano(client.servico, client.plano, client.valor)
  const dias = daysUntilDate(client.dataFim)
  return template
    .replace(/\{\{\s*nome\s*\}\}/gi, tratamentoNome(client.nome))
    .replace(/\{\{\s*plano\s*\}\}/gi, client.plano || '—')
    .replace(/\{\{\s*servico\s*\}\}/gi, servicoLabel)
    .replace(/\{\{\s*servicoPagamento\s*\}\}/gi, servicoPagamentoLabel(client.servico))
    .replace(/\{\{\s*dataFim\s*\}\}/gi, dataFim)
    .replace(/\{\{\s*whatsapp\s*\}\}/gi, client.whatsapp || '')
    .replace(/\{\{\s*valor\s*\}\}/gi, valorPlano != null ? formatValorKz(valorPlano) : '—')
    .replace(/\{\{\s*dias\s*\}\}/gi, String(dias))
    .replace(/\{\{\s*areaUrl\s*\}\}/gi, client.areaUrl || clientAreaUrl())
    .replace(/\{\{\s*pin\s*\}\}/gi, client.portalPin || '')
}

export async function sendSupportWhatsAppToClient(
  client: SupportMessageClient,
  rawMessage: string,
  image?: WhatsAppImagePayload | null,
  includeFeedback = false
): Promise<{ ok: true; excerpt: string } | { ok: false; error: string }> {
  const phoneDigits = client.whatsapp.replace(/\D/g, '')
  if (phoneDigits.length < 8) {
    return { ok: false, error: 'WhatsApp inválido' }
  }
  await refreshPlanosCatalogo()
  let portalPin = client.portalPin ?? null
  if (messageNeedsPortalPin(rawMessage) || messageNeedsAreaUrl(rawMessage)) {
    const portal = await prisma.client.findUnique({
      where: { id: client.id },
      select: { portalPinHash: true, status: true },
    })
    if (!portal?.portalPinHash) {
      return { ok: false, error: 'Área cliente inactiva — defina um PIN primeiro' }
    }
    if (portal.status === 'cancelado' || portal.status === 'desativado') {
      return { ok: false, error: portal.status === 'desativado' ? 'Cliente desativado' : 'Cliente cancelado' }
    }
    if (messageNeedsPortalPin(rawMessage)) {
      const pinMap = await getPortalPinPlainMap([client.id])
      portalPin = pinMap.get(client.id) ?? null
      if (!portalPin) {
        return { ok: false, error: 'PIN da área cliente indisponível — redefina o PIN' }
      }
    }
  }
  const personalized = personalizeSupportMessage(rawMessage, {
    ...client,
    portalPin,
    areaUrl: client.areaUrl || clientAreaUrl(),
  })
  const withFeedback = includeFeedback ? appendSupportFeedback(personalized) : personalized
  const message = formatClientMessage(withFeedback)

  if (!image) {
    const result = await sendWhatsAppMessageDetailed(client.whatsapp, message)
    if (!result.ok) {
      return { ok: false, error: result.error || 'Falha no envio' }
    }
  } else if (message.length <= MAX_IMAGE_CAPTION_LEN) {
    const result = await sendWhatsAppMessageDetailed(client.whatsapp, message, image)
    if (!result.ok) {
      return { ok: false, error: result.error || 'Falha no envio' }
    }
  } else {
    const textResult = await sendWhatsAppMessageDetailed(client.whatsapp, message)
    if (!textResult.ok) {
      return { ok: false, error: textResult.error || 'Falha no envio' }
    }
    const imageResult = await sendWhatsAppMessageDetailed(client.whatsapp, '', image)
    if (!imageResult.ok) {
      return { ok: false, error: imageResult.error || 'Falha ao enviar a imagem' }
    }
  }

  const redacted = portalPin ? personalized.split(portalPin).join('••••') : personalized
  const excerpt = redacted.length > 120 ? `${redacted.slice(0, 117)}…` : redacted
  return { ok: true, excerpt }
}
