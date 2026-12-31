import { z } from "zod";

export const productKeySchema = z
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

export const publicProductParamsSchema = z.object({
  productKey: productKeySchema,
});

export const planListQuerySchema = z
  .object({
    cursor: productKeySchema.optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const amountMinorSchema = z.number().int().min(0).max(2_147_483_647);

export const createPlanSchema = z
  .object({
    key: productKeySchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullable().optional(),
    amountMinor: amountMinorSchema,
    currencyCode: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
    billingInterval: z.enum(["MONTHLY", "YEARLY"]),
  })
  .strict();

export const updatePlanSchema = z
  .object({
    key: productKeySchema.optional(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    amountMinor: amountMinorSchema.optional(),
    currencyCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    billingInterval: z.enum(["MONTHLY", "YEARLY"]).optional(),
    status: z.enum(["DRAFT", "ACTIVE", "RETIRED"]).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export type PlanListQuery = z.infer<typeof planListQuerySchema>;
export type CreatePlanInput = z.infer<typeof createPlanSchema>;
export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;
