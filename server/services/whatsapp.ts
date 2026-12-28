// Integração WhatsApp Business
// Número: +244 933623143
// Para envio automático: configurar WhatsApp Cloud API (Meta) ou Twilio e definir
// WHATSAPP_API_URL + WHATSAPP_TOKEN nas variáveis de ambiente.

import { tratamentoNome } from '../lib/tratamento.js'

const WHATSAPP_PHONE = process.env.WHATSAPP_PHONE || '244933623143'

/** Dígitos normalizados (evitar enviar duas vezes ao mesmo número na mesma operação). */
export function normalizeClientWhatsappKey(phone: string): string {
  return phone.replace(/\D/g, '').replace(/^0/, '')
}

/** Cabeçalho + corpo + rodapé (mensagens automáticas a clientes). */
export function formatClientMessage(core: string): string {
  const digits = WHATSAPP_PHONE.replace(/\D/g, '')
  const header = '*ROVE+*'
  const footer = `—\n*Equipa Rove+*\nPrecisa de ajuda? https://wa.me/${digits}`
  return `${header}\n\n${core.trim()}\n\n${footer}`
}

/** Corpo estruturado: saudação, título, detalhe e próximo passo. */
export function clientNotice(
  nome: string,
  titulo: string,
  detalhe: string | string[],
  proximoPasso?: string
): string {
  const body = Array.isArray(detalhe) ? detalhe.filter(Boolean).join('\n') : detalhe.trim()
  const parts = [`Olá, ${tratamentoNome(nome)}.`, '', `*${titulo}*`, body]
  if (proximoPasso?.trim()) {
    parts.push('', '*Próximo passo*', proximoPasso.trim())
  }
  return parts.join('\n')
}

/** Mensagens internas para operadores do painel. */
export function formatAdminMessage(core: string): string {
  return `*ROVE+ Painel*\n\n${core.trim()}\n\nAceda ao painel para detalhes.`
}

/** Corpo do lembrete (dias = dias de calendário até à data de renovação, 0 = hoje). */
function buildLembreteRenovacaoBody(nome: string, dataFim: string, dias: number): string {
  if (dias <= 0) {
    return clientNotice(
      nome,
      'A sua subscrição vence hoje',
      [
        `A data de renovação é *${dataFim}*.`,
        'Se o pagamento não for confirmado, o acesso pode ser interrompido.',
      ],
      'Renove hoje e, se já pagou, responda a esta mensagem com o comprovativo.'
    )
  }
  if (dias === 1) {
    return clientNotice(
      nome,
      'A sua subscrição vence amanhã',
      [
        `A data de renovação é *${dataFim}*.`,
        'Renovar a tempo evita a interrupção do serviço.',
      ],
      'Efectue o pagamento e envie o comprovativo por esta conversa.'
    )
  }
  if (dias <= 3) {
    return clientNotice(
      nome,
      `Renovação dentro de ${dias} dias`,
      [
        `O seu plano Rove+ renova em *${dataFim}*.`,
        'Estamos a avisar com antecedência para o acesso continuar sem falhas.',
      ],
      'Quando pagar, envie o comprovativo para confirmarmos a renovação.'
    )
  }
  return clientNotice(
    nome,
    `Renovação dentro de ${dias} dias`,
    [
      `O seu plano Rove+ renova em *${dataFim}*.`,
      'Pode planear o pagamento com calma antes dessa data.',
    ],
    'Se tiver dúvidas sobre o valor ou o plano, responda a esta mensagem.'
  )
}

export type WhatsAppSendResult = { ok: true } | { ok: false; error: string }

function isBrokenWhatsappSession(error: string): boolean {
  return /detached|Session closed|Target closed|Protocol error/i.test(error)
}

