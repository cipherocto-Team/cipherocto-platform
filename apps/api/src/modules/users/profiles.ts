import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { auth } from "../auth/auth.js";
import { prisma } from "../../infrastructure/database/prisma.js";

const isValidLocale = (value: string): boolean => {
  try {
    Intl.getCanonicalLocales(value);
    return true;
  } catch (error) {
    if (error instanceof RangeError) {
      return false;
    }
    throw error;
  }
};

const isValidTimeZone = (value: string): boolean => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch (error) {
    if (error instanceof RangeError) {
      return false;
    }
    throw error;
  }
};

const updateProfileSchema = z
  .object({
    locale: z
      .string()
      .trim()
      .min(2)
      .max(35)
      .refine(isValidLocale)
      .nullable()
      .optional(),
    timeZone: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine(isValidTimeZone)
      .nullable()
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const getUserId = async (request: FastifyRequest): Promise<string | null> => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });
  return session?.user.id ?? null;
};

export const registerProfileRoutes = (app: FastifyInstance): void => {
  app.get("/api/v1/users/me/profile", async (request, reply) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }

    const profile = await prisma.userProfile.findUnique({
      where: { userId },
      select: { locale: true, timeZone: true },
    });
    return { profile };
  });

  app.patch("/api/v1/users/me/profile", async (request, reply) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }

    const parsedBody = updateProfileSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: parsedBody.error.issues,
      });
    }

    const profile = await prisma.userProfile.upsert({
      where: { userId },
      create: {
        userId,
        ...(parsedBody.data.locale !== undefined
          ? { locale: parsedBody.data.locale }
          : {}),
        ...(parsedBody.data.timeZone !== undefined
          ? { timeZone: parsedBody.data.timeZone }
          : {}),
      },
      update: {
        ...(parsedBody.data.locale !== undefined
          ? { locale: parsedBody.data.locale }
          : {}),
        ...(parsedBody.data.timeZone !== undefined
          ? { timeZone: parsedBody.data.timeZone }
          : {}),
      },
      select: { locale: true, timeZone: true },
    });
    return { profile };
  });
};
