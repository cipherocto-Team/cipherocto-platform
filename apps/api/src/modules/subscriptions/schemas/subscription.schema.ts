import { z } from "zod";

export const billingAccountParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
});

export const subscriptionParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
  subscriptionId: z.string().uuid(),
});

export const listSubscriptionsQuerySchema = z
  .object({
    cursor: z.string().uuid().optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const createSubscriptionSchema = z
  .object({
    planId: z.string().uuid(),
  })
  .strict();

export const emptyBodySchema = z.object({}).strict();

export const idempotencyKeySchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/);

export type ListSubscriptionsQuery = z.infer<
  typeof listSubscriptionsQuerySchema
>;
export type CreateSubscriptionInput = z.infer<
  typeof createSubscriptionSchema
>;
