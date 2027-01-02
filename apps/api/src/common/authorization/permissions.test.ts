import { describe, expect, it } from "vitest";
import { hasPermission, permissionsForRole } from "./permissions.js";

describe("organization permissions", () => {
  it("gives owners everything admins and members have", () => {
    const owner = permissionsForRole("OWNER");
    for (const role of ["ADMIN", "MEMBER"] as const) {
      expect(owner).toEqual(expect.arrayContaining(permissionsForRole(role)));
    }
  });

  it("keeps ownership and billing changes to owners", () => {
    for (const permission of [
      "organization.transfer_ownership",
      "members.update_role",
      "billing.manage",
    ] as const) {
      expect(hasPermission("OWNER", permission)).toBe(true);
      expect(hasPermission("ADMIN", permission)).toBe(false);
    }
  });

  it("limits members to reading", () => {
    expect(permissionsForRole("MEMBER")).toEqual([
      "organization.read",
      "members.read",
      "entitlements.read",
    ]);
  });
});
