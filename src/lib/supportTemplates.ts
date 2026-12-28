import { tratamentoNome } from '../utils/tratamento'
import {
  formatValorKz,
  servicoPagamentoLabel,
  valorMensalidadePlano,
} from './planos'

export const SUPPORT_FEEDBACK_PREVIEW =
  '*Como correu este atendimento?*\nResponda com uma nota de 1 a 5 (1 = mau, 5 = excelente) e, se quiser, um comentário curto. A sua opinião ajuda-nos a melhorar o suporte.'

/** Mensagens prontas do Centro de Suporte (personalização no envio). */

export type SupportTemplate = {
  id: string
  label: string
  body: string
}

export const SUPPORT_PLACEHOLDERS = [
  { key: '{{nome}}', hint: 'Nome do cliente' },
  { key: '{{plano}}', hint: 'Plano' },
  { key: '{{servico}}', hint: 'Netflix / IPTV' },
  { key: '{{dataFim}}', hint: 'Data de renovação' },
  { key: '{{whatsapp}}', hint: 'WhatsApp do cliente' },
  { key: '{{valor}}', hint: 'Valor do plano' },
  { key: '{{dias}}', hint: 'Dias até ao fim da subscrição' },
  { key: '{{areaUrl}}', hint: 'Link da área cliente' },
  { key: '{{pin}}', hint: 'PIN da área cliente (enviado no WhatsApp)' },
] as const

export const MENSAGEM_PAGAMENTO_IBAN = [
  '- {{servicoPagamento}}',
  '',
  '* Aqui se segue as coordenadas bancárias:',
  '',
  '*É só fazer o pagamento, e enviar o comprovante:*',
  '*IBAN:* AO06 0040 0000 6860 3263 1021 2',
  '*EMANUEL XAVIER GONÇALVES PACAVIRA*',
  '',
  '*Express:* 922 858 762',
  '',
  ' *Valor:*  {{valor}}',
].join('\n')

function supportNotice(
  titulo: string,
  detalhe: string,
  proximoPasso: string
): string {
  return [
    'Olá, {{nome}}.',
    '',
    `*${titulo}*`,
    detalhe,
    '',
    '*Próximo passo*',
    proximoPasso,
  ].join('\n')
}

