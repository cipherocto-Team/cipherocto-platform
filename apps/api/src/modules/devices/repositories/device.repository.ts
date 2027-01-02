import type { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import type {
  DeviceListQuery,
  RegisterDeviceInput,
} from "../schemas/device.schema.js";

// The push token is write-only: it is never returned.
const deviceSelect = {
  id: true,
  installationId: true,
  platform: true,
  name: true,
  appVersion: true,
  lastSeenAt: true,
  revokedAt: true,
  createdAt: true,
  application: {
    select: { key: true, product: { select: { key: true } } },
  },
} as const;

export const findInstallation = (
  userId: string,
  applicationId: string,
  installationId: string,
) =>
  prisma.device.findUnique({
    where: {
      userId_applicationId_installationId: {
        userId,
        applicationId,
        installationId,
      },
    },
    select: { id: true, revokedAt: true },
  });

export const upsertDevice = (
  userId: string,
  applicationId: string,
  input: RegisterDeviceInput,
) => {
  const details = {
    platform: input.platform,
    name: input.name ?? null,
    appVersion: input.appVersion ?? null,
  };
  return prisma.device.upsert({
    where: {
      userId_applicationId_installationId: {
        userId,
        applicationId,
        installationId: input.installationId,
      },
    },
    create: {
      userId,
      applicationId,
      installationId: input.installationId,
      ...details,
    },
    update: { ...details, lastSeenAt: new Date() },
    select: deviceSelect,
  });
};

export const findDevices = (userId: string, query: DeviceListQuery) =>
  prisma.device.findMany({
    where: { userId, ...(query.cursor ? { id: { gt: query.cursor } } : {}) },
    select: deviceSelect,
    orderBy: { id: "asc" },
    take: query.pageSize + 1,
  });

export const findOwnDevice = (userId: string, deviceId: string) =>
  prisma.device.findFirst({
    where: { id: deviceId, userId },
    select: {
      id: true,
      installationId: true,
      revokedAt: true,
      application: { select: { product: { select: { key: true } } } },
    },
  });

// A token addresses one installation, so any earlier holder loses it.
export const replacePushToken = (deviceId: string, pushToken: string | null) =>
  prisma.$transaction(async (transaction) => {
    if (pushToken) {
      await transaction.device.updateMany({
        where: { pushToken, id: { not: deviceId } },
        data: { pushToken: null },
      });
    }
    await transaction.device.update({
      where: { id: deviceId },
      data: { pushToken, lastSeenAt: new Date() },
    });
  });

export const revokeDevice = (
  transaction: Prisma.TransactionClient,
  deviceId: string,
) =>
  transaction.device.updateMany({
    where: { id: deviceId, revokedAt: null },
    data: { revokedAt: new Date(), pushToken: null },
  });
