import { describe, expect, it } from "vitest";
import {
  canReadOrganizationBillingAccount,
  canWriteOrganizationBillingAccount,
} from "../policies/billing-account.policy.js";

describe("organization billing access policy", () => {
  it("lets owners read and manage", () => {
    expect(canReadOrganizationBillingAccount("OWNER")).toBe(true);
    expect(canWriteOrganizationBillingAccount("OWNER")).toBe(true);
  });

  it("lets admins read but not manage", () => {
    expect(canReadOrganizationBillingAccount("ADMIN")).toBe(true);
    expect(canWriteOrganizationBillingAccount("ADMIN")).toBe(false);
  });

  it("denies members both", () => {
    expect(canReadOrganizationBillingAccount("MEMBER")).toBe(false);
    expect(canWriteOrganizationBillingAccount("MEMBER")).toBe(false);
  });
});
