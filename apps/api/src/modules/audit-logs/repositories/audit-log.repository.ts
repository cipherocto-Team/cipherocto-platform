import type { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import type { AuditLogQuery } from "../schemas/audit-log.schema.js";
import type { AuditEntry } from "../types/audit-log.types.js";

export const createAuditLog = (
  transaction: Prisma.TransactionClient,
  entry: AuditEntry,
) => transaction.auditLog.create({ data: entry, select: { id: true } });

// Ids are UUIDv7, so ordering by id returns the newest entries first.
export const findAuditLogs = (query: AuditLogQuery) =>
  prisma.auditLog.findMany({
    where: {
      ...(query.organizationId
        ? { organizationId: query.organizationId }
        : {}),
      ...(query.action ? { action: query.action } : {}),
      ...(query.cursor ? { id: { lt: query.cursor } } : {}),
    },
    orderBy: { id: "desc" },
    take: query.pageSize + 1,
  });
