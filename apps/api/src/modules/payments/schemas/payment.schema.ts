import { z } from "zod";

export const checkoutParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
  subscriptionId: z.string().uuid(),
});

export const billingAccountParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
});

export const paymentListQuerySchema = z
  .object({
    cursor: z.string().uuid().optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;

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

export const recurringEventTypes = {
  "subscription.authenticated": "authorised",
  "subscription.activated": "authorised",
  "subscription.charged": "charged",
  "subscription.pending": "failed",
  "subscription.halted": "failed",
  "subscription.cancelled": "stopped",
  "subscription.completed": "stopped",
} as const;

const subscriptionPayload = z.object({
  entity: z.object({ id: z.string().min(1).max(64) }),
});

export const recurringWebhookSchema = z.object({
  payload: z.object({ subscription: subscriptionPayload }),
});

export const chargedWebhookSchema = z.object({
  payload: z.object({
    subscription: subscriptionPayload,
    payment: z.object({
      entity: z.object({
        id: z.string().min(1).max(64),
        order_id: z.string().min(1).max(64),
        amount: z.number().int().positive(),
        currency: z.string().regex(/^[A-Z]{3}$/),
        status: z.literal("captured"),
      }),
    }),
  }),
});
