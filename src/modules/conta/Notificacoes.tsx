import { useEffect, useMemo, useState, type ElementType } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  Users,
  CalendarClock,
  AlertTriangle,
  Gift,
  Server,
  Store,
  DollarSign,
  ChevronRight,
  Tv,
  LayoutGrid,
  UserPlus,
  Wallet,
  SlidersHorizontal,
  Bell,
  CheckCircle2,
} from 'lucide-react'
import { api } from '../../api/client'
import { useAuth } from '../../contexts/AuthContext'
import { useAlert } from '../../contexts/AlertContext'
import {
  DEFAULT_NOTIF_BADGE_PREFS,
  NOTIF_BADGE_KEYS,
  NOTIF_BADGE_META,
  countNotifBadge,
  isBadgeKeyVisibleForRole,
  loadNotifBadgePrefs,
  saveNotifBadgePrefs,
  type NotifBadgeKey,
  type NotifBadgePrefs,
} from '../../lib/notifBadgePrefs'
import { PluralPageHeader } from '../../components/PluralPageHeader'

interface NotifData {
  totalNetflix?: number
  totalIptv?: number
  totalClientes?: number
  clientesVencidos?: number
  clientesCancelados?: number
  vencendoHoje?: number
  vencendoEm7Dias?: number
  clientesNovosEsteMes?: number
  indicacoesTotal?: number
  indicacoesPendentes?: number
  indicacoesConfirmadas?: number
  indicacoesEsteMes?: number
  totalRevendedores?: number
  clientesComRevendedor?: number
  receitaMes?: number
  valorVencidoTotal?: number
  clientsByServidor?: { id: number; nome: string; totalClientes: number; status: string }[]
  salasVencendo?: number
  salasVencidas?: number
}

type Tone = 'default' | 'warning' | 'danger' | 'success'

type AlertItem = {
  id: string
  icon: ElementType
  label: string
  value: string | number
  sub: string
  href: string
  tone: 'warning' | 'danger'
}

function n(value: unknown): number {
  return Number(value ?? 0)
}

function IndicatorCard({
  icon: Icon,
  label,
  value,
  sub,
  href,
  variant = 'default',
}: {
  icon: ElementType
  label: string
  value: string | number
  sub?: string
  href?: string
  variant?: Tone
}) {
  const styles: Record<Tone, { panel: string; icon: string; value: string }> = {
    default: {
      panel: 'border-white/10 hover:bg-white/[0.05]',
      icon: 'border-white/10 text-white/70',
      value: 'text-white',
    },
    warning: {
      panel: 'border-amber-400/45 bg-amber-500/10 hover:bg-amber-500/15',
      icon: 'border-amber-400/40 bg-amber-500/15 text-amber-300',
      value: 'text-amber-200',
    },
    danger: {
      panel: 'border-red-400/50 bg-red-500/10 hover:bg-red-500/15',
      icon: 'border-red-400/40 bg-red-500/15 text-red-300',
      value: 'text-red-200',
    },
    success: {
      panel: 'border-emerald-400/30 bg-emerald-500/10 hover:bg-emerald-500/15',
      icon: 'border-emerald-400/30 text-emerald-300',
      value: 'text-emerald-200',
    },
  }
  const tone = styles[variant]
  const content = (
    <div className={`plural-panel p-4 transition-colors ${tone.panel}`}>
      <div className="flex items-start gap-3">
        <div className={`rounded-sm border p-2 shrink-0 ${tone.icon}`}>
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-white/55">{label}</p>
          <p className={`text-2xl font-bold mt-0.5 tabular-nums ${tone.value}`}>{value}</p>
          {sub && <p className="text-xs text-white/40 mt-0.5">{sub}</p>}
        </div>
        {href && <ChevronRight className="w-5 h-5 text-white/35 shrink-0" />}
      </div>
    </div>
  )
  if (href) {
    return <Link to={href}>{content}</Link>
  }
  return content
}

