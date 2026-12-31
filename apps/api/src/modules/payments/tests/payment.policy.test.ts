import { describe, expect, it } from "vitest";
import { periodEnd } from "../policies/payment.policy.js";

describe("payment policy", () => {
  it("computes monthly periods using calendar months", () => {
    expect(periodEnd(new Date(Date.UTC(2026, 0, 31, 12)), "MONTHLY")).toEqual(
      new Date(Date.UTC(2026, 1, 28, 12)),
    );
  });

  it("computes yearly periods preserving leap-day behavior", () => {
    expect(periodEnd(new Date(Date.UTC(2024, 1, 29, 12)), "YEARLY")).toEqual(
      new Date(Date.UTC(2025, 1, 28, 12)),
    );
  });
});
