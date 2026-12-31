import { createHmac, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/infrastructure/database/prisma.js";
import { createRazorpayGateway } from "../src/infrastructure/payments/razorpay.js";

const password = "Local-Subscription-Test-123!";

describe("subscription API", () => {
  let app: ReturnType<typeof buildApp>;
  let emails: string[];
  let organizationIds: string[];
  let platformAdminEmails: Set<string>;
  let productIds: string[];
  let webhookEventIds: string[];
  let createdOrderCount: number;

  beforeEach(() => {
    platformAdminEmails = new Set();
    webhookEventIds = [];
    createdOrderCount = 0;
    const razorpayGateway = createRazorpayGateway({
      keyId: "rzp_test_public",
      keySecret: "test-secret-not-a-real-key",
      webhookSecret: "test-webhook-secret",
      fetchImplementation: async (_input, init) => {
        createdOrderCount += 1;
        const orderRequest = JSON.parse(String(init?.body)) as {
          amount: number;
          currency: string;
          receipt: string;
        };
        return new Response(
          JSON.stringify({
            id: `order_${randomUUID()}`,
            ...orderRequest,
            status: "created",
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        );
      },
    });
    app = buildApp({ platformAdminEmails, razorpayGateway });
    emails = [];
    organizationIds = [];
    productIds = [];
  });

  afterEach(async () => {
    const users = await prisma.user.findMany({
      where: { email: { in: emails } },
      select: { id: true },
    });
    const userIds = users.map(({ id }) => id);

    const subscriptions = await prisma.subscription.findMany({
      where: { requestedByUserId: { in: userIds } },
      select: { id: true },
    });
    const subscriptionIds = subscriptions.map(({ id }) => id);
    await prisma.entitlement.deleteMany({
      where: { subscriptionId: { in: subscriptionIds } },
    });
    const billingAccounts = await prisma.billingAccount.findMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          { organizationId: { in: organizationIds } },
        ],
      },
      select: { id: true },
    });
    await prisma.usageRecord.deleteMany({
      where: { billingAccountId: { in: billingAccounts.map(({ id }) => id) } },
    });
    const paymentTransactions = await prisma.paymentTransaction.findMany({
      where: { subscriptionId: { in: subscriptionIds } },
      select: { id: true },
    });
    const paymentTransactionIds = paymentTransactions.map(({ id }) => id);
    await prisma.paymentWebhookEvent.deleteMany({
      where: {
        OR: [
          { providerEventId: { in: webhookEventIds } },
          { paymentTransactionId: { in: paymentTransactionIds } },
        ],
      },
    });
    await prisma.paymentTransaction.deleteMany({
      where: { id: { in: paymentTransactionIds } },
    });
    await prisma.subscription.deleteMany({
      where: { requestedByUserId: { in: userIds } },
    });
    await prisma.billingAccount.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          { organizationId: { in: organizationIds } },
        ],
      },
    });
    await prisma.organization.deleteMany({
      where: { id: { in: organizationIds } },
    });
    await prisma.plan.deleteMany({
      where: { productId: { in: productIds } },
    });
    await prisma.product.deleteMany({
      where: { id: { in: productIds } },
    });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const signInUser = async (): Promise<{ cookie: string; email: string }> => {
    const email = `subscription-${randomUUID()}@example.test`;
    emails.push(email);
    const headers = {
      origin: env.BETTER_AUTH_URL,
      host: new URL(env.BETTER_AUTH_URL).host,
    };

    const signUpResponse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-up/email",
      headers,
      payload: {
        name: "Subscription Test User",
        email,
        password,
      },
    });
    expect(signUpResponse.statusCode).toBe(200);

    await prisma.user.update({
      where: { email },
      data: { emailVerified: true },
    });

    const signInResponse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-in/email",
      headers,
      payload: { email, password },
    });
    expect(signInResponse.statusCode).toBe(200);

    const cookies = signInResponse.headers["set-cookie"];
    const cookieHeader = (Array.isArray(cookies) ? cookies : [cookies])
      .filter((cookie): cookie is string => cookie !== undefined)
      .map((cookie) => cookie.split(";", 1)[0])
      .join("; ");
    if (!cookieHeader) {
      throw new Error("Sign-in response did not contain a session cookie");
    }

    return { cookie: cookieHeader, email };
  };

  const createProduct = async (
    adminCookie: string,
  ): Promise<{ id: string; key: string }> => {
    const key = `subscription-${randomUUID()}`;
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/admin/products",
      headers: { cookie: adminCookie },
      payload: { key, name: "Subscription Test Product" },
    });
    expect(response.statusCode).toBe(201);
    const product = response.json().product as { id: string; key: string };
    productIds.push(product.id);

    const activateResponse = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/products/${product.id}`,
      headers: { cookie: adminCookie },
      payload: { status: "ACTIVE" },
    });
    expect(activateResponse.statusCode).toBe(200);

    return product;
  };

  const createPlan = async (
    adminCookie: string,
    productId: string,
    key: string,
    status: "DRAFT" | "ACTIVE" = "ACTIVE",
    amountMinor = 1299,
  ): Promise<string> => {
    const createResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/products/${productId}/plans`,
      headers: { cookie: adminCookie },
      payload: {
        key,
        name: `Subscription ${key}`,
        amountMinor,
        currencyCode: "USD",
        billingInterval: "MONTHLY",
      },
    });
    expect(createResponse.statusCode).toBe(201);
    const planId = createResponse.json().plan.id as string;

    if (status === "ACTIVE") {
      const activateResponse = await app.inject({
        method: "PATCH",
        url: `/api/v1/admin/products/${productId}/plans/${planId}`,
        headers: { cookie: adminCookie },
        payload: { status: "ACTIVE" },
      });
      expect(activateResponse.statusCode).toBe(200);
    }

    return planId;
  };

  it("creates idempotent pending subscriptions and allows cancellation", async () => {
    const owner = await signInUser();
    platformAdminEmails.add(owner.email);
    const stranger = await signInUser();

    const accountResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/users/me/billing-account",
      headers: { cookie: owner.cookie },
    });
    const billingAccountId = accountResponse.json().billingAccount.id as string;

    const product = await createProduct(owner.cookie);
    const planId = await createPlan(owner.cookie, product.id, "monthly");
    const secondProduct = await createProduct(owner.cookie);
    const secondPlanId = await createPlan(
      owner.cookie,
      secondProduct.id,
      "yearly",
    );
    const draftPlanId = await createPlan(
      owner.cookie,
      secondProduct.id,
      "draft",
      "DRAFT",
    );
    const freePlanId = await createPlan(
      owner.cookie,
      secondProduct.id,
      "free",
      "ACTIVE",
      0,
    );

    const unauthenticated = await app.inject({
      method: "GET",
      url: `/api/v1/billing-accounts/${billingAccountId}/subscriptions`,
    });
    expect(unauthenticated.statusCode).toBe(401);

    const inaccessibleAccount = await app.inject({
      method: "GET",
      url: `/api/v1/billing-accounts/${billingAccountId}/subscriptions`,
      headers: { cookie: stranger.cookie },
    });
    expect(inaccessibleAccount.statusCode).toBe(404);

    const missingIdempotencyKey = await app.inject({
      method: "POST",
      url: `/api/v1/billing-accounts/${billingAccountId}/subscriptions`,
      headers: { cookie: owner.cookie },
      payload: { planId },
    });
    expect(missingIdempotencyKey.statusCode).toBe(400);

    const clientActivationAttempt = await app.inject({
      method: "POST",
      url: `/api/v1/billing-accounts/${billingAccountId}/subscriptions`,
      headers: {
        cookie: owner.cookie,
        "idempotency-key": randomUUID(),
      },
      payload: { planId, status: "ACTIVE" },
    });
    expect(clientActivationAttempt.statusCode).toBe(400);

    const draftPlanRequest = await app.inject({
      method: "POST",
      url: `/api/v1/billing-accounts/${billingAccountId}/subscriptions`,
      headers: {
        cookie: owner.cookie,
        "idempotency-key": randomUUID(),
      },
      payload: { planId: draftPlanId },
    });
    expect(draftPlanRequest.statusCode).toBe(404);

    const freePlanRequest = await app.inject({
      method: "POST",
      url: `/api/v1/billing-accounts/${billingAccountId}/subscriptions`,
      headers: {
        cookie: owner.cookie,
        "idempotency-key": randomUUID(),
      },
      payload: { planId: freePlanId },
    });
    expect(freePlanRequest.statusCode).toBe(409);
    expect(freePlanRequest.json()).toMatchObject({
      error: "free_plan_not_supported",
    });

    const idempotencyKey = randomUUID();
    const createResponse = await app.inject({
      method: "POST",
      url: `/api/v1/billing-accounts/${billingAccountId}/subscriptions`,
      headers: {
        cookie: owner.cookie,
        "idempotency-key": idempotencyKey,
      },
      payload: { planId },
    });
    expect(createResponse.statusCode).toBe(201);
    const createdSubscription = createResponse.json().subscription;
    expect(createdSubscription).toMatchObject({
      planId,
      status: "PENDING",
      amountMinor: 1299,
      currencyCode: "USD",
      billingInterval: "MONTHLY",
      currentPeriodStartsAt: null,
      currentPeriodEndsAt: null,
    });

    const retryResponse = await app.inject({
      method: "POST",
      url: `/api/v1/billing-accounts/${billingAccountId}/subscriptions`,
      headers: {
        cookie: owner.cookie,
        "idempotency-key": idempotencyKey,
      },
      payload: { planId },
    });
    expect(retryResponse.statusCode).toBe(200);
    expect(retryResponse.json().subscription.id).toBe(createdSubscription.id);

    const reusedKeyResponse = await app.inject({
      method: "POST",
      url: `/api/v1/billing-accounts/${billingAccountId}/subscriptions`,
      headers: {
        cookie: owner.cookie,
        "idempotency-key": idempotencyKey,
      },
      payload: { planId: secondPlanId },
    });
    expect(reusedKeyResponse.statusCode).toBe(409);

    const listResponse = await app.inject({
      method: "GET",
      url: `/api/v1/billing-accounts/${billingAccountId}/subscriptions`,
      headers: { cookie: owner.cookie },
    });
    expect(listResponse.statusCode).toBe(200);
    expect(listResponse.json().subscriptions).toHaveLength(1);

    const cancelUrl = `/api/v1/billing-accounts/${billingAccountId}/subscriptions/${createdSubscription.id}/cancel`;
    const clientCancellationState = await app.inject({
      method: "POST",
      url: cancelUrl,
      headers: { cookie: owner.cookie },
      payload: { status: "ACTIVE" },
    });
    expect(clientCancellationState.statusCode).toBe(400);

    const cancelResponse = await app.inject({
      method: "POST",
      url: cancelUrl,
      headers: { cookie: owner.cookie },
    });
    expect(cancelResponse.statusCode).toBe(200);
    expect(cancelResponse.json().subscription).toMatchObject({
      id: createdSubscription.id,
      status: "CANCELED",
    });
    expect(cancelResponse.json().subscription.canceledAt).toBeTruthy();

    const repeatedCancel = await app.inject({
      method: "POST",
      url: cancelUrl,
      headers: { cookie: owner.cookie },
    });
    expect(repeatedCancel.statusCode).toBe(200);
    expect(repeatedCancel.json().subscription.id).toBe(createdSubscription.id);
  });

  it("creates idempotent Razorpay orders and activates only verified captured payments", async () => {
    const owner = await signInUser();
    platformAdminEmails.add(owner.email);
    const stranger = await signInUser();
    const accountResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/users/me/billing-account",
      headers: { cookie: owner.cookie },
    });
    const billingAccountId = accountResponse.json().billingAccount.id as string;
    const product = await createProduct(owner.cookie);
    const planId = await createPlan(owner.cookie, product.id, "razorpay");
    const featuresUrl = `/api/v1/admin/products/${product.id}/features`;
    const deniedFeatureCreate = await app.inject({
      method: "POST",
      url: featuresUrl,
      headers: { cookie: stranger.cookie },
      payload: {
        key: "premium-reports",
        name: "Premium reports",
        type: "BOOLEAN",
      },
    });
    expect(deniedFeatureCreate.statusCode).toBe(403);

    const booleanFeatureResponse = await app.inject({
      method: "POST",
      url: featuresUrl,
      headers: { cookie: owner.cookie },
      payload: {
        key: "premium-reports",
        name: "Premium reports",
        type: "BOOLEAN",
      },
    });
    expect(booleanFeatureResponse.statusCode).toBe(201);
    const booleanFeatureId = booleanFeatureResponse.json().feature.id as string;
    const limitFeatureResponse = await app.inject({
      method: "POST",
      url: featuresUrl,
      headers: { cookie: owner.cookie },
      payload: {
        key: "team-seats",
        name: "Team seats",
        type: "LIMIT",
      },
    });
    expect(limitFeatureResponse.statusCode).toBe(201);
    const limitFeatureId = limitFeatureResponse.json().feature.id as string;

    const booleanFeatureUrl = `/api/v1/admin/products/${product.id}/plans/${planId}/features/${booleanFeatureId}`;
    const invalidBooleanLimit = await app.inject({
      method: "PUT",
      url: booleanFeatureUrl,
      headers: { cookie: owner.cookie },
      payload: { limitValue: 1 },
    });
    expect(invalidBooleanLimit.statusCode).toBe(400);
    const booleanFeatureMapping = await app.inject({
      method: "PUT",
      url: booleanFeatureUrl,
      headers: { cookie: owner.cookie },
      payload: { limitValue: null },
    });
    expect(booleanFeatureMapping.statusCode).toBe(200);

    const limitFeatureMapping = await app.inject({
      method: "PUT",
      url: `/api/v1/admin/products/${product.id}/plans/${planId}/features/${limitFeatureId}`,
      headers: { cookie: owner.cookie },
      payload: { limitValue: 10 },
    });
    expect(limitFeatureMapping.statusCode).toBe(200);
    expect(limitFeatureMapping.json()).toMatchObject({ limitValue: 10 });
    const featureListResponse = await app.inject({
      method: "GET",
      url: featuresUrl,
      headers: { cookie: owner.cookie },
    });
    expect(featureListResponse.json().features).toHaveLength(2);
    const planFeatureListResponse = await app.inject({
      method: "GET",
      url: `/api/v1/admin/products/${product.id}/plans/${planId}/features`,
      headers: { cookie: owner.cookie },
    });
    expect(planFeatureListResponse.json().features).toHaveLength(2);

    const subscriptionUrl = `/api/v1/billing-accounts/${billingAccountId}/subscriptions`;
    const createdSubscriptionResponse = await app.inject({
      method: "POST",
      url: subscriptionUrl,
      headers: {
        cookie: owner.cookie,
        "idempotency-key": randomUUID(),
      },
      payload: { planId },
    });
    const subscriptionId = createdSubscriptionResponse.json().subscription
      .id as string;
    const entitlementsUrl = `/api/v1/billing-accounts/${billingAccountId}/entitlements?productKey=${product.key}`;
    const pendingEntitlements = await app.inject({
      method: "GET",
      url: entitlementsUrl,
      headers: { cookie: owner.cookie },
    });
    expect(pendingEntitlements.statusCode).toBe(200);
    expect(pendingEntitlements.json().entitlements).toEqual([
      expect.objectContaining({
        key: "premium-reports",
        enabled: false,
        limit: null,
      }),
      expect.objectContaining({
        key: "team-seats",
        enabled: false,
        limit: null,
      }),
    ]);
    const strangerEntitlements = await app.inject({
      method: "GET",
      url: entitlementsUrl,
      headers: { cookie: stranger.cookie },
    });
    expect(strangerEntitlements.statusCode).toBe(404);

    const checkoutUrl = `${subscriptionUrl}/${subscriptionId}/checkout`;

    const unauthorized = await app.inject({
      method: "POST",
      url: checkoutUrl,
      payload: {},
    });
    expect(unauthorized.statusCode).toBe(401);

    const inaccessible = await app.inject({
      method: "POST",
      url: checkoutUrl,
      headers: { cookie: stranger.cookie },
      payload: {},
    });
    expect(inaccessible.statusCode).toBe(404);

    const checkoutResponse = await app.inject({
      method: "POST",
      url: checkoutUrl,
      headers: { cookie: owner.cookie },
      payload: {},
    });
    expect(checkoutResponse.statusCode).toBe(201);
    const checkout = checkoutResponse.json().checkout as {
      keyId: string;
      orderId: string;
      amount: number;
      currency: string;
      receipt: string;
    };
    expect(checkout).toMatchObject({
      keyId: "rzp_test_public",
      amount: 1299,
      currency: "USD",
    });
    expect(JSON.stringify(checkoutResponse.json())).not.toContain(
      "test-secret-not-a-real-key",
    );
    expect(createdOrderCount).toBe(1);

    const repeatedCheckout = await app.inject({
      method: "POST",
      url: checkoutUrl,
      headers: { cookie: owner.cookie },
      payload: {},
    });
    expect(repeatedCheckout.statusCode).toBe(200);
    expect(repeatedCheckout.json().checkout).toEqual(checkout);
    expect(createdOrderCount).toBe(1);

    const cancelWhilePaying = await app.inject({
      method: "POST",
      url: `${subscriptionUrl}/${subscriptionId}/cancel`,
      headers: { cookie: owner.cookie },
    });
    expect(cancelWhilePaying.statusCode).toBe(409);
    expect(cancelWhilePaying.json()).toMatchObject({
      error: "payment_in_progress",
    });

    const sendWebhook = async (eventId: string, payload: unknown) => {
      webhookEventIds.push(eventId);
      const rawBody = JSON.stringify(payload);
      const signature = createHmac("sha256", "test-webhook-secret")
        .update(rawBody)
        .digest("hex");
      return app.inject({
        method: "POST",
        url: "/api/v1/payments/razorpay/webhook",
        headers: {
          "content-type": "application/json",
          "x-razorpay-event-id": eventId,
          "x-razorpay-signature": signature,
        },
        payload: rawBody,
      });
    };
    const capturedEvent = (order: typeof checkout, amount = order.amount) => ({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: `pay_${randomUUID()}`,
            order_id: order.orderId,
            amount,
            currency: order.currency,
            status: "captured",
            captured: true,
          },
        },
      },
    });

    const invalidSignature = await app.inject({
      method: "POST",
      url: "/api/v1/payments/razorpay/webhook",
      headers: {
        "content-type": "application/json",
        "x-razorpay-event-id": randomUUID(),
        "x-razorpay-signature": "invalid",
      },
      payload: JSON.stringify(capturedEvent(checkout)),
    });
    expect(invalidSignature.statusCode).toBe(400);

    const eventId = `evt_${randomUUID()}`;
    const capturedResponse = await sendWebhook(
      eventId,
      capturedEvent(checkout),
    );
    expect(capturedResponse.statusCode).toBe(200);
    expect(capturedResponse.json()).toMatchObject({
      received: true,
      duplicate: false,
    });
    const duplicateResponse = await sendWebhook(
      eventId,
      capturedEvent(checkout),
    );
    expect(duplicateResponse.statusCode).toBe(200);
    expect(duplicateResponse.json()).toMatchObject({
      received: true,
      duplicate: true,
    });

    const activatedSubscription = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscriptionId },
      select: {
        status: true,
        currentPeriodStartsAt: true,
        currentPeriodEndsAt: true,
      },
    });
    expect(activatedSubscription.status).toBe("ACTIVE");
    expect(activatedSubscription.currentPeriodStartsAt).toBeInstanceOf(Date);
    expect(
      activatedSubscription.currentPeriodEndsAt!.getTime(),
    ).toBeGreaterThan(activatedSubscription.currentPeriodStartsAt!.getTime());
    expect(
      await prisma.paymentTransaction.count({
        where: { subscriptionId, status: "CAPTURED" },
      }),
    ).toBe(1);
    const activeEntitlements = await app.inject({
      method: "GET",
      url: entitlementsUrl,
      headers: { cookie: owner.cookie },
    });
    expect(activeEntitlements.statusCode).toBe(200);
    expect(activeEntitlements.json().entitlements).toEqual([
      expect.objectContaining({
        key: "premium-reports",
        enabled: true,
        limit: null,
      }),
      expect.objectContaining({
        key: "team-seats",
        enabled: true,
        limit: 10,
      }),
    ]);

    const expiredPeriodEnd = new Date(Date.now() - 1_000);
    await prisma.subscription.update({
      where: { id: subscriptionId },
      data: {
        currentPeriodStartsAt: new Date(expiredPeriodEnd.getTime() - 86_400_000),
        currentPeriodEndsAt: expiredPeriodEnd,
      },
    });
    const expiredEntitlements = await app.inject({
      method: "GET",
      url: entitlementsUrl,
      headers: { cookie: owner.cookie },
    });
    expect(expiredEntitlements.json().entitlements).toEqual([
      expect.objectContaining({ key: "premium-reports", enabled: false }),
      expect.objectContaining({ key: "team-seats", enabled: false }),
    ]);

    const secondSubscriptionResponse = await app.inject({
      method: "POST",
      url: subscriptionUrl,
      headers: {
        cookie: owner.cookie,
        "idempotency-key": randomUUID(),
      },
      payload: { planId },
    });
    const secondSubscriptionId = secondSubscriptionResponse.json().subscription
      .id as string;
    const secondCheckoutResponse = await app.inject({
      method: "POST",
      url: `${subscriptionUrl}/${secondSubscriptionId}/checkout`,
      headers: { cookie: owner.cookie },
      payload: {},
    });
    const secondCheckout = secondCheckoutResponse.json().checkout as typeof checkout;
    const mismatchResponse = await sendWebhook(
      `evt_${randomUUID()}`,
      capturedEvent(secondCheckout, secondCheckout.amount + 1),
    );
    expect(mismatchResponse.statusCode).toBe(200);
    const stillPending = await prisma.subscription.findUniqueOrThrow({
      where: { id: secondSubscriptionId },
      select: { status: true },
    });
    expect(stillPending.status).toBe("PENDING");
  });

  it("renews paid subscriptions, lists payments, and cancels immediately", async () => {
    const owner = await signInUser();
    platformAdminEmails.add(owner.email);
    const stranger = await signInUser();
    const accountResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/users/me/billing-account",
      headers: { cookie: owner.cookie },
    });
    const billingAccountId = accountResponse.json().billingAccount.id as string;
    const product = await createProduct(owner.cookie);
    const planId = await createPlan(owner.cookie, product.id, "renewable");
    const feature = await app.inject({
      method: "POST",
      url: `/api/v1/admin/products/${product.id}/features`,
      headers: { cookie: owner.cookie },
      payload: { key: "reports", name: "Reports", type: "BOOLEAN" },
    });
    await app.inject({
      method: "PUT",
      url: `/api/v1/admin/products/${product.id}/plans/${planId}/features/${feature.json().feature.id}`,
      headers: { cookie: owner.cookie },
      payload: { limitValue: null },
    });
    const baseUrl = `/api/v1/billing-accounts/${billingAccountId}`;
    const created = await app.inject({
      method: "POST",
      url: `${baseUrl}/subscriptions`,
      headers: { cookie: owner.cookie, "idempotency-key": randomUUID() },
      payload: { planId },
    });
    const subscriptionId = created.json().subscription.id as string;
    const post = (action: "checkout" | "renew" | "cancel") =>
      app.inject({
        method: "POST",
        url: `${baseUrl}/subscriptions/${subscriptionId}/${action}`,
        headers: { cookie: owner.cookie },
      });
    const capture = async (orderId: string) => {
      const eventId = `evt_${randomUUID()}`;
      webhookEventIds.push(eventId);
      const rawBody = JSON.stringify({
        event: "payment.captured",
        payload: {
          payment: {
            entity: {
              id: `pay_${randomUUID()}`,
              order_id: orderId,
              amount: 1299,
              currency: "USD",
              status: "captured",
              captured: true,
            },
          },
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
    const subscription = () =>
      prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    const hasAccess = async (): Promise<boolean> => {
      const response = await app.inject({
        method: "GET",
        url: `${baseUrl}/entitlements?productKey=${product.key}`,
        headers: { cookie: owner.cookie },
      });
      return response.json().entitlements[0].enabled as boolean;
    };

    expect((await post("renew")).json().error).toBe(
      "subscription_not_renewable",
    );
    await capture((await post("checkout")).json().checkout.orderId);
    const first = await subscription();

    // Early renewal extends the paid time and keeps the current access.
    const renewal = await post("renew");
    expect(renewal.statusCode).toBe(201);
    expect((await post("renew")).json().checkout).toEqual(
      renewal.json().checkout,
    );
    await capture(renewal.json().checkout.orderId);
    const renewed = await subscription();
    expect(renewed.currentPeriodStartsAt).toEqual(first.currentPeriodStartsAt);
    expect(renewed.currentPeriodEndsAt!.getTime()).toBeGreaterThan(
      first.currentPeriodEndsAt!.getTime(),
    );
    const grants = await prisma.entitlement.findMany({
      where: { subscriptionId },
      orderBy: { startsAt: "asc" },
    });
    expect(grants).toHaveLength(2);
    expect(grants[1]!.startsAt).toEqual(first.currentPeriodEndsAt);
    expect(await hasAccess()).toBe(true);
    expect((await post("renew")).json().error).toBe("already_renewed");

    // Renewal after a lapse starts a new period from now.
    const lapsedAt = new Date(Date.now() - 1_000);
    await prisma.entitlement.deleteMany({ where: { subscriptionId } });
    await prisma.subscription.update({
      where: { id: subscriptionId },
      data: {
        currentPeriodStartsAt: new Date(lapsedAt.getTime() - 86_400_000),
        currentPeriodEndsAt: lapsedAt,
      },
    });
    expect(await hasAccess()).toBe(false);
    await capture((await post("renew")).json().checkout.orderId);
    expect(
      (await subscription()).currentPeriodStartsAt!.getTime(),
    ).toBeGreaterThan(lapsedAt.getTime());
    expect(await hasAccess()).toBe(true);

    const pending = await post("renew");
    const canceled = await post("cancel");
    expect(canceled.json().subscription.status).toBe("CANCELED");
    expect(await hasAccess()).toBe(false);
    expect((await post("renew")).json().error).toBe(
      "subscription_not_renewable",
    );

    // A payment that lands after cancellation is recorded but grants nothing.
    await capture(pending.json().checkout.orderId);
    expect((await subscription()).status).toBe("CANCELED");
    expect(await hasAccess()).toBe(false);

    const history = await app.inject({
      method: "GET",
      url: `${baseUrl}/payments?pageSize=3`,
      headers: { cookie: owner.cookie },
    });
    expect(history.json().payments).toHaveLength(3);
    const nextPage = await app.inject({
      method: "GET",
      url: `${baseUrl}/payments?cursor=${history.json().pagination.nextCursor}`,
      headers: { cookie: owner.cookie },
    });
    expect(nextPage.json().payments).toHaveLength(1);
    expect(
      [...history.json().payments, ...nextPage.json().payments].map(
        (payment: { status: string }) => payment.status,
      ),
    ).toEqual(["CAPTURED", "CAPTURED", "CAPTURED", "CAPTURED"]);
    const hidden = await app.inject({
      method: "GET",
      url: `${baseUrl}/payments`,
      headers: { cookie: stranger.cookie },
    });
    expect(hidden.statusCode).toBe(404);
  });

  it("meters usage idempotently and enforces subscription-period limits", async () => {
    const owner = await signInUser();
    platformAdminEmails.add(owner.email);
    const stranger = await signInUser();

    const accountResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/users/me/billing-account",
      headers: { cookie: owner.cookie },
    });
    const billingAccountId = accountResponse.json().billingAccount.id as string;
    const product = await createProduct(owner.cookie);
    const planId = await createPlan(owner.cookie, product.id, "metered");
    const featureResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/products/${product.id}/features`,
      headers: { cookie: owner.cookie },
      payload: {
        key: "api-requests",
        name: "API requests",
        type: "LIMIT",
      },
    });
    const featureId = featureResponse.json().feature.id as string;
    const booleanFeatureResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/products/${product.id}/features`,
      headers: { cookie: owner.cookie },
      payload: {
        key: "premium-reports",
        name: "Premium reports",
        type: "BOOLEAN",
      },
    });
    expect(booleanFeatureResponse.statusCode).toBe(201);

    const mappingResponse = await app.inject({
      method: "PUT",
      url: `/api/v1/admin/products/${product.id}/plans/${planId}/features/${featureId}`,
      headers: { cookie: owner.cookie },
      payload: { limitValue: 5 },
    });
    expect(mappingResponse.statusCode).toBe(200);

    const subscriptionUrl = `/api/v1/billing-accounts/${billingAccountId}/subscriptions`;
    const subscriptionResponse = await app.inject({
      method: "POST",
      url: subscriptionUrl,
      headers: {
        cookie: owner.cookie,
        "idempotency-key": randomUUID(),
      },
      payload: { planId },
    });
    const subscriptionId = subscriptionResponse.json().subscription.id as string;
    const checkoutResponse = await app.inject({
      method: "POST",
      url: `${subscriptionUrl}/${subscriptionId}/checkout`,
      headers: { cookie: owner.cookie },
      payload: {},
    });
    const checkout = checkoutResponse.json().checkout as {
      orderId: string;
      amount: number;
      currency: string;
    };
    const eventId = `evt_${randomUUID()}`;
    webhookEventIds.push(eventId);
    const webhookBody = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: `pay_${randomUUID()}`,
            order_id: checkout.orderId,
            amount: checkout.amount,
            currency: checkout.currency,
            status: "captured",
            captured: true,
          },
        },
      },
    });
    const webhookResponse = await app.inject({
      method: "POST",
      url: "/api/v1/payments/razorpay/webhook",
      headers: {
        "content-type": "application/json",
        "x-razorpay-event-id": eventId,
        "x-razorpay-signature": createHmac("sha256", "test-webhook-secret")
          .update(webhookBody)
          .digest("hex"),
      },
      payload: webhookBody,
    });
    expect(webhookResponse.statusCode).toBe(200);

    const usageUrl = `/api/v1/billing-accounts/${billingAccountId}/usage`;
    const query = `?productKey=${product.key}&featureKey=api-requests`;
    const unauthenticated = await app.inject({
      method: "GET",
      url: usageUrl + query,
    });
    expect(unauthenticated.statusCode).toBe(401);
    const inaccessible = await app.inject({
      method: "GET",
      url: usageUrl + query,
      headers: { cookie: stranger.cookie },
    });
    expect(inaccessible.statusCode).toBe(404);

    const firstKey = randomUUID();
    const firstUsage = await app.inject({
      method: "POST",
      url: usageUrl,
      headers: { cookie: owner.cookie, "idempotency-key": firstKey },
      payload: { productKey: product.key, featureKey: "api-requests", quantity: 1 },
    });
    expect(firstUsage.statusCode).toBe(201);
    const repeatedUsage = await app.inject({
      method: "POST",
      url: usageUrl,
      headers: { cookie: owner.cookie, "idempotency-key": firstKey },
      payload: { productKey: product.key, featureKey: "api-requests", quantity: 1 },
    });
    expect(repeatedUsage.statusCode).toBe(200);
    expect(repeatedUsage.json().usage.id).toBe(firstUsage.json().usage.id);

    const reusedKey = await app.inject({
      method: "POST",
      url: usageUrl,
      headers: { cookie: owner.cookie, "idempotency-key": firstKey },
      payload: { productKey: product.key, featureKey: "api-requests", quantity: 2 },
    });
    expect(reusedKey.statusCode).toBe(409);

    const concurrentRequests = await Promise.all(
      [randomUUID(), randomUUID()].map((idempotencyKey) =>
        app.inject({
          method: "POST",
          url: usageUrl,
          headers: {
            cookie: owner.cookie,
            "idempotency-key": idempotencyKey,
          },
          payload: {
            productKey: product.key,
            featureKey: "api-requests",
            quantity: 3,
          },
        }),
      ),
    );
    expect(concurrentRequests.map(({ statusCode }) => statusCode).sort()).toEqual([
      201, 409,
    ]);

    const currentUsage = await app.inject({
      method: "GET",
      url: usageUrl + query,
      headers: { cookie: owner.cookie },
    });
    expect(currentUsage.json()).toMatchObject({
      used: 4,
      limit: 5,
      remaining: 1,
    });

    const finalAllowedUsage = await app.inject({
      method: "POST",
      url: usageUrl,
      headers: { cookie: owner.cookie, "idempotency-key": randomUUID() },
      payload: { productKey: product.key, featureKey: "api-requests", quantity: 1 },
    });
    expect(finalAllowedUsage.statusCode).toBe(201);
    const overLimit = await app.inject({
      method: "POST",
      url: usageUrl,
      headers: { cookie: owner.cookie, "idempotency-key": randomUUID() },
      payload: { productKey: product.key, featureKey: "api-requests", quantity: 1 },
    });
    expect(overLimit.statusCode).toBe(409);
    expect(overLimit.json()).toMatchObject({
      error: "usage_limit_exceeded",
      used: 5,
      limit: 5,
    });

    const booleanUsage = await app.inject({
      method: "POST",
      url: usageUrl,
      headers: { cookie: owner.cookie, "idempotency-key": randomUUID() },
      payload: {
        productKey: product.key,
        featureKey: "premium-reports",
        quantity: 1,
      },
    });
    expect(booleanUsage.statusCode).toBe(409);
    expect(booleanUsage.json()).toMatchObject({ error: "feature_not_metered" });

    const expiredPeriodEnd = new Date(Date.now() - 1_000);
    await prisma.subscription.update({
      where: { id: subscriptionId },
      data: {
        currentPeriodStartsAt: new Date(expiredPeriodEnd.getTime() - 86_400_000),
        currentPeriodEndsAt: expiredPeriodEnd,
      },
    });
    const expiredUsage = await app.inject({
      method: "GET",
      url: usageUrl + query,
      headers: { cookie: owner.cookie },
    });
    expect(expiredUsage.statusCode).toBe(403);
    expect(expiredUsage.json()).toMatchObject({ error: "entitlement_not_active" });
  });

  it("allows organization owners to manage subscriptions and admins to read them", async () => {
    const owner = await signInUser();
    platformAdminEmails.add(owner.email);
    const admin = await signInUser();
    const stranger = await signInUser();

    const organizationResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { cookie: owner.cookie },
      payload: { name: "Subscription Test Organization" },
    });
    expect(organizationResponse.statusCode).toBe(201);
    const organization = organizationResponse.json().organization;
    organizationIds.push(organization.id as string);

    const adminUser = await prisma.user.findUniqueOrThrow({
      where: { email: admin.email },
      select: { id: true },
    });
    await prisma.organizationMembership.create({
      data: {
        organizationId: organization.id as string,
        userId: adminUser.id,
        role: "ADMIN",
      },
    });

    const accountResponse = await app.inject({
      method: "PUT",
      url: `/api/v1/organizations/${organization.id}/billing-account`,
      headers: { cookie: owner.cookie },
    });
    expect(accountResponse.statusCode).toBe(200);
    const billingAccountId = accountResponse.json().billingAccount.id as string;

    const product = await createProduct(owner.cookie);
    const planId = await createPlan(owner.cookie, product.id, "organization");
    const idempotencyKey = randomUUID();
    const subscriptionUrl = `/api/v1/billing-accounts/${billingAccountId}/subscriptions`;

    const adminCreate = await app.inject({
      method: "POST",
      url: subscriptionUrl,
      headers: {
        cookie: admin.cookie,
        "idempotency-key": idempotencyKey,
      },
      payload: { planId },
    });
    expect(adminCreate.statusCode).toBe(403);

    const strangerRead = await app.inject({
      method: "GET",
      url: subscriptionUrl,
      headers: { cookie: stranger.cookie },
    });
    expect(strangerRead.statusCode).toBe(404);

    const ownerCreate = await app.inject({
      method: "POST",
      url: subscriptionUrl,
      headers: {
        cookie: owner.cookie,
        "idempotency-key": idempotencyKey,
      },
      payload: { planId },
    });
    expect(ownerCreate.statusCode).toBe(201);

    const adminRead = await app.inject({
      method: "GET",
      url: subscriptionUrl,
      headers: { cookie: admin.cookie },
    });
    expect(adminRead.json().subscriptions).toHaveLength(1);

    const adminCancel = await app.inject({
      method: "POST",
      url: `${subscriptionUrl}/${ownerCreate.json().subscription.id}/cancel`,
      headers: { cookie: admin.cookie },
    });
    expect(adminCancel.statusCode).toBe(403);
  });
});