function AlertHeroCard({ item }: { item: AlertItem }) {
  const danger = item.tone === 'danger'
  return (
    <Link
      to={item.href}
      className={`group relative overflow-hidden rounded-md border p-4 sm:p-5 transition-colors ${
        danger
          ? 'border-red-400/55 bg-red-500/[0.14] hover:bg-red-500/[0.2]'
          : 'border-amber-400/50 bg-amber-500/[0.12] hover:bg-amber-500/[0.18]'
      }`}
    >
      <span
        className={`absolute inset-y-0 left-0 w-1 ${danger ? 'bg-red-400' : 'bg-amber-400'}`}
        aria-hidden
      />
      <div className="flex items-start justify-between gap-3 pl-2">
        <div className="min-w-0">
          <p className={`text-[11px] uppercase tracking-[0.16em] ${danger ? 'text-red-300' : 'text-amber-300'}`}>
            {danger ? 'Urgente' : 'Atenção'}
          </p>
          <p className="mt-1 text-sm font-medium text-white">{item.label}</p>
          <p className={`mt-2 text-3xl font-bold tabular-nums ${danger ? 'text-red-100' : 'text-amber-100'}`}>
            {item.value}
          </p>
          <p className="mt-1 text-xs text-white/50">{item.sub}</p>
        </div>
        <div
          className={`rounded-sm border p-2 ${
            danger ? 'border-red-400/40 bg-red-500/20 text-red-200' : 'border-amber-400/40 bg-amber-500/20 text-amber-200'
          }`}
        >
          <item.icon className="w-5 h-5" />
        </div>
      </div>
      <p className="mt-3 pl-2 text-xs text-white/45 group-hover:text-white/70">Abrir</p>
    </Link>
  )
}

