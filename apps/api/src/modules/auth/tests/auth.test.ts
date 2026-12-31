import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../../app/app.js";
import { env } from "../../../config/env.js";
import { prisma } from "../../../infrastructure/database/prisma.js";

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

const mailpitUrl = "http://127.0.0.1:8025";

const waitForEmailUrl = async (
  email: string,
  pathFragment: string,
): Promise<URL> => {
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
      const emailUrl = text
        .match(/https?:\/\/[^\s"'<>]+/g)
        ?.map((candidate) => new URL(candidate))
        .find((candidate) =>
          candidate.pathname.includes(pathFragment),
        );

      if (emailUrl) {
        return emailUrl;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error("Timed out waiting for the expected email in Mailpit");
};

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

  it("registers, verifies, signs in, and resets an account", async () => {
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
    expect(signUpResponse.headers["set-cookie"]).toBeUndefined();

    const unverifiedSignInResponse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-in/email",
      headers: requestHeaders,
      payload: {
        email,
        password,
      },
    });
    expect(unverifiedSignInResponse.statusCode).toBe(403);

    const verificationUrl = await waitForEmailUrl(email, "/verify-email");
    const verificationResponse = await app.inject({
      method: "GET",
      url: `${verificationUrl.pathname}${verificationUrl.search}`,
      headers: requestHeaders,
    });
    expect(verificationResponse.statusCode).toBe(302);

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
    const signInCookie = signInResponse.headers["set-cookie"];
    const signInCookieHeader = (Array.isArray(signInCookie)
      ? signInCookie
      : [signInCookie]
    )
      .filter((cookie): cookie is string => cookie !== undefined)
      .map((cookie) => cookie.split(";", 1)[0])
      .join("; ");
    if (!signInCookieHeader) {
      throw new Error("Sign-in response did not contain a session cookie");
    }

    const resetRequestResponse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/request-password-reset",
      headers: requestHeaders,
      payload: {
        email,
        redirectTo: `${env.BETTER_AUTH_URL}/reset-password`,
      },
    });
    expect(resetRequestResponse.statusCode).toBe(200);

    const resetUrl = await waitForEmailUrl(email, "/reset-password");
    const resetToken =
      resetUrl.searchParams.get("token") ??
      resetUrl.pathname.match(/\/reset-password\/([^/]+)$/)?.[1];
    if (!resetToken) {
      throw new Error("Reset email did not contain a password reset token");
    }

    const newPassword = "Updated-Local-Password-456!";
    const resetResponse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/reset-password",
      headers: requestHeaders,
      payload: {
        newPassword,
        token: resetToken,
      },
    });
    expect(resetResponse.statusCode).toBe(200);

    const revokedSessionResponse = await app.inject({
      method: "GET",
      url: "/api/v1/auth/get-session",
      headers: {
        ...requestHeaders,
        cookie: signInCookieHeader,
      },
    });
    expect(revokedSessionResponse.statusCode).toBe(200);
    expect(revokedSessionResponse.json()).toBeNull();

    const oldPasswordSignInResponse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-in/email",
      headers: requestHeaders,
      payload: {
        email,
        password,
      },
    });
    expect(oldPasswordSignInResponse.statusCode).toBe(401);

    const newPasswordSignInResponse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/sign-in/email",
      headers: requestHeaders,
      payload: {
        email,
        password: newPassword,
      },
    });
    expect(newPasswordSignInResponse.statusCode).toBe(200);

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
  }, 15_000);
});
