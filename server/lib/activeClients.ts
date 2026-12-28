/** Clientes que ainda contam como activos: estado ativo e data fim ainda não passou. */
export function activeClientCountWhere() {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return {
    status: 'ativo' as const,
    dataFim: { gte: today },
  }
}

export function activeClientsCountSelect() {
  return {
    clients: { where: activeClientCountWhere() },
  }
}
