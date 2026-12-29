import { getPortalPinPlainMap } from './portalPinPlain.js'
import { clientAreaUrl } from './whatsappNotify.js'
import { sendWhatsAppMessageDetailed, templates } from '../services/whatsapp.js'

export const MAX_PORTAL_ACCESS_BULK = 150

export type PortalAccessClient = {
  id: number
  nome: string
  whatsapp: string
  status: string
  portalPinHash: string | null
}

export function messageNeedsPortalPin(message: string): boolean {
  return /\{\{\s*pin\s*\}\}/i.test(message)
}

export function messageNeedsAreaUrl(message: string): boolean {
  return /\{\{\s*areaUrl\s*\}\}/i.test(message)
}

export async function sendClientPortalAccess(
  client: PortalAccessClient
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  if (client.status === 'cancelado' || client.status === 'desativado') {
    return { ok: false, error: 'Não é possível enviar o acesso de um cliente cancelado ou desativado.', status: 400 }
  }
  if (!client.portalPinHash) {
    return { ok: false, error: 'Este cliente ainda não tem a área cliente activa. Defina um PIN primeiro.', status: 400 }
  }
  if (!client.whatsapp?.trim()) {
    return { ok: false, error: 'Este cliente não tem WhatsApp.', status: 400 }
  }
  const pinMap = await getPortalPinPlainMap([client.id])
  const pin = pinMap.get(client.id)
  if (!pin) {
    return {
      ok: false,
      error: 'O PIN actual não está disponível em texto. Redefina o PIN e volte a enviar.',
      status: 400,
    }
  }
  const result = await sendWhatsAppMessageDetailed(
    client.whatsapp,
    templates.areaClienteAtivada(client.nome, clientAreaUrl(), pin, client.whatsapp)
  )
  if (!result.ok) {
    return {
      ok: false,
      error: result.error || 'Não foi possível enviar a mensagem WhatsApp. Verifique se o WhatsApp está ligado.',
      status: 503,
    }
  }
  return { ok: true }
}
