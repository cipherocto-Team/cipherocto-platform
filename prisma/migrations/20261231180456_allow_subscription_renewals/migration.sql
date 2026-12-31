-- DropIndex
DROP INDEX "entitlements_subscriptionId_featureId_key";

-- DropIndex
DROP INDEX "payment_transactions_subscriptionId_key";

-- CreateIndex
CREATE UNIQUE INDEX "entitlements_subscriptionId_featureId_startsAt_key" ON "entitlements"("subscriptionId", "featureId", "startsAt");

-- CreateIndex
CREATE INDEX "payment_transactions_subscriptionId_createdAt_idx" ON "payment_transactions"("subscriptionId", "createdAt");
