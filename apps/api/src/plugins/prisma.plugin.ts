import type { FastifyInstance } from "fastify";
import { prisma } from "../infrastructure/database/prisma.js";

export const registerPrismaPlugin = (app: FastifyInstance): void => {
  app.addHook("onClose", async () => {
    await prisma.$disconnect();
  });
};
