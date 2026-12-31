import type { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import { createAuditLog } from "../repositories/audit-log.repository.js";
import type { AuditEntry } from "../types/audit-log.types.js";

// For callers that already hold a transaction.
export const recordAuditLog = async (
  transaction: Prisma.TransactionClient,
  entry: AuditEntry,
): Promise<void> => {
  await createAuditLog(transaction, entry);
};

// Runs an action and its audit entry in one transaction. Return null from
// describe when the action changed nothing.
export const withAuditLog = <T>(
  action: (transaction: Prisma.TransactionClient) => Promise<T>,
  describe: (result: T) => AuditEntry | null,
): Promise<T> =>
  prisma.$transaction(async (transaction) => {
    const result = await action(transaction);
    const entry = describe(result);
    if (entry) {
      await recordAuditLog(transaction, entry);
    }
    return result;
  });
