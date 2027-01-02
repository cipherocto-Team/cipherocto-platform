import { beforeEach, describe, expect, it, vi } from "vitest";
import * as organizationRepository from "../repositories/organization.repository.js";
import { getOrganizationForUser } from "../services/organization.service.js";

vi.mock("../repositories/organization.repository.js", () => ({
  createOrganizationWithOwner: vi.fn(),
  findOrganizationMembershipForUser: vi.fn(),
  listOrganizationMembershipsForUser: vi.fn(),
}));

describe("organization service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not return an organization to a non-member", async () => {
    vi.mocked(
      organizationRepository.findOrganizationMembershipForUser,
    ).mockResolvedValue(null);

    await expect(
      getOrganizationForUser("user-1", "organization-1"),
    ).resolves.toBeNull();
    expect(
      organizationRepository.findOrganizationMembershipForUser,
    ).toHaveBeenCalledWith("organization-1", "user-1");
  });

  it("returns the organization and the member's role", async () => {
    const organization = {
      id: "organization-1",
      name: "CipherOcto",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    };
    vi.mocked(
      organizationRepository.findOrganizationMembershipForUser,
    ).mockResolvedValue({
      userId: "user-1",
      role: "ADMIN",
      organization: { ...organization, billingAccount: { id: "account-1" } },
    });

    await expect(
      getOrganizationForUser("user-1", "organization-1"),
    ).resolves.toEqual({
      organization,
      role: "ADMIN",
      billingAccountId: "account-1",
    });
  });
});
