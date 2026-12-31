import { describe, expect, it } from "vitest";
import {
  calculateEntitlements,
  canFeatureHaveLimit,
} from "../policies/entitlement.policy.js";

const start = new Date("2026-01-01T00:00:00.000Z");
const later = new Date("2026-02-01T00:00:00.000Z");
const latest = new Date("2026-03-01T00:00:00.000Z");

describe("entitlement policy", () => {
  it("uses the highest active limit and latest expiration for that limit", () => {
    const result = calculateEntitlements(
      [{ id: "feature-1", key: "requests", name: "Requests", type: "LIMIT" }],
      [
        { featureId: "feature-1", limitValue: 5, expiresAt: latest },
        { featureId: "feature-1", limitValue: 10, expiresAt: start },
        { featureId: "feature-1", limitValue: 10, expiresAt: later },
      ],
    );

    expect(result).toEqual([
      {
        key: "requests",
        name: "Requests",
        type: "LIMIT",
        enabled: true,
        limit: 10,
        expiresAt: later,
      },
    ]);
  });

  it("treats unlimited grants as dominant over numeric grants", () => {
    const result = calculateEntitlements(
      [{ id: "feature-1", key: "storage", name: "Storage", type: "LIMIT" }],
      [
        { featureId: "feature-1", limitValue: 100, expiresAt: latest },
        { featureId: "feature-1", limitValue: null, expiresAt: later },
      ],
    );

    expect(result[0]).toMatchObject({
      enabled: true,
      limit: null,
      expiresAt: later,
    });
  });

  it("keeps boolean grants enabled without a numeric limit", () => {
    const result = calculateEntitlements(
      [{ id: "feature-1", key: "exports", name: "Exports", type: "BOOLEAN" }],
      [{ featureId: "feature-1", limitValue: null, expiresAt: later }],
    );

    expect(result[0]).toMatchObject({
      enabled: true,
      limit: null,
      expiresAt: later,
    });
    expect(canFeatureHaveLimit("BOOLEAN", null)).toBe(true);
    expect(canFeatureHaveLimit("BOOLEAN", 1)).toBe(false);
    expect(canFeatureHaveLimit("LIMIT", 1)).toBe(true);
  });
});
