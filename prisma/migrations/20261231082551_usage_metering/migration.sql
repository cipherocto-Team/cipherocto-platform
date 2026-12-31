-- CreateTable
CREATE TABLE "usage_records" (
    "id" UUID NOT NULL,
    "billingAccountId" UUID NOT NULL,
    "featureId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "periodStartsAt" TIMESTAMPTZ(3) NOT NULL,
    "periodEndsAt" TIMESTAMPTZ(3) NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "usage_records_billingAccountId_featureId_periodStartsAt_per_idx" ON "usage_records"("billingAccountId", "featureId", "periodStartsAt", "periodEndsAt");

-- CreateIndex
CREATE UNIQUE INDEX "usage_records_billingAccountId_idempotencyKey_key" ON "usage_records"("billingAccountId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_billingAccountId_fkey" FOREIGN KEY ("billingAccountId") REFERENCES "billing_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_featureId_fkey" FOREIGN KEY ("featureId") REFERENCES "features"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
