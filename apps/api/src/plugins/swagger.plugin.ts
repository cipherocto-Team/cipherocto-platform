import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import type { FastifyInstance } from "fastify";

export const registerSwaggerPlugin = (app: FastifyInstance): void => {
  app.register(swagger, {
    openapi: {
      info: {
        title: "CipherOcto Core API",
        description: "Shared platform API for CipherOcto products.",
        version: "0.1.0",
      },
      tags: [{ name: "System", description: "API health and readiness" }],
    },
  });

  app.register(swaggerUi, {
    routePrefix: "/docs",
  });
};