async function restartWhatsappApi(baseUrl: string, token: string): Promise<boolean> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 45_000)
    const res = await fetch(`${baseUrl}/restart`, {
      method: 'POST',
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}` },
    })
    clearTimeout(timeout)
    if (!res.ok) return false
    await new Promise((r) => setTimeout(r, 8_000))
    return true
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('[WhatsApp] Falha ao reiniciar API:', msg)
    return false
  }
}

export type WhatsAppImagePayload = {
  mimeType: string
  base64: string
}

async function whatsappApiSupportsMedia(baseUrl: string): Promise<boolean> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10_000)
    const res = await fetch(`${baseUrl}/health`, { signal: controller.signal })
    clearTimeout(timeout)
    const body = (await res.json().catch(() => ({}))) as { media?: boolean }
    return body.media === true
  } catch {
    return false
  }
}

async function sendWhatsappOnce(
  baseUrl: string,
  token: string,
  phone: string,
  message: string,
  image?: WhatsAppImagePayload | null
): Promise<WhatsAppSendResult> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), image ? 45_000 : 12_000)
    const res = await fetch(`${baseUrl}/send`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(
        image
          ? { phone, message, imageBase64: image.base64, mimeType: image.mimeType }
          : { phone, message }
      ),
    })
    clearTimeout(timeout)
    const body = (await res.json().catch(() => ({}))) as { error?: string; hint?: string }
    if (!res.ok) {
      const detail = body.error || res.statusText
      const hint = body.hint ? ` ${body.hint}` : ''
      console.error('[WhatsApp] Falha ao enviar:', res.status, detail)
      return { ok: false, error: `${detail}${hint}`.trim() }
    }
    return { ok: true }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('[WhatsApp] Erro:', msg)
    return { ok: false, error: msg }
  }
}

export async function sendWhatsAppMessageDetailed(
  to: string,
  message: string,
  image?: WhatsAppImagePayload | null
): Promise<WhatsAppSendResult> {
  const phone = normalizeClientWhatsappKey(to)
  const apiUrl = process.env.WHATSAPP_API_URL
  const token = process.env.WHATSAPP_TOKEN
  if (!apiUrl || !token) {
    return { ok: false, error: 'WHATSAPP_API_URL ou WHATSAPP_TOKEN não definidos' }
  }
  const { isWhatsappPanelEnabled } = await import('../lib/panelSettings.js')
  if (!(await isWhatsappPanelEnabled())) {
    return { ok: false, error: 'WhatsApp desactivado no painel' }
  }

  const baseUrl = apiUrl.replace(/\/$/, '')
  if (image && !(await whatsappApiSupportsMedia(baseUrl))) {
    return {
      ok: false,
      error: 'A API WhatsApp ainda não aceita imagens. Actualize o serviço WhatsApp e tente de novo.',
    }
  }
  let result = await sendWhatsappOnce(baseUrl, token, phone, message, image)
  if (!result.ok && isBrokenWhatsappSession(result.error)) {
    console.warn('[WhatsApp] Sessão instável na API — a reiniciar e repetir envio…')
    if (await restartWhatsappApi(baseUrl, token)) {
      result = await sendWhatsappOnce(baseUrl, token, phone, message, image)
    }
  }
  return result
}

export async function sendWhatsAppMessage(to: string, message: string): Promise<boolean> {
  const result = await sendWhatsAppMessageDetailed(to, message)
  return result.ok
}

export function getBusinessPhone(): string {
  return WHATSAPP_PHONE
}

/**
 * Mensagens automáticas para clientes finais (cadastro, lembretes, renovação, etc.).
 * Todas incluem cabeçalho e rodapé com link WhatsApp da Rove+.
 */
export const templates = {
  clienteCadastrado: (nome: string, dataFim: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Bem-vindo à Rove+',
        [
          'A sua subscrição foi registada com sucesso.',
          `Próxima renovação: *${dataFim}*.`,
        ],
        'Guarde esta conversa. Se precisar de ajuda com o acesso, responda aqui.'
      )
    ),

  /** Lembretes do cron (janela até 7 dias); dias = dias até dataFim (0 = hoje). */
  lembreteRenovacao: (nome: string, dataFim: string, dias: number) =>
    formatClientMessage(buildLembreteRenovacaoBody(nome, dataFim, dias)),

  /** @deprecated Usar lembreteRenovacao; mantido para código legado. */
  lembrete3Dias: (nome: string, dataFim: string) =>
    formatClientMessage(buildLembreteRenovacaoBody(nome, dataFim, 3)),

  /** @deprecated Usar lembreteRenovacao; mantido para código legado. */
  lembrete7Dias: (nome: string, dataFim: string, dias: number) =>
    formatClientMessage(buildLembreteRenovacaoBody(nome, dataFim, dias)),

  pagamentoRegistado: (nome: string, dataFim: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Pagamento registado',
        [
          'Confirmámos o seu pagamento.',
          `O serviço mantém-se activo. Próxima renovação: *${dataFim}*.`,
        ],
        'Obrigado pela confiança. Se o acesso falhar, responda a esta mensagem.'
      )
    ),

  reativado: (nome: string, dataFim: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Serviço reactivado',
        [
          'O seu acesso Rove+ voltou a estar activo.',
          `Próxima data de renovação: *${dataFim}*.`,
        ],
        'Já pode voltar a utilizar o serviço. Bom proveito.'
      )
    ),

  /** Operador marcou o cliente como suspenso / vencido no painel. */
  servicoSuspenso: (nome: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Acesso suspenso',
        [
          'O seu acesso Rove+ foi suspenso no nosso sistema.',
          'Enquanto estiver suspenso, o serviço pode ficar indisponível.',
        ],
        'Para voltar a utilizar, regularize ou renove o plano e responda a esta mensagem.'
      )
    ),

  /** Período já passado (ex.: automações futuras). */
  periodoVencido: (nome: string, dataFim?: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Subscrição vencida',
        dataFim
          ? [
              `A sua assinatura Rove+ venceu em *${dataFim}*.`,
              'O acesso pode estar interrompido até a renovação ser confirmada.',
            ]
          : [
              'A sua assinatura Rove+ está vencida.',
              'O acesso pode estar interrompido até a renovação ser confirmada.',
            ],
        'Renove o plano para reactivar o serviço. Se já pagou, responda com o comprovativo.'
      )
    ),

  /** @deprecated Usar servicoSuspenso ou periodoVencido consoante o caso. */
  vencido: (nome: string) => templates.periodoVencido(nome),

  renovado: (nome: string, dataFim: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Renovação confirmada',
        [
          'A renovação do seu plano foi registada.',
          `Próxima data de renovação: *${dataFim}*.`,
        ],
        'O serviço continua disponível. Obrigado.'
      )
    ),

  contaCancelada: (nome: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Conta cancelada',
        'A sua conta Rove+ foi cancelada e o acesso deixa de estar disponível.',
        'Se quiser voltar a subscrever, responda a esta mensagem e ajudamos no processo.'
      )
    ),

  contaEncerrada: (nome: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Registo removido',
        'O seu registo foi removido do sistema Rove+.',
        'Para voltar a subscrever, contacte-nos por esta conversa.'
      )
    ),

  inscricaoConfirmada: (nome: string, plano: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Inscrição confirmada',
        [
          `Confirmámos o pagamento da inscrição do plano *${plano}*.`,
          'O seu Netflix Rove+ está em dia.',
        ],
        'Se precisar dos dados de acesso, responda a esta mensagem.'
      )
    ),

  areaClienteAtivada: (nome: string, url: string, pin?: string | null, whatsapp?: string | null) =>
    formatClientMessage(
      clientNotice(
        nome,
        pin ? 'Dados de acesso à área cliente' : 'Área cliente activa',
        [
          'Já pode consultar o seu plano na área cliente Rove+.',
          `Entrada: ${url}`,
          whatsapp ? `WhatsApp de login: ${whatsapp}` : 'Use o seu WhatsApp no login.',
          pin ? `PIN: *${pin}*` : 'Use o PIN definido pela equipa.',
        ],
        'Por segurança, altere o PIN no primeiro acesso.'
      )
    ),

  credenciaisIptvAtualizadas: (nome: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Credenciais IPTV actualizadas',
        'Os dados de acesso ao seu IPTV Rove+ foram actualizados.',
        'Consulte a área cliente ou responda a esta mensagem se precisar de ajuda para entrar.'
      )
    ),

  credenciaisNetflixAtualizadas: (nome: string, perfil: string | null) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Perfil Netflix actualizado',
        perfil
          ? `Os dados do seu perfil Netflix Rove+ foram actualizados (*${perfil}*).`
          : 'Os dados do seu perfil Netflix Rove+ foram actualizados.',
        'Se não conseguir entrar, responda a esta mensagem e ajudamos.'
      )
    ),

  dataRenovacaoAlterada: (nome: string, dataFim: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Data de renovação actualizada',
        [
          `A nova data da sua subscrição é *${dataFim}*.`,
          'O acesso mantém-se até esse dia, desde que o plano continue regularizado.',
        ],
        'Se esta data não estiver correcta, responda a esta mensagem.'
      )
    ),

  salaContaRenovada: (nome: string, salaNome: string, _dataFimConta: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Conta da sala renovada',
        [
          `A conta Netflix da sala *${salaNome}* foi renovada.`,
          'A data de renovação do seu plano individual não se altera.',
        ],
        'Pode continuar a utilizar o serviço normalmente.'
      )
    ),

  salaSuspensa: (nome: string, salaNome: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Sala temporariamente suspensa',
        [
          `A sala Netflix *${salaNome}* foi suspensa.`,
          'O acesso pode ficar limitado até a situação ser regularizada.',
        ],
        'Se precisar de esclarecimentos, responda a esta mensagem.'
      )
    ),

  salaReativada: (nome: string, salaNome: string, _dataFimConta: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Sala reactivada',
        [
          `A sala Netflix *${salaNome}* voltou a estar activa.`,
          'A data de renovação do seu plano individual mantém-se.',
        ],
        'Já pode voltar a utilizar o serviço.'
      )
    ),

  servidorManutencao: (nome: string, servidorNome: string) =>
    formatClientMessage(
      clientNotice(
        nome,
        'Manutenção no servidor IPTV',
        [
          `O servidor *${servidorNome}* está em manutenção.`,
          'Pode haver interrupções temporárias enquanto a equipa resolve a situação.',
        ],
        'Avisamos quando o serviço estiver normalizado. Se o problema continuar, responda aqui.'
      )
    ),

  indicacaoRegistada: (nomeIndicador: string, indicadoNome: string) =>
    formatClientMessage(
      clientNotice(
        nomeIndicador,
        'Indicação registada',
        [
          `Recebemos a sua indicação de *${tratamentoNome(indicadoNome)}*.`,
          'A equipa vai analisar o pedido e entrar em contacto.',
        ],
        'Obrigado por recomendar a Rove+.'
      )
    ),

  indicacaoConfirmadaIndicador: (nomeIndicador: string, indicadoNome: string) =>
    formatClientMessage(
      clientNotice(
        nomeIndicador,
        'Indicação confirmada',
        `A indicação de *${tratamentoNome(indicadoNome)}* foi confirmada.`,
        'Obrigado por recomendar a Rove+.'
      )
    ),

  indicacaoConviteIndicado: (indicadoNome: string, indicadorNome: string) => {
    const indicado = tratamentoNome(indicadoNome)
    const convite = indicado.startsWith('Sra.')
      ? `indicou-a`
      : indicado.startsWith('Sr.')
        ? `indicou-o`
        : `indicou ${indicado}`
    return formatClientMessage(
      clientNotice(
        indicadoNome,
        'Foi indicado à Rove+',
        [
          `*${tratamentoNome(indicadorNome)}* ${convite} para conhecer a Rove+.`,
          'Temos planos Netflix e IPTV com acompanhamento da equipa.',
        ],
        'Se quiser saber valores e condições, responda a esta mensagem.'
      )
    )
  },
}
