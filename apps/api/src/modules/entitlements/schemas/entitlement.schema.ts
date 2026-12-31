import { z } from "zod";

export const featureKeySchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const productParamsSchema = z.object({
  productId: z.string().uuid(),
});

export const planParamsSchema = z.object({
  productId: z.string().uuid(),
  planId: z.string().uuid(),
});

export const planFeatureParamsSchema = planParamsSchema.extend({
  featureId: z.string().uuid(),
});

export const billingAccountParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
});

export const featureListQuerySchema = z
  .object({
    cursor: featureKeySchema.optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const entitlementListQuerySchema = z
  .object({
    productKey: featureKeySchema,
    cursor: featureKeySchema.optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const createFeatureSchema = z
  .object({
    key: featureKeySchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullable().optional(),
    type: z.enum(["BOOLEAN", "LIMIT"]),
  })
  .strict();

export const planFeatureSchema = z
  .object({
    limitValue: z.number().int().min(0).max(2_147_483_647).nullable(),
  })
  .strict();

export type FeatureListQuery = z.infer<typeof featureListQuerySchema>;
export type EntitlementListQuery = z.infer<
  typeof entitlementListQuerySchema
>;
export type CreateFeatureInput = z.infer<typeof createFeatureSchema>;
export type PlanFeatureInput = z.infer<typeof planFeatureSchema>;
