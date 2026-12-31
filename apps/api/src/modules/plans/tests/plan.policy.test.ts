import { describe, expect, it } from "vitest";
import { getPlanUpdateConflict } from "../policies/plan.policy.js";

describe("plan update policy", () => {
  it("prevents activated plans from returning to draft", () => {
    expect(
      getPlanUpdateConflict("ACTIVE", { status: "DRAFT" }),
    ).toBe("plan_cannot_return_to_draft");
  });

  it("locks pricing after a plan leaves draft", () => {
    expect(
      getPlanUpdateConflict("RETIRED", { amountMinor: 1200 }),
    ).toBe("plan_pricing_locked");
  });

  it("allows non-pricing updates to an active plan", () => {
    expect(
      getPlanUpdateConflict("ACTIVE", { name: "Updated name" }),
    ).toBeNull();
  });
});
