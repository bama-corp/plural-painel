-- CreateTable
CREATE TABLE "panel_settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "panel_settings_pkey" PRIMARY KEY ("key")
);
