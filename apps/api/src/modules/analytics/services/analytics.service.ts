import { findActiveApplication } from "../../products/index.js";
import { createEvents } from "../repositories/analytics.repository.js";
import type { IngestEventsInput } from "../schemas/analytics.schema.js";

export const ingestEvents = async (input: IngestEventsInput) => {
  const application = await findActiveApplication(
    input.productKey,
    input.applicationKey,
  );
  if (!application) {
    return { kind: "application_not_found" as const };
  }
  const { count } = await createEvents(
    input.events.map(({ name, occurredAt, properties }) => ({
      productId: application.productId,
      applicationId: application.id,
      installationId: input.installationId ?? null,
      name,
      occurredAt,
      properties,
    })),
  );
  return { kind: "accepted" as const, count };
};
