export const AUDIT_ACTION_LABELS: Record<string, string> = {
  create_client: 'Criar cliente',
  update_client: 'Atualizar cliente',
  renew_client: 'Renovar cliente',
  mark_paid_client: 'Marcar pagamento',
  suspend_client: 'Suspender cliente',
  activate_client: 'Ativar cliente',
  deactivate_client: 'Desativar cliente',
  reactivate_client: 'Reativar cliente',
  notify_expired_client: 'Avisar cliente vencido',
  delete_client: 'Eliminar cliente',
  send_support_message: 'Mensagem de suporte',
  send_client_portal_access: 'Enviar acesso à área cliente',
  send_client_portal_access_bulk: 'Enviar acesso à área cliente em massa',
  create_support_followup: 'Follow-up de suporte criado',
  update_support_followup: 'Follow-up de suporte actualizado',
  delete_support_followup: 'Follow-up de suporte eliminado',
  enable_whatsapp: 'Activar WhatsApp',
  disable_whatsapp: 'Desactivar WhatsApp',
  create_servidor: 'Criar servidor',
  update_servidor: 'Atualizar servidor',
  suspend_servidor: 'Suspender servidor',
  deactivate_servidor: 'Desativar servidor',
  reactivate_servidor: 'Reativar servidor',
  pay_servidor_month: 'Pagar servidor',
  add_servidor_creditos: 'Adicionar créditos',
  delete_servidor: 'Eliminar servidor',
  create_revendedor: 'Criar revendedor',
  update_revendedor: 'Atualizar revendedor',
  suspend_revendedor: 'Suspender revendedor',
  activate_revendedor: 'Ativar revendedor',
  delete_revendedor: 'Eliminar revendedor',
  create_sala: 'Criar sala',
  update_sala: 'Atualizar sala',
  suspend_sala: 'Suspender sala',
  activate_sala: 'Ativar sala',
  deactivate_sala: 'Desativar sala',
  pay_sala_month: 'Renovar sala',
  delete_sala: 'Eliminar sala',
  create_indicacao: 'Criar indicação',
  update_indicacao: 'Atualizar indicação',
  delete_indicacao: 'Eliminar indicação',
  create_user: 'Criar utilizador',
  update_user: 'Atualizar utilizador',
  suspend_user: 'Suspender utilizador',
  activate_user: 'Ativar utilizador',
  delete_user: 'Eliminar utilizador',
  create_finance_movement: 'Criar movimento financeiro',
  update_finance_movement: 'Editar movimento financeiro',
  confirm_finance_movement: 'Confirmar movimento financeiro',
  reverse_finance_movement: 'Estornar movimento financeiro',
  create_finance_payment: 'Registar pagamento',
  confirm_finance_payment: 'Confirmar pagamento',
  finance_charge_attempt: 'Tentativa de cobrança',
  export_finance_report: 'Exportar relatório financeiro',
  update_planos: 'Actualizar planos',
}

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  client: 'Cliente',
  servidor: 'Servidor',
  revendedor: 'Revendedor',
  sala: 'Sala',
  indicacao: 'Indicação',
  user: 'Utilizador',
  whatsapp: 'WhatsApp',
  finance: 'Financeiro',
}

export const AUDIT_ACTION_GROUPS: { label: string; actions: string[] }[] = [
  {
    label: 'Clientes',
    actions: [
      'create_client',
      'update_client',
      'renew_client',
      'mark_paid_client',
      'suspend_client',
      'activate_client',
      'deactivate_client',
      'reactivate_client',
      'delete_client',
      'send_support_message',
      'send_client_portal_access',
      'send_client_portal_access_bulk',
      'create_support_followup',
      'update_support_followup',
      'delete_support_followup',
    ],
  },
  {
    label: 'Financeiro / infra',
    actions: [
      'pay_servidor_month',
      'add_servidor_creditos',
      'pay_sala_month',
      'create_finance_movement',
      'update_finance_movement',
      'confirm_finance_movement',
      'reverse_finance_movement',
      'create_finance_payment',
      'confirm_finance_payment',
      'finance_charge_attempt',
      'export_finance_report',
      'update_planos',
    ],
  },
  {
    label: 'Servidores',
    actions: ['create_servidor', 'update_servidor', 'suspend_servidor', 'deactivate_servidor', 'reactivate_servidor', 'add_servidor_creditos', 'delete_servidor'],
  },
  {
    label: 'Salas',
    actions: ['create_sala', 'update_sala', 'suspend_sala', 'deactivate_sala', 'activate_sala', 'delete_sala'],
  },
  {
    label: 'Revendedores',
    actions: [
      'create_revendedor',
      'update_revendedor',
      'suspend_revendedor',
      'activate_revendedor',
      'delete_revendedor',
    ],
  },
  {
    label: 'Indicações',
    actions: ['create_indicacao', 'update_indicacao', 'delete_indicacao'],
  },
  {
    label: 'Utilizadores',
    actions: ['create_user', 'update_user', 'suspend_user', 'activate_user', 'delete_user'],
  },
]

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action
}

export function auditEntityLabel(entity: string): string {
  return AUDIT_ENTITY_LABELS[entity] ?? entity
}

/** Cor do badge por tipo de ação */
export function auditActionTone(action: string): string {
  if (action.startsWith('create_')) return 'bg-emerald-500/15 text-emerald-200 border-emerald-500/35'
  if (action.startsWith('delete_')) return 'bg-red-500/15 text-red-200 border-red-500/35'
  if (action.startsWith('suspend_')) return 'bg-amber-500/15 text-amber-200 border-amber-500/35'
  if (action.includes('pay_') || action.includes('mark_paid') || action.includes('renew'))
    return 'bg-sky-500/15 text-sky-200 border-sky-500/35'
  if (action.startsWith('activate_') || action.startsWith('reactivate_')) return 'bg-green-500/15 text-green-200 border-green-500/35'
  if (action.startsWith('deactivate_')) return 'bg-amber-500/15 text-amber-200 border-amber-500/35'
  return 'bg-violet-500/15 text-violet-200 border-violet-500/35'
}
