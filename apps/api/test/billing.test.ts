import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/infrastructure/database/prisma.js";

const password = "Local-Billing-Test-123!";

describe("billing foundation API", () => {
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

    await prisma.plan.deleteMany({
      where: { productId: { in: productIds } },
    });
    await prisma.product.deleteMany({
      where: { id: { in: productIds } },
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
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const signInUser = async (): Promise<{ cookie: string; email: string }> => {
    const email = `billing-${randomUUID()}@example.test`;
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
        name: "Billing Test User",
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

  it("creates an idempotent personal billing account for only its owner", async () => {
    const anonymousResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/users/me/billing-account",
    });
    expect(anonymousResponse.statusCode).toBe(401);

    const firstUser = await signInUser();
    const secondUser = await signInUser();

    const missingAccount = await app.inject({
      method: "GET",
      url: "/api/v1/users/me/billing-account",
      headers: { cookie: firstUser.cookie },
    });
    expect(missingAccount.json()).toEqual({ billingAccount: null });

    const unexpectedInput = await app.inject({
      method: "PUT",
      url: "/api/v1/users/me/billing-account",
      headers: { cookie: firstUser.cookie },
      payload: { userId: secondUser.email },
    });
    expect(unexpectedInput.statusCode).toBe(400);

    const createResponse = await app.inject({
      method: "PUT",
      url: "/api/v1/users/me/billing-account",
      headers: { cookie: firstUser.cookie },
    });
    expect(createResponse.statusCode).toBe(200);
    expect(createResponse.json().billingAccount.type).toBe("PERSONAL");

    const repeatedCreate = await app.inject({
      method: "PUT",
      url: "/api/v1/users/me/billing-account",
      headers: { cookie: firstUser.cookie },
    });
    expect(repeatedCreate.json().billingAccount.id).toBe(
      createResponse.json().billingAccount.id,
    );

    const otherUserAccount = await app.inject({
      method: "GET",
      url: "/api/v1/users/me/billing-account",
      headers: { cookie: secondUser.cookie },
    });
    expect(otherUserAccount.json()).toEqual({ billingAccount: null });
  });

  it("restricts organization billing access by membership role", async () => {
    const owner = await signInUser();
    const admin = await signInUser();
    const stranger = await signInUser();

    const organizationResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { cookie: owner.cookie },
      payload: { name: "Billing Test Organization" },
    });
    expect(organizationResponse.statusCode).toBe(201);
    const organization = organizationResponse.json().organization;
    organizationIds.push(organization.id as string);

    await expect(
      prisma.billingAccount.create({
        data: {
          type: "PERSONAL",
          organizationId: organization.id as string,
        },
      }),
    ).rejects.toThrow();

    const strangerRead = await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${organization.id}/billing-account`,
      headers: { cookie: stranger.cookie },
    });
    expect(strangerRead.statusCode).toBe(404);

    const adminUser = await prisma.user.findUniqueOrThrow({
      where: { email: admin.email },
      select: { id: true },
    });
    await prisma.organizationMembership.create({
      data: {
        organizationId: organization.id as string,
        userId: adminUser.id,
        role: "MEMBER",
      },
    });

    const memberRead = await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${organization.id}/billing-account`,
      headers: { cookie: admin.cookie },
    });
    expect(memberRead.statusCode).toBe(403);

    await prisma.organizationMembership.update({
      where: {
        organizationId_userId: {
          organizationId: organization.id as string,
          userId: adminUser.id,
        },
      },
      data: { role: "ADMIN" },
    });

    const adminCreate = await app.inject({
      method: "PUT",
      url: `/api/v1/organizations/${organization.id}/billing-account`,
      headers: { cookie: admin.cookie },
    });
    expect(adminCreate.statusCode).toBe(403);

    const ownerCreate = await app.inject({
      method: "PUT",
      url: `/api/v1/organizations/${organization.id}/billing-account`,
      headers: { cookie: owner.cookie },
    });
    expect(ownerCreate.statusCode).toBe(200);
    expect(ownerCreate.json().billingAccount.type).toBe("ORGANIZATION");

    const adminRead = await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${organization.id}/billing-account`,
      headers: { cookie: admin.cookie },
    });
    expect(adminRead.json().billingAccount.id).toBe(
      ownerCreate.json().billingAccount.id,
    );

    await prisma.organizationMembership.update({
      where: {
        organizationId_userId: {
          organizationId: organization.id as string,
          userId: adminUser.id,
        },
      },
      data: { role: "MEMBER" },
    });
    const asMember = (url: string) =>
      app.inject({
        method: "GET",
        url: `/api/v1${url}`,
        headers: { cookie: admin.cookie },
      });
    const { billingAccountId } = (
      await asMember(`/organizations/${organization.id}`)
    ).json();
    expect(billingAccountId).toBe(ownerCreate.json().billingAccount.id);
    // Passing authorization, the request fails only on the unknown product.
    const entitlements = await asMember(
      `/billing-accounts/${billingAccountId}/entitlements?productKey=missing`,
    );
    expect(entitlements.json().error).toBe("product_not_found");
    const usage = await asMember(
      `/billing-accounts/${billingAccountId}/usage?productKey=missing&featureKey=missing`,
    );
    expect(usage.statusCode).not.toBe(403);
    const billing = await asMember(
      `/organizations/${organization.id}/billing-account`,
    );
    expect(billing.statusCode).toBe(403);
  });

  it("publishes active product plans and locks active plan prices", async () => {
    const admin = await signInUser();
    platformAdminEmails.add(admin.email);
    const nonAdmin = await signInUser();

    const productResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/products",
      headers: { cookie: admin.cookie },
      payload: { key: "billing-test-product", name: "Billing Test Product" },
    });
    expect(productResponse.statusCode).toBe(201);
    const productId = productResponse.json().product.id as string;
    productIds.push(productId);

    await expect(
      prisma.plan.create({
        data: {
          productId,
          key: "invalid-price",
          name: "Invalid Price",
          amountMinor: -1,
          currencyCode: "USD",
          billingInterval: "MONTHLY",
        },
      }),
    ).rejects.toThrow();

    const forbiddenPlanCreate = await app.inject({
      method: "POST",
      url: `/api/v1/admin/products/${productId}/plans`,
      headers: { cookie: nonAdmin.cookie },
      payload: {
        key: "pro",
        name: "Pro",
        amountMinor: 999,
        currencyCode: "USD",
        billingInterval: "MONTHLY",
      },
    });
    expect(forbiddenPlanCreate.statusCode).toBe(403);

    const invalidAmount = await app.inject({
      method: "POST",
      url: `/api/v1/admin/products/${productId}/plans`,
      headers: { cookie: admin.cookie },
      payload: {
        key: "pro",
        name: "Pro",
        amountMinor: -1,
        currencyCode: "USD",
        billingInterval: "MONTHLY",
      },
    });
    expect(invalidAmount.statusCode).toBe(400);

    const invalidCurrency = await app.inject({
      method: "POST",
      url: `/api/v1/admin/products/${productId}/plans`,
      headers: { cookie: admin.cookie },
      payload: {
        key: "pro",
        name: "Pro",
        amountMinor: 999,
        currencyCode: "US",
        billingInterval: "MONTHLY",
      },
    });
    expect(invalidCurrency.statusCode).toBe(400);

    const createPlan = async (key: string, amountMinor: number) =>
      app.inject({
        method: "POST",
        url: `/api/v1/admin/products/${productId}/plans`,
        headers: { cookie: admin.cookie },
        payload: {
          key,
          name: key,
          amountMinor,
          currencyCode: "usd",
          billingInterval: "MONTHLY",
        },
      });

    const proResponse = await createPlan("pro", 999);
    expect(proResponse.statusCode).toBe(201);
    const proPlan = proResponse.json().plan;
    expect(proPlan.currencyCode).toBe("USD");
    expect(proPlan.status).toBe("DRAFT");

    const duplicatePlan = await createPlan("pro", 1999);
    expect(duplicatePlan.statusCode).toBe(409);

    const teamResponse = await createPlan("team", 2000);
    expect(teamResponse.statusCode).toBe(201);
    const teamPlan = teamResponse.json().plan;

    const draftProductCatalog = await app.inject({
      method: "GET",
      url: "/api/v1/products/billing-test-product/plans",
    });
    expect(draftProductCatalog.statusCode).toBe(404);

    const activatePlanTooSoon = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/products/${productId}/plans/${proPlan.id}`,
      headers: { cookie: admin.cookie },
      payload: { status: "ACTIVE" },
    });
    expect(activatePlanTooSoon.statusCode).toBe(409);

    const activateProduct = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/products/${productId}`,
      headers: { cookie: admin.cookie },
      payload: { status: "ACTIVE" },
    });
    expect(activateProduct.statusCode).toBe(200);

    for (const plan of [proPlan, teamPlan]) {
      const activatePlan = await app.inject({
        method: "PATCH",
        url: `/api/v1/admin/products/${productId}/plans/${plan.id}`,
        headers: { cookie: admin.cookie },
        payload: { status: "ACTIVE" },
      });
      expect(activatePlan.statusCode).toBe(200);
    }

    const changeActivePrice = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/products/${productId}/plans/${proPlan.id}`,
      headers: { cookie: admin.cookie },
      payload: { amountMinor: 1000 },
    });
    expect(changeActivePrice.statusCode).toBe(409);

    const reactivateAsDraft = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/products/${productId}/plans/${proPlan.id}`,
      headers: { cookie: admin.cookie },
      payload: { status: "DRAFT" },
    });
    expect(reactivateAsDraft.statusCode).toBe(409);

    const firstPage = await app.inject({
      method: "GET",
      url: "/api/v1/products/billing-test-product/plans?pageSize=1",
    });
    expect(firstPage.statusCode).toBe(200);
    expect(firstPage.json().plans[0]).toMatchObject({
      key: "pro",
      amountMinor: 999,
      currencyCode: "USD",
      billingInterval: "MONTHLY",
    });

    const cursor = firstPage.json().pagination.nextCursor as string;
    const secondPage = await app.inject({
      method: "GET",
      url: `/api/v1/products/billing-test-product/plans?pageSize=1&cursor=${cursor}`,
    });
    expect(secondPage.json().plans[0].key).toBe("team");

    const retireTeamPlan = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/products/${productId}/plans/${teamPlan.id}`,
      headers: { cookie: admin.cookie },
      payload: { status: "RETIRED" },
    });
    expect(retireTeamPlan.statusCode).toBe(200);

    const publicPlansAfterRetirement = await app.inject({
      method: "GET",
      url: "/api/v1/products/billing-test-product/plans",
    });
    expect(publicPlansAfterRetirement.json().plans).toHaveLength(1);
    expect(publicPlansAfterRetirement.json().plans[0].key).toBe("pro");
  });
});
