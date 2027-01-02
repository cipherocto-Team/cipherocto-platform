import { generateKeyPairSync, randomUUID, verify } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/infrastructure/database/prisma.js";

const password = "Local-Services-Test-123!";
const DAY_MS = 86_400_000;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

describe("platform service APIs", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  let app: ReturnType<typeof buildApp>;
  let emails: string[];
  let admin: string;
  let user: string;
  let other: string;
  let productId: string;
  let productKey: string;

  const call = (
    cookie: string,
    method: Method,
    url: string,
    payload?: object,
  ) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      headers: { cookie },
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
      payload: { name: "Services Test User", email, password },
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
    const adminEmail = `services-admin-${randomUUID()}@example.test`;
    app = buildApp({
      platformAdminEmails: new Set([adminEmail]),
      offlineSigningKey: privateKey,
    });
    admin = await signIn(adminEmail);
    user = await signIn(`services-${randomUUID()}@example.test`);
    other = await signIn(`services-${randomUUID()}@example.test`);

    productKey = `services-${randomUUID()}`;
    productId = (
      await call(admin, "POST", "/admin/products", {
        key: productKey,
        name: "Services Product",
      })
    ).json().product.id;
    const productUrl = `/admin/products/${productId}`;
    await call(admin, "PATCH", productUrl, { status: "ACTIVE" });
    const application = await call(admin, "POST", `${productUrl}/applications`, {
      key: "android",
      name: "Android",
    });
    await call(
      admin,
      "PATCH",
      `${productUrl}/applications/${application.json().application.id}`,
      { status: "ACTIVE" },
    );
  });

  afterEach(async () => {
    await prisma.analyticsEvent.deleteMany({ where: { productId } });
    await prisma.accessGrant.deleteMany({ where: { productId } });
    await prisma.billingAccount.deleteMany({
      where: { user: { email: { in: emails } } },
    });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const device = (installationId = randomUUID()) => ({
    productKey,
    applicationKey: "android",
    installationId,
    platform: "ANDROID",
  });

  it("registers, hides, and removes devices per user", async () => {
    const installation = device();
    const created = await call(user, "POST", "/users/me/devices", installation);
    expect(created.statusCode).toBe(201);
    const deviceId = created.json().device.id as string;
    expect(
      (await call(user, "POST", "/users/me/devices", installation)).statusCode,
    ).toBe(200);

    const tokenUrl = `/users/me/devices/${deviceId}/push-token`;
    const payload = { pushToken: `push-${randomUUID()}` };
    expect((await call(other, "PUT", tokenUrl, payload)).statusCode).toBe(404);
    expect((await call(user, "PUT", tokenUrl, payload)).statusCode).toBe(204);

    const list = await call(user, "GET", "/users/me/devices");
    expect(list.json().devices).toHaveLength(1);
    expect(list.body).not.toContain(payload.pushToken);
    expect(
      (await call(other, "GET", "/users/me/devices")).json().devices,
    ).toEqual([]);

    const url = `/users/me/devices/${deviceId}`;
    expect((await call(other, "DELETE", url)).statusCode).toBe(404);
    expect((await call(user, "DELETE", url)).statusCode).toBe(204);
    expect((await call(user, "PUT", tokenUrl, payload)).statusCode).toBe(409);
    const restored = await call(
      user,
      "POST",
      "/users/me/devices",
      installation,
    );
    expect(restored.statusCode).toBe(200);
    expect(restored.json().device.revokedAt).toBeNull();
  });

  it("limits active devices, counting parallel requests", async () => {
    const register = (installation = device()) =>
      call(user, "POST", "/users/me/devices", installation);
    const first = device();
    const firstId = (await register(first)).json().device.id as string;

    const results = await Promise.all(
      Array.from({ length: 6 }, () => register()),
    );
    expect(results.map((result) => result.statusCode).sort()).toEqual([
      201, 201, 201, 201, 409, 409,
    ]);
    expect((await register(first)).statusCode).toBe(200);
    expect(
      (await call(other, "POST", "/users/me/devices", device())).statusCode,
    ).toBe(201);

    await call(user, "DELETE", `/users/me/devices/${firstId}`);
    expect((await register()).statusCode).toBe(201);
    expect((await register(first)).json()).toEqual({
      error: "device_limit_reached",
      limit: 5,
    });
  });

  it("keeps notification preferences per user with marketing off", async () => {
    const url = "/users/me/notification-preferences";
    expect((await call(user, "GET", url)).json().preferences).toMatchObject({
      emailBilling: true,
      emailMarketing: false,
    });
    const updated = await call(user, "PATCH", url, { emailBilling: false });
    expect(updated.json().preferences.emailBilling).toBe(false);
    expect((await call(other, "GET", url)).json().preferences.emailBilling).toBe(
      true,
    );
    expect((await call(user, "PATCH", url, { sms: true })).statusCode).toBe(400);
  });

  it("serves public product configuration that only admins change", async () => {
    const url = `/admin/products/${productId}/config`;
    const config = { maxFileMb: 25, flags: { ocr: true } };
    expect((await call(user, "PUT", url, config)).statusCode).toBe(403);
    expect((await call(admin, "PUT", url, config)).statusCode).toBe(200);
    const read = await call("", "GET", `/products/${productKey}/config`);
    expect(read.json()).toEqual({ config });
  });

  it("stores events without a user and rejects personal data", async () => {
    const send = (properties: object) =>
      call(user, "POST", "/analytics/events", {
        productKey,
        applicationKey: "android",
        events: [
          {
            name: "pdf.merged",
            occurredAt: new Date().toISOString(),
            properties,
          },
        ],
      });
    expect((await send({ pages: 4 })).statusCode).toBe(202);
    expect((await send({ user_email: "x" })).statusCode).toBe(400);
    expect((await send({ note: "a@b.test" })).statusCode).toBe(400);
    expect(await prisma.analyticsEvent.count({ where: { productId } })).toBe(1);
  });

  it("issues a verifiable offline token that never outlives the access", async () => {
    const billingAccountId = (
      await call(user, "PUT", "/users/me/billing-account")
    ).json().billingAccount.id as string;
    await call(admin, "POST", `/admin/products/${productId}/features`, {
      key: "ocr",
      name: "OCR",
      type: "BOOLEAN",
    });
    const accessEnds = new Date(Date.now() + 2 * DAY_MS);
    await call(
      admin,
      "POST",
      `/admin/billing-accounts/${billingAccountId}/entitlements`,
      {
        productKey,
        features: [{ featureKey: "ocr", limitValue: null }],
        expiresAt: accessEnds.toISOString(),
        reason: "Offline test",
      },
    );
    const deviceId = (
      await call(user, "POST", "/users/me/devices", device())
    ).json().device.id as string;
    const url = `/entitlements/offline-token?billingAccountId=${billingAccountId}&productKey=${productKey}&deviceId=${deviceId}`;

    expect((await call(other, "GET", url)).statusCode).toBe(404);
    const response = await call(user, "GET", url);
    expect(response.statusCode).toBe(200);
    const [header, claims, signature] = response.json().token.split(".");
    expect(
      verify(
        null,
        Buffer.from(`${header}.${claims}`),
        publicKey,
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
    const decoded = JSON.parse(Buffer.from(claims, "base64url").toString());
    expect(decoded.exp - decoded.iat).toBe(14 * 86_400);
    expect(decoded.features).toEqual([
      {
        key: "ocr",
        enabled: true,
        limit: null,
        validUntil: Math.floor(accessEnds.getTime() / 1000),
      },
    ]);

    await call(user, "DELETE", `/users/me/devices/${deviceId}`);
    expect((await call(user, "GET", url)).statusCode).toBe(404);
  });
});
