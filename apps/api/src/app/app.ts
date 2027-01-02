import type { KeyObject } from "node:crypto";
import { loadOfflineSigningKey } from "../infrastructure/signing/offline-token.js";
import Fastify, { type FastifyInstance } from "fastify";
import { env } from "../config/env.js";
import {
  createRazorpayGateway,
  type RazorpayGateway,
} from "../infrastructure/payments/razorpay.js";
import { checkDatabaseConnection } from "../infrastructure/database/health.js";
import { registerPlugins } from "./register-plugins.js";
import { registerModules } from "./register-modules.js";
import { registerHealthRoutes } from "./health.routes.js";

export type AppOptions = {
  platformAdminEmails?: ReadonlySet<string>;
  razorpayGateway?: RazorpayGateway;
  offlineSigningKey?: KeyObject | null;
  databaseHealthCheck?: () => Promise<void>;
};

export const buildApp = (options: AppOptions = {}): FastifyInstance => {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: {
        paths: ["req.url", "req.headers.authorization", "req.headers.cookie"],
        censor: "[REDACTED]",
      },
    },
  });

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, "Request failed");
    const errorStatus =
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof error.statusCode === "number"
        ? error.statusCode
        : undefined;
    const statusCode =
      typeof errorStatus === "number" &&
      errorStatus >= 400 &&
      errorStatus < 600
        ? errorStatus
        : 500;

    return reply.code(statusCode).send({
      error: statusCode >= 500 ? "internal_server_error" : "request_failed",
    });
  });

  registerPlugins(app);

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

  const offlineSigningKey =
    options.offlineSigningKey !== undefined
      ? options.offlineSigningKey
      : env.OFFLINE_TOKEN_PRIVATE_KEY
        ? loadOfflineSigningKey(env.OFFLINE_TOKEN_PRIVATE_KEY)
        : null;

  app.register(async (routesApp) => {
    registerHealthRoutes(
      routesApp,
      options.databaseHealthCheck ?? checkDatabaseConnection,
    );
    registerModules(routesApp, {
      platformAdminEmails,
      razorpayGateway,
      offlineSigningKey,
    });
  });

  return app;
};
