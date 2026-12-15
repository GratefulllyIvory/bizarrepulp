import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const WRAP_LABEL = "bizarrepulp-content-v1\0";

function wrapSecret(): Buffer {
  const material = process.env.PULP_WRAP_KEY?.trim() || process.env.ACCOUNT_SECRET?.trim();
  if (!material) throw new Error("The desk has no key wrap secret.");
  return createHash("sha256").update(WRAP_LABEL).update(material).digest();
}

export type SealedZip = {
  body: Buffer;
  iv: string;
  wrappedKey: string;
};

/** Encrypt a zip with a fresh key, then wrap that key with the desk secret. */
export function sealZip(plain: Buffer): SealedZip {
  const contentKey = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", contentKey, iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  const wrapIv = randomBytes(12);
  const wrap = createCipheriv("aes-256-gcm", wrapSecret(), wrapIv);
  const wrapped = Buffer.concat([wrapIv, wrap.update(contentKey), wrap.final(), wrap.getAuthTag()]);
  return { body, iv: iv.toString("base64"), wrappedKey: wrapped.toString("base64") };
}

/** Unwrap the content key for a wallet that has already proved it holds the NFT. */
export function openContentKey(wrappedKey: string): string {
  const raw = Buffer.from(wrappedKey, "base64");
  if (raw.length < 12 + 16 + 32) throw new Error("The wrapped key is unreadable.");
  const wrapIv = raw.subarray(0, 12);
  const tag = raw.subarray(raw.length - 16);
  const data = raw.subarray(12, raw.length - 16);
  const wrap = createDecipheriv("aes-256-gcm", wrapSecret(), wrapIv);
  wrap.setAuthTag(tag);
  const contentKey = Buffer.concat([wrap.update(data), wrap.final()]);
  if (contentKey.length !== 32) throw new Error("The wrapped key is unreadable.");
  return contentKey.toString("base64");
}
