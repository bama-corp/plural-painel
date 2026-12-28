import { useCallback, useEffect, useState } from 'react'
import { CheckCircle } from 'lucide-react'
import { FinanceiroActionBtn } from './FinanceiroActionBtn'
import { FinanceiroConfirmModal } from './FinanceiroConfirmModal'
import { api } from '../../../api/client'
import { useAlert } from '../../../contexts/AlertContext'
import { RoveWhatsappLink } from '../../../components/RoveWhatsappLink'
import { RoveSelect } from '../../../components/RoveSelect'
import { TablePagination, ROWS_PER_PAGE } from '../../../components/TablePagination'
import { PluralTableShell } from '../../../components/PluralTableShell'
import { inscricaoValorPlano } from '../../../lib/planos'
import { usePlanos } from '../../../contexts/PlanosContext'
import type { ClienteFinanceiro } from './types'

export function FinanceiroInscricoes({ onChanged }: { onChanged?: () => void }) {
  const { showError, showSuccess } = useAlert()
  usePlanos()
  const [clients, setClients] = useState<ClienteFinanceiro[]>([])
  const [loading, setLoading] = useState(true)
  const [tablePage, setTablePage] = useState(1)
  const [clientInscricao, setClientInscricao] = useState<ClienteFinanceiro | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [filtro, setFiltro] = useState<'pendente' | 'paga' | 'vencida'>('pendente')

  const load = useCallback(() => {
    setLoading(true)
    const query =
      filtro === 'paga'
        ? '/api/clients?servico=netflix&inscricaoPaga=true'
        : '/api/clients?servico=netflix&inscricaoPaga=pendente'
    return api
      .get<ClienteFinanceiro[]>(query)
      .then((rows) => {
        let list = (Array.isArray(rows) ? rows : []).filter((c) => inscricaoValorPlano(c.plano) != null)
        if (filtro === 'vencida') list = list.filter((c) => c.status === 'vencido')
        setClients(list)
      })
      .catch((e) => {
        showError(e instanceof Error ? e.message : 'Erro ao carregar inscrições')
        setClients([])
      })
      .finally(() => setLoading(false))
  }, [filtro, showError])

  useEffect(() => {
    load()
  }, [load])

  const totalPendente = clients.reduce((s, c) => s + (inscricaoValorPlano(c.plano) ?? 0), 0)
  const totalPages = Math.max(1, Math.ceil(clients.length / ROWS_PER_PAGE))
  const page = Math.min(tablePage, totalPages)
  const paged = clients.slice((page - 1) * ROWS_PER_PAGE, page * ROWS_PER_PAGE)

  const inscricaoValor = clientInscricao ? inscricaoValorPlano(clientInscricao.plano) : null

  async function confirmarInscricaoPaga() {
    if (!clientInscricao) return
    setSubmitting(true)
    try {
      await api.patch(`/api/clients/${clientInscricao.id}`, { inscricaoPaga: true })
      showSuccess(`Inscrição marcada como paga: «${clientInscricao.nome}».`)
      setClientInscricao(null)
      await load()
      onChanged?.()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao atualizar inscrição')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="plural-panel p-5">
        <p className="section-kicker mb-2">_ inscrições netflix</p>
        <p className="text-sm text-white/45 mt-1">
          Clientes Room/Solo com inscrição ainda não registada como paga.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <RoveSelect compact value={filtro} onChange={(e) => setFiltro(e.target.value as 'pendente' | 'paga' | 'vencida')}>
            <option value="pendente">Pendentes</option>
            <option value="paga">Pagas</option>
            <option value="vencida">Vencidas</option>
          </RoveSelect>
          <p className="text-sm text-gray-300">
            {clients.length} inscrição(ões)
            {filtro !== 'paga' && (
              <>
                {' '}
                · <strong className="text-white">{totalPendente.toLocaleString('pt-PT')} kz</strong>
              </>
            )}
          </p>
        </div>
      </div>

      <PluralTableShell>
        {loading ? (
          <div className="p-12 text-center text-gray-400 text-sm">A carregar...</div>
        ) : clients.length === 0 ? (
          <div className="p-12 text-center text-gray-400 text-sm">Nenhuma inscrição pendente.</div>
        ) : (
          <>
            <table className="plural-table plural-table--cards-md plural-table--dense">
                <thead>
                  <tr className="text-gray-400 border-b border-netflix-border">
                    <th className="text-left py-2 px-3">Cliente</th>
                    <th className="text-left py-2 px-3">Contacto</th>
                    <th className="text-left py-2 px-3">Plano</th>
                    <th className="text-right py-2 px-3">Inscrição</th>
                    <th className="text-right py-2 px-3">Mensal</th>
                    <th className="text-right py-2 px-3">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((c) => {
                    const insc = inscricaoValorPlano(c.plano)
                    return (
                      <tr key={c.id} className="border-b border-netflix-border/60">
                        <td className="py-2 px-3 text-white" data-label="Cliente">{c.nome}</td>
                        <td className="py-2 px-3" data-label="Contacto">
                          <RoveWhatsappLink value={c.whatsapp} compact />
                        </td>
                        <td className="py-2 px-3 text-gray-300" data-label="Plano">{c.plano}</td>
                        <td className="py-2 px-3 text-right font-medium text-amber-300" data-label="Inscrição">
                          {insc != null ? `${insc.toLocaleString('pt-PT')} kz` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-gray-300" data-label="Mensal">{Number(c.valor).toFixed(2)} kz</td>
                        <td className="plural-table-cell-actions py-2 px-3 text-right" data-label="Ação">
                          {c.inscricaoPaga !== true && (
                            <FinanceiroActionBtn
                              icon={CheckCircle}
                              label="Marcar paga"
                              variant="green"
                              disabled={submitting && clientInscricao?.id === c.id}
                              onClick={() => setClientInscricao(c)}
                            />
                          )}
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
        open={!!clientInscricao}
        onClose={() => !submitting && setClientInscricao(null)}
        onConfirm={confirmarInscricaoPaga}
        icon={CheckCircle}
        variant="primary"
        title="Marcar inscrição paga"
        subtitle={
          clientInscricao ? (
            <>
              Cliente <span className="text-white font-medium">{clientInscricao.nome}</span>
              <span className="block text-xs text-gray-500 mt-0.5">{clientInscricao.plano}</span>
            </>
          ) : undefined
        }
        description={
          inscricaoValor != null
            ? `Confirma que recebeu a taxa de inscrição de ${inscricaoValor.toLocaleString('pt-PT')} kz?`
            : 'Confirma que a inscrição foi paga?'
        }
        detail="O estado da inscrição ficará registado no perfil do cliente Netflix."
        confirmLabel="Marcar como paga"
        loading={submitting}
      />
    </div>
  )
}
