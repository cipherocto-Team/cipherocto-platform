import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/infrastructure/database/prisma.js";

const password = "Local-Ownership-Test-123!";

type User = { cookie: string; id: string };

describe("organization settings, permissions and ownership", () => {
  let app: ReturnType<typeof buildApp>;
  let emails: string[];
  let organizationId: string;
  let owner: User;
  let admin: User;
  let member: User;
  let outsider: User;

  const signIn = async (): Promise<User> => {
    const email = `ownership-${randomUUID()}@example.test`;
    emails.push(email);
    const headers = {
      origin: env.BETTER_AUTH_URL,
      host: new URL(env.BETTER_AUTH_URL).host,
    };
    await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-up/email",
      headers,
      payload: { name: "Ownership Test User", email, password },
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
    const cookies = response.headers["set-cookie"];
    const cookie = (Array.isArray(cookies) ? cookies : [cookies])
      .filter((value): value is string => value !== undefined)
      .map((value) => value.split(";", 1)[0])
      .join("; ");
    return { cookie, id: user.id };
  };

  const call = (
    user: User,
    method: "GET" | "POST" | "PATCH",
    path: string,
    payload?: object,
  ) =>
    app.inject({
      method,
      url: `/api/v1/organizations/${organizationId}${path}`,
      headers: { cookie: user.cookie },
      ...(payload ? { payload } : {}),
    });
  const roleOf = async (user: User) =>
    (
      await prisma.organizationMembership.findUniqueOrThrow({
        where: {
          organizationId_userId: { organizationId, userId: user.id },
        },
      })
    ).role;

  beforeEach(async () => {
    app = buildApp();
    emails = [];
    [owner, admin, member, outsider] = [
      await signIn(),
      await signIn(),
      await signIn(),
      await signIn(),
    ];
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { cookie: owner.cookie },
      payload: { name: "Original Name" },
    });
    organizationId = response.json().organization.id;
    await prisma.organizationMembership.createMany({
      data: [
        { organizationId, userId: admin.id, role: "ADMIN" },
        { organizationId, userId: member.id, role: "MEMBER" },
      ],
    });
  });

  afterEach(async () => {
    await prisma.auditLog.deleteMany({ where: { organizationId } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("lets owners and admins rename the organization", async () => {
    const renamed = await call(admin, "PATCH", "", { name: "New Name" });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().organization.name).toBe("New Name");
    expect((await call(member, "PATCH", "", { name: "X" })).statusCode).toBe(
      403,
    );
    expect((await call(outsider, "PATCH", "", { name: "X" })).statusCode).toBe(
      404,
    );
    expect((await call(owner, "PATCH", "", { name: " " })).statusCode).toBe(
      400,
    );
  });

  it("reports roles and the caller's permissions to members only", async () => {
    const mine = await call(member, "GET", "/permissions/me");
    expect(mine.json()).toEqual({
      role: "MEMBER",
      permissions: ["organization.read", "members.read", "entitlements.read"],
    });
    expect((await call(member, "GET", "/roles")).json().roles).toHaveLength(3);
    expect((await call(outsider, "GET", "/roles")).statusCode).toBe(404);
    expect((await call(outsider, "GET", "/permissions/me")).statusCode).toBe(
      404,
    );
  });

  it("transfers ownership only from the owner to a member", async () => {
    const transfer = (from: User, to: User) =>
      call(from, "POST", "/transfer-ownership", { userId: to.id });
    expect((await transfer(admin, member)).statusCode).toBe(403);
    expect((await transfer(outsider, member)).statusCode).toBe(404);
    expect((await transfer(owner, outsider)).statusCode).toBe(404);
    expect((await transfer(owner, owner)).statusCode).toBe(409);

    expect((await transfer(owner, member)).statusCode).toBe(200);
    expect(await roleOf(member)).toBe("OWNER");
    expect(await roleOf(owner)).toBe("ADMIN");
    expect((await transfer(owner, admin)).statusCode).toBe(403);
  });

  it("keeps exactly one owner when two transfers race", async () => {
    const responses = await Promise.all(
      [admin, member].map((to) =>
        call(owner, "POST", "/transfer-ownership", { userId: to.id }),
      ),
    );
    expect(responses.filter(({ statusCode }) => statusCode === 200)).toHaveLength(
      1,
    );
    expect(
      await prisma.organizationMembership.count({
        where: { organizationId, role: "OWNER" },
      }),
    ).toBe(1);
  });
});
