import type { FastifyRequest } from "fastify";
import { z } from "zod";

export const organizationParamsSchema = z.object({
  organizationId: z.string().uuid(),
});

export const parseOrganizationId = (request: FastifyRequest) =>
  organizationParamsSchema.safeParse(request.params);
