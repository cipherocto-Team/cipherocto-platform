import type { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import type { UpdatePreferencesInput } from "../schemas/preference.schema.js";

const preferenceSelect = {
  emailBilling: true,
  emailProductUpdates: true,
  emailMarketing: true,
  pushBilling: true,
  pushProductUpdates: true,
  pushMarketing: true,
} as const;

export const findPreferences = (userId: string) =>
  prisma.notificationPreference.findUnique({
    where: { userId },
    select: preferenceSelect,
  });

export const upsertPreferences = (
  userId: string,
  input: UpdatePreferencesInput,
) => {
  const changes = input as Prisma.NotificationPreferenceUncheckedUpdateInput;
  return prisma.notificationPreference.upsert({
    where: { userId },
    create: {
      ...(input as Partial<Prisma.NotificationPreferenceUncheckedCreateInput>),
      userId,
    },
    update: changes,
    select: preferenceSelect,
  });
};
