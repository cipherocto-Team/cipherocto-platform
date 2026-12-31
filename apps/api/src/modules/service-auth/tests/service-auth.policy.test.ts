import { describe, expect, it } from "vitest";
import {
  hashSecret,
  isServiceScope,
  matchesSecret,
  parseBearerToken,
} from "../policies/service-auth.policy.js";

describe("service-auth policy", () => {
  it("accepts only bearer authorization values", () => {
    expect(parseBearerToken("Bearer co_token_123")).toBe("co_token_123");
    expect(parseBearerToken("Basic credentials")).toBeNull();
    expect(parseBearerToken(undefined)).toBeNull();
  });

  it("compares hashed client secrets without exposing the secret", () => {
    const secret = "co_secret_test";
    const storedHash = hashSecret(secret);

    expect(storedHash).not.toBe(secret);
    expect(matchesSecret(secret, storedHash)).toBe(true);
    expect(matchesSecret("incorrect", storedHash)).toBe(false);
    expect(matchesSecret(secret, null)).toBe(false);
  });

  it("recognizes only configured service scopes", () => {
    expect(isServiceScope("usage:read")).toBe(true);
    expect(isServiceScope("admin:write")).toBe(false);
  });
});
