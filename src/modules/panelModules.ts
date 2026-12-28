import type { LucideIcon } from 'lucide-react'
import {
  LayoutDashboard,
  Users,
  UserCog,
  Server,
  Store,
  LayoutGrid,
  Gift,
  FileText,
  BookOpen,
  DollarSign,
  Headphones,
  Bell,
  User,
} from 'lucide-react'

export const STAFF_ROLES = ['admin', 'geral', 'netflix', 'iptv', 'suporte'] as const

export type PanelModuleId = 'operacao' | 'rede' | 'gestao' | 'conta'

export type PanelNavItem = {
  to: string
  icon: LucideIcon
  label: string
  module: PanelModuleId
  roles?: readonly string[]
}

export type PanelModule = {
  id: PanelModuleId
  label: string
  home: string
}

export const PANEL_MODULES: PanelModule[] = [
  { id: 'operacao', label: 'Operação', home: '/clientes' },
  { id: 'rede', label: 'Rede', home: '/servidores' },
  { id: 'gestao', label: 'Gestão', home: '/financeiro' },
  { id: 'conta', label: 'Conta', home: '/perfil' },
]

export const PANEL_NAV: PanelNavItem[] = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard', module: 'operacao', roles: [...STAFF_ROLES] },
  { to: '/clientes', icon: Users, label: 'Clientes', module: 'operacao', roles: [...STAFF_ROLES] },
  { to: '/indicacoes', icon: Gift, label: 'Indicações', module: 'operacao', roles: [...STAFF_ROLES] },
  { to: '/suporte', icon: Headphones, label: 'Suporte', module: 'operacao', roles: [...STAFF_ROLES] },
  { to: '/servidores', icon: Server, label: 'Servidores', module: 'rede', roles: ['admin', 'geral', 'iptv', 'suporte'] },
  { to: '/revendedores', icon: Store, label: 'Revendedores', module: 'rede', roles: ['admin', 'geral', 'iptv', 'suporte'] },
  { to: '/salas', icon: LayoutGrid, label: 'Salas', module: 'rede', roles: ['admin', 'geral', 'netflix', 'suporte'] },
  { to: '/financeiro', icon: DollarSign, label: 'Financeiro', module: 'gestao', roles: ['admin', 'financeiro'] },
  { to: '/utilizadores', icon: UserCog, label: 'Utilizadores', module: 'gestao', roles: ['admin'] },
  { to: '/audit', icon: FileText, label: 'Log', module: 'gestao', roles: ['admin'] },
  { to: '/notificacoes', icon: Bell, label: 'Notificações', module: 'conta' },
  { to: '/perfil', icon: User, label: 'Perfil', module: 'conta' },
  { to: '/manual', icon: BookOpen, label: 'Manual', module: 'conta' },
]

export function canSeeNavItem(item: PanelNavItem, role?: string | null) {
  if (!item.roles) return true
  if (!role) return false
  return item.roles.includes(role)
}

export function visiblePanelNav(role?: string | null) {
  return PANEL_NAV.filter((item) => canSeeNavItem(item, role))
}

export function moduleForPath(pathname: string): PanelModule | undefined {
  const item = PANEL_NAV.find((entry) => pathname === entry.to || pathname.startsWith(`${entry.to}/`))
  if (!item) return undefined
  return PANEL_MODULES.find((mod) => mod.id === item.module)
}

export function moduleHome(moduleId: PanelModuleId, role?: string | null) {
  const items = visiblePanelNav(role).filter((item) => item.module === moduleId)
  const preferred = PANEL_MODULES.find((mod) => mod.id === moduleId)?.home
  if (preferred && items.some((item) => item.to === preferred)) return preferred
  return items[0]?.to
}
