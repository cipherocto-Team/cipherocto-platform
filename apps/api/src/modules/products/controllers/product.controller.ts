import type { FastifyReply, FastifyRequest } from "fastify";
import { requirePlatformAdmin } from "../../../common/middleware/platform-admin.js";
import {
  applicationParamsSchema,
  catalogQuerySchema,
  createApplicationSchema,
  createProductSchema,
  productConfigSchema,
  productIdParamsSchema,
  productParamsSchema,
  updateApplicationSchema,
  updateProductSchema,
} from "../schemas/product.schema.js";
import {
  createAdminApplication,
  createAdminProduct,
  getAdminProductCatalog,
  getPublicProduct,
  getProductConfig,
  getPublicProductCatalog,
  setProductConfig,
  updateAdminApplication,
  updateAdminProduct,
} from "../services/product.service.js";
import { invalidRequest } from "../../../common/http/invalid-request.js";

export const createProductControllers = (
  platformAdminEmails: ReadonlySet<string>,
) => ({
  getConfig: async (request: FastifyRequest, reply: FastifyReply) => {
    const parsedParams = productParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return invalidRequest(reply, parsedParams.error.issues);
    }
    const config = await getProductConfig(parsedParams.data.productKey);
    if (config === null) {
      return reply.code(404).send({ error: "product_not_found" });
    }
    return { config };
  },

  setConfig: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }
    const parsedParams = productIdParamsSchema.safeParse(request.params);
    const parsedBody = productConfigSchema.safeParse(request.body);
    if (!parsedParams.success || !parsedBody.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedBody.success ? [] : parsedBody.error.issues),
      ]);
    }
    const result = await setProductConfig(
      actorUserId,
      parsedParams.data.productId,
      parsedBody.data,
    );
    if (result.count !== 1) {
      return reply.code(404).send({ error: "product_not_found" });
    }
    return { config: parsedBody.data };
  },

  listPublicProducts: async (request: FastifyRequest, reply: FastifyReply) => {
    const parsedQuery = catalogQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return invalidRequest(reply, parsedQuery.error.issues);
    }

    const result = await getPublicProductCatalog(parsedQuery.data);
    return { products: result.items, pagination: result.pagination };
  },

  getPublicProduct: async (request: FastifyRequest, reply: FastifyReply) => {
    const parsedParams = productParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return invalidRequest(reply, parsedParams.error.issues);
    }

    const product = await getPublicProduct(parsedParams.data.productKey);
    if (!product) {
      return reply.code(404).send({ error: "product_not_found" });
    }
    return { product };
  },

  listAdminProducts: async (request: FastifyRequest, reply: FastifyReply) => {
    if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
      return;
    }

    const parsedQuery = catalogQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return invalidRequest(reply, parsedQuery.error.issues);
    }

    const result = await getAdminProductCatalog(parsedQuery.data);
    return { products: result.items, pagination: result.pagination };
  },

  createProduct: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }

    const parsedBody = createProductSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return invalidRequest(reply, parsedBody.error.issues);
    }

    const result = await createAdminProduct(
      actorUserId,
      parsedBody.data);
    if (result.kind === "duplicate") {
      return reply.code(409).send({ error: "product_key_already_exists" });
    }
    return reply.code(201).send({ product: result.product });
  },

  updateProduct: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }

    const parsedParams = productIdParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return invalidRequest(reply, parsedParams.error.issues);
    }
    const parsedBody = updateProductSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return invalidRequest(reply, parsedBody.error.issues);
    }

    const result = await updateAdminProduct(
      actorUserId,
      parsedParams.data.productId,
      parsedBody.data,
    );
    if (result.kind === "not_found") {
      return reply.code(404).send({ error: "product_not_found" });
    }
    if (result.kind === "duplicate") {
      return reply.code(409).send({ error: "product_key_already_exists" });
    }
    return { product: result.product };
  },

  createApplication: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }

    const parsedParams = productIdParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return invalidRequest(reply, parsedParams.error.issues);
    }
    const parsedBody = createApplicationSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return invalidRequest(reply, parsedBody.error.issues);
    }

    const result = await createAdminApplication(
      actorUserId,
      parsedParams.data.productId,
      parsedBody.data,
    );
    if (result.kind === "product_not_found") {
      return reply.code(404).send({ error: "product_not_found" });
    }
    if (result.kind === "duplicate") {
      return reply
        .code(409)
        .send({ error: "application_key_already_exists" });
    }
    return reply.code(201).send({ application: result.application });
  },

  updateApplication: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }

    const parsedParams = applicationParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return invalidRequest(reply, parsedParams.error.issues);
    }
    const parsedBody = updateApplicationSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return invalidRequest(reply, parsedBody.error.issues);
    }

    const result = await updateAdminApplication(
      actorUserId,
      parsedParams.data.productId,
      parsedParams.data.applicationId,
      parsedBody.data,
    );
    if (result.kind === "not_found") {
      return reply.code(404).send({ error: "application_not_found" });
    }
    if (result.kind === "product_not_active") {
      return reply.code(409).send({ error: "product_not_active" });
    }
    if (result.kind === "duplicate") {
      return reply
        .code(409)
        .send({ error: "application_key_already_exists" });
    }
    return { application: result.application };
  },
});
