import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../../app/app.js";
import { env } from "../../../config/env.js";
import { prisma } from "../../../infrastructure/database/prisma.js";

const password = "Local-Profile-Test-123!";

describe("user profile API", () => {
  let app: ReturnType<typeof buildApp>;
  let emails: string[];

  beforeEach(() => {
    app = buildApp();
    emails = [];
  });

  afterEach(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const signInUser = async (): Promise<{ cookie: string; email: string }> => {
    const email = `profile-${randomUUID()}@example.test`;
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
        name: "Profile Test User",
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

  it("requires authentication for profile reads and updates", async () => {
    const getResponse = await app.inject({
      method: "GET",
      url: "/api/v1/users/me/profile",
    });
    expect(getResponse.statusCode).toBe(401);

    const patchResponse = await app.inject({
      method: "PATCH",
      url: "/api/v1/users/me/profile",
      payload: { locale: "en-US" },
    });
    expect(patchResponse.statusCode).toBe(401);
  });

  it("validates profile updates and only returns the signed-in user's profile", async () => {
    const firstUser = await signInUser();
    const secondUser = await signInUser();

    const initialProfile = await app.inject({
      method: "GET",
      url: "/api/v1/users/me/profile",
      headers: { cookie: firstUser.cookie },
    });
    expect(initialProfile.statusCode).toBe(200);
    expect(initialProfile.json()).toEqual({ profile: null });

    const invalidLocale = await app.inject({
      method: "PATCH",
      url: "/api/v1/users/me/profile",
      headers: { cookie: firstUser.cookie },
      payload: { locale: "not a locale" },
    });
    expect(invalidLocale.statusCode).toBe(400);

    const invalidTimeZone = await app.inject({
      method: "PATCH",
      url: "/api/v1/users/me/profile",
      headers: { cookie: firstUser.cookie },
      payload: { timeZone: "Not/A_Time_Zone" },
    });
    expect(invalidTimeZone.statusCode).toBe(400);

    const emptyUpdate = await app.inject({
      method: "PATCH",
      url: "/api/v1/users/me/profile",
      headers: { cookie: firstUser.cookie },
      payload: {},
    });
    expect(emptyUpdate.statusCode).toBe(400);

    const profileUpdate = await app.inject({
      method: "PATCH",
      url: "/api/v1/users/me/profile",
      headers: { cookie: firstUser.cookie },
      payload: { locale: "en-US", timeZone: "America/Los_Angeles" },
    });
    expect(profileUpdate.statusCode).toBe(200);
    expect(profileUpdate.json()).toEqual({
      profile: { locale: "en-US", timeZone: "America/Los_Angeles" },
    });

    const otherUserProfile = await app.inject({
      method: "GET",
      url: "/api/v1/users/me/profile",
      headers: { cookie: secondUser.cookie },
    });
    expect(otherUserProfile.json()).toEqual({ profile: null });

    const secondUserUpdate = await app.inject({
      method: "PATCH",
      url: "/api/v1/users/me/profile",
      headers: { cookie: secondUser.cookie },
      payload: { timeZone: "UTC" },
    });
    expect(secondUserUpdate.json()).toEqual({
      profile: { locale: null, timeZone: "UTC" },
    });

    const firstUserId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: firstUser.email },
        select: { id: true },
      })
    ).id;
    const firstUserProfile = await prisma.userProfile.findUniqueOrThrow({
      where: { userId: firstUserId },
    });
    expect(firstUserProfile).toMatchObject({
      locale: "en-US",
      timeZone: "America/Los_Angeles",
    });

    const clearLocale = await app.inject({
      method: "PATCH",
      url: "/api/v1/users/me/profile",
      headers: { cookie: firstUser.cookie },
      payload: { locale: null },
    });
    expect(clearLocale.json()).toEqual({
      profile: { locale: null, timeZone: "America/Los_Angeles" },
    });
  });
});
