import { describe, expect, it } from "vitest";
import { getOrganizationBillingAccessError } from "../policies/subscription.policy.js";

describe("organization billing access policy", () => {
  it("allows owners to read and manage billing accounts", () => {
    expect(getOrganizationBillingAccessError("OWNER", "read")).toBeNull();
    expect(getOrganizationBillingAccessError("OWNER", "manage")).toBeNull();
  });

  it("allows admins to read but not manage billing accounts", () => {
    expect(getOrganizationBillingAccessError("ADMIN", "read")).toBeNull();
    expect(getOrganizationBillingAccessError("ADMIN", "manage")).toBe(
      "forbidden",
    );
  });

  it("denies members both billing actions", () => {
    expect(getOrganizationBillingAccessError("MEMBER", "read")).toBe(
      "forbidden",
    );
    expect(getOrganizationBillingAccessError("MEMBER", "manage")).toBe(
      "forbidden",
    );
  });
});
