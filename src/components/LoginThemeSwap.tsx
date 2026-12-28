import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'

export type LoginTheme = 'light' | 'dark'

type SwapState = {
  active: boolean
  to: string
  fromTheme: LoginTheme
  theme: LoginTheme
  phase: 'cover' | 'reveal'
} | null

type LoginThemeSwapContextValue = {
  swapTo: (to: string, theme: LoginTheme) => void
}

const LoginThemeSwapContext = createContext<LoginThemeSwapContextValue | null>(null)

const THEME_BG: Record<LoginTheme, string> = {
  light: '#fafafa',
  dark: '#000000',
}

const COVER_MS = 780
const REVEAL_MS = 520

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function LoginSwapOverlay({
  fromTheme,
  toTheme,
  phase,
}: {
  fromTheme: LoginTheme
  toTheme: LoginTheme
  phase: 'cover' | 'reveal'
}) {
  const fromColor = THEME_BG[fromTheme]
  const toColor = THEME_BG[toTheme]
  const ring = toTheme === 'dark' ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.14)'
  return (
    <motion.div
      className="fixed inset-0 z-[300] overflow-hidden pointer-events-none"
      initial={{ opacity: 1 }}
      animate={{ opacity: phase === 'reveal' ? 0 : 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: phase === 'reveal' ? 0.48 : 0.12, ease: [0.22, 1, 0.36, 1] }}
      aria-hidden
    >
      <motion.div
        className="absolute inset-0"
        style={{ backgroundColor: fromColor }}
        initial={{ opacity: 0 }}
        animate={{ opacity: phase === 'cover' ? 0.28 : 0 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      />

      <motion.div
        className="absolute left-1/2 top-1/2 rounded-full"
        style={{
          width: '240vmax',
          height: '240vmax',
          marginLeft: '-120vmax',
          marginTop: '-120vmax',
          backgroundColor: toColor,
          boxShadow: `0 0 0 1px ${ring}`,
        }}
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.72, ease: [0.76, 0, 0.24, 1] }}
      />

      <div className="absolute inset-0 flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0, scale: 0.88, y: 12 }}
          animate={
            phase === 'cover'
              ? { opacity: [0, 1, 1, 0], scale: [0.88, 1, 1, 1.03], y: [12, 0, 0, -8] }
              : { opacity: 0, scale: 1.03, y: -8 }
          }
          transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1], times: [0, 0.16, 0.84, 1] }}
        >
          <img
            src="/logo/plural-wordmark-header.png"
            alt=""
            className={`h-11 w-auto sm:h-16 ${toTheme === 'light' ? 'invert' : ''}`}
          />
        </motion.div>
      </div>
    </motion.div>
  )
}

export function LoginThemeSwapProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [swap, setSwap] = useState<SwapState>(null)
  const [lastTheme, setLastTheme] = useState<LoginTheme>(() =>
    location.pathname === '/login' ? 'light' : 'dark'
  )

  const swapTo = useCallback(
    (to: string, theme: LoginTheme) => {
      if (swap?.active) return
      if (prefersReducedMotion()) {
        setLastTheme(theme)
        navigate(to)
        return
      }
      setSwap({
        active: true,
        to,
        fromTheme: lastTheme,
        theme,
        phase: 'cover',
      })
    },
    [lastTheme, navigate, swap?.active]
  )

  useEffect(() => {
    if (!swap || swap.phase !== 'cover') return
    const id = window.setTimeout(() => {
      setLastTheme(swap.theme)
      navigate(swap.to)
      setSwap((s) => (s ? { ...s, phase: 'reveal' } : null))
    }, COVER_MS)
    return () => window.clearTimeout(id)
  }, [swap, navigate])

  useEffect(() => {
    if (!swap || swap.phase !== 'reveal') return
    const id = window.setTimeout(() => setSwap(null), REVEAL_MS)
    return () => window.clearTimeout(id)
  }, [swap])

  useEffect(() => {
    if (swap?.active) return
    if (location.pathname === '/login') setLastTheme('light')
    else if (location.pathname === '/' || location.pathname === '/cliente/login') setLastTheme('dark')
  }, [location.pathname, swap?.active])

  const value = useMemo(() => ({ swapTo }), [swapTo])

  return (
    <LoginThemeSwapContext.Provider value={value}>
      {children}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence mode="wait">
            {swap?.active && (
              <LoginSwapOverlay
                key="login-theme-swap"
                fromTheme={swap.fromTheme}
                toTheme={swap.theme}
                phase={swap.phase}
              />
            )}
          </AnimatePresence>,
          document.body
        )}
    </LoginThemeSwapContext.Provider>
  )
}

export function useLoginThemeSwap() {
  const ctx = useContext(LoginThemeSwapContext)
  if (!ctx) {
    throw new Error('useLoginThemeSwap must be used within LoginThemeSwapProvider')
  }
  return ctx
}

export function LoginThemeSwapButton({
  to,
  theme,
  className,
  children,
}: {
  to: string
  theme: LoginTheme
  className?: string
  children: ReactNode
}) {
  const { swapTo } = useLoginThemeSwap()
  return (
    <button type="button" className={className} onClick={() => swapTo(to, theme)}>
      {children}
    </button>
  )
}
