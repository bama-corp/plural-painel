import { useEffect, useState } from 'react'
import { AlertTriangle, Coins, Edit2, LayoutGrid, RefreshCw, Server, Zap } from 'lucide-react'
import { FinanceiroActionBtn } from './FinanceiroActionBtn'
import { FinanceiroConfirmModal } from './FinanceiroConfirmModal'
import { api } from '../../../api/client'
import { useAlert } from '../../../contexts/AlertContext'
import { useAuth } from '../../../contexts/AuthContext'
import { RoveDatePicker } from '../../../components/RoveDatePicker'
import { RoveMensalidadeInput } from '../../../components/RoveMensalidadeInput'
import { RoveSelect } from '../../../components/RoveSelect'
import { TablePagination, ROWS_PER_PAGE } from '../../../components/TablePagination'
import { PluralTableShell } from '../../../components/PluralTableShell'
import { mesesPagamentoLabel, RoveFormLabel } from '../../../components/roveFormUi'
import type { SalaFinanceira, ServicoView, ServidorFinanceiro } from './types'
import { kz } from './types'

function daysUntilSala(dateStr: string | null): number | null {
  if (!dateStr) return null
  const d = new Date(dateStr)
  d.setHours(0, 0, 0, 0)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.ceil((d.getTime() - today.getTime()) / (24 * 60 * 60 * 1000))
}

