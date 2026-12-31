import { createHash, timingSafeEqual } from "node:crypto";
import {
  SERVICE_SCOPES,
  type ServiceScope,
} from "../schemas/service-auth.schema.js";

export const hashSecret = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex");

const allowedServiceScopes: ReadonlySet<string> = new Set(SERVICE_SCOPES);

export const isServiceScope = (scope: string): scope is ServiceScope =>
  allowedServiceScopes.has(scope);

export const matchesSecret = (
  suppliedSecret: string,
  storedHash: string | null,
): boolean => {
  const candidateHash = hashSecret(suppliedSecret);
  const expectedHash = storedHash ?? "0".repeat(64);
  return timingSafeEqual(
    Buffer.from(candidateHash, "hex"),
    Buffer.from(expectedHash, "hex"),
  );
};

export const parseBearerToken = (
  authorization: string | undefined,
): string | null => {
  const match =
    authorization === undefined
      ? null
      : /^Bearer\s+(\S+)$/i.exec(authorization);
  return match?.[1] ?? null;
};

export const isUniqueConstraintError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";
