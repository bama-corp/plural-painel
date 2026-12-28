const TITULO_EXISTENTE = /^(sr\.?|sra\.?|senhor|senhora)\s+/i
const NOME_COLECTIVO =
  /^(fam\.?|familias?|famílias?|empresa|grupo|casa|loja|equipa|equipe|resid[eê]ncia|condom[ií]nio|associa[cç][aã]o|igreja|escola|hotel|restaurante)\b/i

/**
 * Retorna "Sr. Nome" ou "Sra. Nome" consoante o primeiro nome.
 * Nomes cujo primeiro nome termina em 'a' → Sra., caso contrário → Sr.
 * Famílias e outros nomes colectivos ficam sem tratamento.
 * Se o nome já trouxer o tratamento, mantém-se.
 */
export function tratamentoNome(nome: string): string {
  const n = (nome || '').trim()
  if (!n) return n
  if (TITULO_EXISTENTE.test(n) || NOME_COLECTIVO.test(n)) return n
  const primeiro = n.split(/\s+/)[0] || n
  const terminaEmA = /a$/i.test(primeiro)
  return terminaEmA ? `Sra. ${n}` : `Sr. ${n}`
}
