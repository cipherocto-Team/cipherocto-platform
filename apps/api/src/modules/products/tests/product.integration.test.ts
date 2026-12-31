import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../../app/app.js";
import { env } from "../../../config/env.js";
import { prisma } from "../../../infrastructure/database/prisma.js";

const password = "Local-Product-Test-123!";

describe("product registry API", () => {
  let app: ReturnType<typeof buildApp>;
  let platformAdminEmails: Set<string>;
  let emails: string[];
  let productIds: string[];

  beforeEach(() => {
    platformAdminEmails = new Set();
    app = buildApp({ platformAdminEmails });
    emails = [];
    productIds = [];
  });

  afterEach(async () => {
    await prisma.product.deleteMany({
      where: { id: { in: productIds } },
    });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const signInUser = async (
    email = `product-${randomUUID()}@example.test`,
  ): Promise<{ cookie: string; email: string }> => {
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
        name: "Product Test User",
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

  it("protects registry mutations and exposes only active catalog records", async () => {
    const anonymousAdminRead = await app.inject({
      method: "GET",
      url: "/api/v1/admin/products",
    });
    expect(anonymousAdminRead.statusCode).toBe(401);

    const nonAdmin = await signInUser();
    const forbiddenResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/products",
      headers: { cookie: nonAdmin.cookie },
      payload: { key: "octo-flow", name: "OctoFlow" },
    });
    expect(forbiddenResponse.statusCode).toBe(403);

    const admin = await signInUser();
    platformAdminEmails.add(admin.email);

    const invalidProductResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/products",
      headers: { cookie: admin.cookie },
      payload: { key: "Bad Key", name: "Invalid Product" },
    });
    expect(invalidProductResponse.statusCode).toBe(400);

    const createProductResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/products",
      headers: { cookie: admin.cookie },
      payload: {
        key: "octo-flow",
        name: "OctoFlow",
        description: "Business workflow platform",
      },
    });
    expect(createProductResponse.statusCode).toBe(201);
    const product = createProductResponse.json().product;
    productIds.push(product.id as string);
    expect(product.status).toBe("DRAFT");

    const duplicateProductResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/products",
      headers: { cookie: admin.cookie },
      payload: { key: "octo-flow", name: "Duplicate" },
    });
    expect(duplicateProductResponse.statusCode).toBe(409);

    const secondProductResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/products",
      headers: { cookie: admin.cookie },
      payload: { key: "octo-books-ai", name: "OctoBooks AI" },
    });
    expect(secondProductResponse.statusCode).toBe(201);
    const secondProduct = secondProductResponse.json().product;
    productIds.push(secondProduct.id as string);

    const draftProductResponse = await app.inject({
      method: "GET",
      url: "/api/v1/products/octo-flow",
    });
    expect(draftProductResponse.statusCode).toBe(404);

    const createApplicationResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/products/${product.id}/applications`,
      headers: { cookie: admin.cookie },
      payload: {
        key: "web",
        name: "Web App",
      },
    });
    expect(createApplicationResponse.statusCode).toBe(201);
    const application = createApplicationResponse.json().application;
    expect(application.status).toBe("DRAFT");

    const activateApplicationTooSoon = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/products/${product.id}/applications/${application.id}`,
      headers: { cookie: admin.cookie },
      payload: { status: "ACTIVE" },
    });
    expect(activateApplicationTooSoon.statusCode).toBe(409);

    const activateProductResponse = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/products/${product.id}`,
      headers: { cookie: admin.cookie },
      payload: { status: "ACTIVE" },
    });
    expect(activateProductResponse.statusCode).toBe(200);
    expect(activateProductResponse.json().product.status).toBe("ACTIVE");

    const activateSecondProductResponse = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/products/${secondProduct.id}`,
      headers: { cookie: admin.cookie },
      payload: { status: "ACTIVE" },
    });
    expect(activateSecondProductResponse.statusCode).toBe(200);

    const activateApplicationResponse = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/products/${product.id}/applications/${application.id}`,
      headers: { cookie: admin.cookie },
      payload: { status: "ACTIVE" },
    });
    expect(activateApplicationResponse.statusCode).toBe(200);

    const publicProductResponse = await app.inject({
      method: "GET",
      url: "/api/v1/products/octo-flow",
    });
    expect(publicProductResponse.statusCode).toBe(200);
    expect(publicProductResponse.json().product).toMatchObject({
      key: "octo-flow",
      name: "OctoFlow",
      applications: [{ key: "web", name: "Web App" }],
    });

    const firstCatalogPage = await app.inject({
      method: "GET",
      url: "/api/v1/products?pageSize=1",
    });
    expect(firstCatalogPage.statusCode).toBe(200);
    expect(firstCatalogPage.json().products[0].key).toBe("octo-books-ai");
    const catalogCursor = firstCatalogPage.json().pagination.nextCursor as string;
    const secondCatalogPage = await app.inject({
      method: "GET",
      url: `/api/v1/products?pageSize=1&cursor=${catalogCursor}`,
    });
    expect(secondCatalogPage.json().products[0].key).toBe("octo-flow");

    const retireProductResponse = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/products/${product.id}`,
      headers: { cookie: admin.cookie },
      payload: { status: "RETIRED" },
    });
    expect(retireProductResponse.statusCode).toBe(200);

    const retiredProductResponse = await app.inject({
      method: "GET",
      url: "/api/v1/products/octo-flow",
    });
    expect(retiredProductResponse.statusCode).toBe(404);

    const catalogAfterRetirement = await app.inject({
      method: "GET",
      url: "/api/v1/products",
    });
    const visibleProductKeys = catalogAfterRetirement
      .json()
      .products.map((catalogProduct: { key: string }) => catalogProduct.key);
    expect(visibleProductKeys).toContain("octo-books-ai");
    expect(visibleProductKeys).not.toContain("octo-flow");
  });
});
