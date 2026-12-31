import {
  createApplication,
  createProduct,
  findAdminProducts,
  findApplicationById,
  findApplicationForProduct,
  findProductId,
  findProductStatus,
  findPublicProductByKey,
  findPublicProducts,
  updateApplication,
  updateProduct,
} from "../repositories/product.repository.js";
import { isUniqueConstraintError } from "../policies/product.policy.js";
import type {
  CatalogQuery,
  CreateApplicationInput,
  CreateProductInput,
  UpdateApplicationInput,
  UpdateProductInput,
} from "../schemas/product.schema.js";

const paginate = <T extends { key?: string }>(
  items: T[],
  pageSize: number,
  cursorKey: (item: T) => string,
) => {
  const hasMore = items.length > pageSize;
  const page = items.slice(0, pageSize);
  const lastItem = page[page.length - 1];
  return {
    items: page,
    pagination: {
      pageSize,
      nextCursor: hasMore && lastItem !== undefined ? cursorKey(lastItem) : null,
    },
  };
};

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

export const createAdminProduct = async (input: CreateProductInput) => {
  try {
    return { kind: "created" as const, product: await createProduct(input) };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return { kind: "duplicate" as const };
    }
    throw error;
  }
};

export const updateAdminProduct = async (
  productId: string,
  input: UpdateProductInput,
) => {
  try {
    const product = await updateProduct(productId, input);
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
  productId: string,
  input: CreateApplicationInput,
) => {
  if (!(await findProductId(productId))) {
    return { kind: "product_not_found" as const };
  }
  try {
    return {
      kind: "created" as const,
      application: await createApplication(productId, input),
    };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return { kind: "duplicate" as const };
    }
    throw error;
  }
};

export const updateAdminApplication = async (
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
    await updateApplication(application.id, input);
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
