import Fastify, { type FastifyInstance } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "./auth.js";
import { registerBillingRoutes } from "./billing.js";
import { env } from "./config/env.js";
import { registerOrganizationRoutes } from "./organizations.js";
import { registerProfileRoutes } from "./profiles.js";
import { registerProductRoutes } from "./products.js";
import { registerSubscriptionRoutes } from "./subscriptions.js";

export const buildApp = (options: {
  platformAdminEmails?: ReadonlySet<string>;
} = {}): FastifyInstance => {
  const app = Fastify({
    logger: {
      redact: {
        paths: ["req.url"],
        censor: "[REDACTED]",
      },
    },
  });

  app.get("/health", async () => ({ status: "ok" }));

  registerOrganizationRoutes(app);
  registerProfileRoutes(app);
  registerBillingRoutes(
    app,
    options.platformAdminEmails ?? new Set(env.PLATFORM_ADMIN_EMAILS),
  );
  registerProductRoutes(
    app,
    options.platformAdminEmails ?? new Set(env.PLATFORM_ADMIN_EMAILS),
  );
  registerSubscriptionRoutes(app);

  app.route({
    method: ["GET", "POST"],
    url: "/api/v1/auth/*",
    async handler(request, reply) {
      const headers = fromNodeHeaders(request.headers);
      headers.delete("content-length");

      const body =
        request.body === undefined ? undefined : JSON.stringify(request.body);
      const authRequest = new Request(
        new URL(request.url, env.BETTER_AUTH_URL),
        {
          method: request.method,
          headers,
          ...(body === undefined ? {} : { body }),
        },
      );
      const response = await auth.handler(authRequest);

      reply.status(response.status);
      response.headers.forEach((value, key) => reply.header(key, value));
      return reply.send(response.body ? await response.text() : null);
    },
  });

  return app;
};