export default function Notificacoes() {
  const { user } = useAuth()
  const { showError, showInfo } = useAlert()
  const [data, setData] = useState<NotifData | null>(null)
  const [loading, setLoading] = useState(true)
  const [badgePrefs, setBadgePrefs] = useState<NotifBadgePrefs>(() => loadNotifBadgePrefs())
  const [prefsOpen, setPrefsOpen] = useState(false)

  useEffect(() => {
    api
      .get<NotifData>('/api/dashboard')
      .then(setData)
      .catch((e) => {
        setData(null)
        showError(e instanceof Error ? e.message : 'Não foi possível carregar as notificações.')
      })
      .finally(() => setLoading(false))
  }, [showError])

  function toggleBadgePref(key: NotifBadgeKey) {
    setBadgePrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      const enabledCount = NOTIF_BADGE_KEYS.filter(
        (k) => isBadgeKeyVisibleForRole(k, user?.role) && next[k]
      ).length
      if (enabledCount === 0) {
        showError('Mantém pelo menos uma categoria activa no badge.')
        return prev
      }
      saveNotifBadgePrefs(next)
      return next
    })
  }

  function resetBadgePrefs() {
    const next = { ...DEFAULT_NOTIF_BADGE_PREFS }
    saveNotifBadgePrefs(next)
    setBadgePrefs(next)
    showInfo('Preferências do badge repostas.')
  }

  const role = user?.role
  const showNetflix = role !== 'iptv'
  const showIptv = role !== 'netflix'
  const showServidores = ['admin', 'geral', 'iptv', 'suporte'].includes(role ?? '')
  const showRevendedores = showServidores
  const visibleBadgeKeys = NOTIF_BADGE_KEYS.filter((k) => isBadgeKeyVisibleForRole(k, role))
  const servidoresOffline = (data?.clientsByServidor ?? []).filter((s) => s.status !== 'online' && s.status !== 'desativado')
  const badgeCount = countNotifBadge(data, badgePrefs, role)

  const alerts = useMemo<AlertItem[]>(() => {
    const items: AlertItem[] = []
    if (n(data?.clientesVencidos) > 0) {
      items.push({
        id: 'vencidos',
        icon: AlertTriangle,
        label: 'Clientes vencidos',
        value: n(data?.clientesVencidos),
        sub: 'Renovação em atraso',
        href: '/clientes?status=vencido',
        tone: 'danger',
      })
    }
    if (n(data?.vencendoHoje) > 0) {
      items.push({
        id: 'hoje',
        icon: CalendarClock,
        label: 'Vencem hoje',
        value: n(data?.vencendoHoje),
        sub: 'Renovações com data fim hoje',
        href: '/clientes?vencendo=hoje',
        tone: 'danger',
      })
    }
    if (showNetflix && n(data?.salasVencidas) > 0) {
      items.push({
        id: 'salas-vencidas',
        icon: LayoutGrid,
        label: 'Salas vencidas',
        value: n(data?.salasVencidas),
        sub: 'Data fim da conta já passou',
        href: '/salas',
        tone: 'danger',
      })
    }
    if (showServidores && servidoresOffline.length > 0) {
      items.push({
        id: 'servidores',
        icon: Server,
        label: 'Servidores offline / instáveis',
        value: servidoresOffline.length,
        sub: servidoresOffline.map((s) => s.nome).slice(0, 3).join(', ') + (servidoresOffline.length > 3 ? '…' : ''),
        href: '/servidores',
        tone: 'danger',
      })
    }
    if (role === 'admin' && n(data?.valorVencidoTotal) > 0) {
      items.push({
        id: 'divida',
        icon: Wallet,
        label: 'Total em dívida',
        value: `${n(data?.valorVencidoTotal).toFixed(2)} kz`,
        sub: 'Saldo dos clientes vencidos',
        href: '/financeiro',
        tone: 'danger',
      })
    }
    if (n(data?.vencendoEm7Dias) > 0) {
      items.push({
        id: '7dias',
        icon: CalendarClock,
        label: 'Vencem em 7 dias',
        value: n(data?.vencendoEm7Dias),
        sub: 'Clientes na próxima semana',
        href: '/clientes?vencendo=7dias',
        tone: 'warning',
      })
    }
    if (showNetflix && n(data?.salasVencendo) > 0) {
      items.push({
        id: 'salas-vencer',
        icon: LayoutGrid,
        label: 'Salas a vencer',
        value: n(data?.salasVencendo),
        sub: 'Pagamento nos próximos 7 dias',
        href: '/salas',
        tone: 'warning',
      })
    }
    if (n(data?.indicacoesPendentes) > 0) {
      items.push({
        id: 'indicacoes',
        icon: Gift,
        label: 'Indicações pendentes',
        value: n(data?.indicacoesPendentes),
        sub: 'Por confirmar',
        href: '/indicacoes',
        tone: 'warning',
      })
    }
    return items
  }, [data, role, servidoresOffline, showNetflix, showServidores])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[280px]">
        <div className="flex flex-col items-center gap-3 text-gray-400">
          <div className="animate-spin rounded-full h-10 w-10 border-2 border-accent-500 border-t-transparent" />
          <span className="text-sm">A carregar indicadores...</span>
        </div>
      </div>
    )
  }

  const urgentCount = alerts.filter((a) => a.tone === 'danger').length
  const warningCount = alerts.filter((a) => a.tone === 'warning').length

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      <PluralPageHeader
        kicker="alertas"
        title="Notificações"
        description="O que precisa de atenção aparece primeiro. Em baixo ficam os indicadores e o badge do sino."
      />

      <section
        className={`rounded-md border p-4 sm:p-5 ${
          alerts.length > 0
            ? urgentCount > 0
              ? 'border-red-400/45 bg-red-500/[0.1]'
              : 'border-amber-400/40 bg-amber-500/[0.1]'
            : 'border-emerald-400/30 bg-emerald-500/[0.08]'
        }`}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div
              className={`rounded-sm border p-2.5 ${
                alerts.length > 0
                  ? urgentCount > 0
                    ? 'border-red-400/40 bg-red-500/20 text-red-200'
                    : 'border-amber-400/40 bg-amber-500/20 text-amber-200'
                  : 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
              }`}
            >
              {alerts.length > 0 ? <Bell className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-[0.16em] text-white/45">Estado actual</p>
              <h2 className="mt-1 text-xl font-semibold text-white">
                {alerts.length > 0
                  ? `${alerts.length} alerta${alerts.length === 1 ? '' : 's'} a tratar`
                  : 'Sem alertas activos'}
              </h2>
              <p className="mt-1 text-sm text-white/50">
                {alerts.length > 0
                  ? `${urgentCount} urgente${urgentCount === 1 ? '' : 's'} · ${warningCount} de atenção · ${badgeCount} no sino`
                  : 'Clientes, salas e servidores estão dentro do previsto.'}
              </p>
            </div>
          </div>
          {alerts.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {urgentCount > 0 && (
                <span className="inline-flex items-center rounded-sm bg-red-500 px-2.5 py-1 text-xs font-semibold text-white">
                  {urgentCount} urgente{urgentCount === 1 ? '' : 's'}
                </span>
              )}
              {warningCount > 0 && (
                <span className="inline-flex items-center rounded-sm bg-amber-400 px-2.5 py-1 text-xs font-semibold text-black">
                  {warningCount} atenção
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      {alerts.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-300" />
            Precisa de atenção
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {alerts.map((item) => (
              <AlertHeroCard key={item.id} item={item} />
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
          <Users className="w-5 h-5 text-gray-400" />
          Clientes
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          <IndicatorCard
            icon={CalendarClock}
            label="Vencem hoje"
            value={n(data?.vencendoHoje)}
            sub="Renovações com data fim hoje"
            href="/clientes?vencendo=hoje"
            variant={n(data?.vencendoHoje) > 0 ? 'danger' : 'default'}
          />
          <IndicatorCard
            icon={CalendarClock}
            label="Vencem em 7 dias"
            value={n(data?.vencendoEm7Dias)}
            sub="Próxima semana"
            href="/clientes?vencendo=7dias"
            variant={n(data?.vencendoEm7Dias) > 0 ? 'warning' : 'default'}
          />
          <IndicatorCard
            icon={AlertTriangle}
            label="Vencidos"
            value={n(data?.clientesVencidos)}
            sub="Renovação em atraso"
            href="/clientes?status=vencido"
            variant={n(data?.clientesVencidos) > 0 ? 'danger' : 'default'}
          />
          <IndicatorCard
            icon={Users}
            label="Cancelados"
            value={n(data?.clientesCancelados)}
            sub="Clientes cancelados"
            href="/clientes?status=cancelado"
          />
          <IndicatorCard
            icon={UserPlus}
            label="Novos este mês"
            value={n(data?.clientesNovosEsteMes)}
            sub="Clientes criados no mês atual"
            href="/clientes"
            variant={n(data?.clientesNovosEsteMes) > 0 ? 'success' : 'default'}
          />
          <IndicatorCard
            icon={Users}
            label="Total clientes"
            value={n(data?.totalClientes)}
            sub="Clientes ativos"
            href="/clientes"
          />
          {showNetflix && (
            <IndicatorCard
              icon={Tv}
              label="Netflix"
              value={n(data?.totalNetflix)}
              sub="Clientes ativos Netflix"
              href="/clientes"
            />
          )}
          {showIptv && (
            <IndicatorCard
              icon={Server}
              label="IPTV"
              value={n(data?.totalIptv)}
              sub="Clientes ativos IPTV"
              href="/clientes"
            />
          )}
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
          <Gift className="w-5 h-5 text-primary-400" />
          Indicações
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <IndicatorCard icon={Gift} label="Total indicações" value={n(data?.indicacoesTotal)} href="/indicacoes" />
          <IndicatorCard
            icon={AlertTriangle}
            label="Pendentes"
            value={n(data?.indicacoesPendentes)}
            sub="Por confirmar"
            href="/indicacoes"
            variant={n(data?.indicacoesPendentes) > 0 ? 'warning' : 'default'}
          />
          <IndicatorCard icon={Users} label="Confirmadas" value={n(data?.indicacoesConfirmadas)} href="/indicacoes" />
          <IndicatorCard
            icon={CalendarClock}
            label="Este mês"
            value={n(data?.indicacoesEsteMes)}
            sub="Indicações criadas no mês"
            href="/indicacoes"
          />
        </div>
      </section>

      {showServidores && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
            <Server className="w-5 h-5 text-blue-400" />
            Servidores
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(data?.clientsByServidor ?? []).map((s) => (
              <IndicatorCard
                key={s.id}
                icon={Server}
                label={s.nome}
                value={s.totalClientes}
                sub={`${s.totalClientes} ativos • ${s.status}`}
                href="/servidores"
                variant={s.status !== 'online' ? 'warning' : 'default'}
              />
            ))}
            {(!data?.clientsByServidor || data.clientsByServidor.length === 0) && (
              <p className="text-sm text-gray-500 col-span-full">Nenhum servidor.</p>
            )}
          </div>
        </section>
      )}

      {showRevendedores && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
            <Store className="w-5 h-5 text-gray-400" />
            Revendedores
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <IndicatorCard icon={Store} label="Total revendedores" value={n(data?.totalRevendedores)} href="/revendedores" />
            <IndicatorCard
              icon={Users}
              label="Clientes com revendedor"
              value={n(data?.clientesComRevendedor)}
              sub="Atribuídos a um revendedor"
              href="/clientes"
            />
          </div>
        </section>
      )}

      {showNetflix && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
            <LayoutGrid className="w-5 h-5 text-primary-400" />
            Salas Netflix
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <IndicatorCard
              icon={LayoutGrid}
              label="Salas a vencer (7 dias)"
              value={n(data?.salasVencendo)}
              sub="Pagamento nos próximos 7 dias"
              href="/salas"
              variant={n(data?.salasVencendo) > 0 ? 'warning' : 'default'}
            />
            <IndicatorCard
              icon={AlertTriangle}
              label="Salas vencidas"
              value={n(data?.salasVencidas)}
              sub="Data fim já passou"
              href="/salas"
              variant={n(data?.salasVencidas) > 0 ? 'danger' : 'default'}
            />
            <Link to="/salas" className="plural-panel p-4 flex items-center gap-3 hover:bg-white/[0.04] transition-colors">
              <LayoutGrid className="w-5 h-5 text-gray-400" />
              <span className="text-sm text-gray-300">Ver todas as salas</span>
              <ChevronRight className="w-5 h-5 text-gray-500 ml-auto" />
            </Link>
          </div>
        </section>
      )}

      {role === 'admin' && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
            <DollarSign className="w-5 h-5 text-green-400" />
            Financeiro
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <IndicatorCard
              icon={Wallet}
              label="Receita deste mês (est.)"
              value={`${n(data?.receitaMes).toFixed(2)} kz`}
              href="/financeiro"
            />
            <IndicatorCard
              icon={AlertTriangle}
              label="Total em dívida"
              value={`${n(data?.valorVencidoTotal).toFixed(2)} kz`}
              sub="Clientes vencidos"
              href="/financeiro"
              variant={n(data?.valorVencidoTotal) > 0 ? 'danger' : 'default'}
            />
          </div>
        </section>
      )}

      <section className="rounded-md bg-netflix-card plural-edge p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4" />
              Badge do sino
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              Escolhe que alertas entram no número que aparece no topo.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetBadgePrefs}
              className="text-xs text-gray-400 hover:text-white transition-colors px-2 py-1 rounded-md hover:bg-white/5"
            >
              Repor predefinição
            </button>
            <button
              type="button"
              onClick={() => setPrefsOpen((v) => !v)}
              className="text-xs text-white/80 hover:text-white transition-colors px-2 py-1 rounded-md border border-white/15 hover:bg-white/5"
            >
              {prefsOpen ? 'Fechar' : 'Ajustar'}
            </button>
          </div>
        </div>
        {prefsOpen && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-4">
            {visibleBadgeKeys.map((key) => {
              const meta = NOTIF_BADGE_META[key]
              const on = badgePrefs[key]
              return (
                <button
                  key={key}
                  type="button"
                  role="switch"
                  aria-checked={on}
                  onClick={() => toggleBadgePref(key)}
                  className={`flex items-start gap-3 rounded-md p-3 text-left transition-colors ${
                    on
                      ? 'bg-white text-black shadow-sm shadow-black/25'
                      : 'bg-white/[0.04] text-gray-300 hover:bg-white/[0.07]'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border-2 ${
                      on ? 'border-black bg-black' : 'border-gray-500 bg-transparent'
                    }`}
                  >
                    {on && <span className="block h-1.5 w-1.5 rounded-[1px] bg-white" />}
                  </span>
                  <span className="min-w-0">
                    <span className={`block text-sm font-medium ${on ? 'text-black' : 'text-white'}`}>
                      {meta.label}
                    </span>
                    <span className={`block text-[11px] mt-0.5 ${on ? 'text-neutral-600' : 'text-gray-500'}`}>
                      {meta.description}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </section>
    </motion.div>
  )
}
