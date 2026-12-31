import { z } from "zod";

const resourceKeySchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const billingAccountParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
});

export const usageQuerySchema = z
  .object({
    productKey: resourceKeySchema,
    featureKey: resourceKeySchema,
  })
  .strict();

export const recordUsageSchema = usageQuerySchema.extend({
  quantity: z.number().int().min(1).max(2_147_483_647),
});

export const idempotencyKeySchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/);

export type UsageQuery = z.infer<typeof usageQuerySchema>;
export type RecordUsageInput = z.infer<typeof recordUsageSchema>;
