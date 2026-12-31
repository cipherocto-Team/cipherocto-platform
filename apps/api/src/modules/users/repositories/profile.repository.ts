import { prisma } from "../../../infrastructure/database/prisma.js";
import type { UpdateProfileInput } from "../schemas/profile.schema.js";
import type { UserProfile } from "../types/profile.types.js";

export const findProfileByUserId = (
  userId: string,
): Promise<UserProfile | null> =>
  prisma.userProfile.findUnique({
    where: { userId },
    select: { locale: true, timeZone: true },
  });

export const saveProfileForUser = (
  userId: string,
  input: UpdateProfileInput,
): Promise<UserProfile> =>
  prisma.userProfile.upsert({
    where: { userId },
    create: {
      userId,
      ...(input.locale !== undefined ? { locale: input.locale } : {}),
      ...(input.timeZone !== undefined ? { timeZone: input.timeZone } : {}),
    },
    update: {
      ...(input.locale !== undefined ? { locale: input.locale } : {}),
      ...(input.timeZone !== undefined ? { timeZone: input.timeZone } : {}),
    },
    select: { locale: true, timeZone: true },
  });
