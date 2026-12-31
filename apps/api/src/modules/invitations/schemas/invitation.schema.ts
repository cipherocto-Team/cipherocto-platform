import { z } from "zod";

export const organizationInvitationParamsSchema = z.object({
  organizationId: z.string().uuid(),
  invitationId: z.string().uuid(),
});

export const listInvitationsQuerySchema = z
  .object({
    cursor: z.string().uuid().optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const createInvitationSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320),
    role: z.enum(["ADMIN", "MEMBER"]).default("MEMBER"),
  })
  .strict();

export const acceptInvitationSchema = z
  .object({
    token: z.string().min(32).max(128),
  })
  .strict();

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
