import { z } from "zod";

export const updatePreferencesSchema = z
  .object({
    emailBilling: z.boolean(),
    emailProductUpdates: z.boolean(),
    emailMarketing: z.boolean(),
    pushBilling: z.boolean(),
    pushProductUpdates: z.boolean(),
    pushMarketing: z.boolean(),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;
