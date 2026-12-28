import { Router } from 'express'
import { authMiddleware, canAccessFinanceiro } from '../middleware/auth.js'
import type { AuthPayload } from '../middleware/auth.js'
import { auditLog } from '../middleware/audit.js'
import { refreshPlanosCatalogo, savePlanosCatalogo } from '../lib/planos.js'

const router = Router()

router.use(authMiddleware)

router.get('/', async (_req, res) => {
  try {
    const catalogo = await refreshPlanosCatalogo()
    res.json(catalogo)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro ao carregar planos'
    res.status(500).json({ error: msg })
  }
})

router.patch(
  '/',
  auditLog('update_planos', 'client'),
  async (req, res) => {
    const user = (req as unknown as { user: AuthPayload }).user
    if (!canAccessFinanceiro(user.role)) {
      return res.status(403).json({ error: 'Sem permissão para alterar os planos' })
    }
    try {
      const catalogo = await savePlanosCatalogo(req.body, user.userId)
      res.json(catalogo)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Erro ao guardar planos'
      res.status(400).json({ error: msg })
    }
  }
)

export default router
