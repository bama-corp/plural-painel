import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle, History, MessageCircle, PhoneCall, Power, RefreshCw } from 'lucide-react'
import { api } from '../../../api/client'
import { useAlert } from '../../../contexts/AlertContext'
import { RoveSelect } from '../../../components/RoveSelect'
import { RoveWhatsappLink } from '../../../components/RoveWhatsappLink'
import { TablePagination, ROWS_PER_PAGE } from '../../../components/TablePagination'
import { PluralTableShell } from '../../../components/PluralTableShell'
import { mesesPagamentoLabel, RoveFormLabel } from '../../../components/roveFormUi'
import { FinanceiroActionBtn } from './FinanceiroActionBtn'
import { FinanceiroConfirmModal } from './FinanceiroConfirmModal'
import type { ClienteFinanceiro, CobrancaFiltro, FinanceChargeRow, FinanceMovement, FinancePaymentRow, ServicoView } from './types'
import { estadoBadge, kz, sortRows } from './types'
import { mensagemClienteVencido } from '../../../lib/supportTemplates'

function daysUntil(dateStr: string): number {
  const d = new Date(dateStr)
  d.setHours(0, 0, 0, 0)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.ceil((d.getTime() - today.getTime()) / (24 * 60 * 60 * 1000))
}

export function FinanceiroCobrancas({
  servicoView,
  initialFiltro,
  servidorId,
  onChanged,
}: {
  servicoView: ServicoView
  initialFiltro?: CobrancaFiltro
  servidorId?: number | null
  onChanged?: () => void
}) {
  const { showError, showSuccess } = useAlert()
  const [filtro, setFiltro] = useState<CobrancaFiltro>(initialFiltro ?? 'vencidos')
  const [clients, setClients] = useState<ClienteFinanceiro[]>([])
  const [loading, setLoading] = useState(true)
  const [tablePage, setTablePage] = useState(1)
  const [clientRenovar, setClientRenovar] = useState<ClienteFinanceiro | null>(null)
  const [clientMarcarPago, setClientMarcarPago] = useState<ClienteFinanceiro | null>(null)
  const [clientAvisar, setClientAvisar] = useState<ClienteFinanceiro | null>(null)
  const [clientAtivar, setClientAtivar] = useState<ClienteFinanceiro | null>(null)
  const [renovarMeses, setRenovarMeses] = useState<number | ''>('')
  const [actionId, setActionId] = useState<number | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [charges, setCharges] = useState<FinanceChargeRow[]>([])
  const [pagoValor, setPagoValor] = useState('')
  const [pagoMetodo, setPagoMetodo] = useState('multicaixa_express')
  const [pagoRef, setPagoRef] = useState('')
  const [chargePage, setChargePage] = useState(1)
  const [chargeSort, setChargeSort] = useState<'cliente' | 'saldo' | 'vencimento'>('vencimento')
  const [chargeDir, setChargeDir] = useState<'asc' | 'desc'>('asc')
  const [tentativa, setTentativa] = useState<FinanceChargeRow | null>(null)
  const [tentativaNota, setTentativaNota] = useState('')
  const [historico, setHistorico] = useState<{
    client: ClienteFinanceiro | { id: number; nome: string }
    charges: FinanceChargeRow[]
    payments: FinancePaymentRow[]
    movements: FinanceMovement[]
  } | null>(null)

  useEffect(() => {
    if (initialFiltro) setFiltro(initialFiltro)
  }, [initialFiltro])

  const load = useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams()
    if (servicoView === 'iptv') params.set('servico', 'iptv')
    else if (servicoView === 'netflix') params.set('servico', 'netflix')
    if (servidorId) params.set('servidorId', String(servidorId))
    if (filtro === 'vencidos') params.set('status', 'vencido')
    else if (filtro === 'hoje') params.set('vencendo', 'hoje')
    else if (filtro === '7dias') params.set('vencendo', '7dias')
    else if (filtro === 'ativos') params.set('status', 'ativo')
    return api
      .get<ClienteFinanceiro[]>(`/api/clients?${params}`)
      .then((rows) => setClients(Array.isArray(rows) ? rows : []))
      .catch((e) => {
        showError(e instanceof Error ? e.message : 'Erro ao carregar cobranças')
        setClients([])
      })
      .finally(() => setLoading(false))
  }, [filtro, servicoView, servidorId, showError])

  useEffect(() => {
    setTablePage(1)
    load()
    api
      .get<FinanceChargeRow[]>('/api/financeiro/cobrancas')
      .then((rows) => setCharges(Array.isArray(rows) ? rows.filter((c) => c.estado !== 'pago' && c.estado !== 'cancelado') : []))
      .catch(() => setCharges([]))
  }, [load])

  const totalValor = useMemo(() => clients.reduce((s, c) => s + Number(c.valor), 0), [clients])
  const totalPages = Math.max(1, Math.ceil(clients.length / ROWS_PER_PAGE))
  const page = Math.min(tablePage, totalPages)
  const paged = clients.slice((page - 1) * ROWS_PER_PAGE, page * ROWS_PER_PAGE)
  const sortedCharges = useMemo(
    () =>
      sortRows(charges, (c) => {
        if (chargeSort === 'saldo') return Number(c.saldo)
        if (chargeSort === 'cliente') return c.client.nome
        return String(c.dataVencimento)
      }, chargeDir),
    [charges, chargeSort, chargeDir]
  )
  const chargeTotalPages = Math.max(1, Math.ceil(sortedCharges.length / ROWS_PER_PAGE))
  const chargeCurrent = Math.min(chargePage, chargeTotalPages)
  const pagedCharges = sortedCharges.slice((chargeCurrent - 1) * ROWS_PER_PAGE, chargeCurrent * ROWS_PER_PAGE)

  async function abrirHistorico(clientId: number, nome: string) {
    try {
      const hist = await api.get<{ charges: FinanceChargeRow[]; payments: FinancePaymentRow[]; movements: FinanceMovement[] }>(
        `/api/financeiro/clientes/${clientId}/historico`
      )
      setHistorico({ client: { id: clientId, nome }, ...hist })
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao carregar histórico')
    }
  }

  async function registarTentativa() {
    if (!tentativa) return
    setSubmitting(true)
    try {
      await api.post(`/api/financeiro/cobrancas/${tentativa.id}/tentativa`, {
        canal: 'whatsapp',
        nota: tentativaNota || null,
      })
      showSuccess('Tentativa de cobrança registada.')
      setTentativa(null)
      setTentativaNota('')
      const rows = await api.get<FinanceChargeRow[]>('/api/financeiro/cobrancas')
      setCharges(Array.isArray(rows) ? rows.filter((c) => c.estado !== 'pago' && c.estado !== 'cancelado') : [])
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao registar tentativa')
    } finally {
      setSubmitting(false)
    }
  }

  async function confirmarRenovar() {
    if (!clientRenovar || renovarMeses === '') return
    const meses = Math.min(24, Math.max(1, renovarMeses))
    setSubmitting(true)
    setActionId(clientRenovar.id)
    try {
      if (clientRenovar.status === 'vencido') {
        await api.post(`/api/clients/${clientRenovar.id}/ativar`)
      }
      await api.post(`/api/clients/${clientRenovar.id}/renovar`, { meses })
      showSuccess(`Renovação de ${meses} mês(es) registada para «${clientRenovar.nome}». A validade actualiza após o pagamento.`)
      setClientRenovar(null)
      setRenovarMeses('')
      await load()
      onChanged?.()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao renovar cliente')
    } finally {
      setSubmitting(false)
      setActionId(null)
    }
  }

  async function confirmarMarcarPago() {
    if (!clientMarcarPago) return
    setSubmitting(true)
    setActionId(clientMarcarPago.id)
    try {
      await api.post(`/api/clients/${clientMarcarPago.id}/marcar-pago`, {
        valor: pagoValor ? Number(pagoValor) : undefined,
        metodo: pagoMetodo,
        referencia: pagoRef || undefined,
      })
      showSuccess(`Pagamento registado para «${clientMarcarPago.nome}».`)
      setClientMarcarPago(null)
      setPagoValor('')
      setPagoRef('')
      await load()
      onChanged?.()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao registar pagamento')
    } finally {
      setSubmitting(false)
      setActionId(null)
    }
  }

  async function confirmarAvisar() {
    if (!clientAvisar) return
    setSubmitting(true)
    setActionId(clientAvisar.id)
    try {
      await api.post(`/api/clients/${clientAvisar.id}/avisar-vencimento`)
      showSuccess(`Mensagem enviada a «${clientAvisar.nome}».`)
      setClientAvisar(null)
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao enviar mensagem')
    } finally {
      setSubmitting(false)
      setActionId(null)
    }
  }

  async function confirmarAtivar() {
    if (!clientAtivar) return
    setSubmitting(true)
    setActionId(clientAtivar.id)
    try {
      await api.post(`/api/clients/${clientAtivar.id}/ativar`)
      showSuccess(`Cliente «${clientAtivar.nome}» reactivado.`)
      setClientAtivar(null)
      await load()
      onChanged?.()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao ativar cliente')
    } finally {
      setSubmitting(false)
      setActionId(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="plural-panel p-5">
        <p className="section-kicker mb-2">_ cobranças</p>
        <p className="text-sm text-white/45 mb-4">
          Renove assinaturas, registe pagamentos, avise ou reative clientes vencidos.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="plural-filter-field sm:w-48">
            <RoveSelect
              compact
              value={filtro}
              onChange={(e) => setFiltro(e.target.value as CobrancaFiltro)}
              title="Filtrar cobranças"
            >
              <option value="vencidos">Em dívida (vencidos)</option>
              <option value="hoje">Vencem hoje</option>
              <option value="7dias">Vencem em 7 dias</option>
              <option value="ativos">Ativos</option>
              <option value="todos">Todos</option>
            </RoveSelect>
          </div>
          {servidorId != null && (
            <span className="plural-chip">
              Filtrado por servidor
            </span>
          )}
          <span className="text-sm text-gray-400 ml-auto">
            {clients.length} cliente(s) · <strong className="text-white">{totalValor.toFixed(2)} kz</strong>
          </span>
        </div>
      </div>

      {charges.length > 0 && (
        <PluralTableShell>
          <div className="p-5 pb-0">
            <p className="section-kicker mb-2">_ cobranças em aberto</p>
            <p className="text-sm text-white/45 mb-3">Uma renovação cria a cobrança. O pagamento é que a liquida, mesmo que seja parcial.</p>
          </div>
          <table className="plural-table plural-table--cards-md plural-table--dense">
            <thead>
              <tr>
                <th className="text-left py-2 px-3">
                  <button type="button" onClick={() => { setChargeSort('cliente'); setChargeDir((d) => (chargeSort === 'cliente' && d === 'asc' ? 'desc' : 'asc')) }}>Cliente</button>
                </th>
                <th className="text-left py-2 px-3">Plano</th>
                <th className="text-right py-2 px-3">Devido</th>
                <th className="text-right py-2 px-3">Pago</th>
                <th className="text-right py-2 px-3">
                  <button type="button" onClick={() => { setChargeSort('saldo'); setChargeDir((d) => (chargeSort === 'saldo' && d === 'asc' ? 'desc' : 'asc')) }}>Saldo</button>
                </th>
                <th className="text-left py-2 px-3">
                  <button type="button" onClick={() => { setChargeSort('vencimento'); setChargeDir((d) => (chargeSort === 'vencimento' && d === 'asc' ? 'desc' : 'asc')) }}>Vencimento</button>
                </th>
                <th className="text-left py-2 px-3">Pagamento</th>
                <th className="text-left py-2 px-3">Estado</th>
                <th className="text-left py-2 px-3">Tentativas</th>
                <th className="text-right py-2 px-3">Ações</th>
              </tr>
            </thead>
            <tbody>
              {pagedCharges.map((c) => (
                <tr key={c.id}>
                  <td className="py-2 px-3 text-white" data-label="Cliente">{c.client.nome}</td>
                  <td className="py-2 px-3" data-label="Plano">{c.plano}</td>
                  <td className="py-2 px-3 text-right" data-label="Devido">{kz(c.valorDevido)}</td>
                  <td className="py-2 px-3 text-right" data-label="Pago">{kz(c.valorPago)}</td>
                  <td className="py-2 px-3 text-right" data-label="Saldo">{kz(c.saldo)}</td>
                  <td className="py-2 px-3" data-label="Vencimento">{String(c.dataVencimento).slice(0, 10)}</td>
                  <td className="py-2 px-3" data-label="Pagamento">{c.dataPagamento ? String(c.dataPagamento).slice(0, 10) : '—'}</td>
                  <td className={`py-2 px-3 ${estadoBadge(c.estado)}`} data-label="Estado">{c.estado}</td>
                  <td className="py-2 px-3" data-label="Tentativas">{c.attempts?.length ?? 0}</td>
                  <td className="plural-table-cell-actions py-2 px-3 text-right" data-label="Ações">
                    <div className="flex justify-end gap-1">
                      <FinanceiroActionBtn icon={PhoneCall} label="Tentativa" variant="amber" onClick={() => { setTentativa(c); setTentativaNota('') }} />
                      <FinanceiroActionBtn icon={History} label="Histórico" variant="blue" onClick={() => void abrirHistorico(c.clientId, c.client.nome)} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TablePagination totalItems={sortedCharges.length} currentPage={chargeCurrent} onPageChange={setChargePage} />
        </PluralTableShell>
      )}

      <PluralTableShell>
        {loading ? (
          <div className="p-12 text-center text-gray-400 text-sm">A carregar...</div>
        ) : clients.length === 0 ? (
          <div className="p-12 text-center text-gray-400 text-sm">Nenhum cliente neste filtro.</div>
        ) : (
          <>
            <table className="plural-table plural-table--cards-md plural-table--dense">
                <thead>
                  <tr className="text-gray-400 border-b border-netflix-border">
                    <th className="text-left py-2 px-3">Cliente</th>
                    <th className="text-left py-2 px-3">Contacto</th>
                    <th className="text-left py-2 px-3">Serviço</th>
                    <th className="text-right py-2 px-3">Valor</th>
                    <th className="text-left py-2 px-3">Vencimento</th>
                    <th className="text-left py-2 px-3">Estado</th>
                    <th className="text-right py-2 px-3 sm:min-w-[280px]">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((c) => {
                    const days = daysUntil(c.dataFim)
                    const busy = actionId === c.id
                    return (
                      <tr key={c.id} className="border-b border-netflix-border/60">
                        <td className="py-2 px-3 text-white" data-label="Cliente">{c.nome}</td>
                        <td className="py-2 px-3" data-label="Contacto">
                          <RoveWhatsappLink value={c.whatsapp} compact />
                        </td>
                        <td className="py-2 px-3 text-gray-300 capitalize" data-label="Serviço">
                          {c.servico}
                          {c.servico === 'iptv' && c.servidor?.nome && (
                            <span className="block text-xs text-gray-500">{c.servidor.nome}</span>
                          )}
                          {c.servico === 'netflix' && c.sala?.nome && (
                            <span className="block text-xs text-gray-500">{c.sala.nome}</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-medium text-white" data-label="Valor">
                          {Number(c.valor).toFixed(2)} kz
                        </td>
                        <td className="py-2 px-3" data-label="Vencimento">
                          <span
                            className={
                              days < 0 ? 'text-red-400' : days <= 3 ? 'text-amber-300' : 'text-gray-300'
                            }
                          >
                            {new Date(c.dataFim).toLocaleDateString('pt-BR')}
                            <span className="text-xs text-gray-500 ml-1">
                              ({days > 0 ? `${days}d` : days === 0 ? 'hoje' : 'vencido'})
                            </span>
                          </span>
                        </td>
                        <td className="py-2 px-3" data-label="Estado">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${
                              c.status === 'ativo'
                                ? 'bg-green-900/50 text-green-300'
                                : 'bg-red-900/50 text-red-300'
                            }`}
                          >
                            {c.status}
                          </span>
                        </td>
                        <td className="plural-table-cell-actions py-2 px-3" data-label="Ações">
                          <div className="plural-actions flex-wrap">
                            {c.status === 'ativo' && (
                              <>
                                <FinanceiroActionBtn
                                  icon={RefreshCw}
                                  label="Renovar"
                                  variant="green"
                                  disabled={busy}
                                  onClick={() => {
                                    setClientRenovar(c)
                                    setRenovarMeses('')
                                  }}
                                />
                                <FinanceiroActionBtn
                                  icon={CheckCircle}
                                  label="Pago"
                                  variant="emerald"
                                  disabled={busy}
                                  onClick={() => setClientMarcarPago(c)}
                                />
                              </>
                            )}
                            {c.status === 'vencido' && (
                              <>
                                <FinanceiroActionBtn
                                  icon={MessageCircle}
                                  label="Mensagem"
                                  variant="green"
                                  disabled={busy}
                                  onClick={() => setClientAvisar(c)}
                                />
                                <FinanceiroActionBtn
                                  icon={Power}
                                  label="Ativar"
                                  variant="green"
                                  disabled={busy}
                                  onClick={() => setClientAtivar(c)}
                                />
                                <FinanceiroActionBtn
                                  icon={RefreshCw}
                                  label="Renovar"
                                  variant="emerald"
                                  disabled={busy}
                                  onClick={() => {
                                    setClientRenovar(c)
                                    setRenovarMeses('')
                                  }}
                                />
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
            </table>
            <TablePagination totalItems={clients.length} currentPage={page} onPageChange={setTablePage} />
          </>
        )}
      </PluralTableShell>

      <FinanceiroConfirmModal
        open={!!clientMarcarPago}
        onClose={() => !submitting && setClientMarcarPago(null)}
        onConfirm={confirmarMarcarPago}
        icon={CheckCircle}
        variant="emerald"
        title="Registar pagamento"
        subtitle={
          clientMarcarPago ? (
            <>
              Cliente <span className="text-white font-medium">{clientMarcarPago.nome}</span>
            </>
          ) : undefined
        }
        description={
          clientMarcarPago
            ? `Registe o valor efectivamente recebido. Pode ser parcial. O cliente mantém-se ativo com a mesma data de vencimento.`
            : undefined
        }
        detail="O pagamento fica no histórico financeiro. A cobrança só fica paga quando o saldo chegar a zero."
        confirmLabel="Registar pagamento"
        loading={submitting}
      >
        <div className="space-y-3">
          <div>
            <RoveFormLabel>Valor recebido (kz)</RoveFormLabel>
            <input
              className="plural-input"
              type="number"
              min={0}
              step="0.01"
              value={pagoValor}
              placeholder={clientMarcarPago ? Number(clientMarcarPago.valor).toFixed(2) : ''}
              onChange={(e) => setPagoValor(e.target.value)}
            />
          </div>
          <div>
            <RoveFormLabel>Método</RoveFormLabel>
            <RoveSelect value={pagoMetodo} onChange={(e) => setPagoMetodo(e.target.value)}>
              <option value="multicaixa_express">Multicaixa Express</option>
              <option value="transferencia">Transferência bancária</option>
              <option value="dinheiro">Dinheiro</option>
              <option value="outro">Outro</option>
            </RoveSelect>
          </div>
          <div>
            <RoveFormLabel>Referência</RoveFormLabel>
            <input className="plural-input" value={pagoRef} onChange={(e) => setPagoRef(e.target.value)} />
          </div>
        </div>
      </FinanceiroConfirmModal>

      <FinanceiroConfirmModal
        open={!!clientAvisar}
        onClose={() => !submitting && setClientAvisar(null)}
        onConfirm={confirmarAvisar}
        icon={MessageCircle}
        variant="green"
        title="Enviar mensagem"
        subtitle={
          clientAvisar ? (
            <>
              Cliente <span className="text-white font-medium">{clientAvisar.nome}</span>
            </>
          ) : undefined
        }
        description="Será enviada uma mensagem WhatsApp a avisar que a subscrição está vencida."
        detail={
          clientAvisar
            ? mensagemClienteVencido(
                clientAvisar.nome,
                new Date(clientAvisar.dataFim).toLocaleDateString('pt-BR')
              )
            : undefined
        }
        confirmLabel="Enviar"
        loading={submitting}
      />

      <FinanceiroConfirmModal
        open={!!clientAtivar}
        onClose={() => !submitting && setClientAtivar(null)}
        onConfirm={confirmarAtivar}
        icon={Power}
        variant="green"
        title="Reativar cliente"
        subtitle={
          clientAtivar ? (
            <>
              Cliente <span className="text-white font-medium">{clientAtivar.nome}</span>
            </>
          ) : undefined
        }
        description="O cliente passará a estado ativo. O vencimento será definido para o próximo dia 11."
        detail="Será enviada uma mensagem WhatsApp de reativação."
        confirmLabel="Reativar"
        loading={submitting}
      />

      <FinanceiroConfirmModal
        open={!!clientRenovar}
        onClose={() => {
          if (!submitting) {
            setClientRenovar(null)
            setRenovarMeses('')
          }
        }}
        onConfirm={confirmarRenovar}
        icon={RefreshCw}
        variant="green"
        title="Renovar cliente"
        subtitle={
          clientRenovar ? (
            <>
              Cliente <span className="text-white font-medium">{clientRenovar.nome}</span>
              {clientRenovar.status === 'vencido' && (
                <span className="mt-1 block text-xs text-white/45">Será reativado antes da renovação.</span>
              )}
            </>
          ) : undefined
        }
        description="A cobrança fica em aberto. A validade só avança depois do pagamento confirmado."
        confirmLabel="Confirmar renovação"
        confirmDisabled={renovarMeses === ''}
        loading={submitting}
        maxWidth="max-w-sm"
      >
        <div>
          <RoveFormLabel required>Meses de pagamento</RoveFormLabel>
          <RoveSelect
            value={renovarMeses === '' ? '' : String(renovarMeses)}
            onChange={(e) => setRenovarMeses(e.target.value === '' ? '' : Number(e.target.value))}
            placeholder="Selecione os meses"
          >
            <option value="">Selecione os meses</option>
            {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {mesesPagamentoLabel(n)}
              </option>
            ))}
          </RoveSelect>
        </div>
      </FinanceiroConfirmModal>

      <FinanceiroConfirmModal
        open={!!tentativa}
        onClose={() => !submitting && setTentativa(null)}
        onConfirm={() => void registarTentativa()}
        icon={PhoneCall}
        variant="amber"
        title="Registar tentativa de cobrança"
        subtitle={tentativa ? tentativa.client.nome : undefined}
        confirmLabel="Registar"
        loading={submitting}
      >
        <div>
          <RoveFormLabel>Nota</RoveFormLabel>
          <input className="plural-input" value={tentativaNota} onChange={(e) => setTentativaNota(e.target.value)} placeholder="Contacto feito, acordo, etc." />
        </div>
        {tentativa?.attempts && tentativa.attempts.length > 0 && (
          <div className="mt-3 space-y-1 text-xs text-white/50">
            {tentativa.attempts.slice(0, 5).map((a) => (
              <p key={a.id}>{String(a.createdAt).slice(0, 16).replace('T', ' ')} · {a.canal}{a.nota ? ` · ${a.nota}` : ''}</p>
            ))}
          </div>
        )}
      </FinanceiroConfirmModal>

      <FinanceiroConfirmModal
        open={!!historico}
        onClose={() => setHistorico(null)}
        onConfirm={() => setHistorico(null)}
        icon={History}
        title="Histórico financeiro"
        subtitle={historico?.client.nome}
        confirmLabel="Fechar"
        maxWidth="max-w-lg"
      >
        {historico && (
          <div className="space-y-3 max-h-72 overflow-auto text-sm">
            <p className="text-white/45">Cobranças</p>
            {historico.charges.length === 0 ? <p className="text-white/40">Sem cobranças.</p> : historico.charges.map((c) => (
              <p key={`c-${c.id}`}>#{c.id} · {c.tipo} · {kz(c.valorPago)}/{kz(c.valorDevido)} · {c.estado}</p>
            ))}
            <p className="text-white/45">Pagamentos</p>
            {historico.payments.length === 0 ? <p className="text-white/40">Sem pagamentos.</p> : historico.payments.map((p) => (
              <p key={`p-${p.id}`}>{String(p.dataRecebimento).slice(0, 10)} · {kz(p.valor)} · {p.estado}</p>
            ))}
            <p className="text-white/45">Movimentos</p>
            {historico.movements.length === 0 ? <p className="text-white/40">Sem movimentos.</p> : historico.movements.slice(0, 12).map((m) => (
              <p key={`m-${m.id}`}>{String(m.dataMovimento).slice(0, 10)} · {m.descricao} · {kz(m.valor)}</p>
            ))}
          </div>
        )}
      </FinanceiroConfirmModal>
    </div>
  )
}
