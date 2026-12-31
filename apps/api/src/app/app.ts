import Fastify, { type FastifyInstance } from "fastify";
import { env } from "../config/env.js";
import {
  createRazorpayGateway,
  type RazorpayGateway,
} from "../infrastructure/payments/razorpay.js";
import { registerModules } from "./register-modules.js";

export type AppOptions = {
  platformAdminEmails?: ReadonlySet<string>;
  razorpayGateway?: RazorpayGateway;
};

export const buildApp = (options: AppOptions = {}): FastifyInstance => {
  const app = Fastify({
    logger: {
      redact: {
        paths: ["req.url"],
        censor: "[REDACTED]",
      },
    },
  });

  app.get("/health", async () => ({ status: "ok" }));

  const platformAdminEmails =
    options.platformAdminEmails ?? new Set(env.PLATFORM_ADMIN_EMAILS);
  const razorpayGateway =
    options.razorpayGateway ??
    createRazorpayGateway({
      ...(env.RAZORPAY_KEY_ID ? { keyId: env.RAZORPAY_KEY_ID } : {}),
      ...(env.RAZORPAY_KEY_SECRET
        ? { keySecret: env.RAZORPAY_KEY_SECRET }
        : {}),
      ...(env.RAZORPAY_WEBHOOK_SECRET
        ? { webhookSecret: env.RAZORPAY_WEBHOOK_SECRET }
        : {}),
    });

  registerModules(app, { platformAdminEmails, razorpayGateway });
  return app;
};
