import { z } from "zod";

export const productKeySchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const productParamsSchema = z.object({
  productKey: productKeySchema,
});

export const productIdParamsSchema = z.object({
  productId: z.string().uuid(),
});

export const applicationParamsSchema = z.object({
  productId: z.string().uuid(),
  applicationId: z.string().uuid(),
});

export const catalogQuerySchema = z
  .object({
    cursor: productKeySchema.optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const createProductSchema = z
  .object({
    key: productKeySchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export const updateProductSchema = z
  .object({
    key: productKeySchema.optional(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    status: z.enum(["DRAFT", "ACTIVE", "RETIRED"]).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export const createApplicationSchema = z
  .object({
    key: productKeySchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export const updateApplicationSchema = z
  .object({
    key: productKeySchema.optional(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    status: z.enum(["DRAFT", "ACTIVE", "RETIRED"]).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export type CatalogQuery = z.infer<typeof catalogQuerySchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type CreateApplicationInput = z.infer<typeof createApplicationSchema>;
export type UpdateApplicationInput = z.infer<typeof updateApplicationSchema>;

const jsonValueSchema = z.json();

// The whole configuration is replaced on each write.
export const productConfigSchema = z
  .record(z.string().min(1).max(80), jsonValueSchema)
  .refine((config) => Object.keys(config).length <= 100, "At most 100 keys")
  .refine(
    (config) => Buffer.byteLength(JSON.stringify(config)) <= 16_384,
    "At most 16 KB",
  );

export type ProductConfigInput = z.infer<typeof productConfigSchema>;
