import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/lib/prisma.js";

const password = "Local-Organization-Test-123!";

describe("organization API", () => {
  let app: ReturnType<typeof buildApp>;
  let emails: string[];
  let organizationIds: string[];

  beforeEach(() => {
    app = buildApp();
    emails = [];
    organizationIds = [];
  });

  afterEach(async () => {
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
    const email = `organization-${randomUUID()}@example.test`;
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
        name: "Organization Test User",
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

  it("requires authentication and rejects invalid organization input", async () => {
    const anonymousResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      payload: { name: "Example Organization" },
    });
    expect(anonymousResponse.statusCode).toBe(401);

    const { cookie } = await signInUser();
    const invalidResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { cookie },
      payload: { name: "  " },
    });
    expect(invalidResponse.statusCode).toBe(400);
  });

  it("creates an owner membership and restricts organization reads to members", async () => {
    const { cookie: ownerCookie, email: ownerEmail } = await signInUser();
    const createResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { cookie: ownerCookie },
      payload: { name: "CipherOcto Customer" },
    });

    expect(createResponse.statusCode).toBe(201);
    const created = createResponse.json();
    expect(created.organization.name).toBe("CipherOcto Customer");
    expect(created.role).toBe("OWNER");
    organizationIds.push(created.organization.id as string);

    const membership = await prisma.organizationMembership.findUnique({
      where: {
        organizationId_userId: {
          organizationId: created.organization.id as string,
          userId: (await prisma.user.findFirstOrThrow({
            where: { email: ownerEmail },
            select: { id: true },
          })).id,
        },
      },
    });
    expect(membership?.role).toBe("OWNER");

    const ownerOrganizationsResponse = await app.inject({
      method: "GET",
      url: "/api/v1/organizations",
      headers: { cookie: ownerCookie },
    });
    expect(ownerOrganizationsResponse.statusCode).toBe(200);
    expect(ownerOrganizationsResponse.json().organizations).toHaveLength(1);

    const { cookie: outsiderCookie } = await signInUser();
    const outsiderOrganizationsResponse = await app.inject({
      method: "GET",
      url: "/api/v1/organizations",
      headers: { cookie: outsiderCookie },
    });
    expect(outsiderOrganizationsResponse.json().organizations).toEqual([]);

    const outsiderReadResponse = await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${created.organization.id}`,
      headers: { cookie: outsiderCookie },
    });
    expect(outsiderReadResponse.statusCode).toBe(404);

    const ownerReadResponse = await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${created.organization.id}`,
      headers: { cookie: ownerCookie },
    });
    expect(ownerReadResponse.statusCode).toBe(200);
    expect(ownerReadResponse.json().role).toBe("OWNER");
  });
});
