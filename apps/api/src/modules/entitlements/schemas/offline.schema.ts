import { z } from "zod";
import { featureKeySchema } from "./entitlement.schema.js";

export const offlineTokenQuerySchema = z
  .object({
    billingAccountId: z.string().uuid(),
    productKey: featureKeySchema,
    deviceId: z.string().uuid(),
  })
  .strict();

export type OfflineTokenQuery = z.infer<typeof offlineTokenQuerySchema>;
