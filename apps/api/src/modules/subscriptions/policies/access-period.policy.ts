import type { Prisma } from "../../../generated/prisma/client.js";

const GRACE_PERIOD_MS = 3 * 24 * 60 * 60 * 1000;

export const graceEndFor = (periodEndsAt: Date): Date =>
  new Date(periodEndsAt.getTime() + GRACE_PERIOD_MS);

// Grants that give a billing account access right now. During a grace period
// the last paid grant still counts, with the same usage window.
export const activeGrantFilter = (
  billingAccountId: string,
  now: Date,
): Prisma.EntitlementWhereInput => ({
  startsAt: { lte: now },
  OR: [
    { expiresAt: { gt: now }, grant: { billingAccountId, revokedAt: null } },
    {
      expiresAt: { gt: now },
      subscription: {
        billingAccountId,
        status: { in: ["ACTIVE", "PAST_DUE"] },
        currentPeriodStartsAt: { lte: now },
        currentPeriodEndsAt: { gt: now },
      },
    },
    {
      expiresAt: { gt: new Date(now.getTime() - GRACE_PERIOD_MS) },
      subscription: {
        billingAccountId,
        status: { in: ["ACTIVE", "PAST_DUE"] },
        currentPeriodEndsAt: { lte: now },
        graceEndsAt: { gt: now },
      },
    },
  ],
});
