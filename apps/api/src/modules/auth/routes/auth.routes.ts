import type { FastifyInstance } from "fastify";
import { handleAuthRequest } from "../controllers/auth.controller.js";

export const registerAuthRoutes = (app: FastifyInstance): void => {
  app.route({
    method: ["GET", "POST"],
    url: "/api/v1/auth/*",
    handler: handleAuthRequest,
  });
};
