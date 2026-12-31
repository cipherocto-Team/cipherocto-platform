-- CreateEnum
CREATE TYPE "autopay_status" AS ENUM ('CREATED', 'ACTIVE', 'STOPPED');

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "graceEndsAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "autopay_mandates" (
    "id" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "providerSubscriptionId" VARCHAR(64) NOT NULL,
    "providerPlanId" VARCHAR(64) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "billingInterval" "billing_interval" NOT NULL,
    "status" "autopay_status" NOT NULL DEFAULT 'CREATED',
    "startsAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "autopay_mandates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "autopay_mandates_providerSubscriptionId_key" ON "autopay_mandates"("providerSubscriptionId");

-- CreateIndex
CREATE INDEX "autopay_mandates_subscriptionId_status_idx" ON "autopay_mandates"("subscriptionId", "status");

-- CreateIndex
CREATE INDEX "autopay_mandates_amountMinor_currencyCode_billingInterval_idx" ON "autopay_mandates"("amountMinor", "currencyCode", "billingInterval");

-- AddForeignKey
ALTER TABLE "autopay_mandates" ADD CONSTRAINT "autopay_mandates_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
