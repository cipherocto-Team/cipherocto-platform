import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const orderResponseSchema = z.object({
  id: z.string().min(1).max(64),
  amount: z.number().int().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  receipt: z.string().min(1).max(40),
  status: z.literal("created"),
});

export type RazorpayOrder = {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
};

const entityResponseSchema = z.object({ id: z.string().min(1).max(64) });
const statusResponseSchema = z.object({ status: z.string() });

export type BillingInterval = "MONTHLY" | "YEARLY";

export type RazorpayGateway = {
  keyId: string | null;
  webhookConfigured: boolean;
  createOrder(input: {
    amount: number;
    currency: string;
    receipt: string;
    subscriptionId: string;
  }): Promise<RazorpayOrder>;
  createPlan(input: {
    name: string;
    amount: number;
    currency: string;
    interval: BillingInterval;
  }): Promise<{ id: string }>;
  createRecurringSubscription(input: {
    planId: string;
    totalCount: number;
    startsAt: Date | null;
    subscriptionId: string;
  }): Promise<{ id: string }>;
  // Stops all future charges. Succeeds if they had already stopped.
  cancelRecurringSubscription(providerSubscriptionId: string): Promise<void>;
  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean;
};

export class RazorpayApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RazorpayApiError";
  }
}

export const createRazorpayGateway = (options: {
  keyId?: string;
  keySecret?: string;
  webhookSecret?: string;
  fetchImplementation?: typeof fetch;
}): RazorpayGateway => {
  const fetchImplementation = options.fetchImplementation ?? fetch;

  const request = async (path: string, body?: unknown): Promise<unknown> => {
    if (!options.keyId || !options.keySecret) {
      throw new RazorpayApiError("Razorpay API credentials are not configured");
    }
    try {
      const response = await fetchImplementation(
        `https://api.razorpay.com/v1/${path}`,
        {
          method: body === undefined ? "GET" : "POST",
          headers: {
            authorization: `Basic ${Buffer.from(
              `${options.keyId}:${options.keySecret}`,
            ).toString("base64")}`,
            "content-type": "application/json",
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: AbortSignal.timeout(8_000),
        },
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return await response.json();
    } catch (error) {
      const reason = error instanceof Error ? error.message : "unknown error";
      throw new RazorpayApiError(`Razorpay request to ${path} failed: ${reason}`);
    }
  };

  const parseEntity = (body: unknown): { id: string } => {
    const parsed = entityResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new RazorpayApiError("Razorpay returned an invalid response");
    }
    return parsed.data;
  };

  return {
    keyId: options.keyId ?? null,
    webhookConfigured: Boolean(options.webhookSecret),
    async createOrder(input) {
      if (!options.keyId || !options.keySecret) {
        throw new RazorpayApiError("Razorpay API credentials are not configured");
      }

      let response: Response;
      try {
        response = await fetchImplementation(
          "https://api.razorpay.com/v1/orders",
          {
            method: "POST",
            headers: {
              authorization: `Basic ${Buffer.from(
                `${options.keyId}:${options.keySecret}`,
              ).toString("base64")}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              amount: input.amount,
              currency: input.currency,
              receipt: input.receipt,
              notes: { subscriptionId: input.subscriptionId },
            }),
            signal: AbortSignal.timeout(8_000),
          },
        );
      } catch (error) {
        const reason =
          error instanceof Error ? error.message : "unknown network error";
        throw new RazorpayApiError(`Razorpay order request failed: ${reason}`);
      }

      if (!response.ok) {
        throw new RazorpayApiError(
          `Razorpay order creation failed with HTTP ${response.status}`,
        );
      }

      let responseBody: unknown;
      try {
        responseBody = await response.json();
      } catch (error) {
        const reason =
          error instanceof Error ? error.message : "invalid response body";
        throw new RazorpayApiError(`Razorpay returned invalid JSON: ${reason}`);
      }
      const parsedOrder = orderResponseSchema.safeParse(responseBody);
      if (
        !parsedOrder.success ||
        parsedOrder.data.amount !== input.amount ||
        parsedOrder.data.currency !== input.currency ||
        parsedOrder.data.receipt !== input.receipt
      ) {
        throw new RazorpayApiError("Razorpay returned an invalid order");
      }

      return {
        id: parsedOrder.data.id,
        amount: parsedOrder.data.amount,
        currency: parsedOrder.data.currency,
        receipt: parsedOrder.data.receipt,
      };
    },
    async createPlan(input) {
      return parseEntity(
        await request("plans", {
          period: input.interval === "MONTHLY" ? "monthly" : "yearly",
          interval: 1,
          item: {
            name: input.name,
            amount: input.amount,
            currency: input.currency,
          },
        }),
      );
    },
    async createRecurringSubscription(input) {
      return parseEntity(
        await request("subscriptions", {
          plan_id: input.planId,
          total_count: input.totalCount,
          ...(input.startsAt
            ? { start_at: Math.floor(input.startsAt.getTime() / 1000) }
            : {}),
          notes: { subscriptionId: input.subscriptionId },
        }),
      );
    },
    async cancelRecurringSubscription(providerSubscriptionId) {
      const path = `subscriptions/${encodeURIComponent(providerSubscriptionId)}`;
      try {
        await request(`${path}/cancel`, { cancel_at_cycle_end: false });
      } catch (error) {
        // Razorpay rejects cancelling a mandate that has already ended.
        const current = statusResponseSchema.safeParse(await request(path));
        if (
          !current.success ||
          !["cancelled", "completed", "expired"].includes(current.data.status)
        ) {
          throw error;
        }
      }
    },
    verifyWebhookSignature(rawBody, signature) {
      if (!options.webhookSecret || !/^[a-f\d]{64}$/i.test(signature)) {
        return false;
      }

      const expected = createHmac("sha256", options.webhookSecret)
        .update(rawBody)
        .digest();
      const supplied = Buffer.from(signature, "hex");
      return (
        supplied.length === expected.length &&
        timingSafeEqual(supplied, expected)
      );
    },
  };
};
