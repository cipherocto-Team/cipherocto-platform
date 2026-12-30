import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/lib/prisma.js";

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

const waitForVerificationUrl = async (email: string): Promise<string> => {
  const deadline = Date.now() + 10_000;

  while (Date.now() < deadline) {
    const listResponse = await fetch(`${mailpitUrl}/api/v1/messages`);
    if (!listResponse.ok) {
      throw new Error(`Mailpit returned HTTP ${listResponse.status}`);
    }

    const list = (await listResponse.json()) as MailpitMessageList;
    const message = list.messages.find((item) =>
      item.To.some((recipient) => recipient.Address === email),
    );

    if (message) {
      const detailResponse = await fetch(
        `${mailpitUrl}/api/v1/message/${encodeURIComponent(message.ID)}`,
      );
      if (!detailResponse.ok) {
        throw new Error(`Mailpit returned HTTP ${detailResponse.status}`);
      }

      const detail = (await detailResponse.json()) as MailpitMessageDetail;
      const text = `${detail.Text ?? ""}\n${detail.HTML ?? ""}`;
      const verificationUrl = text
        .match(/https?:\/\/[^\s"'<>]+/g)
        ?.find((candidate) =>
          new URL(candidate).pathname.endsWith("/verify-email"),
        );

      if (verificationUrl) {
        return verificationUrl;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error("Timed out waiting for the verification email in Mailpit");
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

    const verificationUrl = new URL(await waitForVerificationUrl(email));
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
