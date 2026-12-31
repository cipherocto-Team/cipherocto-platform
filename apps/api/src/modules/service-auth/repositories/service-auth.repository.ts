import { prisma } from "../../../infrastructure/database/prisma.js";
import type {
  CreateServiceClientInput,
  ServiceScope,
} from "../schemas/service-auth.schema.js";
import type { Prisma } from "../../../generated/prisma/client.js";

export const findApplication = (productId: string, applicationId: string) =>
  prisma.application.findFirst({
    where: { id: applicationId, productId },
    select: {
      id: true,
      status: true,
      product: { select: { status: true } },
    },
  });

export const createServiceClient = (
  applicationId: string,
  clientId: string,
  clientSecretHash: string,
  input: CreateServiceClientInput,
  db: Prisma.TransactionClient = prisma,
) =>
  db.serviceClient.create({
    data: {
      applicationId,
      clientId,
      name: input.name,
      secretHash: clientSecretHash,
      scopes: {
        create: input.scopes.map((scope) => ({ scope })),
      },
    },
    select: {
      id: true,
      clientId: true,
      name: true,
      createdAt: true,
      scopes: { select: { scope: true }, orderBy: { scope: "asc" } },
    },
  });

export const findServiceClients = (
  applicationId: string,
  cursor: string | undefined,
  take: number,
) =>
  prisma.serviceClient.findMany({
    where: {
      applicationId,
      ...(cursor ? { id: { gt: cursor } } : {}),
    },
    select: {
      id: true,
      clientId: true,
      name: true,
      revokedAt: true,
      createdAt: true,
      scopes: { select: { scope: true }, orderBy: { scope: "asc" } },
    },
    orderBy: { id: "asc" },
    take,
  });

export const findServiceClientForRevocation = (
  productId: string,
  applicationId: string,
  serviceClientId: string,
) =>
  prisma.serviceClient.findFirst({
    where: {
      id: serviceClientId,
      applicationId,
      application: { productId },
    },
    select: { id: true, revokedAt: true },
  });

export const revokeServiceClient = (
  serviceClientId: string, revokedAt: Date,
  db: Prisma.TransactionClient = prisma,
) =>
  db.serviceClient.update({
    where: { id: serviceClientId },
    data: { revokedAt },
    select: { revokedAt: true },
  });

export const findServiceClientByClientId = (clientId: string) =>
  prisma.serviceClient.findUnique({
    where: { clientId },
    select: {
      id: true,
      secretHash: true,
      revokedAt: true,
      scopes: { select: { scope: true } },
      application: {
        select: {
          status: true,
          product: { select: { status: true } },
        },
      },
    },
  });

export const createServiceAccessToken = (
  serviceClientId: string,
  tokenHash: string,
  scopes: ServiceScope[],
  expiresAt: Date,
) =>
  prisma.serviceAccessToken.create({
    data: { serviceClientId, tokenHash, scopes, expiresAt },
  });

export const findServiceAccessToken = (tokenHash: string) =>
  prisma.serviceAccessToken.findUnique({
    where: { tokenHash },
    select: {
      expiresAt: true,
      revokedAt: true,
      scopes: true,
      serviceClient: {
        select: {
          id: true,
          revokedAt: true,
          scopes: { select: { scope: true } },
          application: {
            select: {
              status: true,
              product: { select: { key: true, status: true } },
            },
          },
        },
      },
    },
  });

export const revokeServiceAccessTokens = (tokenHash: string, revokedAt: Date) =>
  prisma.serviceAccessToken.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt },
  });
