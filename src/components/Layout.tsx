import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BookOpen,
  LogOut,
  Bell,
  User,
  MoreHorizontal,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { useAuth } from '../contexts/AuthContext'
import { PlanosProvider } from '../contexts/PlanosContext'
import { tratamentoNome } from '../utils/tratamento'
import {
  countNotifBadge,
  loadNotifBadgePrefs,
  type NotifBadgeStats,
} from '../lib/notifBadgePrefs'
import {
  PANEL_MODULES,
  moduleForPath,
  moduleHome,
  visiblePanelNav,
  type PanelModuleId,
} from '../modules/panelModules'

const MOBILE_PRIMARY = ['/dashboard', '/clientes', '/financeiro', '/suporte', '/servidores', '/salas']
const DESKTOP_MODULES: PanelModuleId[] = ['operacao', 'rede', 'gestao']

export default function Layout() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const [alertaCount, setAlertaCount] = useState(0)
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false)
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)

  const refreshAlertas = useCallback(() => {
    const prefs = loadNotifBadgePrefs()
    api
      .get<NotifBadgeStats>('/api/dashboard')
      .then((data) => setAlertaCount(countNotifBadge(data, prefs, user?.role)))
      .catch(() => {
        /* silencioso — o badge some se falhar */
      })
  }, [user?.role])

  useEffect(() => {
    refreshAlertas()
    const id = window.setInterval(refreshAlertas, 60_000)
    const onPrefs = () => refreshAlertas()
    window.addEventListener('plural:notif-badge-prefs', onPrefs)
    window.addEventListener('storage', onPrefs)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('plural:notif-badge-prefs', onPrefs)
      window.removeEventListener('storage', onPrefs)
    }
  }, [refreshAlertas, location.pathname])

  async function handleLogout() {
    await logout()
    navigate('/', { replace: true })
  }

  const visibleNav = visiblePanelNav(user?.role)
  const currentModule = moduleForPath(location.pathname)
  const lastWorkModule = useRef<PanelModuleId>('operacao')
  if (currentModule && currentModule.id !== 'conta') {
    lastWorkModule.current = currentModule.id
  }
  const navModuleId = currentModule?.id === 'conta' || !currentModule ? lastWorkModule.current : currentModule.id
  const desktopModules = PANEL_MODULES.filter(
    (mod) => DESKTOP_MODULES.includes(mod.id) && visibleNav.some((item) => item.module === mod.id)
  )
  const modulePages = visibleNav.filter((item) => item.module === navModuleId)

  const mobilePrimary = MOBILE_PRIMARY.map((to) => visibleNav.find((item) => item.to === to)).filter(
    (item): item is (typeof visibleNav)[number] => !!item
  ).slice(0, 4)

  function isActivePath(to: string) {
    return location.pathname === to || location.pathname.startsWith(`${to}/`)
  }

  const mobileMore = visibleNav.filter((item) => !mobilePrimary.some((primary) => primary.to === item.to))
  const mobileMoreActive = mobileMore.some((item) => isActivePath(item.to))
  const mobileCols = mobilePrimary.length + (mobileMore.length > 0 ? 1 : 0)

  const badgeLabel = alertaCount > 99 ? '99+' : String(alertaCount)
  const homePath = user?.role === 'financeiro' ? '/financeiro' : '/dashboard'

  useEffect(() => {
    setMobileMoreOpen(false)
    setHeaderMenuOpen(false)
  }, [location.pathname])

  return (
    <PlanosProvider>
    <div className="flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-black">
      <header className="plural-header-edge relative z-30 shrink-0 bg-black/90 backdrop-blur-md">
        <div className="flex h-16 items-center gap-3 px-4 sm:h-[72px] sm:px-6 lg:px-8">
          <Link
            to={homePath}
            className="flex shrink-0 items-center"
            title="Dashboard"
            aria-label="Ir para o dashboard"
          >
            <img
              src="/logo/plural-wordmark-header.png"
              alt="plural"
              className="h-7 w-auto object-contain sm:h-8"
            />
          </Link>

          <div className="ml-auto flex items-center gap-0.5">
            {user?.nome && (
              <p className="mr-2 hidden max-w-[10rem] truncate text-[12px] tracking-wide text-white/40 xl:block">
                {tratamentoNome(user.nome)}
              </p>
            )}
            <Link
              to="/notificacoes"
              className={`relative rounded-sm p-2 transition-colors hover:bg-white/10 hover:text-white ${
                location.pathname === '/notificacoes' ? 'bg-accent-500/15 text-accent-400' : 'text-white/70'
              }`}
              aria-label={
                alertaCount > 0
                  ? `Notificações: ${alertaCount} alertas`
                  : 'Notificações'
              }
              title={
                alertaCount > 0
                  ? `${alertaCount} alerta${alertaCount === 1 ? '' : 's'} (conforme as tuas preferências)`
                  : 'Notificações'
              }
            >
              <Bell className="h-5 w-5" />
              {alertaCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-sm bg-accent-500 px-1 text-[10px] font-bold leading-none text-black">
                  {badgeLabel}
                </span>
              )}
            </Link>
            <div className="hidden items-center gap-0.5 sm:flex">
              <Link
                to="/manual"
                className={`rounded-sm p-2 transition-colors hover:bg-white/10 hover:text-white ${
                  location.pathname === '/manual' ? 'bg-accent-500/15 text-accent-400' : 'text-white/70'
                }`}
                aria-label="Manual"
                title="Manual"
              >
                <BookOpen className="h-5 w-5" />
              </Link>
              <Link
                to="/perfil"
                className={`rounded-sm p-2 transition-colors hover:bg-white/10 hover:text-white ${
                  location.pathname === '/perfil' ? 'bg-accent-500/15 text-accent-400' : 'text-white/70'
                }`}
                aria-label="Meu perfil"
                title="Meu perfil"
              >
                <User className="h-5 w-5" />
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-sm p-2 text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                aria-label="Sair"
                title="Sair"
              >
                <LogOut className="h-5 w-5" />
              </button>
            </div>
            <div className="relative sm:hidden">
              <button
                type="button"
                onClick={() => setHeaderMenuOpen((v) => !v)}
                className="rounded-sm p-2 text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                aria-label={headerMenuOpen ? 'Fechar menu' : 'Mais opções'}
                aria-expanded={headerMenuOpen}
              >
                {headerMenuOpen ? <X className="h-5 w-5" /> : <MoreHorizontal className="h-5 w-5" />}
              </button>
              {headerMenuOpen && (
                <>
                  <button
                    type="button"
                    className="fixed inset-0 z-40"
                    aria-label="Fechar menu"
                    onClick={() => setHeaderMenuOpen(false)}
                  />
                  <div className="absolute right-0 top-full z-50 mt-1 min-w-[10.5rem] rounded-md border border-white/10 bg-black py-1 shadow-xl">
                    <Link
                      to="/manual"
                      onClick={() => setHeaderMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 text-sm text-white/80 hover:bg-white/10 hover:text-white"
                    >
                      <BookOpen className="h-4 w-4" />
                      Manual
                    </Link>
                    <Link
                      to="/perfil"
                      onClick={() => setHeaderMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 text-sm text-white/80 hover:bg-white/10 hover:text-white"
                    >
                      <User className="h-4 w-4" />
                      Meu perfil
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setHeaderMenuOpen(false)
                        void handleLogout()
                      }}
                      className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-white/80 hover:bg-white/10 hover:text-white"
                    >
                      <LogOut className="h-4 w-4" />
                      Sair
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        <nav
          className="hidden border-t border-white/10 lg:block"
          aria-label="Navegação principal"
        >
          <div className="flex items-center justify-center overflow-x-auto px-4 py-2 sm:px-6 lg:px-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex items-center gap-4">
              <div
                className="flex items-center rounded-sm border border-white/10 p-0.5"
                role="tablist"
                aria-label="Módulos"
              >
                {desktopModules.map((mod) => {
                  const home = moduleHome(mod.id, user?.role)
                  const isActive = navModuleId === mod.id
                  if (!home) return null
                  return (
                    <Link
                      key={mod.id}
                      to={home}
                      role="tab"
                      aria-selected={isActive}
                      className={`rounded-[2px] px-3 py-1 text-[12px] font-medium tracking-wide transition-colors ${
                        isActive
                          ? 'bg-accent-500 text-black'
                          : 'text-white/55 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {mod.label}
                    </Link>
                  )
                })}
              </div>
              {modulePages.length > 0 && (
                <>
                  <span className="h-4 w-px shrink-0 bg-white/15" aria-hidden="true" />
                  <div className="flex items-center gap-5">
                    {modulePages.map((item) => {
                      const isActive = isActivePath(item.to)
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          className={`relative shrink-0 py-1 text-[13px] tracking-wide transition-colors duration-200 ${
                            isActive
                              ? 'text-accent-400 after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-accent-500'
                              : 'text-white/65 hover:text-white'
                          }`}
                        >
                          {item.label}
                        </Link>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </nav>
      </header>

      <main className="rove-scrollbar min-h-0 flex-1 touch-pan-y overflow-y-auto overflow-x-hidden overscroll-y-contain px-4 py-6 pb-[calc(8.5rem+env(safe-area-inset-bottom,0px))] [-webkit-overflow-scrolling:touch] sm:px-6 lg:px-8 lg:pb-10">
        <div className="w-full">
          <Outlet />
        </div>
      </main>

      <nav
        className="plural-nav-edge fixed inset-x-0 bottom-0 z-40 bg-black/95 backdrop-blur-xl lg:hidden"
        style={{ paddingBottom: 'max(0.35rem, env(safe-area-inset-bottom, 0px))' }}
        aria-label="Navegação principal"
      >
        {mobileMoreOpen && (
          <>
            <button
              type="button"
              className="fixed inset-0 z-30 bg-black/60 lg:hidden"
              aria-label="Fechar mais opções"
              onClick={() => setMobileMoreOpen(false)}
            />
            <div className="absolute inset-x-0 bottom-full z-40 border-t border-white/10 bg-black px-3 py-3 lg:hidden">
              <p className="section-kicker mb-3 px-1">_ módulos</p>
              <div className="space-y-4">
                {PANEL_MODULES.map((mod) => {
                  const items = mobileMore.filter((item) => item.module === mod.id)
                  if (items.length === 0) return null
                  return (
                    <div key={mod.id}>
                      <p className="mb-2 px-1 font-mono text-[10px] uppercase tracking-[0.18em] text-white/35">
                        {mod.label}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {items.map((item) => {
                          const isActive = isActivePath(item.to)
                          return (
                            <Link
                              key={item.to}
                              to={item.to}
                              className={`flex items-center gap-2 rounded-sm border px-3 py-2.5 text-sm ${
                                isActive
                                  ? 'border-accent-500 bg-accent-500 text-black'
                                  : 'border-white/10 text-white/75 hover:border-accent-500/50 hover:text-white'
                              }`}
                            >
                              <item.icon className="h-4 w-4 shrink-0" />
                              {item.label}
                            </Link>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </>
        )}
        <div
          className="grid gap-0.5 px-1 py-1.5"
          style={{ gridTemplateColumns: `repeat(${Math.max(mobileCols, 1)}, minmax(0, 1fr))` }}
        >
          {mobilePrimary.map((item) => {
            const isActive = isActivePath(item.to)
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`plural-nav-item flex flex-col items-center justify-center gap-0.5 rounded-sm px-1 py-1.5 text-[10px] font-medium tracking-wide transition-colors ${
                  isActive ? 'bg-accent-500 text-black' : 'text-white/70 hover:bg-white/10 hover:text-white'
                }`}
              >
                <item.icon className="h-[17px] w-[17px] shrink-0" strokeWidth={isActive ? 2.25 : 1.75} />
                <span className="max-w-full truncate leading-tight px-0.5">{item.label}</span>
              </Link>
            )
          })}
          {mobileMore.length > 0 && (
            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              className={`plural-nav-item flex flex-col items-center justify-center gap-0.5 rounded-sm px-1 py-1.5 text-[10px] font-medium tracking-wide transition-colors ${
                mobileMoreOpen || mobileMoreActive
                  ? 'bg-accent-500 text-black'
                  : 'text-white/70 hover:bg-white/10 hover:text-white'
              }`}
              aria-expanded={mobileMoreOpen}
              aria-label="Mais páginas"
            >
              <MoreHorizontal className="h-[17px] w-[17px] shrink-0" />
              <span className="leading-tight">Mais</span>
            </button>
          )}
        </div>
      </nav>
    </div>
    </PlanosProvider>
  )
}
