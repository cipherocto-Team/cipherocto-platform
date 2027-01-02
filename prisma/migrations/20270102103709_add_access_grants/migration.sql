-- CreateEnum
CREATE TYPE "access_grant_type" AS ENUM ('TRIAL', 'ADMIN');

-- AlterTable
ALTER TABLE "entitlements" ADD COLUMN     "grantId" UUID,
ALTER COLUMN "subscriptionId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "access_grants" (
    "id" UUID NOT NULL,
    "billingAccountId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "type" "access_grant_type" NOT NULL,
    "trialProductId" UUID,
    "reason" VARCHAR(500),
    "createdByUserId" UUID NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "access_grants_billingAccountId_id_idx" ON "access_grants"("billingAccountId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "access_grants_billingAccountId_trialProductId_key" ON "access_grants"("billingAccountId", "trialProductId");

-- CreateIndex
CREATE UNIQUE INDEX "entitlements_grantId_featureId_key" ON "entitlements"("grantId", "featureId");

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "access_grants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_billingAccountId_fkey" FOREIGN KEY ("billingAccountId") REFERENCES "billing_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- An entitlement comes from a subscription or a grant, never both or neither.
ALTER TABLE "entitlements"
    ADD CONSTRAINT "entitlements_source_check"
    CHECK (num_nonnulls("subscriptionId", "grantId") = 1);
