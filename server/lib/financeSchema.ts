import { prisma } from './prisma.js'

const DEFAULT_CATEGORIES: Array<{ nome: string; tipo: string; slug: string }> = [
  { nome: 'Pagamento assinatura IPTV', tipo: 'entrada', slug: 'assinatura_iptv' },
  { nome: 'Pagamento assinatura Netflix', tipo: 'entrada', slug: 'assinatura_netflix' },
  { nome: 'Inscrição Netflix Room', tipo: 'entrada', slug: 'inscricao_room' },
  { nome: 'Inscrição Netflix Solo', tipo: 'entrada', slug: 'inscricao_solo' },
  { nome: 'Outros recebimentos', tipo: 'entrada', slug: 'outros_recebimentos' },
  { nome: 'Pagamento de servidores', tipo: 'saida', slug: 'pagamento_servidor' },
  { nome: 'Compra de créditos', tipo: 'saida', slug: 'compra_creditos' },
  { nome: 'Consumo de créditos', tipo: 'saida', slug: 'consumo_creditos' },
  { nome: 'Renovação de salas Netflix', tipo: 'saida', slug: 'renovacao_sala' },
  { nome: 'Outras despesas operacionais', tipo: 'saida', slug: 'outras_despesas' },
  { nome: 'Despesas extraordinárias', tipo: 'saida', slug: 'despesas_extraordinarias' },
  { nome: 'Estorno', tipo: 'saida', slug: 'estorno' },
]

export async function ensureFinanceSchema(): Promise<void> {
  await prisma.$executeRawUnsafe(`ALTER TABLE salas ADD COLUMN IF NOT EXISTS data_inicio TIMESTAMP`)
  await prisma.$executeRawUnsafe(`ALTER TABLE salas ADD COLUMN IF NOT EXISTS custo_mensal DECIMAL(12,2)`)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS finance_expense_categories (
      id SERIAL PRIMARY KEY,
      nome TEXT NOT NULL,
      tipo TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      sistema BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS finance_charges (
      id SERIAL PRIMARY KEY,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      tipo TEXT NOT NULL,
      servico TEXT NOT NULL,
      plano TEXT NOT NULL,
      meses INTEGER NOT NULL DEFAULT 1,
      valor_devido DECIMAL(12,2) NOT NULL,
      valor_pago DECIMAL(12,2) NOT NULL DEFAULT 0,
      data_vencimento TIMESTAMP NOT NULL,
      data_pagamento TIMESTAMP,
      estado TEXT NOT NULL DEFAULT 'pendente',
      periodo_inicio TIMESTAMP,
      periodo_fim TIMESTAMP,
      assinatura_aplicada BOOLEAN NOT NULL DEFAULT false,
      created_by_id INTEGER REFERENCES "User"(id),
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS finance_charge_attempts (
      id SERIAL PRIMARY KEY,
      charge_id INTEGER NOT NULL REFERENCES finance_charges(id) ON DELETE CASCADE,
      canal TEXT NOT NULL DEFAULT 'whatsapp',
      nota TEXT,
      created_by_id INTEGER,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS finance_payments (
      id SERIAL PRIMARY KEY,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      charge_id INTEGER REFERENCES finance_charges(id),
      valor DECIMAL(12,2) NOT NULL,
      data_recebimento TIMESTAMP NOT NULL,
      metodo TEXT NOT NULL,
      referencia TEXT,
      comprovativo TEXT,
      estado TEXT NOT NULL DEFAULT 'pendente',
      observacoes TEXT,
      created_by_id INTEGER REFERENCES "User"(id),
      confirmed_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS finance_movements (
      id SERIAL PRIMARY KEY,
      tipo TEXT NOT NULL,
      descricao TEXT NOT NULL,
      categoria_id INTEGER REFERENCES finance_expense_categories(id),
      categoria_slug TEXT NOT NULL,
      valor DECIMAL(12,2) NOT NULL,
      data_movimento TIMESTAMP NOT NULL,
      metodo TEXT,
      referencia TEXT,
      client_id INTEGER REFERENCES clients(id),
      charge_id INTEGER REFERENCES finance_charges(id),
      payment_id INTEGER REFERENCES finance_payments(id),
      servidor_id INTEGER REFERENCES servidores(id),
      sala_id INTEGER REFERENCES salas(id),
      estado TEXT NOT NULL DEFAULT 'pendente',
      observacoes TEXT,
      origem TEXT NOT NULL DEFAULT 'manual',
      estorno_de_id INTEGER REFERENCES finance_movements(id),
      afecta_caixa BOOLEAN NOT NULL DEFAULT true,
      afecta_lucro BOOLEAN NOT NULL DEFAULT true,
      created_by_id INTEGER REFERENCES "User"(id),
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS finance_credit_purchases (
      id SERIAL PRIMARY KEY,
      servidor_id INTEGER NOT NULL REFERENCES servidores(id) ON DELETE CASCADE,
      quantidade INTEGER NOT NULL,
      custo_unitario DECIMAL(12,2) NOT NULL,
      valor_total DECIMAL(12,2) NOT NULL,
      movement_id INTEGER,
      created_by_id INTEGER,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS finance_credit_consumptions (
      id SERIAL PRIMARY KEY,
      servidor_id INTEGER NOT NULL REFERENCES servidores(id) ON DELETE CASCADE,
      client_id INTEGER,
      quantidade INTEGER NOT NULL,
      custo_unitario DECIMAL(12,2) NOT NULL,
      custo_total DECIMAL(12,2) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS finance_plan_price_history (
      id SERIAL PRIMARY KEY,
      servico TEXT NOT NULL,
      plano TEXT NOT NULL,
      campo TEXT NOT NULL,
      valor_antigo DECIMAL(12,2) NOT NULL,
      valor_novo DECIMAL(12,2) NOT NULL,
      created_by_id INTEGER,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `)

  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS finance_charges_client_estado_idx ON finance_charges (client_id, estado)`)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS finance_charges_venc_estado_idx ON finance_charges (data_vencimento, estado)`)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS finance_payments_client_estado_idx ON finance_payments (client_id, estado)`)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS finance_payments_data_idx ON finance_payments (data_recebimento)`)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS finance_movements_tipo_estado_data_idx ON finance_movements (tipo, estado, data_movimento)`)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS finance_movements_ref_idx ON finance_movements (referencia)`)

  for (const c of DEFAULT_CATEGORIES) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO finance_expense_categories (nome, tipo, slug, sistema, created_at, updated_at)
       VALUES ($1, $2, $3, true, NOW(), NOW())
       ON CONFLICT (slug) DO NOTHING`,
      c.nome,
      c.tipo,
      c.slug
    )
  }
}
