import {
  createPrivateKey,
  createPublicKey,
  sign,
  type KeyObject,
} from "node:crypto";

// Takes a base64-encoded PKCS#8 PEM holding an Ed25519 private key.
export const loadOfflineSigningKey = (encoded: string): KeyObject => {
  const key = createPrivateKey(Buffer.from(encoded, "base64").toString("utf8"));
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error("OFFLINE_TOKEN_PRIVATE_KEY must be an Ed25519 key");
  }
  return key;
};

const encode = (value: object): string =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

// A compact EdDSA JSON Web Token.
export const signOfflineToken = (key: KeyObject, claims: object): string => {
  const body = `${encode({ alg: "EdDSA", typ: "JWT" })}.${encode(claims)}`;
  return `${body}.${sign(null, Buffer.from(body), key).toString("base64url")}`;
};

export const offlinePublicKey = (key: KeyObject): string =>
  createPublicKey(key).export({ type: "spki", format: "pem" }).toString();
