import type { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../infrastructure/database/prisma.js";

export const createEvents = (events: Prisma.AnalyticsEventCreateManyInput[]) =>
  prisma.analyticsEvent.createMany({ data: events });
