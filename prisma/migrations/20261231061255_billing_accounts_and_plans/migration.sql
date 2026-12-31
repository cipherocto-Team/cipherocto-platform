-- CreateEnum
CREATE TYPE "billing_account_type" AS ENUM ('PERSONAL', 'ORGANIZATION');

-- CreateEnum
CREATE TYPE "billing_interval" AS ENUM ('MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "plan_status" AS ENUM ('DRAFT', 'ACTIVE', 'RETIRED');

-- CreateTable
CREATE TABLE "billing_accounts" (
    "id" UUID NOT NULL,
    "type" "billing_account_type" NOT NULL,
    "userId" UUID,
    "organizationId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "billing_accounts_pkey" PRIMARY KEY ("id")
);

-- Each billing account has exactly one owner of the matching type.
ALTER TABLE "billing_accounts"
    ADD CONSTRAINT "billing_accounts_owner_check"
    CHECK (
        ("type" = 'PERSONAL' AND "userId" IS NOT NULL AND "organizationId" IS NULL)
        OR ("type" = 'ORGANIZATION' AND "userId" IS NULL AND "organizationId" IS NOT NULL)
    );

-- CreateTable
CREATE TABLE "plans" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "key" VARCHAR(80) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(2000),
    "amountMinor" INTEGER NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "billingInterval" "billing_interval" NOT NULL,
    "status" "plan_status" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "plans"
    ADD CONSTRAINT "plans_amount_minor_nonnegative_check"
    CHECK ("amountMinor" >= 0);

ALTER TABLE "plans"
    ADD CONSTRAINT "plans_currency_code_check"
    CHECK ("currencyCode" ~ '^[A-Z]{3}$');

-- CreateIndex
CREATE UNIQUE INDEX "billing_accounts_userId_key" ON "billing_accounts"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "billing_accounts_organizationId_key" ON "billing_accounts"("organizationId");

-- CreateIndex
CREATE INDEX "plans_productId_status_key_idx" ON "plans"("productId", "status", "key");

-- CreateIndex
CREATE UNIQUE INDEX "plans_productId_key_key" ON "plans"("productId", "key");

-- AddForeignKey
ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_accounts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plans" ADD CONSTRAINT "plans_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
