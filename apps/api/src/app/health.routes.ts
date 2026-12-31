import type { FastifyInstance } from "fastify";

const healthResponseSchema = {
  type: "object",
  properties: { status: { type: "string" } },
  required: ["status"],
} as const;

export const registerHealthRoutes = (
  app: FastifyInstance,
  databaseHealthCheck: () => Promise<void>,
): void => {
  app.get(
    "/health",
    {
      schema: {
        tags: ["System"],
        summary: "Check whether the API process is running",
        response: { 200: healthResponseSchema },
      },
    },
    async () => ({ status: "ok" }),
  );

  app.get(
    "/ready",
    {
      schema: {
        tags: ["System"],
        summary: "Check whether the API can serve database-backed requests",
        response: {
          200: healthResponseSchema,
          503: healthResponseSchema,
        },
      },
    },
    async (request, reply) => {
      try {
        await databaseHealthCheck();
        return { status: "ready" };
      } catch (error: unknown) {
        request.log.error({ err: error }, "Database readiness check failed");
        return reply.code(503).send({ status: "not_ready" });
      }
    },
  );
};
