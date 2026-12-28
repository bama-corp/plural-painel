import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import {
  applyPlanosCatalogo,
  PLANOS_IPTV,
  PLANOS_NETFLIX,
  type PlanoIptv,
  type PlanoNetflix,
  type PlanosCatalogo,
} from '../lib/planos'

type PlanosContextValue = {
  iptv: PlanoIptv[]
  netflix: PlanoNetflix[]
  reload: () => Promise<void>
}

const PlanosContext = createContext<PlanosContextValue>({
  iptv: PLANOS_IPTV,
  netflix: PLANOS_NETFLIX,
  reload: async () => {},
})

export function PlanosProvider({ children }: { children: ReactNode }) {
  const [catalogo, setCatalogo] = useState<PlanosCatalogo>({
    iptv: PLANOS_IPTV,
    netflix: PLANOS_NETFLIX,
  })

  const reload = useCallback(async () => {
    try {
      const data = await api.get<PlanosCatalogo>('/api/planos')
      applyPlanosCatalogo(data)
      setCatalogo({
        iptv: PLANOS_IPTV,
        netflix: PLANOS_NETFLIX,
      })
    } catch {
      // Mantém os valores por omissão se a API falhar.
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const value = useMemo(
    () => ({
      iptv: catalogo.iptv,
      netflix: catalogo.netflix,
      reload,
    }),
    [catalogo, reload]
  )

  return <PlanosContext.Provider value={value}>{children}</PlanosContext.Provider>
}

export function usePlanos() {
  return useContext(PlanosContext)
}
