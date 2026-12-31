import { z } from "zod";

export const checkoutParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
  subscriptionId: z.string().uuid(),
});

export const emptyBodySchema = z.object({}).strict();

export const webhookEnvelopeSchema = z.object({
  event: z.string().min(1).max(100),
});

export const capturedWebhookSchema = z.object({
  payload: z.object({
    payment: z.object({
      entity: z.object({
        id: z.string().min(1).max(64),
        order_id: z.string().min(1).max(64),
        amount: z.number().int().positive(),
        currency: z.string().regex(/^[A-Z]{3}$/),
        status: z.literal("captured"),
        captured: z.literal(true),
      }),
    }),
  }),
});
