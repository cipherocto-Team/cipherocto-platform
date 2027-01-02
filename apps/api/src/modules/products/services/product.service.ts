import type { Prisma } from "../../../generated/prisma/client.js";
import {
  createApplication,
  createProduct,
  findAdminProducts,
  findApplicationById,
  findApplicationForProduct,
  findProductConfig,
  findProductId,
  findProductStatus,
  findPublicProductByKey,
  findPublicProducts,
  updateApplication,
  updateProduct,
  updateProductConfig,
} from "../repositories/product.repository.js";
import type {
  CatalogQuery,
  CreateApplicationInput,
  CreateProductInput,
  ProductConfigInput,
  UpdateApplicationInput,
  UpdateProductInput,
} from "../schemas/product.schema.js";
import { isUniqueConstraintError } from "../../../common/errors/unique-constraint.js";
import { paginate } from "../../../common/pagination/paginate.js";
import { withAuditLog } from "../../audit-logs/index.js";

export const getPublicProductCatalog = async ({
  cursor,
  pageSize,
}: CatalogQuery) => {
  const items = await findPublicProducts(cursor, pageSize + 1);
  return paginate(items, pageSize, (product) => product.key);
};

export const getPublicProduct = (key: string) =>
  findPublicProductByKey(key);

export const getAdminProductCatalog = async ({
  cursor,
  pageSize,
}: CatalogQuery) => {
  const items = await findAdminProducts(cursor, pageSize + 1);
  return paginate(items, pageSize, (product) => product.key);
};

export const createAdminProduct = async (
  actorUserId: string,
  input: CreateProductInput) => {
  try {
    const product = await withAuditLog(
        (db) => createProduct(input, db),
        (result) => ({
          actorUserId,
          action: "product.created",
          targetType: "product",
          targetId: result.id,
        }),
      );
    return { kind: "created" as const, product };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return { kind: "duplicate" as const };
    }
    throw error;
  }
};

export const updateAdminProduct = async (
  actorUserId: string,
  productId: string,
  input: UpdateProductInput,
) => {
  try {
    const product = await withAuditLog(
      (db) => updateProduct(productId, input, db),
      (result) =>
        result && {
          actorUserId,
          action: "product.updated",
          targetType: "product",
          targetId: productId,
          metadata: { fields: Object.keys(input) },
        },
    );
    return product
      ? { kind: "updated" as const, product }
      : { kind: "not_found" as const };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return { kind: "duplicate" as const };
    }
    throw error;
  }
};

export const createAdminApplication = async (
  actorUserId: string,
  productId: string,
  input: CreateApplicationInput,
) => {
  if (!(await findProductId(productId))) {
    return { kind: "product_not_found" as const };
  }
  try {
    return {
      kind: "created" as const,
      application: await withAuditLog(
        (db) => createApplication(productId, input, db),
        (result) => ({
          actorUserId,
          action: "application.created",
          targetType: "application",
          targetId: result.id,
        }),
      ),
    };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return { kind: "duplicate" as const };
    }
    throw error;
  }
};

export const updateAdminApplication = async (
  actorUserId: string,
  productId: string,
  applicationId: string,
  input: UpdateApplicationInput,
) => {
  const application = await findApplicationForProduct(productId, applicationId);
  if (!application) {
    return { kind: "not_found" as const };
  }

  if (input.status === "ACTIVE") {
    const product = await findProductStatus(productId);
    if (product?.status !== "ACTIVE") {
      return { kind: "product_not_active" as const };
    }
  }

  try {
    await withAuditLog(
        (db) => updateApplication(application.id, input, db),
        () => ({
          actorUserId,
          action: "application.updated",
          targetType: "application",
          targetId: application.id,
          metadata: { fields: Object.keys(input) },
        }),
      );
    return {
      kind: "updated" as const,
      application: await findApplicationById(application.id),
    };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return { kind: "duplicate" as const };
    }
    throw error;
  }
};

export const getProductConfig = async (key: string) => {
  const product = await findProductConfig(key);
  return product?.config ?? null;
};

export const setProductConfig = (
  actorUserId: string,
  productId: string,
  config: ProductConfigInput,
) =>
  withAuditLog(
    (db) =>
      updateProductConfig(db, productId, config as Prisma.InputJsonObject),
    (result) =>
      result.count === 1
        ? {
            actorUserId,
            action: "product.config_updated",
            targetType: "product",
            targetId: productId,
          }
        : null,
  );
