import { prisma } from "../../../infrastructure/database/prisma.js";
import type {
  CreateApplicationInput,
  CreateProductInput,
  UpdateApplicationInput,
  UpdateProductInput,
} from "../schemas/product.schema.js";
import type { Prisma } from "../../../generated/prisma/client.js";

const publicProductSelect = {
  id: true,
  key: true,
  name: true,
  description: true,
  applications: {
    where: { status: "ACTIVE" as const },
    select: {
      id: true,
      key: true,
      name: true,
      description: true,
    },
    orderBy: { key: "asc" as const },
  },
} as const;

const adminProductSelect = {
  id: true,
  key: true,
  name: true,
  description: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  applications: {
    select: {
      id: true,
      key: true,
      name: true,
      description: true,
      status: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { key: "asc" as const },
  },
} as const;

export const findPublicProducts = (cursor: string | undefined, take: number) =>
  prisma.product.findMany({
    where: {
      status: "ACTIVE",
      ...(cursor ? { key: { gt: cursor } } : {}),
    },
    select: publicProductSelect,
    orderBy: { key: "asc" },
    take,
  });

export const findPublicProductByKey = (key: string) =>
  prisma.product.findFirst({
    where: { key, status: "ACTIVE" },
    select: publicProductSelect,
  });

export const findAdminProducts = (cursor: string | undefined, take: number) =>
  prisma.product.findMany({
    where: cursor ? { key: { gt: cursor } } : {},
    select: adminProductSelect,
    orderBy: { key: "asc" },
    take,
  });

export const createProduct = (
  input: CreateProductInput,
  db: Prisma.TransactionClient = prisma,
) =>
  db.product.create({
    data: { ...input, description: input.description ?? null },
    select: adminProductSelect,
  });

export const updateProduct = async (
  productId: string,
  input: UpdateProductInput,
  db: Prisma.TransactionClient = prisma,
) => {
  const updated = await db.product.updateMany({
    where: { id: productId },
    data: {
      ...(input.key !== undefined ? { key: input.key } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    },
  });
  if (updated.count !== 1) {
    return null;
  }
  return db.product.findUniqueOrThrow({
    where: { id: productId },
    select: adminProductSelect,
  });
};

export const findProductId = (productId: string) =>
  prisma.product.findUnique({
    where: { id: productId },
    select: { id: true },
  });

export const createApplication = (
  productId: string,
  input: CreateApplicationInput,
  db: Prisma.TransactionClient = prisma,
) =>
  db.application.create({
    data: {
      ...input,
      description: input.description ?? null,
      productId,
    },
  });

export const findApplicationForProduct = (
  productId: string,
  applicationId: string,
) =>
  prisma.application.findFirst({
    where: { id: applicationId, productId },
    select: { id: true },
  });

export const findProductStatus = (productId: string) =>
  prisma.product.findUnique({
    where: { id: productId },
    select: { status: true },
  });

export const updateApplication = (
  applicationId: string,
  input: UpdateApplicationInput,
  db: Prisma.TransactionClient = prisma,
) =>
  db.application.update({
    where: { id: applicationId },
    data: {
      ...(input.key !== undefined ? { key: input.key } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    },
  });

export const findApplicationById = (applicationId: string) =>
  prisma.application.findUniqueOrThrow({ where: { id: applicationId } });

export const findActiveApplication = (
  productKey: string,
  applicationKey: string,
) =>
  prisma.application.findFirst({
    where: {
      key: applicationKey,
      status: "ACTIVE",
      product: { key: productKey, status: "ACTIVE" },
    },
    select: { id: true, productId: true },
  });

export const findProductConfig = (key: string) =>
  prisma.product.findFirst({
    where: { key, status: "ACTIVE" },
    select: { config: true },
  });

export const updateProductConfig = (
  transaction: Prisma.TransactionClient,
  productId: string,
  config: Prisma.InputJsonObject,
) =>
  transaction.product.updateMany({
    where: { id: productId },
    data: { config },
  });
