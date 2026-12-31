import { createHmac, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/infrastructure/database/prisma.js";
import { createRazorpayGateway } from "../src/infrastructure/payments/razorpay.js";

const password = "Local-Autopay-Test-123!";
const DAY_MS = 86_400_000;

describe("autopay API", () => {
  let app: ReturnType<typeof buildApp>;
  let email: string;
  let cookie: string;
  let userId: string;
  let billingAccountId: string;
  let productId: string;
  let productKey: string;
  let subscriptionId: string;
  let webhookEventIds: string[];
  let calls: Array<{ path: string; body: Record<string, unknown> | null }>;
  let providerFails: boolean;

  const inject = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
    app.inject({
      method,
      url,
      headers: { cookie, "idempotency-key": randomUUID() },
      ...(payload ? { payload } : {}),
    });

  beforeEach(async () => {
    calls = [];
    webhookEventIds = [];
    providerFails = false;
    email = `autopay-${randomUUID()}@example.test`;
    app = buildApp({
      platformAdminEmails: new Set([email]),
      razorpayGateway: createRazorpayGateway({
        keyId: "rzp_test_public",
        keySecret: "test-secret-not-a-real-key",
        webhookSecret: "test-webhook-secret",
        fetchImplementation: async (input, init) => {
          const path = String(input).replace("https://api.razorpay.com/v1/", "");
          calls.push({
            path,
            body: init?.body ? JSON.parse(String(init.body)) : null,
          });
          if (providerFails) {
            return new Response("{}", { status: 500 });
          }
          return Response.json({ id: `rzp_${randomUUID()}` });
        },
      }),
    });

    const headers = {
      origin: env.BETTER_AUTH_URL,
      host: new URL(env.BETTER_AUTH_URL).host,
    };
    await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-up/email",
      headers,
      payload: { name: "Autopay Test User", email, password },
    });
    userId = (
      await prisma.user.update({
        where: { email },
        data: { emailVerified: true },
      })
    ).id;
    const signIn = await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-in/email",
      headers,
      payload: { email, password },
    });
    const cookies = signIn.headers["set-cookie"];
    cookie = (Array.isArray(cookies) ? cookies : [cookies])
      .filter((value): value is string => value !== undefined)
      .map((value) => value.split(";", 1)[0])
      .join("; ");

    billingAccountId = (
      await inject("PUT", "/api/v1/users/me/billing-account")
    ).json().billingAccount.id;
    productKey = `autopay-${randomUUID()}`;
    productId = (
      await inject("POST", "/api/v1/admin/products", {
        key: productKey,
        name: "Autopay Product",
      })
    ).json().product.id;
    const productUrl = `/api/v1/admin/products/${productId}`;
    await inject("PATCH", productUrl, { status: "ACTIVE" });
    const planId = (
      await inject("POST", `${productUrl}/plans`, {
        key: "monthly",
        name: "Monthly",
        amountMinor: 49900,
        currencyCode: "INR",
        billingInterval: "MONTHLY",
      })
    ).json().plan.id;
    await inject("PATCH", `${productUrl}/plans/${planId}`, { status: "ACTIVE" });
    const featureId = (
      await inject("POST", `${productUrl}/features`, {
        key: "seats",
        name: "Seats",
        type: "LIMIT",
      })
    ).json().feature.id;
    await inject("PUT", `${productUrl}/plans/${planId}/features/${featureId}`, {
      limitValue: 5,
    });
    subscriptionId = (
      await inject(
        "POST",
        `/api/v1/billing-accounts/${billingAccountId}/subscriptions`,
        { planId },
      )
    ).json().subscription.id;
  });

  afterEach(async () => {
    await prisma.entitlement.deleteMany({ where: { subscriptionId } });
    await prisma.usageRecord.deleteMany({ where: { billingAccountId } });
    await prisma.paymentWebhookEvent.deleteMany({
      where: { providerEventId: { in: webhookEventIds } },
    });
    await prisma.paymentTransaction.deleteMany({ where: { subscriptionId } });
    await prisma.subscription.deleteMany({ where: { id: subscriptionId } });
    await prisma.billingAccount.deleteMany({
      where: { id: billingAccountId },
    });
    await prisma.plan.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const url = (action: string) =>
    `/api/v1/billing-accounts/${billingAccountId}/subscriptions/${subscriptionId}/${action}`;
  const subscription = () =>
    prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
  const usage = () =>
    inject(
      "GET",
      `/api/v1/billing-accounts/${billingAccountId}/usage?productKey=${productKey}&featureKey=seats`,
    );

  const send = async (event: string, providerId: string, payment?: object) => {
    const eventId = `evt_${randomUUID()}`;
    webhookEventIds.push(eventId);
    const rawBody = JSON.stringify({
      event,
      payload: {
        subscription: { entity: { id: providerId } },
        ...(payment ? { payment: { entity: payment } } : {}),
      },
    });
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/payments/razorpay/webhook",
      headers: {
        "content-type": "application/json",
        "x-razorpay-event-id": eventId,
        "x-razorpay-signature": createHmac("sha256", "test-webhook-secret")
          .update(rawBody)
          .digest("hex"),
      },
      payload: rawBody,
    });
    expect(response.statusCode).toBe(200);
  };
  const charge = () => ({
    id: `pay_${randomUUID().replaceAll("-", "").slice(0, 14)}`,
    order_id: `order_${randomUUID()}`,
    amount: 49900,
    currency: "INR",
    status: "captured",
  });
  const enable = async (): Promise<string> => {
    const response = await inject("POST", url("autopay"));
    expect(response.statusCode).toBe(201);
    return response.json().autopay.providerSubscriptionId as string;
  };

  // Makes the paid period end a given time ago, keeping grace consistent.
  const endPeriod = async (agoMs: number) => {
    const endsAt = new Date(Date.now() - agoMs);
    const startsAt = new Date(endsAt.getTime() - 30 * DAY_MS);
    await prisma.entitlement.updateMany({
      where: { subscriptionId },
      data: { startsAt, expiresAt: endsAt },
    });
    await prisma.subscription.update({
      where: { id: subscriptionId },
      data: {
        currentPeriodStartsAt: startsAt,
        currentPeriodEndsAt: endsAt,
        graceEndsAt: new Date(endsAt.getTime() + 3 * DAY_MS),
      },
    });
  };

  it("activates on the first charge and renews on the next, once each", async () => {
    const providerId = await enable();
    expect(calls.map(({ path }) => path)).toEqual(["plans", "subscriptions"]);
    expect(calls[1]!.body).not.toHaveProperty("start_at");
    expect((await inject("POST", url("autopay"))).statusCode).toBe(200);
    expect(calls).toHaveLength(2);

    const first = charge();
    await send("subscription.charged", providerId, first);
    await send("subscription.charged", providerId, first);
    const active = await subscription();
    expect(active.status).toBe("ACTIVE");
    expect(active.graceEndsAt!.getTime()).toBe(
      active.currentPeriodEndsAt!.getTime() + 3 * DAY_MS,
    );
    expect((await inject("POST", url("renew"))).json().error).toBe(
      "autopay_enabled",
    );

    await send("subscription.charged", providerId, charge());
    const renewed = await subscription();
    expect(renewed.currentPeriodEndsAt!.getTime()).toBeGreaterThan(
      active.currentPeriodEndsAt!.getTime(),
    );
    expect(
      await prisma.paymentTransaction.count({ where: { subscriptionId } }),
    ).toBe(2);
  });

  it("keeps access and usage counts during grace after a failed charge", async () => {
    const providerId = await enable();
    await send("subscription.charged", providerId, charge());
    await endPeriod(DAY_MS);
    await inject("POST", `/api/v1/billing-accounts/${billingAccountId}/usage`, {
      productKey,
      featureKey: "seats",
      quantity: 2,
    });

    await send("subscription.pending", providerId);
    expect((await subscription()).status).toBe("PAST_DUE");
    expect((await usage()).json()).toMatchObject({ used: 2, limit: 5 });

    // The retry succeeds: the new period follows on from the old one.
    const oldEnd = (await subscription()).currentPeriodEndsAt!;
    await send("subscription.charged", providerId, charge());
    const recovered = await subscription();
    expect(recovered.status).toBe("ACTIVE");
    expect(
      await prisma.entitlement.count({
        where: { subscriptionId, startsAt: oldEnd },
      }),
    ).toBe(1);
    expect((await usage()).json()).toMatchObject({ used: 0, limit: 5 });
  });

  it("ends access once the grace period is over", async () => {
    const providerId = await enable();
    await send("subscription.charged", providerId, charge());
    await endPeriod(4 * DAY_MS);
    await send("subscription.halted", providerId);
    expect((await usage()).statusCode).not.toBe(200);
  });

  it("turns off without removing paid time, and defers the next charge", async () => {
    const providerId = await enable();
    await send("subscription.charged", providerId, charge());

    expect((await inject("DELETE", url("autopay"))).statusCode).toBe(204);
    expect(calls.at(-1)!.path).toBe(`subscriptions/${providerId}/cancel`);
    expect((await subscription()).graceEndsAt).toBeNull();
    expect((await usage()).statusCode).toBe(200);
    expect((await inject("DELETE", url("autopay"))).statusCode).toBe(404);

    // Enabling again starts charging when the paid period ends.
    await enable();
    const paidUntil = (await subscription()).currentPeriodEndsAt!;
    expect(calls.at(-1)!.body).toMatchObject({
      start_at: Math.floor(paidUntil.getTime() / 1000),
    });
  });

  it("cancel now stops autopay, and changes nothing if that fails", async () => {
    const providerId = await enable();
    await send("subscription.charged", providerId, charge());

    providerFails = true;
    expect((await inject("POST", url("cancel"))).statusCode).toBe(502);
    expect((await subscription()).status).toBe("ACTIVE");

    providerFails = false;
    expect((await inject("POST", url("cancel"))).statusCode).toBe(200);
    expect(calls.at(-1)!.path).toBe(`subscriptions/${providerId}/cancel`);
    expect((await usage()).statusCode).not.toBe(200);
  });
});
