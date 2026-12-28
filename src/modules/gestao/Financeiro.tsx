import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  DollarSign,
  LayoutDashboard,
  Tv,
  Wallet,
  Receipt,
  Tags,
  ArrowLeftRight,
  Banknote,
  FileBarChart,
} from 'lucide-react'
import { api } from '../../api/client'
import { useAuth } from '../../contexts/AuthContext'
import { PluralPageHeader } from '../../components/PluralPageHeader'
import { FinanceiroCobrancas } from './financeiro/FinanceiroCobrancas'
import { FinanceiroCustos } from './financeiro/FinanceiroCustos'
import { FinanceiroInscricoes } from './financeiro/FinanceiroInscricoes'
import { FinanceiroPlanos } from './financeiro/FinanceiroPlanos'
import { FinanceiroVisao } from './financeiro/FinanceiroVisao'
import { FinanceiroMovimentos } from './financeiro/FinanceiroMovimentos'
import { FinanceiroPagamentos } from './financeiro/FinanceiroPagamentos'
import { FinanceiroRelatorios } from './financeiro/FinanceiroRelatorios'
import { canAccessFinanceiroPage, defaultPanelPath } from '../../lib/panelRoles'
import type { CobrancaFiltro, FinanceiroTab, SalaFinanceira, ServicoView, ServidorFinanceiro } from './financeiro/types'

const TABS: { id: FinanceiroTab; label: string; icon: typeof DollarSign }[] = [
  { id: 'visao', label: 'Visão geral', icon: LayoutDashboard },
  { id: 'movimentos', label: 'Movimentos', icon: ArrowLeftRight },
  { id: 'cobrancas', label: 'Cobranças', icon: Wallet },
  { id: 'pagamentos', label: 'Pagamentos', icon: Banknote },
  { id: 'custos', label: 'Despesas', icon: Receipt },
  { id: 'inscricoes', label: 'Inscrições', icon: Tv },
  { id: 'planos', label: 'Planos', icon: Tags },
  { id: 'relatorios', label: 'Relatórios', icon: FileBarChart },
]

export default function Financeiro() {
  const { user } = useAuth()
  const [tab, setTab] = useState<FinanceiroTab>('visao')
  const [salas, setSalas] = useState<SalaFinanceira[]>([])
  const [servidores, setServidores] = useState<ServidorFinanceiro[]>([])
  const [loading, setLoading] = useState(true)
  const [servicoView, setServicoView] = useState<ServicoView>('todos')
  const [cobrancaFiltro, setCobrancaFiltro] = useState<CobrancaFiltro>('vencidos')
  const [cobrancaServidorId, setCobrancaServidorId] = useState<number | null>(null)

  function goCobrancas(filtro: CobrancaFiltro, servidorId?: number | null) {
    setCobrancaFiltro(filtro)
    setCobrancaServidorId(servidorId ?? null)
    setTab('cobrancas')
  }

  async function loadSalasFinance() {
    return api
      .get<SalaFinanceira[]>('/api/salas')
      .then((rows) => setSalas(Array.isArray(rows) ? rows : []))
      .catch(() => setSalas([]))
  }

  async function loadServidoresFinance() {
    return api
      .get<ServidorFinanceiro[]>('/api/servidores')
      .then((rows) => setServidores(Array.isArray(rows) ? rows : []))
      .catch(() => setServidores([]))
  }

  async function reloadAll() {
    await Promise.all([loadSalasFinance(), loadServidoresFinance()])
  }

  useEffect(() => {
    setLoading(true)
    reloadAll().finally(() => setLoading(false))
  }, [])

  if (user && !canAccessFinanceiroPage(user.role)) {
    return <Navigate to={defaultPanelPath(user.role)} replace />
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[280px]">
        <div className="flex flex-col items-center gap-3 text-gray-400">
          <div className="animate-spin rounded-full h-10 w-10 border-2 border-accent-500 border-t-transparent" />
          <span className="text-sm">A carregar dados financeiros...</span>
        </div>
      </div>
    )
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      <div>
        <PluralPageHeader
          kicker="contas"
          title="Financeiro"
          description="Controlo operacional: caixa, cobranças, pagamentos, custos de infraestrutura e lucro real."
        />
        <div className="mt-6 space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            {TABS.map((t) => {
              const Icon = t.icon
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`plural-tab ${tab === t.id ? 'plural-tab-active' : ''}`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {t.label}
                </button>
              )
            })}
          </div>
          {(tab === 'cobrancas' || tab === 'custos') && (
            <div className="flex w-full flex-wrap gap-2">
              {(['todos', 'iptv', 'netflix'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setServicoView(s)}
                  className={`plural-tab flex-1 ${servicoView === s ? 'plural-tab-active' : ''}`}
                >
                  {s === 'todos' ? 'Todos' : s.toUpperCase()}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {tab === 'visao' && (
        <FinanceiroVisao
          onGoCobrancas={goCobrancas}
          onGoCustos={() => setTab('custos')}
          onGoInscricoes={() => setTab('inscricoes')}
        />
      )}
      {tab === 'movimentos' && <FinanceiroMovimentos />}
      {tab === 'cobrancas' && (
        <FinanceiroCobrancas
          servicoView={servicoView}
          initialFiltro={cobrancaFiltro}
          servidorId={cobrancaServidorId}
          onChanged={reloadAll}
        />
      )}
      {tab === 'pagamentos' && <FinanceiroPagamentos onChanged={reloadAll} />}
      {tab === 'custos' && (
        <FinanceiroCustos
          servicoView={servicoView}
          salas={salas}
          servidores={servidores}
          onReloadSalas={loadSalasFinance}
          onReloadServidores={loadServidoresFinance}
        />
      )}
      {tab === 'inscricoes' && <FinanceiroInscricoes onChanged={reloadAll} />}
      {tab === 'planos' && <FinanceiroPlanos />}
      {tab === 'relatorios' && <FinanceiroRelatorios />}
    </motion.div>
  )
}
