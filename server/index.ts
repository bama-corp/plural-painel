import 'dotenv/config'
import app from './app.js'

if (process.env.NODE_ENV === 'production') {
  const jwt = process.env.JWT_SECRET
  if (!jwt || jwt.length < 16 || jwt === 'change-me-in-production') {
    console.error(
      '[FATAL] Defina JWT_SECRET (string longa e aleatória) no ambiente de produção. Não use o valor predefinido.'
    )
    process.exit(1)
  }
}

const PORT = process.env.PORT || 3001

if (process.env.VERCEL !== '1') {
  app.listen(PORT, () => {
    console.log(`Rove+ API em http://localhost:${PORT}`)
  })
  void import('./lib/planos.js')
    .then((m) => m.refreshPlanosCatalogo())
    .catch((e) => console.error('[planos] refresh:', e))
  void import('./lib/financeService.js')
    .then((m) => m.readyFinance())
    .catch((e) => console.error('[finance] schema:', e))
  const tickRules = () => {
    void import('./lib/supportMessageRules.js')
      .then((m) => m.processSupportMessageRules())
      .catch((e) => console.error('[support-rules] tick:', e))
  }
  setTimeout(tickRules, 20_000)
  setInterval(tickRules, 60_000)
}

export default app