export const SUPPORT_TEMPLATES: SupportTemplate[] = [
  {
    id: 'saudacao',
    label: 'Saudação',
    body: supportNotice(
      'Como podemos ajudar?',
      'Estamos disponíveis para tratar da sua conta Rove+ ({{servico}} · plano {{plano}}).\nPode escrever a sua dúvida, pedido ou enviar um comprovativo por esta conversa.',
      'Responda com o que precisa e a equipa acompanha o caso.'
    ),
  },
  {
    id: 'renovacao',
    label: 'Lembrete renovação',
    body: supportNotice(
      'Lembrete de renovação',
      'O seu plano {{plano}} ({{servico}}) tem renovação marcada para *{{dataFim}}*.\nEste aviso serve para o acesso continuar sem interrupções.',
      'Quando efectuar o pagamento, envie o comprovativo por esta conversa para confirmarmos a renovação.'
    ),
  },
  {
    id: 'iban',
    label: 'Dados pagamento',
    body: MENSAGEM_PAGAMENTO_IBAN,
  },
  {
    id: 'pagamento',
    label: 'Pedido pagamento',
    body: supportNotice(
      'Pagamento em falta',
      'Ainda não registámos o pagamento da renovação do plano {{plano}} ({{servico}}).\nA data de referência é *{{dataFim}}*.',
      'Se já pagou, envie o comprovativo. Se ainda não pagou, responda e indicamos como regularizar.'
    ),
  },
  {
    id: 'manutencao',
    label: 'Manutenção',
    body: supportNotice(
      'Manutenção temporária',
      'Estamos a fazer uma manutenção no serviço {{servico}}.\nPode haver falhas ou interrupções enquanto o trabalho decorre. Pedimos desculpa pelo inconveniente.',
      'Avisamos quando o serviço estiver normalizado. Se o problema continuar depois disso, responda a esta mensagem.'
    ),
  },
  {
    id: 'area-cliente',
    label: 'Área cliente',
    body: supportNotice(
      'Dados de acesso à área cliente',
      'Já pode consultar o seu plano na área cliente Rove+.\nEntrada: {{areaUrl}}\nWhatsApp de login: {{whatsapp}}\nPIN: {{pin}}',
      'Entre com o WhatsApp e o PIN. Por segurança, altere o PIN no primeiro acesso.'
    ),
  },
  {
    id: 'credenciais',
    label: 'Credenciais',
    body: supportNotice(
      'Dados de acesso actualizados',
      'As credenciais do seu serviço {{servico}} (plano {{plano}}) foram actualizadas.\nUse os novos dados para entrar. Os anteriores deixam de ser válidos.',
      'Se não conseguir aceder, responda a esta mensagem e ajudamos passo a passo.'
    ),
  },
  {
    id: 'contacto',
    label: 'Pedido recebido',
    body: supportNotice(
      'Pedido recebido',
      'Recebemos o seu contacto e a equipa de suporte já está a analisar o caso.\nVamos responder nesta conversa assim que tivermos uma actualização.',
      'Se tiver mais detalhes, capturas ou o comprovativo, pode enviá-los agora.'
    ),
  },
  {
    id: 'agradecimento',
    label: 'Agradecimento',
    body: supportNotice(
      'Obrigado pelo contacto',
      'Agradecemos ter falado com a Rove+.\nFicamos contentes por ter ajudado e continuamos disponíveis se surgir outra questão.',
      'Quando precisar, responda a esta mensagem. A equipa acompanha o seu caso.'
    ),
  },
  {
    id: 'boasvindas',
    label: 'Boas-vindas',
    body: supportNotice(
      'Bem-vindo à Rove+',
      'O seu plano {{plano}} ({{servico}}) está activo.\nPróxima renovação: *{{dataFim}}*.\nGuarde esta conversa: é por aqui que enviamos avisos e tratamos do suporte.',
      'Se precisar de ajuda com o acesso ou com o plano, responda a esta mensagem.'
    ),
  },
  {
    id: 'vencido',
    label: 'Conta vencida',
    body: supportNotice(
      'Subscrição vencida',
      'A sua subscrição {{plano}} ({{servico}}) está vencida desde *{{dataFim}}*.\nO acesso pode estar interrompido até a renovação ser confirmada.',
      'Renove o plano para reactivar o serviço. Se já pagou, envie o comprovativo por esta conversa.'
    ),
  },
]

export function mensagemClienteVencido(nome: string, dataFim: string): string {
  return [
    `Olá, ${tratamentoNome(nome)}.`,
    '',
    '*Subscrição vencida*',
    `A sua assinatura Rove+ venceu em *${dataFim}*.`,
    'O acesso pode estar interrompido até a renovação ser confirmada.',
    '',
    '*Próximo passo*',
    'Renove o plano para reactivar o serviço. Se já pagou, responda com o comprovativo.',
  ].join('\n')
}

/** Pré-visualização local (antes do envio). */
export function previewSupportTemplate(
  template: string,
  sample: {
    nome?: string
    plano?: string
    servico?: string
    dataFim?: string
    whatsapp?: string
    valor?: number | string | null
    areaUrl?: string
  }
): string {
  const servicoLabel =
    sample.servico === 'netflix' ? 'Netflix' : sample.servico === 'iptv' ? 'IPTV' : sample.servico || '—'
  const valorPlano = valorMensalidadePlano(sample.servico, sample.plano, sample.valor)
  return template
    .replace(/\{\{\s*nome\s*\}\}/gi, tratamentoNome(sample.nome || 'Cliente'))
    .replace(/\{\{\s*plano\s*\}\}/gi, sample.plano || '—')
    .replace(/\{\{\s*servico\s*\}\}/gi, servicoLabel)
    .replace(/\{\{\s*servicoPagamento\s*\}\}/gi, servicoPagamentoLabel(sample.servico))
    .replace(/\{\{\s*dataFim\s*\}\}/gi, sample.dataFim || '—')
    .replace(/\{\{\s*whatsapp\s*\}\}/gi, sample.whatsapp || '—')
    .replace(/\{\{\s*valor\s*\}\}/gi, valorPlano != null ? formatValorKz(valorPlano) : '—')
    .replace(/\{\{\s*areaUrl\s*\}\}/gi, sample.areaUrl || '/cliente')
    .replace(/\{\{\s*pin\s*\}\}/gi, '••••')
}
