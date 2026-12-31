import { describe, expect, it } from "vitest";
import {
  isSameUsageRequest,
  resolveUsageMeter,
} from "../policies/usage.policy.js";

const startsAt = new Date("2026-01-01T00:00:00.000Z");
const expiresAt = new Date("2026-02-01T00:00:00.000Z");
const laterStart = new Date("2026-01-15T00:00:00.000Z");

describe("usage policy", () => {
  it("uses the highest active limit and latest matching grant period", () => {
    expect(
      resolveUsageMeter(
        { id: "feature-id", key: "requests", type: "LIMIT" },
        [
          { limitValue: 5, startsAt, expiresAt },
          { limitValue: 10, startsAt, expiresAt },
          { limitValue: 10, startsAt: laterStart, expiresAt },
        ],
      ),
    ).toEqual({
      featureId: "feature-id",
      featureKey: "requests",
      limit: 10,
      periodStartsAt: laterStart,
      periodEndsAt: expiresAt,
    });
  });

  it("prefers unlimited grants and rejects non-metered or inactive features", () => {
    expect(
      resolveUsageMeter(
        { id: "feature-id", key: "requests", type: "LIMIT" },
        [{ limitValue: null, startsAt, expiresAt }],
      ),
    ).toMatchObject({ limit: null });
    expect(resolveUsageMeter(null, [])).toEqual({ error: "feature_not_found" });
    expect(
      resolveUsageMeter(
        { id: "boolean-id", key: "reports", type: "BOOLEAN" },
        [],
      ),
    ).toEqual({ error: "feature_not_metered" });
    expect(
      resolveUsageMeter(
        { id: "feature-id", key: "requests", type: "LIMIT" },
        [],
      ),
    ).toEqual({ error: "entitlement_not_active" });
  });

  it("recognizes idempotent repeats only when all request values match", () => {
    const existing = {
      id: "usage-id",
      quantity: 3,
      periodStartsAt: startsAt,
      periodEndsAt: expiresAt,
      createdAt: startsAt,
      feature: { key: "requests", product: { key: "octoflow" } },
    };

    expect(isSameUsageRequest(existing, "octoflow", "requests", 3)).toBe(true);
    expect(isSameUsageRequest(existing, "other-product", "requests", 3)).toBe(
      false,
    );
    expect(isSameUsageRequest(existing, "octoflow", "requests", 4)).toBe(false);
  });
});
