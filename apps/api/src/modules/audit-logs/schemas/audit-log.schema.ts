import { z } from "zod";

export const auditLogQuerySchema = z
  .object({
    cursor: z.string().uuid().optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
    action: z.string().min(1).max(80).optional(),
  })
  .strict();

export const adminAuditLogQuerySchema = auditLogQuerySchema.extend({
  organizationId: z.string().uuid().optional(),
});

export type AuditLogQuery = z.infer<typeof adminAuditLogQuerySchema>;
