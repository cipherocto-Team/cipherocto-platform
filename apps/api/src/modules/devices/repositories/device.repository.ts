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

// Registers an installation unless that would exceed the user's active devices
// for the product. The user row is locked so parallel requests cannot both pass.
export const saveDevice = (
  userId: string,
  application: { id: string; productId: string },
  input: RegisterDeviceInput,
  limit: number,
) =>
  prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT 1 FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`;

    const key = {
      userId,
      applicationId: application.id,
      installationId: input.installationId,
    };
    const existing = await transaction.device.findUnique({
      where: { userId_applicationId_installationId: key },
      select: { revokedAt: true },
    });
    // An already active installation is only refreshing its details.
    if (!existing || existing.revokedAt) {
      const active = await transaction.device.count({
        where: {
          userId,
          revokedAt: null,
          application: { productId: application.productId },
        },
      });
      if (active >= limit) {
        return { kind: "device_limit_reached" as const };
      }
    }

    const details = {
      platform: input.platform,
      name: input.name ?? null,
      appVersion: input.appVersion ?? null,
    };
    const device = await transaction.device.upsert({
      where: { userId_applicationId_installationId: key },
      create: { ...key, ...details },
      update: { ...details, lastSeenAt: new Date(), revokedAt: null },
      select: deviceSelect,
    });
    return {
      kind: existing ? ("updated" as const) : ("created" as const),
      device,
    };
  });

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
