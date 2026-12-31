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

export type RazorpayGateway = {
  keyId: string | null;
  webhookConfigured: boolean;
  createOrder(input: {
    amount: number;
    currency: string;
    receipt: string;
    subscriptionId: string;
  }): Promise<RazorpayOrder>;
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
