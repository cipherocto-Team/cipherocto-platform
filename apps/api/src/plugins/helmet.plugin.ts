import helmet from "@fastify/helmet";
import type { FastifyInstance } from "fastify";

export const registerHelmetPlugin = (app: FastifyInstance): void => {
  app.register(helmet);
};
