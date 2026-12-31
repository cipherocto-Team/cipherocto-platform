import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/lib/prisma.js";

const password = "Local-Subscription-Test-123!";

describe("subscription API", () => {
  let app: ReturnType<typeof buildApp>;
  let emails: string[];
  let organizationIds: string[];
  let platformAdminEmails: Set<string>;
  let productIds: string[];

  beforeEach(() => {
    platformAdminEmails = new Set();
    app = buildApp({ platformAdminEmails });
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
  ): Promise<string> => {
    const createResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/products/${productId}/plans`,
      headers: { cookie: adminCookie },
      payload: {
        key,
        name: `Subscription ${key}`,
        amountMinor: 1299,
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
