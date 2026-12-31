import { createHash, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/lib/prisma.js";

const password = "Local-Organization-Test-123!";
const mailpitUrl = "http://127.0.0.1:8025";

type MailpitMessageSummary = {
  ID: string;
  To: Array<{ Address: string }>;
};

type MailpitMessageList = {
  messages: MailpitMessageSummary[];
};

type MailpitMessageDetail = {
  Text?: string;
  HTML?: string;
};

const waitForInvitationToken = async (email: string): Promise<string> => {
  const deadline = Date.now() + 10_000;

  while (Date.now() < deadline) {
    const listResponse = await fetch(`${mailpitUrl}/api/v1/messages`);
    if (!listResponse.ok) {
      throw new Error(`Mailpit returned HTTP ${listResponse.status}`);
    }

    const list = (await listResponse.json()) as MailpitMessageList;
    const messages = list.messages.filter((item) =>
      item.To.some((recipient) => recipient.Address === email),
    );

    for (const message of messages) {
      const detailResponse = await fetch(
        `${mailpitUrl}/api/v1/message/${encodeURIComponent(message.ID)}`,
      );
      if (!detailResponse.ok) {
        throw new Error(`Mailpit returned HTTP ${detailResponse.status}`);
      }

      const detail = (await detailResponse.json()) as MailpitMessageDetail;
      const text = `${detail.Text ?? ""}\n${detail.HTML ?? ""}`;
      const token = text.match(
        /invitation token to accept:\s*([A-Za-z0-9_-]{43})/i,
      )?.[1];
      if (token) {
        return token;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error("Timed out waiting for the invitation email in Mailpit");
};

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

  const signInUser = async (
    email = `organization-${randomUUID()}@example.test`,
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

  it("lists paginated members only for organization members", async () => {
    const { cookie: ownerCookie } = await signInUser();
    const createResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { cookie: ownerCookie },
      payload: { name: "Member List Organization" },
    });
    expect(createResponse.statusCode).toBe(201);
    const organizationId = createResponse.json().organization.id as string;
    organizationIds.push(organizationId);

    const firstMember = await signInUser();
    const secondMember = await signInUser();
    const memberUsers = await prisma.user.findMany({
      where: { email: { in: [firstMember.email, secondMember.email] } },
      select: { id: true },
    });
    await prisma.organizationMembership.createMany({
      data: memberUsers.map(({ id }) => ({
        organizationId,
        userId: id,
        role: "MEMBER" as const,
      })),
    });

    const firstPage = await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${organizationId}/members?pageSize=2`,
      headers: { cookie: ownerCookie },
    });
    expect(firstPage.statusCode).toBe(200);
    expect(firstPage.json().members).toHaveLength(2);
    expect(firstPage.json().pagination.pageSize).toBe(2);
    const nextCursor = firstPage.json().pagination.nextCursor as string;
    expect(nextCursor).toBeTruthy();

    const secondPage = await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${organizationId}/members?pageSize=2&cursor=${nextCursor}`,
      headers: { cookie: ownerCookie },
    });
    expect(secondPage.statusCode).toBe(200);
    expect(secondPage.json().members).toHaveLength(1);
    expect(secondPage.json().pagination.nextCursor).toBeNull();

    const invalidPageResponse = await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${organizationId}/members?pageSize=101`,
      headers: { cookie: ownerCookie },
    });
    expect(invalidPageResponse.statusCode).toBe(400);

    const { cookie: outsiderCookie } = await signInUser();
    const outsiderResponse = await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${organizationId}/members`,
      headers: { cookie: outsiderCookie },
    });
    expect(outsiderResponse.statusCode).toBe(404);
  });

  it("allows only owners to change non-owner roles", async () => {
    const owner = await signInUser();
    const createResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { cookie: owner.cookie },
      payload: { name: "Member Role Organization" },
    });
    expect(createResponse.statusCode).toBe(201);
    const organizationId = createResponse.json().organization.id as string;
    organizationIds.push(organizationId);

    const admin = await signInUser();
    const member = await signInUser();
    const users = await prisma.user.findMany({
      where: { email: { in: [admin.email, member.email] } },
      select: { id: true, email: true },
    });
    const adminUser = users.find(({ email }) => email === admin.email);
    const memberUser = users.find(({ email }) => email === member.email);
    if (!adminUser || !memberUser) {
      throw new Error("Test users were not created");
    }
    await prisma.organizationMembership.createMany({
      data: [
        { organizationId, userId: adminUser.id, role: "ADMIN" },
        { organizationId, userId: memberUser.id, role: "MEMBER" },
      ],
    });

    const adminRoleChange = await app.inject({
      method: "PATCH",
      url: `/api/v1/organizations/${organizationId}/members/${memberUser.id}/role`,
      headers: { cookie: admin.cookie },
      payload: { role: "ADMIN" },
    });
    expect(adminRoleChange.statusCode).toBe(403);

    const ownerRoleChange = await app.inject({
      method: "PATCH",
      url: `/api/v1/organizations/${organizationId}/members/${memberUser.id}/role`,
      headers: { cookie: owner.cookie },
      payload: { role: "ADMIN" },
    });
    expect(ownerRoleChange.statusCode).toBe(200);
    expect(ownerRoleChange.json().membership).toEqual({
      userId: memberUser.id,
      role: "ADMIN",
    });

    const ownerRoleDemotion = await app.inject({
      method: "PATCH",
      url: `/api/v1/organizations/${organizationId}/members/${memberUser.id}/role`,
      headers: { cookie: owner.cookie },
      payload: { role: "MEMBER" },
    });
    expect(ownerRoleDemotion.statusCode).toBe(200);

    const ownerSelfChange = await app.inject({
      method: "PATCH",
      url: `/api/v1/organizations/${organizationId}/members/${(await prisma.user.findUniqueOrThrow({
        where: { email: owner.email },
        select: { id: true },
      })).id}/role`,
      headers: { cookie: owner.cookie },
      payload: { role: "MEMBER" },
    });
    expect(ownerSelfChange.statusCode).toBe(409);

    const invalidRole = await app.inject({
      method: "PATCH",
      url: `/api/v1/organizations/${organizationId}/members/${memberUser.id}/role`,
      headers: { cookie: owner.cookie },
      payload: { role: "OWNER" },
    });
    expect(invalidRole.statusCode).toBe(400);
  });

  it("restricts member removal and prevents an ownerless organization", async () => {
    const owner = await signInUser();
    const createResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { cookie: owner.cookie },
      payload: { name: "Member Removal Organization" },
    });
    expect(createResponse.statusCode).toBe(201);
    const organizationId = createResponse.json().organization.id as string;
    organizationIds.push(organizationId);

    const admin = await signInUser();
    const secondAdmin = await signInUser();
    const regularMember = await signInUser();
    const leavingMember = await signInUser();
    const users = await prisma.user.findMany({
      where: {
        email: {
          in: [
            admin.email,
            secondAdmin.email,
            regularMember.email,
            leavingMember.email,
          ],
        },
      },
      select: { id: true, email: true },
    });
    const adminUser = users.find(({ email }) => email === admin.email);
    const secondAdminUser = users.find(
      ({ email }) => email === secondAdmin.email,
    );
    const regularMemberUser = users.find(
      ({ email }) => email === regularMember.email,
    );
    const leavingMemberUser = users.find(
      ({ email }) => email === leavingMember.email,
    );
    if (
      !adminUser ||
      !secondAdminUser ||
      !regularMemberUser ||
      !leavingMemberUser
    ) {
      throw new Error("Test users were not created");
    }
    await prisma.organizationMembership.createMany({
      data: [
        { organizationId, userId: adminUser.id, role: "ADMIN" },
        { organizationId, userId: secondAdminUser.id, role: "ADMIN" },
        { organizationId, userId: regularMemberUser.id, role: "MEMBER" },
        { organizationId, userId: leavingMemberUser.id, role: "MEMBER" },
      ],
    });

    const adminCannotRemoveAdmin = await app.inject({
      method: "DELETE",
      url: `/api/v1/organizations/${organizationId}/members/${secondAdminUser.id}`,
      headers: { cookie: admin.cookie },
    });
    expect(adminCannotRemoveAdmin.statusCode).toBe(403);

    const adminRemoveMember = await app.inject({
      method: "DELETE",
      url: `/api/v1/organizations/${organizationId}/members/${regularMemberUser.id}`,
      headers: { cookie: admin.cookie },
    });
    expect(adminRemoveMember.statusCode).toBe(204);

    const ownerCannotLeave = await app.inject({
      method: "DELETE",
      url: `/api/v1/organizations/${organizationId}/members/${(await prisma.user.findUniqueOrThrow({
        where: { email: owner.email },
        select: { id: true },
      })).id}`,
      headers: { cookie: owner.cookie },
    });
    expect(ownerCannotLeave.statusCode).toBe(409);

    const ownerRemoveAdmin = await app.inject({
      method: "DELETE",
      url: `/api/v1/organizations/${organizationId}/members/${adminUser.id}`,
      headers: { cookie: owner.cookie },
    });
    expect(ownerRemoveAdmin.statusCode).toBe(204);

    const memberLeaves = await app.inject({
      method: "DELETE",
      url: `/api/v1/organizations/${organizationId}/members/${leavingMemberUser.id}`,
      headers: { cookie: leavingMember.cookie },
    });
    expect(memberLeaves.statusCode).toBe(204);

    const removedMembership = await prisma.organizationMembership.findUnique({
      where: {
        organizationId_userId: {
          organizationId,
          userId: leavingMemberUser.id,
        },
      },
    });
    expect(removedMembership).toBeNull();
  });

  it("sends an invitation and accepts it only for the verified invited email", async () => {
    const { cookie: ownerCookie } = await signInUser();
    const createOrganizationResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { cookie: ownerCookie },
      payload: { name: "Invitation Test Organization" },
    });
    expect(createOrganizationResponse.statusCode).toBe(201);
    const organizationId = createOrganizationResponse.json().organization.id as string;
    organizationIds.push(organizationId);

    const inviteeEmail = `invitee-${randomUUID()}@example.test`;
    const inviteResponse = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${organizationId}/invitations`,
      headers: { cookie: ownerCookie },
      payload: { email: inviteeEmail },
    });
    expect(inviteResponse.statusCode).toBe(201);
    expect(inviteResponse.json().invitation).toMatchObject({
      email: inviteeEmail,
      role: "MEMBER",
    });

    const token = await waitForInvitationToken(inviteeEmail);
    expect(inviteResponse.body).not.toContain(token);

    const invitation = await prisma.organizationInvitation.findFirstOrThrow({
      where: { organizationId, email: inviteeEmail },
    });
    expect(invitation.tokenHash).toBe(
      createHash("sha256").update(token).digest("hex"),
    );
    expect(invitation.tokenHash).not.toBe(token);

    const { cookie: wrongUserCookie } = await signInUser();
    const wrongUserResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organization-invitations/accept",
      headers: { cookie: wrongUserCookie },
      payload: { token },
    });
    expect(wrongUserResponse.statusCode).toBe(404);

    const { cookie: inviteeCookie } = await signInUser(inviteeEmail);
    const acceptResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organization-invitations/accept",
      headers: { cookie: inviteeCookie },
      payload: { token },
    });
    expect(acceptResponse.statusCode).toBe(200);
    expect(acceptResponse.json()).toMatchObject({
      organizationId,
      role: "MEMBER",
    });

    const memberOrganizationsResponse = await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${organizationId}`,
      headers: { cookie: inviteeCookie },
    });
    expect(memberOrganizationsResponse.statusCode).toBe(200);
    expect(memberOrganizationsResponse.json().role).toBe("MEMBER");

    const replayResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organization-invitations/accept",
      headers: { cookie: inviteeCookie },
      payload: { token },
    });
    expect(replayResponse.statusCode).toBe(404);
  }, 15_000);

  it("restricts invitation creation to owners and admins with scoped role grants", async () => {
    const { cookie: ownerCookie } = await signInUser();
    const createOrganizationResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { cookie: ownerCookie },
      payload: { name: "Invitation Roles Organization" },
    });
    expect(createOrganizationResponse.statusCode).toBe(201);
    const organizationId = createOrganizationResponse.json().organization.id as string;
    organizationIds.push(organizationId);

    const member = await signInUser();
    const memberUser = await prisma.user.findUniqueOrThrow({
      where: { email: member.email },
      select: { id: true },
    });
    await prisma.organizationMembership.create({
      data: {
        organizationId,
        userId: memberUser.id,
        role: "MEMBER",
      },
    });
    const memberInviteResponse = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${organizationId}/invitations`,
      headers: { cookie: member.cookie },
      payload: { email: `target-${randomUUID()}@example.test` },
    });
    expect(memberInviteResponse.statusCode).toBe(403);

    await prisma.organizationMembership.update({
      where: {
        organizationId_userId: {
          organizationId,
          userId: memberUser.id,
        },
      },
      data: { role: "ADMIN" },
    });
    const adminInviteAdminResponse = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${organizationId}/invitations`,
      headers: { cookie: member.cookie },
      payload: {
        email: `admin-target-${randomUUID()}@example.test`,
        role: "ADMIN",
      },
    });
    expect(adminInviteAdminResponse.statusCode).toBe(403);

    const adminInviteMemberResponse = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${organizationId}/invitations`,
      headers: { cookie: member.cookie },
      payload: { email: `member-target-${randomUUID()}@example.test` },
    });
    expect(adminInviteMemberResponse.statusCode).toBe(201);

    const ownerInviteOwnerResponse = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${organizationId}/invitations`,
      headers: { cookie: ownerCookie },
      payload: {
        email: `owner-target-${randomUUID()}@example.test`,
        role: "OWNER",
      },
    });
    expect(ownerInviteOwnerResponse.statusCode).toBe(400);
  }, 15_000);

  it("rejects invitations from users outside the organization", async () => {
    const { cookie: ownerCookie } = await signInUser();
    const createOrganizationResponse = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { cookie: ownerCookie },
      payload: { name: "Private Invitation Organization" },
    });
    expect(createOrganizationResponse.statusCode).toBe(201);
    const organizationId = createOrganizationResponse.json().organization.id as string;
    organizationIds.push(organizationId);

    const outsider = await signInUser();
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${organizationId}/invitations`,
      headers: { cookie: outsider.cookie },
      payload: { email: `blocked-${randomUUID()}@example.test` },
    });
    expect(response.statusCode).toBe(404);
  });
});
