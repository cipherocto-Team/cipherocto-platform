import cors from "@fastify/cors";
import type { FastifyInstance } from "fastify";
import { env } from "../config/env.js";

export const registerCorsPlugin = (app: FastifyInstance): void => {
  app.register(cors, {
    origin: [...env.CORS_ORIGINS],
    credentials: true,
  });
};
