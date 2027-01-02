import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/infrastructure/database/prisma.js";

const password = "Local-Grant-Test-123!";
const DAY_MS = 86_400_000;

describe("trial and grant API", () => {
  let app: ReturnType<typeof buildApp>;
  let adminEmail: string;
  let emails: string[];
  let admin: string;
  let customer: string;
  let billingAccountId: string;
  let productId: string;
  let productKey: string;
  let planId: string;

  const inject = (
    cookie: string,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    url: string,
    payload?: object,
  ) =>
    app.inject({
      method,
      url,
      headers: { cookie, "idempotency-key": randomUUID() },
      ...(payload ? { payload } : {}),
    });

  const signIn = async (email: string): Promise<string> => {
    emails.push(email);
    const headers = {
      origin: env.BETTER_AUTH_URL,
      host: new URL(env.BETTER_AUTH_URL).host,
    };
    await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-up/email",
      headers,
      payload: { name: "Grant Test User", email, password },
    });
    await prisma.user.update({
      where: { email },
      data: { emailVerified: true },
    });
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-in/email",
      headers,
      payload: { email, password },
    });
    const cookies = response.headers["set-cookie"];
    return (Array.isArray(cookies) ? cookies : [cookies])
      .filter((value): value is string => value !== undefined)
      .map((value) => value.split(";", 1)[0])
      .join("; ");
  };

  beforeEach(async () => {
    emails = [];
    adminEmail = `grant-admin-${randomUUID()}@example.test`;
    app = buildApp({ platformAdminEmails: new Set([adminEmail]) });
    admin = await signIn(adminEmail);
    customer = await signIn(`grant-${randomUUID()}@example.test`);
    billingAccountId = (
      await inject(customer, "PUT", "/api/v1/users/me/billing-account")
    ).json().billingAccount.id;

    productKey = `grant-${randomUUID()}`;
    productId = (
      await inject(admin, "POST", "/api/v1/admin/products", {
        key: productKey,
        name: "Grant Product",
      })
    ).json().product.id;
    const productUrl = `/api/v1/admin/products/${productId}`;
    await inject(admin, "PATCH", productUrl, { status: "ACTIVE" });
    planId = (
      await inject(admin, "POST", `${productUrl}/plans`, {
        key: "pro",
        name: "Pro",
        amountMinor: 49900,
        currencyCode: "INR",
        billingInterval: "MONTHLY",
      })
    ).json().plan.id;
    await inject(admin, "PATCH", `${productUrl}/plans/${planId}`, {
      status: "ACTIVE",
    });
    const featureId = (
      await inject(admin, "POST", `${productUrl}/features`, {
        key: "seats",
        name: "Seats",
        type: "LIMIT",
      })
    ).json().feature.id;
    await inject(
      admin,
      "PUT",
      `${productUrl}/plans/${planId}/features/${featureId}`,
      { limitValue: 5 },
    );
  });

  afterEach(async () => {
    await prisma.usageRecord.deleteMany({ where: { billingAccountId } });
    await prisma.accessGrant.deleteMany({ where: { billingAccountId } });
    await prisma.subscription.deleteMany({ where: { billingAccountId } });
    await prisma.billingAccount.deleteMany({
      where: { id: billingAccountId },
    });
    await prisma.plan.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const trialUrl = () =>
    `/api/v1/billing-accounts/${billingAccountId}/trials`;
  const grantsUrl = () =>
    `/api/v1/admin/billing-accounts/${billingAccountId}/entitlements`;
  const seats = async () => {
    const response = await inject(
      customer,
      "GET",
      `/api/v1/billing-accounts/${billingAccountId}/entitlements?productKey=${productKey}`,
    );
    return response.json().entitlements[0] as {
      enabled: boolean;
      limit: number | null;
    };
  };
  const grant = (limitValue: number) =>
    inject(admin, "POST", grantsUrl(), {
      productKey,
      features: [{ featureKey: "seats", limitValue }],
      expiresAt: new Date(Date.now() + DAY_MS).toISOString(),
      reason: "Support goodwill",
    });

  it("gives one 14-day trial per product, with usage limits", async () => {
    expect((await inject(admin, "POST", trialUrl(), { planId })).statusCode).toBe(
      404,
    );
    const response = await inject(customer, "POST", trialUrl(), { planId });
    expect(response.statusCode).toBe(201);
    const { startsAt, expiresAt } = response.json().trial;
    expect(Date.parse(expiresAt) - Date.parse(startsAt)).toBe(14 * DAY_MS);
    expect(await seats()).toMatchObject({ enabled: true, limit: 5 });

    const usage = await inject(
      customer,
      "POST",
      `/api/v1/billing-accounts/${billingAccountId}/usage`,
      { productKey, featureKey: "seats", quantity: 6 },
    );
    expect(usage.statusCode).not.toBe(201);

    const again = await inject(customer, "POST", trialUrl(), { planId });
    expect(again.json().error).toBe("trial_already_used");

    await prisma.entitlement.updateMany({
      where: { grant: { billingAccountId } },
      data: {
        startsAt: new Date(Date.now() - 2 * DAY_MS),
        expiresAt: new Date(Date.now() - DAY_MS),
      },
    });
    expect((await seats()).enabled).toBe(false);
  });

  it("refuses a trial to an account that has paid for the product", async () => {
    const created = await inject(
      customer,
      "POST",
      `/api/v1/billing-accounts/${billingAccountId}/subscriptions`,
      { planId },
    );
    await prisma.subscription.update({
      where: { id: created.json().subscription.id },
      data: {
        status: "CANCELED",
        canceledAt: new Date(),
        currentPeriodStartsAt: new Date(Date.now() - DAY_MS),
        currentPeriodEndsAt: new Date(Date.now() + DAY_MS),
      },
    });
    const response = await inject(customer, "POST", trialUrl(), { planId });
    expect(response.json().error).toBe("trial_not_available");
  });

  it("lets only platform admins grant, list, and revoke access", async () => {
    const payload = {
      productKey,
      features: [{ featureKey: "seats", limitValue: 20 }],
      expiresAt: new Date(Date.now() + DAY_MS).toISOString(),
      reason: "Self service",
    };
    expect(
      (await inject(customer, "POST", grantsUrl(), payload)).statusCode,
    ).toBe(403);
    expect((await inject(customer, "GET", grantsUrl())).statusCode).toBe(403);

    await inject(customer, "POST", trialUrl(), { planId });
    const created = await grant(20);
    expect(created.statusCode).toBe(201);
    expect(await seats()).toMatchObject({ enabled: true, limit: 20 });
    const list = await inject(admin, "GET", grantsUrl());
    expect(list.json().grants).toHaveLength(2);

    const grantUrl = `${grantsUrl()}/${created.json().grant.id}`;
    expect((await inject(customer, "DELETE", grantUrl)).statusCode).toBe(403);
    expect((await inject(admin, "DELETE", grantUrl)).statusCode).toBe(204);
    expect((await inject(admin, "DELETE", grantUrl)).statusCode).toBe(204);
    expect(await seats()).toMatchObject({ limit: 5 });
    expect(
      await prisma.auditLog.count({
        where: { action: "grant.revoked", targetId: created.json().grant.id },
      }),
    ).toBe(1);
  });
});
