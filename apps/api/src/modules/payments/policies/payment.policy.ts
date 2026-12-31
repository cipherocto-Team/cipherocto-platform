import { Prisma } from "../../../generated/prisma/client.js";

export const isUniqueConstraintError = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

export const periodEnd = (
  start: Date,
  interval: "MONTHLY" | "YEARLY",
): Date => {
  const year = start.getUTCFullYear() + (interval === "YEARLY" ? 1 : 0);
  const month = start.getUTCMonth() + (interval === "MONTHLY" ? 1 : 0);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  return new Date(
    Date.UTC(
      year,
      month,
      Math.min(start.getUTCDate(), lastDay),
      start.getUTCHours(),
      start.getUTCMinutes(),
      start.getUTCSeconds(),
      start.getUTCMilliseconds(),
    ),
  );
};