export function FinanceiroCustos({
  servicoView,
  salas,
  servidores,
  onReloadSalas,
  onReloadServidores,
  onReloadDashboard,
}: {
  servicoView: ServicoView
  salas: SalaFinanceira[]
  servidores: ServidorFinanceiro[]
  onReloadSalas: () => Promise<void>
  onReloadServidores: () => Promise<void>
  onReloadDashboard?: () => Promise<void>
}) {
  const { showError, showSuccess } = useAlert()
  const { user } = useAuth()
  const canSuspendServidor = user?.role !== 'financeiro'
  const [servidorGestaoPage, setServidorGestaoPage] = useState(1)
  const [salaTablePage, setSalaTablePage] = useState(1)
  const [submitting, setSubmitting] = useState(false)

  const [salaToPagar, setSalaToPagar] = useState<SalaFinanceira | null>(null)
  const [servidorUmMes, setServidorUmMes] = useState<ServidorFinanceiro | null>(null)
  const [servidorSuspender, setServidorSuspender] = useState<ServidorFinanceiro | null>(null)
  const [servidorToRenovar, setServidorToRenovar] = useState<ServidorFinanceiro | null>(null)
  const [renovarMeses, setRenovarMeses] = useState<number | ''>('')

  const [servidorToEdit, setServidorToEdit] = useState<ServidorFinanceiro | null>(null)
  const [editMensalidade, setEditMensalidade] = useState<number | null>(null)
  const [editDataPagamento, setEditDataPagamento] = useState('')
  const [editValorCredito, setEditValorCredito] = useState<number | null>(null)
  const [servidorToCreditos, setServidorToCreditos] = useState<ServidorFinanceiro | null>(null)
  const [creditosAdd, setCreditosAdd] = useState<number | ''>('')
  const [creditosCusto, setCreditosCusto] = useState<number | ''>('')

  const [salaToEdit, setSalaToEdit] = useState<SalaFinanceira | null>(null)
  const [editSalaDataFim, setEditSalaDataFim] = useState('')
  const [editSalaCusto, setEditSalaCusto] = useState<number | ''>('')
  const [compras, setCompras] = useState<Array<{ id: number; servidorNome: string; quantidade: number; custoUnitario: number; valorTotal: number; createdAt: string }>>([])
  const [consumos, setConsumos] = useState<Array<{ id: number; servidorNome: string; quantidade: number; custoUnitario: number; custoTotal: number; createdAt: string }>>([])

  useEffect(() => {
    api
      .get<{
        purchases: typeof compras
        consumptions: typeof consumos
      }>('/api/financeiro/creditos')
      .then((r) => {
        setCompras(Array.isArray(r.purchases) ? r.purchases : [])
        setConsumos(Array.isArray(r.consumptions) ? r.consumptions : [])
      })
      .catch(() => {
        setCompras([])
        setConsumos([])
      })
  }, [servidores])

  const canShowNetflix = servicoView === 'todos' || servicoView === 'netflix'
  const canShowIptv = servicoView === 'todos' || servicoView === 'iptv'
  const principais = servidores.filter((s) => s.tipo === 'principal' && s.status !== 'desativado')
  const salasAtivas = salas.filter((s) => (s.status || 'ativo') === 'ativo')

  async function confirmarPagarSala() {
    if (!salaToPagar) return
    setSubmitting(true)
    try {
      await api.post(`/api/salas/${salaToPagar.id}/pagar-mes`, {})
      showSuccess(`Sala «${salaToPagar.nome}» renovada por +1 mês.`)
      setSalaToPagar(null)
      await onReloadSalas()
      await onReloadDashboard?.()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao renovar sala')
    } finally {
      setSubmitting(false)
    }
  }

  async function confirmarPagarUmMesServidor() {
    if (!servidorUmMes) return
    setSubmitting(true)
    try {
      await api.post(`/api/servidores/${servidorUmMes.id}/pagar-mes-principal`, { meses: 1 })
      showSuccess(`Pagamento de 1 mês registado: «${servidorUmMes.nome}».`)
      setServidorUmMes(null)
      await onReloadServidores()
      await onReloadDashboard?.()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao registar pagamento')
    } finally {
      setSubmitting(false)
    }
  }

  async function confirmarSuspenderServidor() {
    if (!servidorSuspender) return
    setSubmitting(true)
    try {
      await api.post(`/api/servidores/${servidorSuspender.id}/suspender`, {})
      await Promise.all([onReloadServidores(), onReloadDashboard?.()])
      showSuccess(`Servidor «${servidorSuspender.nome}» suspenso.`)
      setServidorSuspender(null)
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao suspender servidor')
    } finally {
      setSubmitting(false)
    }
  }

  async function confirmarPagarServidor() {
    if (!servidorToRenovar || renovarMeses === '') return
    const meses = Math.min(24, Math.max(1, renovarMeses))
    setSubmitting(true)
    try {
      await api.post(`/api/servidores/${servidorToRenovar.id}/pagar-mes-principal`, { meses })
      showSuccess(`Pagamento do servidor «${servidorToRenovar.nome}» registado (+${meses} mês(es)).`)
      setServidorToRenovar(null)
      setRenovarMeses('')
      await onReloadServidores()
      await onReloadDashboard?.()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao registar pagamento do servidor')
    } finally {
      setSubmitting(false)
    }
  }

  function isLimitado(s: ServidorFinanceiro): boolean {
    return s.creditosInfinitos === false
  }

  function openEditServidor(s: ServidorFinanceiro) {
    setServidorToEdit(s)
    setEditMensalidade(s.mensalidade != null ? Number(s.mensalidade) : null)
    setEditDataPagamento(s.dataPagamento ? String(s.dataPagamento).slice(0, 10) : '')
    setEditValorCredito(s.valorCredito != null ? Number(s.valorCredito) : null)
  }

  async function confirmarEditServidor() {
    if (!servidorToEdit) return
    setSubmitting(true)
    try {
      if (isLimitado(servidorToEdit)) {
        await api.patch(`/api/servidores/${servidorToEdit.id}`, {
          valorCredito: editValorCredito,
        })
      } else {
        await api.patch(`/api/servidores/${servidorToEdit.id}`, {
          mensalidade: editMensalidade,
          dataPagamento: editDataPagamento || null,
        })
      }
      showSuccess(`Custos do servidor «${servidorToEdit.nome}» atualizados.`)
      setServidorToEdit(null)
      await onReloadServidores()
      await onReloadDashboard?.()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao atualizar servidor')
    } finally {
      setSubmitting(false)
    }
  }

  async function confirmarAdicionarCreditos() {
    if (!servidorToCreditos || creditosAdd === '' || creditosAdd < 1) return
    setSubmitting(true)
    try {
      await api.post(`/api/servidores/${servidorToCreditos.id}/adicionar-creditos`, {
        creditos: creditosAdd,
        custoUnitario: creditosCusto === '' ? servidorToCreditos.valorCredito : creditosCusto,
      })
      showSuccess(`+${creditosAdd} crédito(s) em «${servidorToCreditos.nome}».`)
      setServidorToCreditos(null)
      setCreditosAdd('')
      setCreditosCusto('')
      await onReloadServidores()
      await onReloadDashboard?.()
      const hist = await api.get<{ purchases: typeof compras; consumptions: typeof consumos }>('/api/financeiro/creditos')
      setCompras(Array.isArray(hist.purchases) ? hist.purchases : [])
      setConsumos(Array.isArray(hist.consumptions) ? hist.consumptions : [])
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao adicionar créditos')
    } finally {
      setSubmitting(false)
    }
  }

  function openEditSala(s: SalaFinanceira) {
    setSalaToEdit(s)
    setEditSalaDataFim(s.dataFim ? String(s.dataFim).slice(0, 10) : '')
    setEditSalaCusto(s.custoMensal != null ? Number(s.custoMensal) : '')
  }

  async function confirmarEditSala() {
    if (!salaToEdit) return
    setSubmitting(true)
    try {
      await api.patch(`/api/salas/${salaToEdit.id}`, {
        dataFim: editSalaDataFim || null,
        custoMensal: editSalaCusto === '' ? null : Number(editSalaCusto),
      })
      showSuccess(`Custos da sala «${salaToEdit.nome}» actualizados.`)
      setSalaToEdit(null)
      await onReloadSalas()
      await onReloadDashboard?.()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao atualizar sala')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-6">
      {canShowIptv && principais.length > 0 && (
        <PluralTableShell>
          <div className="p-6 pb-0">
            <p className="section-kicker mb-2">_ servidores iptv</p>
            <p className="text-sm text-gray-400 mb-4">
              Painéis infinitos: mensalidade e data de pagamento. Painéis limitados: créditos e valor por crédito.
            </p>
          </div>
          <table className="plural-table plural-table--cards-md plural-table--dense">
              <thead>
                <tr className="text-gray-400 border-b border-netflix-border">
                  <th className="text-left py-2 px-3">Servidor</th>
                  <th className="text-right py-2 px-3">Ativos</th>
                  <th className="text-right py-2 px-3">Custo</th>
                  <th className="text-left py-2 px-3">Gestão</th>
                  <th className="text-left py-2 px-3">Estado</th>
                  <th className="text-right py-2 px-3">Ações</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const totalPages = Math.max(1, Math.ceil(principais.length / ROWS_PER_PAGE))
                  const page = Math.min(servidorGestaoPage, totalPages)
                  return principais.slice((page - 1) * ROWS_PER_PAGE, page * ROWS_PER_PAGE).map((s) => (
                    <tr key={s.id} className="border-b border-netflix-border/60">
                      <td className="py-2 px-3 text-white" data-label="Servidor">{s.nome}</td>
                      <td className="py-2 px-3 text-right text-gray-300" data-label="Ativos">{s.totalClientes}</td>
                      <td className="py-2 px-3 text-right text-gray-300" data-label="Custo">
                        {isLimitado(s)
                          ? `${s.valorCredito != null ? Number(s.valorCredito).toFixed(2) : '—'} kz/crédito`
                          : `${Number(s.mensalidade ?? 0).toFixed(2)} kz`}
                      </td>
                      <td className="py-2 px-3 text-gray-300" data-label="Gestão">
                        {isLimitado(s)
                          ? `${s.creditos ?? 0} créditos`
                          : s.dataPagamento
                            ? new Date(s.dataPagamento).toLocaleDateString('pt-BR')
                            : '—'}
                      </td>
                      <td className="py-2 px-3" data-label="Estado">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${
                            s.status === 'online'
                              ? 'bg-green-900/50 text-green-300'
                              : s.status === 'instável'
                                ? 'bg-amber-900/50 text-amber-300'
                                : 'bg-red-900/50 text-red-300'
                          }`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="plural-table-cell-actions py-2 px-3" data-label="Ações">
                        <div className="plural-actions flex-wrap">
                          <FinanceiroActionBtn
                            icon={Edit2}
                            label="Editar"
                            variant="blue"
                            onClick={() => openEditServidor(s)}
                          />
                          {isLimitado(s) ? (
                            <FinanceiroActionBtn
                              icon={Coins}
                              label="Créditos"
                              variant="emerald"
                              onClick={() => {
                                setServidorToCreditos(s)
                                setCreditosAdd('')
                              }}
                            />
                          ) : (
                            <>
                              <FinanceiroActionBtn
                                icon={Zap}
                                label="+1 mês"
                                variant="emerald"
                                onClick={() => setServidorUmMes(s)}
                              />
                              <FinanceiroActionBtn
                                icon={RefreshCw}
                                label="Pagar"
                                variant="blue"
                                onClick={() => {
                                  setServidorToRenovar(s)
                                  setRenovarMeses('')
                                }}
                              />
                            </>
                          )}
                          {canSuspendServidor && s.status !== 'offline' && (
                            <FinanceiroActionBtn
                              icon={Server}
                              label="Suspender"
                              variant="amber"
                              onClick={() => setServidorSuspender(s)}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                })()}
              </tbody>
            </table>
          <TablePagination
            totalItems={principais.length}
            currentPage={Math.min(servidorGestaoPage, Math.max(1, Math.ceil(principais.length / ROWS_PER_PAGE)))}
            onPageChange={setServidorGestaoPage}
          />
        </PluralTableShell>
      )}

      {canShowNetflix && (
        <PluralTableShell>
          <div className="p-6 pb-0">
            <p className="section-kicker mb-2">_ salas netflix</p>
            <p className="text-sm text-gray-400 mb-4">
              Data da conta Netflix (independente da renovação de cada cliente). Pode editar a data ou renovar +1 mês.
            </p>
          </div>
          <table className="plural-table plural-table--cards-md plural-table--dense">
              <thead>
                <tr className="text-gray-400 border-b border-netflix-border">
                  <th className="text-left py-2 px-3">Sala</th>
                  <th className="text-right py-2 px-3">Ativos</th>
                  <th className="text-left py-2 px-3">Data renovação</th>
                  <th className="text-left py-2 px-3">Estado</th>
                  <th className="text-right py-2 px-3">Ações</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const totalPages = Math.max(1, Math.ceil(salasAtivas.length / ROWS_PER_PAGE))
                  const page = Math.min(salaTablePage, totalPages)
                  return salasAtivas.slice((page - 1) * ROWS_PER_PAGE, page * ROWS_PER_PAGE).map((s) => {
                    const days = daysUntilSala(s.dataFim)
                    const urgent = days !== null && days <= 3 && days >= 0
                    const exp = days !== null && days < 0
                    return (
                      <tr key={s.id} className="border-b border-netflix-border/60">
                        <td className="py-2 px-3 text-white" data-label="Sala">{s.nome}</td>
                        <td className="py-2 px-3 text-right text-gray-300" data-label="Ativos">{s.totalClientes}</td>
                        <td className="py-2 px-3" data-label="Data renovação">
                          <span className={exp ? 'text-red-400' : urgent ? 'text-amber-300' : 'text-gray-300'}>
                            {s.dataFim ? new Date(s.dataFim).toLocaleDateString('pt-BR') : '—'}
                          </span>
                        </td>
                        <td className="py-2 px-3" data-label="Estado">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-xs ${
                              s.status === 'ativo' ? 'bg-green-900/50 text-green-300' : 'bg-amber-900/50 text-amber-300'
                            }`}
                          >
                            {s.status === 'ativo' ? 'Ativo' : 'Suspenso'}
                          </span>
                        </td>
                        <td className="plural-table-cell-actions py-2 px-3 text-right" data-label="Ações">
                          <div className="plural-actions flex-wrap">
                            <FinanceiroActionBtn
                              icon={Edit2}
                              label="Editar"
                              variant="blue"
                              onClick={() => openEditSala(s)}
                            />
                            <FinanceiroActionBtn
                              icon={RefreshCw}
                              label="+1 mês"
                              variant="emerald"
                              onClick={() => setSalaToPagar(s)}
                            />
                          </div>
                        </td>
                      </tr>
                    )
                  })
                })()}
              </tbody>
            </table>
          <TablePagination
            totalItems={salasAtivas.length}
            currentPage={Math.min(salaTablePage, Math.max(1, Math.ceil(salasAtivas.length / ROWS_PER_PAGE)))}
            onPageChange={setSalaTablePage}
          />
        </PluralTableShell>
      )}

      {canShowIptv && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <PluralTableShell>
            <div className="p-5 pb-0">
              <p className="section-kicker mb-2">_ compras de créditos</p>
              <p className="text-sm text-white/45 mb-3">A compra é saída de caixa. O custo entra no lucro quando o crédito é consumido.</p>
            </div>
            <table className="plural-table plural-table--dense">
              <thead>
                <tr>
                  <th className="text-left py-2 px-3">Data</th>
                  <th className="text-left py-2 px-3">Servidor</th>
                  <th className="text-right py-2 px-3">Qtd</th>
                  <th className="text-right py-2 px-3">Total</th>
                </tr>
              </thead>
              <tbody>
                {compras.length === 0 ? (
                  <tr>
                    <td className="py-4 px-3 text-white/40" colSpan={4}>Ainda não há compras de créditos registadas.</td>
                  </tr>
                ) : compras.slice(0, 12).map((c) => (
                  <tr key={c.id}>
                    <td className="py-2 px-3">{String(c.createdAt).slice(0, 10)}</td>
                    <td className="py-2 px-3 text-white">{c.servidorNome}</td>
                    <td className="py-2 px-3 text-right">{c.quantidade}</td>
                    <td className="py-2 px-3 text-right">{kz(c.valorTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </PluralTableShell>
          <PluralTableShell>
            <div className="p-5 pb-0">
              <p className="section-kicker mb-2">_ consumo de créditos</p>
              <p className="text-sm text-white/45 mb-3">Custo reconhecido pelo consumo, ao custo médio ponderado.</p>
            </div>
            <table className="plural-table plural-table--dense">
              <thead>
                <tr>
                  <th className="text-left py-2 px-3">Data</th>
                  <th className="text-left py-2 px-3">Servidor</th>
                  <th className="text-right py-2 px-3">Qtd</th>
                  <th className="text-right py-2 px-3">Custo</th>
                </tr>
              </thead>
              <tbody>
                {consumos.length === 0 ? (
                  <tr>
                    <td className="py-4 px-3 text-white/40" colSpan={4}>Ainda não há consumo de créditos registado.</td>
                  </tr>
                ) : consumos.slice(0, 12).map((c) => (
                  <tr key={c.id}>
                    <td className="py-2 px-3">{String(c.createdAt).slice(0, 10)}</td>
                    <td className="py-2 px-3 text-white">{c.servidorNome}</td>
                    <td className="py-2 px-3 text-right">{c.quantidade}</td>
                    <td className="py-2 px-3 text-right">{kz(c.custoTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </PluralTableShell>
        </div>
      )}

      <FinanceiroConfirmModal
        open={!!servidorToEdit}
        onClose={() => !submitting && setServidorToEdit(null)}
        onConfirm={confirmarEditServidor}
        icon={Edit2}
        variant="blue"
        title="Editar custos do servidor"
        subtitle={
          servidorToEdit ? (
            <>
              Servidor <span className="text-white font-medium">{servidorToEdit.nome}</span>
            </>
          ) : undefined
        }
        description={
          servidorToEdit && isLimitado(servidorToEdit)
            ? 'Altere o valor pago por cada crédito deste painel limitado.'
            : 'Altere a mensalidade paga ao fornecedor e/ou a próxima data de pagamento.'
        }
        confirmLabel="Guardar"
        loading={submitting}
        maxWidth="max-w-sm"
      >
        {servidorToEdit && isLimitado(servidorToEdit) ? (
          <div>
            <RoveFormLabel>Valor por crédito (kz)</RoveFormLabel>
            <RoveMensalidadeInput
              compact
              value={editValorCredito}
              onChange={setEditValorCredito}
              placeholder="Definir valor por crédito"
              title="Valor pago por cada crédito em kz"
              presets={[500, 1000, 1500, 2000, 2500, 3000, 5000, 7500]}
              panelTitle="Valor por crédito"
              panelHint="Preço de cada crédito em kwanzas (kz)"
            />
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <RoveFormLabel>Mensalidade (kz)</RoveFormLabel>
              <RoveMensalidadeInput
                compact
                value={editMensalidade}
                onChange={setEditMensalidade}
                title="Valor mensal do servidor em kz"
              />
            </div>
            <div>
              <RoveFormLabel>Data pagamento</RoveFormLabel>
              <RoveDatePicker
                compact
                allowPastDates
                value={editDataPagamento}
                onChange={setEditDataPagamento}
              />
            </div>
          </div>
        )}
      </FinanceiroConfirmModal>

      <FinanceiroConfirmModal
        open={!!salaToEdit}
        onClose={() => !submitting && setSalaToEdit(null)}
        onConfirm={confirmarEditSala}
        icon={Edit2}
        variant="primary"
        title="Editar renovação da conta"
        subtitle={
          salaToEdit ? (
            <>
              Sala <span className="text-white font-medium">{salaToEdit.nome}</span>
            </>
          ) : undefined
        }
        description="Data de renovação e custo mensal da conta Netflix. Não altera as datas de vencimento dos clientes."
        confirmLabel="Guardar"
        loading={submitting}
        maxWidth="max-w-sm"
      >
        <div className="space-y-3">
          <div>
            <RoveFormLabel>Data renovação da conta</RoveFormLabel>
            <RoveDatePicker allowPastDates value={editSalaDataFim} onChange={setEditSalaDataFim} />
          </div>
          <div>
            <RoveFormLabel>Custo mensal (kz)</RoveFormLabel>
            <input
              type="number"
              min={0}
              step="0.01"
              value={editSalaCusto}
              onChange={(e) => setEditSalaCusto(e.target.value === '' ? '' : Number(e.target.value))}
              className="plural-input"
            />
          </div>
        </div>
      </FinanceiroConfirmModal>

      <FinanceiroConfirmModal
        open={!!salaToPagar}
        onClose={() => !submitting && setSalaToPagar(null)}
        onConfirm={confirmarPagarSala}
        icon={LayoutGrid}
        variant="primary"
        title="Renovar sala Netflix"
        subtitle={
          salaToPagar ? (
            <>
              Sala <span className="text-white font-medium">{salaToPagar.nome}</span>
            </>
          ) : undefined
        }
        description="Adiciona 1 mês à data de renovação da conta Netflix desta sala."
        detail={
          salaToPagar
            ? `${salaToPagar.totalClientes} cliente(s) na sala — as datas de renovação individuais não são alteradas.`
            : undefined
        }
        confirmLabel="Renovar +1 mês"
        loading={submitting}
      />

      <FinanceiroConfirmModal
        open={!!servidorToCreditos}
        onClose={() => {
          if (!submitting) {
            setServidorToCreditos(null)
            setCreditosAdd('')
            setCreditosCusto('')
          }
        }}
        onConfirm={confirmarAdicionarCreditos}
        icon={Coins}
        variant="emerald"
        title="Adicionar créditos"
        subtitle={
          servidorToCreditos ? (
            <>
              Servidor <span className="text-white font-medium">{servidorToCreditos.nome}</span>
            </>
          ) : undefined
        }
        description="Os painéis limitados são geridos pelo saldo de créditos, não pela data de pagamento."
        detail={
          servidorToCreditos
            ? `Saldo actual: ${servidorToCreditos.creditos ?? 0} crédito(s)${
                servidorToCreditos.valorCredito != null && creditosAdd !== ''
                  ? ` · custo ${(Number(creditosAdd) * Number(servidorToCreditos.valorCredito)).toFixed(2)} kz`
                  : ''
              }`
            : undefined
        }
        confirmLabel="Adicionar"
        confirmDisabled={creditosAdd === '' || creditosAdd < 1}
        loading={submitting}
        maxWidth="max-w-sm"
      >
        <div>
          <RoveFormLabel required>Créditos a adicionar</RoveFormLabel>
          <input
            type="number"
            min={1}
            step={1}
            value={creditosAdd}
            onChange={(e) =>
              setCreditosAdd(e.target.value === '' ? '' : Math.max(1, Math.trunc(Number(e.target.value))))
            }
            className="plural-input"
            placeholder="Ex: 10"
          />
        </div>
        <div>
          <RoveFormLabel>Custo unitário (kz)</RoveFormLabel>
          <input
            type="number"
            min={0}
            step="0.01"
            value={creditosCusto}
            onChange={(e) => setCreditosCusto(e.target.value === '' ? '' : Number(e.target.value))}
            className="plural-input"
            placeholder={servidorToCreditos?.valorCredito != null ? String(servidorToCreditos.valorCredito) : 'Custo desta compra'}
          />
        </div>
      </FinanceiroConfirmModal>

      <FinanceiroConfirmModal
        open={!!servidorUmMes}
        onClose={() => !submitting && setServidorUmMes(null)}
        onConfirm={confirmarPagarUmMesServidor}
        icon={Zap}
        variant="emerald"
        title="Pagamento rápido"
        subtitle={
          servidorUmMes ? (
            <>
              Servidor <span className="text-white font-medium">{servidorUmMes.nome}</span>
            </>
          ) : undefined
        }
        description={
          servidorUmMes
            ? `Registar pagamento de 1 mês (${Number(servidorUmMes.mensalidade ?? 0).toFixed(2)} kz/mês)? A data de pagamento avança 1 mês.`
            : undefined
        }
        confirmLabel="Registar +1 mês"
        loading={submitting}
      />

      <FinanceiroConfirmModal
        open={!!servidorSuspender}
        onClose={() => !submitting && setServidorSuspender(null)}
        onConfirm={confirmarSuspenderServidor}
        icon={AlertTriangle}
        variant="amber"
        title="Suspender servidor"
        subtitle={
          servidorSuspender ? (
            <>
              Servidor <span className="text-white font-medium">{servidorSuspender.nome}</span>
            </>
          ) : undefined
        }
        description="O servidor passará a estado Offline. Os clientes associados podem deixar de ter acesso até reativação."
        confirmLabel="Suspender"
        loading={submitting}
      />

      <FinanceiroConfirmModal
        open={!!servidorToRenovar}
        onClose={() => {
          if (!submitting) {
            setServidorToRenovar(null)
            setRenovarMeses('')
          }
        }}
        onConfirm={confirmarPagarServidor}
        icon={RefreshCw}
        variant="blue"
        title="Pagamento do servidor"
        subtitle={
          servidorToRenovar ? (
            <>
              Servidor <span className="text-white font-medium">{servidorToRenovar.nome}</span>
              <span className="block text-xs text-gray-500 mt-0.5">
                Mensalidade: {Number(servidorToRenovar.mensalidade ?? 0).toFixed(2)} kz
              </span>
            </>
          ) : undefined
        }
        description="Selecione quantos meses de pagamento ao fornecedor deseja registar."
        confirmLabel="Registar pagamento"
        confirmDisabled={renovarMeses === ''}
        loading={submitting}
        maxWidth="max-w-sm"
      >
        <div>
          <RoveFormLabel required>Meses pagos</RoveFormLabel>
          <RoveSelect
            value={renovarMeses === '' ? '' : String(renovarMeses)}
            onChange={(e) => setRenovarMeses(e.target.value === '' ? '' : Number(e.target.value))}
          >
            <option value="">Selecione</option>
            {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {mesesPagamentoLabel(n)}
              </option>
            ))}
          </RoveSelect>
        </div>
      </FinanceiroConfirmModal>
    </div>
  )
}
