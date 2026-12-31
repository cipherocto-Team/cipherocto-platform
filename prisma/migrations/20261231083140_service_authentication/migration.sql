-- CreateTable
CREATE TABLE "service_clients" (
    "id" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "clientId" VARCHAR(80) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "secretHash" CHAR(64) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "service_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_scopes" (
    "serviceClientId" UUID NOT NULL,
    "scope" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_scopes_pkey" PRIMARY KEY ("serviceClientId","scope")
);

-- CreateTable
CREATE TABLE "service_access_tokens" (
    "id" UUID NOT NULL,
    "serviceClientId" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_access_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "service_clients_clientId_key" ON "service_clients"("clientId");

-- CreateIndex
CREATE INDEX "service_clients_applicationId_revokedAt_idx" ON "service_clients"("applicationId", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "service_access_tokens_tokenHash_key" ON "service_access_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "service_access_tokens_serviceClientId_expiresAt_idx" ON "service_access_tokens"("serviceClientId", "expiresAt");

-- AddForeignKey
ALTER TABLE "service_clients" ADD CONSTRAINT "service_clients_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_scopes" ADD CONSTRAINT "service_scopes_serviceClientId_fkey" FOREIGN KEY ("serviceClientId") REFERENCES "service_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_access_tokens" ADD CONSTRAINT "service_access_tokens_serviceClientId_fkey" FOREIGN KEY ("serviceClientId") REFERENCES "service_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
