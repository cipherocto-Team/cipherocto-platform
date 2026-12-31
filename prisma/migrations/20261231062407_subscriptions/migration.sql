-- CreateEnum
CREATE TYPE "subscription_status" AS ENUM ('PENDING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED');

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "billingAccountId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "requestedByUserId" UUID NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "billingInterval" "billing_interval" NOT NULL,
    "status" "subscription_status" NOT NULL DEFAULT 'PENDING',
    "canceledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "subscriptions"
    ADD CONSTRAINT "subscriptions_amount_minor_nonnegative_check"
    CHECK ("amountMinor" >= 0);

ALTER TABLE "subscriptions"
    ADD CONSTRAINT "subscriptions_currency_code_check"
    CHECK ("currencyCode" ~ '^[A-Z]{3}$');

ALTER TABLE "subscriptions"
    ADD CONSTRAINT "subscriptions_canceled_at_check"
    CHECK (
        ("status" = 'CANCELED' AND "canceledAt" IS NOT NULL)
        OR ("status" <> 'CANCELED' AND "canceledAt" IS NULL)
    );

-- CreateIndex
CREATE INDEX "subscriptions_billingAccountId_id_idx" ON "subscriptions"("billingAccountId", "id");

-- CreateIndex
CREATE INDEX "subscriptions_planId_status_idx" ON "subscriptions"("planId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_billingAccountId_idempotencyKey_key" ON "subscriptions"("billingAccountId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_billingAccountId_fkey" FOREIGN KEY ("billingAccountId") REFERENCES "billing_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
