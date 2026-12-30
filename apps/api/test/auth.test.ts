import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/lib/prisma.js";

describe("email authentication", () => {
  let app: ReturnType<typeof buildApp>;
  let email: string;

  beforeEach(() => {
    app = buildApp();
    email = `auth-${randomUUID()}@example.test`;
  });

  afterEach(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("registers an account and allows it to sign in", async () => {
    const requestHeaders = {
      origin: env.BETTER_AUTH_URL,
      host: new URL(env.BETTER_AUTH_URL).host,
    };
    const password = "Local-Test-Password-123!";

    const signUpResponse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-up/email",
      headers: requestHeaders,
      payload: {
        name: "CipherOcto Test User",
        email,
        password,
      },
    });

    expect(signUpResponse.statusCode).toBe(200);
    expect(signUpResponse.json().user.email).toBe(email);
    expect(signUpResponse.headers["set-cookie"]).toBeDefined();

    const signInResponse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-in/email",
      headers: requestHeaders,
      payload: {
        email,
        password,
      },
    });

    expect(signInResponse.statusCode).toBe(200);
    expect(signInResponse.json().user.email).toBe(email);
    expect(signInResponse.headers["set-cookie"]).toBeDefined();

    const invalidSignInResponse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-in/email",
      headers: requestHeaders,
      payload: {
        email,
        password: "incorrect-password",
      },
    });

    expect(invalidSignInResponse.statusCode).toBe(401);
  });
});
