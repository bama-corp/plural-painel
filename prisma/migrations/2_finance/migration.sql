-- Gestão financeira operacional. Preserva dados existentes.

ALTER TABLE "salas" ADD COLUMN IF NOT EXISTS "data_inicio" TIMESTAMP(3);
ALTER TABLE "salas" ADD COLUMN IF NOT EXISTS "custo_mensal" DECIMAL(12,2);

CREATE TABLE IF NOT EXISTS "finance_expense_categories" (
    "id" SERIAL NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "sistema" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "finance_expense_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "finance_expense_categories_slug_key" ON "finance_expense_categories"("slug");

CREATE TABLE IF NOT EXISTS "finance_charges" (
    "id" SERIAL NOT NULL,
    "client_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "servico" TEXT NOT NULL,
    "plano" TEXT NOT NULL,
    "meses" INTEGER NOT NULL DEFAULT 1,
    "valor_devido" DECIMAL(12,2) NOT NULL,
    "valor_pago" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "data_vencimento" TIMESTAMP(3) NOT NULL,
    "data_pagamento" TIMESTAMP(3),
    "estado" TEXT NOT NULL DEFAULT 'pendente',
    "periodo_inicio" TIMESTAMP(3),
    "periodo_fim" TIMESTAMP(3),
    "assinatura_aplicada" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "finance_charges_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "finance_charge_attempts" (
    "id" SERIAL NOT NULL,
    "charge_id" INTEGER NOT NULL,
    "canal" TEXT NOT NULL DEFAULT 'whatsapp',
    "nota" TEXT,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_charge_attempts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "finance_payments" (
    "id" SERIAL NOT NULL,
    "client_id" INTEGER NOT NULL,
    "charge_id" INTEGER,
    "valor" DECIMAL(12,2) NOT NULL,
    "data_recebimento" TIMESTAMP(3) NOT NULL,
    "metodo" TEXT NOT NULL,
    "referencia" TEXT,
    "comprovativo" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'pendente',
    "observacoes" TEXT,
    "created_by_id" INTEGER,
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "finance_payments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "finance_movements" (
    "id" SERIAL NOT NULL,
    "tipo" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "categoria_id" INTEGER,
    "categoria_slug" TEXT NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "data_movimento" TIMESTAMP(3) NOT NULL,
    "metodo" TEXT,
    "referencia" TEXT,
    "client_id" INTEGER,
    "charge_id" INTEGER,
    "payment_id" INTEGER,
    "servidor_id" INTEGER,
    "sala_id" INTEGER,
    "estado" TEXT NOT NULL DEFAULT 'pendente',
    "observacoes" TEXT,
    "origem" TEXT NOT NULL DEFAULT 'manual',
    "estorno_de_id" INTEGER,
    "afecta_caixa" BOOLEAN NOT NULL DEFAULT true,
    "afecta_lucro" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "finance_movements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "finance_credit_purchases" (
    "id" SERIAL NOT NULL,
    "servidor_id" INTEGER NOT NULL,
    "quantidade" INTEGER NOT NULL,
    "custo_unitario" DECIMAL(12,2) NOT NULL,
    "valor_total" DECIMAL(12,2) NOT NULL,
    "movement_id" INTEGER,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_credit_purchases_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "finance_credit_consumptions" (
    "id" SERIAL NOT NULL,
    "servidor_id" INTEGER NOT NULL,
    "client_id" INTEGER,
    "quantidade" INTEGER NOT NULL,
    "custo_unitario" DECIMAL(12,2) NOT NULL,
    "custo_total" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_credit_consumptions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "finance_plan_price_history" (
    "id" SERIAL NOT NULL,
    "servico" TEXT NOT NULL,
    "plano" TEXT NOT NULL,
    "campo" TEXT NOT NULL,
    "valor_antigo" DECIMAL(12,2) NOT NULL,
    "valor_novo" DECIMAL(12,2) NOT NULL,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_plan_price_history_pkey" PRIMARY KEY ("id")
);
