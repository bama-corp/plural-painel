import { useEffect, useState } from 'react'
import { Plus, Save, Users } from 'lucide-react'
import { api } from '../../../api/client'
import { useAlert } from '../../../contexts/AlertContext'
import { usePlanos } from '../../../contexts/PlanosContext'
import { PluralTableShell } from '../../../components/PluralTableShell'
import { RoveFormLabel } from '../../../components/roveFormUi'
import { RoveSelect } from '../../../components/RoveSelect'
import { FinanceiroConfirmModal } from './FinanceiroConfirmModal'
import type { PlanoIptv, PlanoNetflix, PlanosCatalogo } from '../../../lib/planos'
import { kz } from './types'

function parseValor(raw: string): number {
  const n = Number(String(raw).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

type ClientePlano = { id: number; nome: string; status: string; valor: number; dataFim: string }

export function FinanceiroPlanos() {
  const { showError, showSuccess } = useAlert()
  const { iptv, netflix, reload } = usePlanos()
  const [iptvDraft, setIptvDraft] = useState<PlanoIptv[]>(iptv)
  const [netflixDraft, setNetflixDraft] = useState<PlanoNetflix[]>(netflix)
  const [saving, setSaving] = useState(false)
  const [historico, setHistorico] = useState<Array<{ id: number; servico: string; plano: string; campo: string; valorAntigo: number; valorNovo: number; createdAt: string }>>([])
  const [receita, setReceita] = useState<Array<{ servico: string; plano: string; receita: number; pagamentos: number }>>([])
  const [novoOpen, setNovoOpen] = useState(false)
  const [novo, setNovo] = useState({ servico: 'iptv', label: '', valor: '', inscricao: '' })
  const [associados, setAssociados] = useState<{ servico: string; plano: string; rows: ClientePlano[] } | null>(null)

  useEffect(() => {
    api.get<typeof historico>('/api/financeiro/planos/historico').then(setHistorico).catch(() => setHistorico([]))
    api
      .get<{ receita: typeof receita }>('/api/financeiro/planos/receita?periodo=ano')
      .then((r) => setReceita(Array.isArray(r.receita) ? r.receita : []))
      .catch(() => setReceita([]))
  }, [iptv, netflix])

  useEffect(() => {
    setIptvDraft(iptv.map((p) => ({ ...p, ativo: p.ativo !== false })))
    setNetflixDraft(netflix.map((p) => ({ ...p, ativo: p.ativo !== false })))
  }, [iptv, netflix])

  async function guardar(nextIptv = iptvDraft, nextNetflix = netflixDraft) {
    if (nextIptv.some((p) => p.valor <= 0) || nextNetflix.some((p) => p.valor <= 0 || p.inscricao <= 0)) {
      showError('Todos os valores têm de ser maiores do que zero.')
      return
    }
    setSaving(true)
    try {
      await api.patch<PlanosCatalogo>('/api/planos', {
        iptv: nextIptv,
        netflix: nextNetflix,
      })
      await reload()
      showSuccess('Planos actualizados. As assinaturas existentes mantêm o preço actual.')
      api.get<typeof historico>('/api/financeiro/planos/historico').then(setHistorico).catch(() => {})
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao guardar os planos')
    } finally {
      setSaving(false)
    }
  }

  async function criarPlano() {
    const label = novo.label.trim()
    const valor = parseValor(novo.valor)
    if (!label || valor <= 0) {
      showError('Indique o nome e um valor válido.')
      return
    }
    if (novo.servico === 'iptv') {
      if (iptvDraft.some((p) => p.id.toLowerCase() === label.toLowerCase())) {
        showError('Já existe um plano IPTV com este nome.')
        return
      }
      const next = [...iptvDraft, { id: label, label, valor, ativo: true }]
      setIptvDraft(next)
      setNovoOpen(false)
      await guardar(next, netflixDraft)
    } else {
      const inscricao = parseValor(novo.inscricao)
      if (inscricao <= 0) {
        showError('Indique o valor da inscrição.')
        return
      }
      if (netflixDraft.some((p) => p.id.toLowerCase() === label.toLowerCase())) {
        showError('Já existe um plano Netflix com este nome.')
        return
      }
      const next = [...netflixDraft, { id: label, label, valor, inscricao, ativo: true }]
      setNetflixDraft(next)
      setNovoOpen(false)
      await guardar(iptvDraft, next)
    }
  }

  async function verClientes(servico: string, plano: string) {
    try {
      const rows = await api.get<ClientePlano[]>(`/api/financeiro/planos/associados?servico=${encodeURIComponent(servico)}&plano=${encodeURIComponent(plano)}`)
      setAssociados({ servico, plano, rows: Array.isArray(rows) ? rows : [] })
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao carregar clientes do plano')
    }
  }

  return (
    <div className="space-y-6">
      <div className="plural-panel p-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="section-kicker mb-2">_ tabela de preços</p>
          <p className="text-sm text-white/45">
            Crie planos, active ou desactive, e altere mensalidade e inscrição. O novo preço aplica-se às novas assinaturas e às próximas renovações. As assinaturas actuais mantêm o valor já contratado.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setNovoOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-md border border-white/15 text-sm text-white hover:bg-white/5"
          >
            <Plus className="w-4 h-4" />
            Novo plano
          </button>
          <button
            type="button"
            onClick={() => void guardar()}
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-md bg-white text-black text-sm font-medium hover:bg-gray-200 disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'A guardar…' : 'Guardar'}
          </button>
        </div>
      </div>

      <div className="plural-panel overflow-hidden">
        <div className="border-b border-white/10 p-5">
          <p className="section-kicker">_ iptv</p>
        </div>
        <PluralTableShell className="rounded-none border-0 shadow-none">
          <table className="plural-table plural-table--cards-md plural-table--dense">
            <thead>
              <tr>
                <th className="text-left py-2 px-4">Plano</th>
                <th className="text-left py-2 px-4">Estado</th>
                <th className="text-right py-2 px-4">Mensalidade</th>
                <th className="text-right py-2 px-4">Clientes</th>
              </tr>
            </thead>
            <tbody>
              {iptvDraft.map((p, idx) => (
                <tr key={p.id}>
                  <td className="py-3 px-4 text-white" data-label="Plano">{p.label}</td>
                  <td className="py-3 px-4" data-label="Estado">
                    <button
                      type="button"
                      className={`text-xs ${p.ativo === false ? 'text-red-300' : 'text-emerald-300'}`}
                      onClick={() => setIptvDraft((prev) => prev.map((row, i) => (i === idx ? { ...row, ativo: row.ativo === false } : row)))}
                    >
                      {p.ativo === false ? 'Inactivo' : 'Activo'}
                    </button>
                  </td>
                  <td className="py-3 px-4 text-right" data-label="Mensalidade">
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={p.valor}
                      onChange={(e) => {
                        const valor = parseValor(e.target.value)
                        setIptvDraft((prev) => prev.map((row, i) => (i === idx ? { ...row, valor } : row)))
                      }}
                      className="plural-input ml-auto w-36 text-right"
                    />
                  </td>
                  <td className="py-3 px-4 text-right" data-label="Clientes">
                    <button type="button" className="inline-flex items-center gap-1 text-xs text-white/70 hover:text-white" onClick={() => void verClientes('iptv', p.id)}>
                      <Users className="w-3.5 h-3.5" />
                      Ver
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </PluralTableShell>
      </div>

      <div className="plural-panel overflow-hidden">
        <div className="border-b border-white/10 p-5">
          <p className="section-kicker">_ netflix</p>
        </div>
        <PluralTableShell className="rounded-none border-0 shadow-none">
          <table className="plural-table plural-table--cards-md plural-table--dense">
            <thead>
              <tr>
                <th className="text-left py-2 px-4">Plano</th>
                <th className="text-left py-2 px-4">Estado</th>
                <th className="text-right py-2 px-4">Inscrição</th>
                <th className="text-right py-2 px-4">Mensalidade</th>
                <th className="text-right py-2 px-4">Clientes</th>
              </tr>
            </thead>
            <tbody>
              {netflixDraft.map((p, idx) => (
                <tr key={p.id}>
                  <td className="py-3 px-4 text-white" data-label="Plano">{p.label}</td>
                  <td className="py-3 px-4" data-label="Estado">
                    <button
                      type="button"
                      className={`text-xs ${p.ativo === false ? 'text-red-300' : 'text-emerald-300'}`}
                      onClick={() => setNetflixDraft((prev) => prev.map((row, i) => (i === idx ? { ...row, ativo: row.ativo === false } : row)))}
                    >
                      {p.ativo === false ? 'Inactivo' : 'Activo'}
                    </button>
                  </td>
                  <td className="py-3 px-4 text-right" data-label="Inscrição">
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={p.inscricao}
                      onChange={(e) => {
                        const inscricao = parseValor(e.target.value)
                        setNetflixDraft((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, inscricao } : row))
                        )
                      }}
                      className="plural-input ml-auto w-36 text-right"
                    />
                  </td>
                  <td className="py-3 px-4 text-right" data-label="Mensalidade">
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={p.valor}
                      onChange={(e) => {
                        const valor = parseValor(e.target.value)
                        setNetflixDraft((prev) => prev.map((row, i) => (i === idx ? { ...row, valor } : row)))
                      }}
                      className="plural-input ml-auto w-36 text-right"
                    />
                  </td>
                  <td className="py-3 px-4 text-right" data-label="Clientes">
                    <button type="button" className="inline-flex items-center gap-1 text-xs text-white/70 hover:text-white" onClick={() => void verClientes('netflix', p.id)}>
                      <Users className="w-3.5 h-3.5" />
                      Ver
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </PluralTableShell>
      </div>

      {receita.length > 0 && (
        <div className="plural-panel overflow-hidden">
          <div className="border-b border-white/10 p-5">
            <p className="section-kicker">_ receita por plano (ano)</p>
          </div>
          <PluralTableShell className="rounded-none border-0 shadow-none">
            <table className="plural-table plural-table--dense">
              <thead>
                <tr>
                  <th className="text-left py-2 px-4">Plano</th>
                  <th className="text-right py-2 px-4">Pagamentos</th>
                  <th className="text-right py-2 px-4">Receita</th>
                </tr>
              </thead>
              <tbody>
                {receita.map((r) => (
                  <tr key={`${r.servico}-${r.plano}`}>
                    <td className="py-2 px-4 text-white">{r.servico.toUpperCase()} · {r.plano}</td>
                    <td className="py-2 px-4 text-right">{r.pagamentos}</td>
                    <td className="py-2 px-4 text-right">{r.receita.toFixed(2)} kz</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </PluralTableShell>
        </div>
      )}

      {historico.length > 0 && (
        <div className="plural-panel overflow-hidden">
          <div className="border-b border-white/10 p-5">
            <p className="section-kicker">_ histórico de preços</p>
          </div>
          <PluralTableShell className="rounded-none border-0 shadow-none">
            <table className="plural-table plural-table--dense">
              <thead>
                <tr>
                  <th className="text-left py-2 px-4">Data</th>
                  <th className="text-left py-2 px-4">Plano</th>
                  <th className="text-left py-2 px-4">Campo</th>
                  <th className="text-right py-2 px-4">Anterior</th>
                  <th className="text-right py-2 px-4">Novo</th>
                </tr>
              </thead>
              <tbody>
                {historico.slice(0, 20).map((h) => (
                  <tr key={h.id}>
                    <td className="py-2 px-4">{String(h.createdAt).slice(0, 10)}</td>
                    <td className="py-2 px-4 text-white">{h.servico} · {h.plano}</td>
                    <td className="py-2 px-4">{h.campo}</td>
                    <td className="py-2 px-4 text-right">{h.valorAntigo.toFixed(2)}</td>
                    <td className="py-2 px-4 text-right">{h.valorNovo.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </PluralTableShell>
        </div>
      )}

      <FinanceiroConfirmModal
        open={novoOpen}
        onClose={() => setNovoOpen(false)}
        onConfirm={() => void criarPlano()}
        icon={Plus}
        title="Novo plano"
        confirmLabel="Criar plano"
        confirmDisabled={!novo.label.trim() || parseValor(novo.valor) <= 0}
      >
        <div className="space-y-3">
          <div>
            <RoveFormLabel>Serviço</RoveFormLabel>
            <RoveSelect value={novo.servico} onChange={(e) => setNovo((f) => ({ ...f, servico: e.target.value }))}>
              <option value="iptv">IPTV</option>
              <option value="netflix">Netflix</option>
            </RoveSelect>
          </div>
          <div>
            <RoveFormLabel required>Nome</RoveFormLabel>
            <input className="plural-input" value={novo.label} onChange={(e) => setNovo((f) => ({ ...f, label: e.target.value }))} />
          </div>
          <div>
            <RoveFormLabel required>Mensalidade (kz)</RoveFormLabel>
            <input className="plural-input" type="number" min={1} value={novo.valor} onChange={(e) => setNovo((f) => ({ ...f, valor: e.target.value }))} />
          </div>
          {novo.servico === 'netflix' && (
            <div>
              <RoveFormLabel required>Inscrição (kz)</RoveFormLabel>
              <input className="plural-input" type="number" min={1} value={novo.inscricao} onChange={(e) => setNovo((f) => ({ ...f, inscricao: e.target.value }))} />
            </div>
          )}
        </div>
      </FinanceiroConfirmModal>

      <FinanceiroConfirmModal
        open={!!associados}
        onClose={() => setAssociados(null)}
        onConfirm={() => setAssociados(null)}
        icon={Users}
        title="Clientes do plano"
        subtitle={associados ? `${associados.servico.toUpperCase()} · ${associados.plano}` : undefined}
        confirmLabel="Fechar"
      >
        {!associados || associados.rows.length === 0 ? (
          <p className="text-sm text-white/50">Nenhum cliente activo ou vencido neste plano.</p>
        ) : (
          <div className="max-h-64 overflow-auto space-y-2">
            {associados.rows.map((c) => (
              <div key={c.id} className="flex items-center justify-between text-sm">
                <span className="text-white">{c.nome}</span>
                <span className="text-white/50">{c.status} · {kz(c.valor)}</span>
              </div>
            ))}
          </div>
        )}
      </FinanceiroConfirmModal>
    </div>
  )
}
