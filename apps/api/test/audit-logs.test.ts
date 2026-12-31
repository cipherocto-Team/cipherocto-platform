import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/infrastructure/database/prisma.js";

const password = "Local-Audit-Test-123!";

describe("audit log API", () => {
  let app: ReturnType<typeof buildApp>;
  let emails: string[];
  let organizationIds: string[];
  let adminEmail: string;

  beforeEach(() => {
    adminEmail = `audit-admin-${randomUUID()}@example.test`;
    app = buildApp({ platformAdminEmails: new Set([adminEmail]) });
    emails = [];
    organizationIds = [];
  });

  afterEach(async () => {
    await prisma.auditLog.deleteMany({
      where: { organizationId: { in: organizationIds } },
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

  const signInUser = async (
    email = `audit-${randomUUID()}@example.test`,
  ): Promise<{ cookie: string; userId: string }> => {
    emails.push(email);
    const headers = {
      origin: env.BETTER_AUTH_URL,
      host: new URL(env.BETTER_AUTH_URL).host,
    };
    await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-up/email",
      headers,
      payload: { name: "Audit Test User", email, password },
    });
    const user = await prisma.user.update({
      where: { email },
      data: { emailVerified: true },
    });
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-in/email",
      headers,
      payload: { email, password },
    });
    expect(response.statusCode).toBe(200);
    const cookies = response.headers["set-cookie"];
    const cookie = (Array.isArray(cookies) ? cookies : [cookies])
      .filter((value): value is string => value !== undefined)
      .map((value) => value.split(";", 1)[0])
      .join("; ");
    return { cookie, userId: user.id };
  };

  const createOrganization = async (cookie: string): Promise<string> => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { cookie },
      payload: { name: "Audited Organization" },
    });
    expect(response.statusCode).toBe(201);
    const id = response.json().organization.id as string;
    organizationIds.push(id);
    return id;
  };

  const get = (url: string, cookie?: string) =>
    app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });

  it("records actions newest first and limits who can read them", async () => {
    const owner = await signInUser();
    const admin = await signInUser();
    const member = await signInUser();
    const outsider = await signInUser();
    const organizationId = await createOrganization(owner.cookie);
    await prisma.organizationMembership.createMany({
      data: [
        { organizationId, userId: admin.userId, role: "ADMIN" },
        { organizationId, userId: member.userId, role: "MEMBER" },
      ],
    });
    const removal = await app.inject({
      method: "DELETE",
      url: `/api/v1/organizations/${organizationId}/members/${member.userId}`,
      headers: { cookie: owner.cookie },
    });
    expect(removal.statusCode).toBe(204);

    const url = `/api/v1/organizations/${organizationId}/audit-logs`;
    const firstPage = await get(`${url}?pageSize=1`, owner.cookie);
    expect(firstPage.statusCode).toBe(200);
    expect(firstPage.json().auditLogs).toMatchObject([
      {
        action: "member.removed",
        actorUserId: owner.userId,
        targetId: member.userId,
        metadata: { role: "MEMBER" },
      },
    ]);
    const secondPage = await get(
      `${url}?pageSize=1&cursor=${firstPage.json().pagination.nextCursor}`,
      admin.cookie,
    );
    expect(secondPage.json().auditLogs).toMatchObject([
      { action: "organization.created" },
    ]);
    expect(secondPage.json().pagination.nextCursor).toBeNull();

    expect((await get(url)).statusCode).toBe(401);
    expect((await get(url, member.cookie)).statusCode).toBe(404);
    expect((await get(url, outsider.cookie)).statusCode).toBe(404);
  });

  it("forbids regular members and restricts the platform log to admins", async () => {
    const owner = await signInUser();
    const member = await signInUser();
    const platformAdmin = await signInUser(adminEmail);
    const organizationId = await createOrganization(owner.cookie);
    await prisma.organizationMembership.create({
      data: { organizationId, userId: member.userId, role: "MEMBER" },
    });

    const organizationLog = await get(
      `/api/v1/organizations/${organizationId}/audit-logs`,
      member.cookie,
    );
    expect(organizationLog.statusCode).toBe(403);

    const url = `/api/v1/admin/audit-logs?organizationId=${organizationId}`;
    expect((await get(url, owner.cookie)).statusCode).toBe(403);
    const platformLog = await get(url, platformAdmin.cookie);
    expect(platformLog.statusCode).toBe(200);
    expect(platformLog.json().auditLogs).toHaveLength(1);
  });

  it("does not record an action that changed nothing", async () => {
    const owner = await signInUser();
    const organizationId = await createOrganization(owner.cookie);
    const response = await app.inject({
      method: "DELETE",
      url: `/api/v1/organizations/${organizationId}/members/${owner.userId}`,
      headers: { cookie: owner.cookie },
    });
    expect(response.statusCode).toBe(409);
    expect(await prisma.auditLog.count({ where: { organizationId } })).toBe(1);
  });
});
