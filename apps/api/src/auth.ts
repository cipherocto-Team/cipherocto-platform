import { randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { env } from "./config/env.js";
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
  },
  advanced: {
    database: {
      generateId: () => randomUUID(),
    },
  },
});
