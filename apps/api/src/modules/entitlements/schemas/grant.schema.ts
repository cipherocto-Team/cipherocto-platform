import { z } from "zod";
import { featureKeySchema } from "./entitlement.schema.js";

export const startTrialSchema = z.object({ planId: z.string().uuid() }).strict();

export const grantParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
  grantId: z.string().uuid(),
});

export const createGrantSchema = z
  .object({
    productKey: featureKeySchema,
    features: z
      .array(
        z
          .object({
            featureKey: featureKeySchema,
            // null is unlimited; on/off features must use null.
            limitValue: z.number().int().min(0).max(2_147_483_647).nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(100)
      .refine(
        (features) =>
          new Set(features.map(({ featureKey }) => featureKey)).size ===
          features.length,
        "Each feature may be listed once",
      ),
    expiresAt: z.iso
      .datetime({ offset: true })
      .transform((value) => new Date(value))
      .refine((value) => value > new Date(), "Must be in the future"),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

export const grantListQuerySchema = z
  .object({
    cursor: z.string().uuid().optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export type CreateGrantInput = z.infer<typeof createGrantSchema>;
export type GrantListQuery = z.infer<typeof grantListQuerySchema>;
