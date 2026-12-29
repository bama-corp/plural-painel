/** Estado para retirar cliente, sala ou servidor das estatísticas sem o eliminar. */
export const STATUS_DESATIVADO = 'desativado'

export function isStatusDesativado(status?: string | null): boolean {
  return status === STATUS_DESATIVADO
}

/** Salas suspensas ou desativadas ficam fora das estatísticas operacionais. */
export function isSalaInativa(status?: string | null): boolean {
  const value = status || 'ativo'
  return value === 'suspenso' || value === STATUS_DESATIVADO
}

export function isServidorDesativado(status?: string | null): boolean {
  return status === STATUS_DESATIVADO
}

/** Cliente cancelado ou desativado não entra em activos, vencidos nem envios. */
export function isClienteInativo(status?: string | null): boolean {
  return status === 'cancelado' || status === STATUS_DESATIVADO
}

export function salaAtivaWhere() {
  return { status: 'ativo' as const }
}

export function servidorEmUsoWhere() {
  return { status: { not: STATUS_DESATIVADO } }
}
