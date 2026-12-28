import { prisma } from './prisma.js'

export const WHATSAPP_ENABLED_KEY = 'whatsapp_enabled'

function parseEnabled(value: string | undefined | null): boolean {
  if (value == null) return true
  const normalized = value.trim().toLowerCase()
  return normalized !== '0' && normalized !== 'false' && normalized !== 'off'
}

/** WhatsApp do painel: activo por omissão. WHATSAPP_DISABLED=1 força desligado. */
export async function isWhatsappPanelEnabled(): Promise<boolean> {
  if (process.env.WHATSAPP_DISABLED === '1') return false
  try {
    const rows = await prisma.$queryRaw<Array<{ value: string }>>`
      SELECT value FROM panel_settings WHERE key = ${WHATSAPP_ENABLED_KEY} LIMIT 1
    `
    return parseEnabled(rows[0]?.value)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('[WhatsApp] Falha a ler definição do painel:', msg)
    return true
  }
}

export async function setWhatsappPanelEnabled(enabled: boolean): Promise<void> {
  const value = enabled ? '1' : '0'
  await prisma.$executeRaw`
    INSERT INTO panel_settings (key, value, updated_at)
    VALUES (${WHATSAPP_ENABLED_KEY}, ${value}, NOW())
    ON CONFLICT (key)
    DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
  `
}
