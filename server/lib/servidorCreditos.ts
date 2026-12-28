import { prisma } from './prisma.js'

export type CreditoGasto = {
  servidorId: number
  nome: string
  gastou: number
  saldoAntes: number
  saldoDepois: number
}

export type ServidorCreditosRow = {
  id: number
  creditos_infinitos: boolean
  creditos: number
  valor_credito: number | string | null
}

/** Garante colunas de créditos no painel (deploy sem migrate). */
export async function ensureServidorCreditosColumns(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    ALTER TABLE servidores
    ADD COLUMN IF NOT EXISTS creditos_infinitos BOOLEAN NOT NULL DEFAULT true
  `)
  await prisma.$executeRawUnsafe(`
    ALTER TABLE servidores
    ADD COLUMN IF NOT EXISTS creditos INTEGER NOT NULL DEFAULT 0
  `)
  await prisma.$executeRawUnsafe(`
    ALTER TABLE servidores
    ADD COLUMN IF NOT EXISTS valor_credito DECIMAL(10,2)
  `)
}

function parseValorCredito(raw: unknown): number | null {
  if (raw == null || raw === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

export async function loadServidorCreditosMap(): Promise<
  Map<number, { creditosInfinitos: boolean; creditos: number; valorCredito: number | null }>
> {
  await ensureServidorCreditosColumns().catch(() => {})
  const rows = await prisma.$queryRawUnsafe<ServidorCreditosRow[]>(
    'SELECT id, creditos_infinitos, creditos, valor_credito FROM servidores'
  ).catch(() => [] as ServidorCreditosRow[])
  return new Map(
    rows.map((r) => [
      r.id,
      {
        creditosInfinitos: r.creditos_infinitos !== false,
        creditos: Number(r.creditos ?? 0),
        valorCredito: parseValorCredito(r.valor_credito),
      },
    ])
  )
}

export async function loadServidorCreditos(
  id: number
): Promise<{ creditosInfinitos: boolean; creditos: number; valorCredito: number | null }> {
  await ensureServidorCreditosColumns().catch(() => {})
  const row = await prisma
    .$queryRawUnsafe<ServidorCreditosRow[]>(
      'SELECT id, creditos_infinitos, creditos, valor_credito FROM servidores WHERE id = $1',
      id
    )
    .then((r) => r[0])
    .catch(() => null)
  return {
    creditosInfinitos: row ? row.creditos_infinitos !== false : true,
    creditos: row ? Number(row.creditos ?? 0) : 0,
    valorCredito: row ? parseValorCredito(row.valor_credito) : null,
  }
}

export async function saveServidorCreditos(
  id: number,
  creditosInfinitos: boolean,
  creditos: number,
  valorCredito?: number | null
): Promise<void> {
  await ensureServidorCreditosColumns().catch(() => {})
  if (valorCredito !== undefined) {
    await prisma.$executeRawUnsafe(
      'UPDATE servidores SET creditos_infinitos = $1, creditos = $2, valor_credito = $3 WHERE id = $4',
      creditosInfinitos,
      Math.trunc(creditos),
      valorCredito,
      id
    )
    return
  }
  await prisma.$executeRawUnsafe(
    'UPDATE servidores SET creditos_infinitos = $1, creditos = $2 WHERE id = $3',
    creditosInfinitos,
    Math.trunc(creditos),
    id
  )
}

export async function adicionarCreditosServidor(
  id: number,
  quantidade: number
): Promise<{ creditosInfinitos: boolean; creditos: number; valorCredito: number | null }> {
  const cred = await loadServidorCreditos(id)
  if (cred.creditosInfinitos) {
    throw new Error('Só é possível adicionar créditos a painéis limitados.')
  }
  const add = Math.max(1, Math.trunc(quantidade))
  const saldo = cred.creditos + add
  await saveServidorCreditos(id, false, saldo)
  return { ...cred, creditos: saldo }
}

/**
 * Debita `meses` créditos em cada painel limitado ligado ao cliente IPTV.
 * Não bloqueia: saldo pode ficar negativo. Servidores infinitos são ignorados.
 */
export async function debitarCreditosRenovacaoCliente(
  clientId: number,
  meses: number
): Promise<{ gastos: CreditoGasto[]; warning: string | null }> {
  const gastou = Math.max(1, Math.round(meses))
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: {
      servico: true,
      servidorId: true,
      iptvAccounts: { select: { servidorId: true } },
    },
  })
  if (!client || client.servico !== 'iptv') {
    return { gastos: [], warning: null }
  }

  const ids = new Set<number>()
  if (client.servidorId != null) ids.add(client.servidorId)
  for (const a of client.iptvAccounts) {
    if (a.servidorId != null) ids.add(a.servidorId)
  }
  if (ids.size === 0) return { gastos: [], warning: null }

  await ensureServidorCreditosColumns().catch(() => {})

  const idList = [...ids]
  const placeholders = idList.map((_, i) => `$${i + 1}`).join(', ')
  const rows = await prisma.$queryRawUnsafe<
    Array<{ id: number; nome: string; creditos_infinitos: boolean; creditos: number }>
  >(
    `SELECT id, nome, creditos_infinitos, creditos FROM servidores WHERE id IN (${placeholders})`,
    ...idList
  ).catch(() => [])

  const gastos: CreditoGasto[] = []
  const avisos: string[] = []

  for (const s of rows) {
    if (s.creditos_infinitos !== false) continue
    const saldoAntes = Number(s.creditos ?? 0)
    const saldoDepois = saldoAntes - gastou
    await prisma.$executeRawUnsafe(
      'UPDATE servidores SET creditos = $1 WHERE id = $2',
      saldoDepois,
      s.id
    )
    gastos.push({
      servidorId: s.id,
      nome: s.nome,
      gastou,
      saldoAntes,
      saldoDepois,
    })
    if (saldoAntes < gastou) {
      avisos.push(
        `Painel «${s.nome}»: saldo ${saldoDepois} (gastou ${gastou}; tinha ${saldoAntes})`
      )
    } else if (saldoDepois <= 0) {
      avisos.push(`Painel «${s.nome}»: créditos esgotados (saldo ${saldoDepois})`)
    }
  }

  return {
    gastos,
    warning: avisos.length > 0 ? avisos.join('\n') : null,
  }
}
