export const MAX_SUPPORT_IMAGE_BYTES = 4 * 1024 * 1024
export const SUPPORT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

export type SupportImagePayload = {
  mimeType: (typeof SUPPORT_IMAGE_TYPES)[number]
  base64: string
}

export function parseSupportImage(
  raw: unknown
): { ok: true; image: SupportImagePayload | null } | { ok: false; error: string } {
  if (raw == null || raw === '') return { ok: true, image: null }
  if (typeof raw !== 'object') {
    return { ok: false, error: 'Imagem inválida' }
  }
  const body = raw as { mimeType?: unknown; data?: unknown; base64?: unknown }
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : ''
  if (!SUPPORT_IMAGE_TYPES.includes(mimeType as SupportImagePayload['mimeType'])) {
    return { ok: false, error: 'Use uma imagem JPEG, PNG ou WEBP.' }
  }
  const rawData =
    typeof body.data === 'string'
      ? body.data
      : typeof body.base64 === 'string'
        ? body.base64
        : ''
  const base64 = rawData.includes(',') ? rawData.slice(rawData.indexOf(',') + 1).trim() : rawData.trim()
  if (!base64) return { ok: false, error: 'Imagem vazia' }

  let bytes = 0
  try {
    bytes = Buffer.from(base64, 'base64').length
  } catch {
    return { ok: false, error: 'Imagem inválida' }
  }
  if (bytes < 1) return { ok: false, error: 'Imagem vazia' }
  if (bytes > MAX_SUPPORT_IMAGE_BYTES) {
    return { ok: false, error: 'Imagem demasiado grande (máx. 4 MB).' }
  }

  return {
    ok: true,
    image: {
      mimeType: mimeType as SupportImagePayload['mimeType'],
      base64,
    },
  }
}
