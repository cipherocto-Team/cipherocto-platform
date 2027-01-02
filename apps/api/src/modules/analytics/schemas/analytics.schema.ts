import { z } from "zod";

const nameSchema = z.string().regex(/^[a-z][a-z0-9_.]{0,63}$/);
// A guard against obvious personal data; apps must still not send any.
const propertyKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,39}$/)
  .refine(
    (key) => !/(email|phone|password|token|secret|address)/.test(key),
    "Property may not hold personal data or secrets",
  );
const propertyValueSchema = z.union([
  z
    .string()
    .max(100)
    .refine((value) => !value.includes("@"), "Email addresses are not allowed"),
  z.number(),
  z.boolean(),
]);

export const ingestEventsSchema = z
  .object({
    productKey: z.string().min(1).max(80),
    applicationKey: z.string().min(1).max(80),
    installationId: z.string().uuid().optional(),
    events: z
      .array(
        z
          .object({
            name: nameSchema,
            occurredAt: z.iso
              .datetime({ offset: true })
              .transform((value) => new Date(value)),
            properties: z
              .record(propertyKeySchema, propertyValueSchema)
              .refine((value) => Object.keys(value).length <= 20)
              .default({}),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();

export type IngestEventsInput = z.infer<typeof ingestEventsSchema>;
