import { prisma } from "../../../infrastructure/database/prisma.js";
import type {
  CreatePlanInput,
  UpdatePlanInput,
} from "../schemas/plan.schema.js";
import type { Prisma } from "../../../generated/prisma/client.js";

const publicPlanSelect = {
  id: true,
  key: true,
  name: true,
  description: true,
  amountMinor: true,
  currencyCode: true,
  billingInterval: true,
} as const;

const adminPlanSelect = {
  id: true,
  productId: true,
  key: true,
  name: true,
  description: true,
  amountMinor: true,
  currencyCode: true,
  billingInterval: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const findActiveProductByKey = (key: string) =>
  prisma.product.findFirst({
    where: { key, status: "ACTIVE" },
    select: { id: true },
  });

export const findProductById = (productId: string) =>
  prisma.product.findUnique({
    where: { id: productId },
    select: { id: true },
  });

export const findPlans = (
  productId: string,
  cursor: string | undefined,
  take: number,
  publicOnly: boolean,
) =>
  prisma.plan.findMany({
    where: {
      productId,
      ...(publicOnly ? { status: "ACTIVE" as const } : {}),
      ...(cursor ? { key: { gt: cursor } } : {}),
    },
    select: publicOnly ? publicPlanSelect : adminPlanSelect,
    orderBy: { key: "asc" },
    take,
  });

export const createPlan = (
  productId: string, input: CreatePlanInput,
  db: Prisma.TransactionClient = prisma,
) =>
  db.plan.create({
    data: {
      ...input,
      description: input.description ?? null,
      productId,
    },
    select: adminPlanSelect,
  });

export const findPlanForUpdate = (productId: string, planId: string) =>
  prisma.plan.findFirst({
    where: { id: planId, productId },
    select: { id: true, status: true },
  });

export const findProductStatus = (productId: string) =>
  prisma.product.findUnique({
    where: { id: productId },
    select: { status: true },
  });

export const updatePlan = (
  planId: string, input: UpdatePlanInput,
  db: Prisma.TransactionClient = prisma,
) =>
  db.plan.update({
    where: { id: planId },
    data: {
      ...(input.key !== undefined ? { key: input.key } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.amountMinor !== undefined
        ? { amountMinor: input.amountMinor }
        : {}),
      ...(input.currencyCode !== undefined
        ? { currencyCode: input.currencyCode }
        : {}),
      ...(input.billingInterval !== undefined
        ? { billingInterval: input.billingInterval }
        : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    },
    select: adminPlanSelect,
  });
