import { z } from "zod";

export const organizationMemberParamsSchema = z.object({
  organizationId: z.string().uuid(),
  userId: z.string().uuid(),
});

export const listMembersQuerySchema = z
  .object({
    cursor: z.string().uuid().optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const updateMemberRoleSchema = z
  .object({
    role: z.enum(["ADMIN", "MEMBER"]),
  })
  .strict();

export const transferOwnershipSchema = z
  .object({ userId: z.string().uuid() })
  .strict();
