import { createHash, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/infrastructure/database/prisma.js";

const password = "Local-Service-Auth-Test-123!";

describe("service authentication API", () => {
  let app: ReturnType<typeof buildApp>;
  let emails: string[];
  let platformAdminEmails: Set<string>;
  let productIds: string[];

  beforeEach(() => {
    platformAdminEmails = new Set();
    app = buildApp({ platformAdminEmails });
    emails = [];
    productIds = [];
  });

  afterEach(async () => {
    const users = await prisma.user.findMany({
      where: { email: { in: emails } },
      select: { id: true },
    });
    const userIds = users.map(({ id }) => id);
    const billingAccounts = await prisma.billingAccount.findMany({
      where: { userId: { in: userIds } },
      select: { id: true },
    });
    const billingAccountIds = billingAccounts.map(({ id }) => id);
    await prisma.usageRecord.deleteMany({
      where: { billingAccountId: { in: billingAccountIds } },
    });

    const subscriptions = await prisma.subscription.findMany({
      where: { requestedByUserId: { in: userIds } },
      select: { id: true },
    });
    const subscriptionIds = subscriptions.map(({ id }) => id);
    await prisma.entitlement.deleteMany({
      where: { subscriptionId: { in: subscriptionIds } },
    });
    await prisma.subscription.deleteMany({
      where: { id: { in: subscriptionIds } },
    });
    await prisma.billingAccount.deleteMany({
      where: { id: { in: billingAccountIds } },
    });

    const applications = await prisma.application.findMany({
      where: { productId: { in: productIds } },
      select: { id: true },
    });
    await prisma.serviceClient.deleteMany({
      where: { applicationId: { in: applications.map(({ id }) => id) } },
    });
    await prisma.plan.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.feature.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const signInUser = async (): Promise<{ cookie: string; email: string }> => {
    const email = `service-auth-${randomUUID()}@example.test`;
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
        name: "Service Auth Test User",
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

  const createActiveApplication = async () => {
    const key = `service-${randomUUID()}`;
    const product = await prisma.product.create({
      data: { key, name: "Service Auth Test Product", status: "ACTIVE" },
    });
    productIds.push(product.id);
    const application = await prisma.application.create({
      data: {
        productId: product.id,
        key: "backend",
        name: "Backend",
        status: "ACTIVE",
      },
    });
    return { product, application };
  };

  const createServiceClient = async (
    cookie: string,
    productId: string,
    applicationId: string,
    scopes: string[],
  ) => {
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/admin/products/${productId}/applications/${applicationId}/service-clients`,
      headers: { cookie },
      payload: { name: "Test backend", scopes },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as {
      serviceClient: { id: string; clientId: string };
      clientSecret: string;
    };
  };

  it("issues product-scoped tokens and authorizes usage and entitlement calls", async () => {
    const owner = await signInUser();
    platformAdminEmails.add(owner.email);
    const stranger = await signInUser();
    const { product, application } = await createActiveApplication();

    const billingAccountResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/users/me/billing-account",
      headers: { cookie: owner.cookie },
    });
    const billingAccountId = billingAccountResponse.json().billingAccount
      .id as string;
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: owner.email },
      select: { id: true },
    });
    const now = new Date();
    const periodStartsAt = new Date(now.getTime() - 60_000);
    const periodEndsAt = new Date(now.getTime() + 86_400_000);
    const plan = await prisma.plan.create({
      data: {
        productId: product.id,
        key: "metered",
        name: "Metered",
        amountMinor: 999,
        currencyCode: "USD",
        billingInterval: "MONTHLY",
        status: "ACTIVE",
      },
    });
    const feature = await prisma.feature.create({
      data: {
        productId: product.id,
        key: "api-requests",
        name: "API requests",
        type: "LIMIT",
      },
    });
    const subscription = await prisma.subscription.create({
      data: {
        billingAccountId,
        planId: plan.id,
        requestedByUserId: user.id,
        idempotencyKey: randomUUID(),
        amountMinor: 999,
        currencyCode: "USD",
        billingInterval: "MONTHLY",
        status: "ACTIVE",
        currentPeriodStartsAt: periodStartsAt,
        currentPeriodEndsAt: periodEndsAt,
      },
    });
    await prisma.entitlement.create({
      data: {
        subscriptionId: subscription.id,
        featureId: feature.id,
        limitValue: 5,
        startsAt: periodStartsAt,
        expiresAt: periodEndsAt,
      },
    });

    const clientUrl = `/api/v1/admin/products/${product.id}/applications/${application.id}/service-clients`;
    const unauthorizedCreate = await app.inject({
      method: "POST",
      url: clientUrl,
      headers: { cookie: stranger.cookie },
      payload: { name: "Unauthorized", scopes: ["usage:write"] },
    });
    expect(unauthorizedCreate.statusCode).toBe(403);

    const created = await createServiceClient(owner.cookie, product.id, application.id, [
      "entitlements:read",
      "usage:read",
      "usage:write",
    ]);
    const storedClient = await prisma.serviceClient.findUniqueOrThrow({
      where: { id: created.serviceClient.id },
      select: { secretHash: true },
    });
    expect(storedClient.secretHash).not.toBe(created.clientSecret);

    const listedClients = await app.inject({
      method: "GET",
      url: clientUrl,
      headers: { cookie: owner.cookie },
    });
    expect(listedClients.statusCode).toBe(200);
    expect(JSON.stringify(listedClients.json())).not.toContain(
      created.clientSecret,
    );
    expect(JSON.stringify(listedClients.json())).not.toContain("secretHash");

    const invalidClient = await app.inject({
      method: "POST",
      url: "/api/v1/auth/service-token",
      payload: {
        clientId: created.serviceClient.clientId,
        clientSecret: `${created.clientSecret}-invalid`,
      },
    });
    expect(invalidClient.statusCode).toBe(401);

    const tokenResponse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/service-token",
      payload: {
        clientId: created.serviceClient.clientId,
        clientSecret: created.clientSecret,
      },
    });
    expect(tokenResponse.statusCode).toBe(200);
    const token = tokenResponse.json().accessToken as string;
    const storedToken = await prisma.serviceAccessToken.findUniqueOrThrow({
      where: {
        tokenHash: createHash("sha256").update(token).digest("hex"),
      },
    });
    expect(storedToken.tokenHash).not.toBe(token);
    expect(storedToken.scopes).toEqual([
      "entitlements:read",
      "usage:read",
      "usage:write",
    ]);
    expect(storedToken.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(storedToken.expiresAt.getTime()).toBeLessThan(
      Date.now() + 16 * 60 * 1_000,
    );

    const usageUrl = `/api/v1/billing-accounts/${billingAccountId}/usage`;
    const recordUsage = await app.inject({
      method: "POST",
      url: usageUrl,
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": randomUUID(),
      },
      payload: {
        productKey: product.key,
        featureKey: feature.key,
        quantity: 3,
      },
    });
    expect(recordUsage.statusCode).toBe(201);

    const usageSummary = await app.inject({
      method: "GET",
      url: `${usageUrl}?productKey=${product.key}&featureKey=${feature.key}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(usageSummary.statusCode).toBe(200);
    expect(usageSummary.json()).toMatchObject({ used: 3, limit: 5, remaining: 2 });

    const entitlements = await app.inject({
      method: "GET",
      url: `/api/v1/billing-accounts/${billingAccountId}/entitlements?productKey=${product.key}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(entitlements.statusCode).toBe(200);
    expect(entitlements.json().entitlements).toEqual([
      expect.objectContaining({
        key: feature.key,
        enabled: true,
        limit: 5,
      }),
    ]);

    const narrowerTokenResponse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/service-token",
      payload: {
        clientId: created.serviceClient.clientId,
        clientSecret: created.clientSecret,
        scopes: ["usage:read"],
      },
    });
    expect(narrowerTokenResponse.statusCode).toBe(200);
    const narrowerToken = narrowerTokenResponse.json().accessToken as string;
    const insufficientScope = await app.inject({
      method: "POST",
      url: usageUrl,
      headers: {
        authorization: `Bearer ${narrowerToken}`,
        "idempotency-key": randomUUID(),
      },
      payload: {
        productKey: product.key,
        featureKey: feature.key,
        quantity: 1,
      },
    });
    expect(insufficientScope.statusCode).toBe(403);
    expect(insufficientScope.json()).toMatchObject({ error: "insufficient_scope" });

    const otherProductKey = `other-${randomUUID()}`;
    const otherProduct = await prisma.product.create({
      data: {
        key: otherProductKey,
        name: "Other Product",
        status: "ACTIVE",
      },
    });
    productIds.push(otherProduct.id);
    const productMismatch = await app.inject({
      method: "GET",
      url: `${usageUrl}?productKey=${otherProduct.key}&featureKey=${feature.key}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(productMismatch.statusCode).toBe(403);
    expect(productMismatch.json()).toMatchObject({
      error: "product_scope_mismatch",
    });
  });

  it("rejects expired and revoked service tokens", async () => {
    const owner = await signInUser();
    platformAdminEmails.add(owner.email);
    const { product, application } = await createActiveApplication();
    const created = await createServiceClient(
      owner.cookie,
      product.id,
      application.id,
      ["usage:read"],
    );
    const unauthorizedScope = await app.inject({
      method: "POST",
      url: "/api/v1/auth/service-token",
      payload: {
        clientId: created.serviceClient.clientId,
        clientSecret: created.clientSecret,
        scopes: ["usage:write"],
      },
    });
    expect(unauthorizedScope.statusCode).toBe(400);
    expect(unauthorizedScope.json()).toMatchObject({ error: "invalid_scope" });

    const issueToken = () =>
      app.inject({
        method: "POST",
        url: "/api/v1/auth/service-token",
        payload: {
          clientId: created.serviceClient.clientId,
          clientSecret: created.clientSecret,
        },
      });
    const firstTokenResponse = await issueToken();
    const firstToken = firstTokenResponse.json().accessToken as string;
    await prisma.serviceAccessToken.update({
      where: {
        tokenHash: createHash("sha256").update(firstToken).digest("hex"),
      },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });

    const billingAccountId = randomUUID();
    const usageUrl = `/api/v1/billing-accounts/${billingAccountId}/usage?productKey=${product.key}&featureKey=api-requests`;
    const expiredToken = await app.inject({
      method: "GET",
      url: usageUrl,
      headers: { authorization: `Bearer ${firstToken}` },
    });
    expect(expiredToken.statusCode).toBe(401);

    const secondTokenResponse = await issueToken();
    const secondToken = secondTokenResponse.json().accessToken as string;
    const selfRevoke = await app.inject({
      method: "POST",
      url: "/api/v1/auth/service-token/revoke",
      headers: { authorization: `Bearer ${secondToken}` },
    });
    expect(selfRevoke.statusCode).toBe(204);
    const selfRevokedToken = await app.inject({
      method: "GET",
      url: usageUrl,
      headers: { authorization: `Bearer ${secondToken}` },
    });
    expect(selfRevokedToken.statusCode).toBe(401);

    const thirdTokenResponse = await issueToken();
    const thirdToken = thirdTokenResponse.json().accessToken as string;
    const revokeResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/products/${product.id}/applications/${application.id}/service-clients/${created.serviceClient.id}/revoke`,
      headers: { cookie: owner.cookie },
    });
    expect(revokeResponse.statusCode).toBe(200);

    const revokedToken = await app.inject({
      method: "GET",
      url: usageUrl,
      headers: { authorization: `Bearer ${thirdToken}` },
    });
    expect(revokedToken.statusCode).toBe(401);
    expect(revokedToken.json()).toMatchObject({
      error: "invalid_service_token",
    });
    const revokedClientTokenRequest = await issueToken();
    expect(revokedClientTokenRequest.statusCode).toBe(401);
    expect(revokedClientTokenRequest.json()).toMatchObject({
      error: "invalid_client",
    });
  });
});
