import { z } from "zod";

export const createOrganizationSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
  })
  .strict();

// Name is the only organization setting so far.
export const updateOrganizationSchema = createOrganizationSchema;

export type CreateOrganizationInput = z.infer<
  typeof createOrganizationSchema
>;
