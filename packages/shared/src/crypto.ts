import crypto from "node:crypto";

/**
 * Key-versioned AES-256-GCM encryption for storing per-business Meta tokens at rest.
 * Format: "<keyId>:<ivBase64>:<authTagBase64>:<ciphertextBase64>"
 */
export function parseEncryptionKeyRing(raw: string): Record<string, Buffer> {
  const ring: Record<string, Buffer> = {};
  for (const entry of raw.split(",").map((s) => s.trim()).filter(Boolean)) {
    const [keyId, hex] = entry.split(":");
    if (!keyId || !hex || hex.length !== 64) {
      throw new Error(`Invalid encryption key entry for "${keyId ?? "unknown"}" (expected 32-byte hex)`);
    }
    ring[keyId] = Buffer.from(hex, "hex");
  }
  if (Object.keys(ring).length === 0) {
    throw new Error("At least one encryption key must be configured");
  }
  return ring;
}

export function encryptSecret(plaintext: string, activeKeyId: string, keyRing: Record<string, Buffer>): string {
  const key = keyRing[activeKeyId];
  if (!key) throw new Error(`Missing active encryption key "${activeKeyId}"`);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${activeKeyId}:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(payload: string, keyRing: Record<string, Buffer>): string {
  const [keyId, ivB64, tagB64, cipherB64] = payload.split(":");
  if (!keyId || !ivB64 || !tagB64 || !cipherB64) {
    throw new Error("Invalid encrypted secret format");
  }
  const key = keyRing[keyId];
  if (!key) throw new Error(`Unknown encryption key version "${keyId}"`);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(cipherB64, "base64")), decipher.final()]);
  return decrypted.toString("utf8");
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies Meta X-Hub-Signature-256 ("sha256=<hex>") or Razorpay hex HMAC signature safely.
 */
export function verifyHmacSha256(
  rawBody: Buffer,
  secret: string,
  receivedSignature: string | undefined,
  prefix = ""
): boolean {
  if (!receivedSignature || !secret) return false;
  const expected = `${prefix}${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  return timingSafeEqualString(expected, receivedSignature);
}
