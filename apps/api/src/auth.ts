import { randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { env } from "./config/env.js";
import { sendVerificationEmail as deliverVerificationEmail } from "./lib/mailer.js";
import { prisma } from "./lib/prisma.js";

export const auth = betterAuth({
  appName: "CipherOcto Core",
  baseURL: env.BETTER_AUTH_URL,
  basePath: "/api/v1/auth",
  secret: env.BETTER_AUTH_SECRET,
  database: prismaAdapter(prisma, {
    provider: "postgresql",
    transaction: true,
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    requireEmailVerification: true,
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: ({ user, url }) => {
      void deliverVerificationEmail(user.email, url).catch((error: unknown) => {
        console.error("Verification email delivery failed", error);
      });
      return Promise.resolve();
    },
  },
  advanced: {
    database: {
      generateId: () => randomUUID(),
    },
  },
});
