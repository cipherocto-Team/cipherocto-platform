import { z } from "zod";

export const SERVICE_SCOPES = [
  "entitlements:read",
  "usage:read",
  "usage:write",
] as const;

const serviceScopeSchema = z.enum(SERVICE_SCOPES);

export const applicationParamsSchema = z.object({
  productId: z.string().uuid(),
  applicationId: z.string().uuid(),
});

export const serviceClientParamsSchema = applicationParamsSchema.extend({
  serviceClientId: z.string().uuid(),
});

export const clientListQuerySchema = z
  .object({
    cursor: z.string().uuid().optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const createServiceClientSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    scopes: z
      .array(serviceScopeSchema)
      .min(1)
      .max(SERVICE_SCOPES.length)
      .refine((scopes) => new Set(scopes).size === scopes.length),
  })
  .strict();

export const issueTokenSchema = z
  .object({
    clientId: z.string().min(1).max(80),
    clientSecret: z.string().min(1).max(120),
    scopes: z
      .array(serviceScopeSchema)
      .min(1)
      .max(SERVICE_SCOPES.length)
      .refine((scopes) => new Set(scopes).size === scopes.length)
      .optional(),
  })
  .strict();

export type ServiceScope = (typeof SERVICE_SCOPES)[number];
export type CreateServiceClientInput = z.infer<
  typeof createServiceClientSchema
>;
export type ClientListQuery = z.infer<typeof clientListQuerySchema>;
export type IssueTokenInput = z.infer<typeof issueTokenSchema>;
