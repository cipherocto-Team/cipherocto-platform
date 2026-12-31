-- CreateEnum
CREATE TYPE "payment_provider" AS ENUM ('RAZORPAY');

-- CreateEnum
CREATE TYPE "payment_transaction_status" AS ENUM ('CREATED', 'CAPTURED');

-- CreateTable
CREATE TABLE "payment_transactions" (
    "id" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "provider" "payment_provider" NOT NULL,
    "receipt" VARCHAR(40) NOT NULL,
    "providerOrderId" VARCHAR(64) NOT NULL,
    "providerPaymentId" VARCHAR(64),
    "amountMinor" INTEGER NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "status" "payment_transaction_status" NOT NULL DEFAULT 'CREATED',
    "capturedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_transactions_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "payment_transactions"
    ADD CONSTRAINT "payment_transactions_amount_minor_positive_check"
    CHECK ("amountMinor" > 0);

ALTER TABLE "payment_transactions"
    ADD CONSTRAINT "payment_transactions_currency_code_check"
    CHECK ("currencyCode" ~ '^[A-Z]{3}$');

ALTER TABLE "payment_transactions"
    ADD CONSTRAINT "payment_transactions_capture_state_check"
    CHECK (
        ("status" = 'CREATED' AND "providerPaymentId" IS NULL AND "capturedAt" IS NULL)
        OR (
            "status" = 'CAPTURED'
            AND "providerPaymentId" IS NOT NULL
            AND "capturedAt" IS NOT NULL
        )
    );

-- CreateTable
CREATE TABLE "payment_webhook_events" (
    "id" UUID NOT NULL,
    "provider" "payment_provider" NOT NULL,
    "providerEventId" VARCHAR(128) NOT NULL,
    "eventType" VARCHAR(100) NOT NULL,
    "paymentTransactionId" UUID,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_transactions_subscriptionId_key" ON "payment_transactions"("subscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_transactions_receipt_key" ON "payment_transactions"("receipt");

-- CreateIndex
CREATE UNIQUE INDEX "payment_transactions_providerOrderId_key" ON "payment_transactions"("providerOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_transactions_providerPaymentId_key" ON "payment_transactions"("providerPaymentId");

-- CreateIndex
CREATE INDEX "payment_webhook_events_paymentTransactionId_idx" ON "payment_webhook_events"("paymentTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_webhook_events_provider_providerEventId_key" ON "payment_webhook_events"("provider", "providerEventId");

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_paymentTransactionId_fkey" FOREIGN KEY ("paymentTransactionId") REFERENCES "payment_transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
