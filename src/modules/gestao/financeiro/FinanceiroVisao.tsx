import { useEffect, useState } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '../../../api/client'
import { useAlert } from '../../../contexts/AlertContext'
import { RoveSelect } from '../../../components/RoveSelect'
import { PluralTableShell } from '../../../components/PluralTableShell'
import type { CobrancaFiltro, FinanceResumo, PeriodoFiltro } from './types'
import { PERIODO_OPCOES, kz } from './types'

const PIE_COLORS = ['#f97316', '#ffffff', '#a3a3a3', '#525252', '#fb923c', '#d4d4d4']

export function FinanceiroVisao({
  onGoCobrancas,
  onGoCustos,
  onGoInscricoes,
}: {
  onGoCobrancas: (filtro: CobrancaFiltro) => void
  onGoCustos: () => void
  onGoInscricoes: () => void
}) {
  const { showWarning } = useAlert()
  const [periodo, setPeriodo] = useState<PeriodoFiltro>('mes')
  const [de, setDe] = useState('')
  const [ate, setAte] = useState('')
  const [data, setData] = useState<FinanceResumo | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const params = new URLSearchParams({ periodo })
    if (periodo === 'custom') {
      if (de) params.set('de', de)
      if (ate) params.set('ate', ate)
    }
    setLoading(true)
    api
      .get<FinanceResumo>(`/api/financeiro/resumo?${params}`)
      .then(setData)
      .catch((e) => showWarning(e instanceof Error ? e.message : 'Não foi possível carregar o resumo financeiro.'))
      .finally(() => setLoading(false))
  }, [periodo, de, ate, showWarning])

  if (loading && !data) {
    return <div className="p-12 text-center text-sm text-gray-400">A carregar indicadores reais...</div>
  }

  const serie = data?.serieMensal ?? []
  const categorias = data?.despesasPorCategoria ?? []

  return (
    <div className="space-y-6">
      <div className="plural-panel p-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="plural-filter-field sm:w-52">
            <RoveSelect compact value={periodo} onChange={(e) => setPeriodo(e.target.value as PeriodoFiltro)} title="Período">
              {PERIODO_OPCOES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </RoveSelect>
          </div>
          {periodo === 'custom' && (
            <>
              <input type="date" value={de} onChange={(e) => setDe(e.target.value)} className="plural-input w-40" />
              <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="plural-input w-40" />
            </>
          )}
        </div>
      </div>

      <div className="plural-panel p-5">
        <p className="section-kicker mb-4">_ caixa e resultado</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Kpi label="Entradas confirmadas" value={kz(data?.totalEntradas)} hint="Pagamentos e recebimentos do período" />
          <Kpi label="Despesas pagas" value={kz(data?.totalDespesas)} hint="Saídas de caixa confirmadas" />
          <Kpi label="Resultado de caixa" value={kz(data?.resultadoCaixa)} hint="Entradas − saídas confirmadas" />
          <Kpi label="Lucro operacional" value={kz(data?.lucroOperacional)} hint="Receitas reconhecidas − custos do período" />
        </div>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Kpi label="Cobranças pendentes" value={kz(data?.totalPendente)} hint={`${data?.cobrancasAbertas ?? 0} cobrança(s) em aberto`} />
          <Kpi label="Cobranças vencidas" value={kz(data?.totalVencido)} hint="Saldo já vencido" />
          <Kpi label="Receita mensal projetada" value={kz(data?.receitaProjetada)} hint="Soma das assinaturas activas" />
          <Kpi label="Custos operacionais previstos" value={kz(data?.custosPrevistos)} hint="Servidores infinitos + salas" />
          <Kpi label="Receita IPTV recebida" value={kz(data?.receitaIptv)} />
          <Kpi label="Receita Netflix recebida" value={kz(data?.receitaNetflix)} />
        </div>
      </div>

      <div className="plural-panel p-5">
        <p className="section-kicker mb-4">_ ações rápidas</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onGoCobrancas('vencidos')} className="btn-ghost !py-2 !px-4">
            Cobrar vencidos ({data?.clientesVencidos ?? 0})
          </button>
          <button type="button" onClick={() => onGoCobrancas('hoje')} className="btn-ghost !py-2 !px-4">
            Vencem hoje ({data?.vencendoHoje ?? 0})
          </button>
          <button type="button" onClick={() => onGoCobrancas('7dias')} className="btn-ghost !py-2 !px-4">
            Vencem em 7 dias ({data?.vencendoEm7Dias ?? 0})
          </button>
          <button type="button" onClick={onGoCustos} className="btn-ghost !py-2 !px-4">
            Pagar servidores / salas
          </button>
          <button type="button" onClick={onGoInscricoes} className="btn-ghost !py-2 !px-4">
            Inscrições pendentes
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <ChartPanel title="_ entradas vs despesas">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={serie}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
              <XAxis dataKey="mes" tick={{ fill: '#9ca3af', fontSize: 11 }} />
              <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} />
              <Tooltip contentStyle={{ backgroundColor: '#1f2937', border: '1px solid #374151' }} />
              <Legend />
              <Bar dataKey="entradas" name="Entradas" fill="#f97316" />
              <Bar dataKey="despesas" name="Despesas" fill="#ffffff" />
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>
        <ChartPanel title="_ evolução do lucro">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={serie}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
              <XAxis dataKey="mes" tick={{ fill: '#9ca3af', fontSize: 11 }} />
              <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} />
              <Tooltip contentStyle={{ backgroundColor: '#1f2937', border: '1px solid #374151' }} />
              <Area type="monotone" dataKey="lucro" name="Lucro" stroke="#f97316" fill="#f97316" fillOpacity={0.25} />
            </AreaChart>
          </ResponsiveContainer>
        </ChartPanel>
        <ChartPanel title="_ receita iptv vs netflix">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={serie}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
              <XAxis dataKey="mes" tick={{ fill: '#9ca3af', fontSize: 11 }} />
              <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} />
              <Tooltip contentStyle={{ backgroundColor: '#1f2937', border: '1px solid #374151' }} />
              <Area type="monotone" dataKey="iptv" name="IPTV" stroke="#f97316" fill="#f97316" fillOpacity={0.3} />
              <Area type="monotone" dataKey="netflix" name="Netflix" stroke="#ffffff" fill="#ffffff" fillOpacity={0.2} />
            </AreaChart>
          </ResponsiveContainer>
        </ChartPanel>
        <ChartPanel title="_ despesas por categoria">
          {categorias.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-gray-500">Sem despesas confirmadas no período.</div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={categorias} dataKey="valor" nameKey="categoria" innerRadius={50} outerRadius={80}>
                  {categorias.map((_, i) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: '#1f2937', border: '1px solid #374151' }} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          )}
        </ChartPanel>
      </div>

      {(data?.porServidor?.length ?? 0) > 0 && (
        <PluralTableShell>
          <div className="p-6 pb-0">
            <p className="section-kicker mb-4">_ desempenho financeiro por servidor</p>
          </div>
          <table className="plural-table plural-table--cards-md plural-table--dense">
            <thead>
              <tr>
                <th className="text-left py-2 px-3">Servidor</th>
                <th className="text-right py-2 px-3">Receita</th>
                <th className="text-right py-2 px-3">Custo</th>
                <th className="text-right py-2 px-3">Resultado</th>
              </tr>
            </thead>
            <tbody>
              {data!.porServidor.map((s) => (
                <tr key={s.servidorId}>
                  <td className="py-2 px-3 text-white" data-label="Servidor">{s.servidorNome}</td>
                  <td className="py-2 px-3 text-right" data-label="Receita">{kz(s.receita)}</td>
                  <td className="py-2 px-3 text-right" data-label="Custo">{kz(s.custo)}</td>
                  <td className="py-2 px-3 text-right" data-label="Resultado">{kz(s.receita - s.custo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PluralTableShell>
      )}
    </div>
  )
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="border-y border-white/10 py-4">
      <p className="text-xs text-white/45 uppercase tracking-wider">{label}</p>
      <p className="text-xl font-extrabold tracking-tight text-white mt-0.5">{value}</p>
      {hint && <p className="text-xs text-white/40 mt-1">{hint}</p>}
    </div>
  )
}

function ChartPanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="plural-panel p-6">
      <p className="section-kicker">{title}</p>
      <div className="h-[260px] mt-4">{children}</div>
    </div>
  )
}
