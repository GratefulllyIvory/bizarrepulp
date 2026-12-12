import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

const B32 = "abcdefghijklmnopqrstuvwxyz234567";

export function cidOf(digest: Buffer): string {
  const raw = Buffer.concat([Buffer.from([0x01, 0x55, 0x12, 0x20]), digest]);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of raw) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return `b${out}`;
}

function pinDirectory(): string {
  const fromEnv = process.env.PULP_PIN_DIR?.trim();
  if (fromEnv) return fromEnv;
  if (process.platform === "win32") return "C:\\Users\\djbb1\\djbb\\bizarrepulp-pin";
  return path.join(os.tmpdir(), "bizarrepulp-pin");
}

export type StoredPin = {
  cid: string;
  sha256: string;
  bytes: number;
  local: boolean;
  bucket: string | null;
};

/** Content-address the bytes on this desk, and in the pin bucket when one is configured. */
export async function storePin(bytes: Buffer): Promise<StoredPin> {
  const digest = createHash("sha256").update(bytes).digest();
  const sha256 = digest.toString("hex");
  const cid = cidOf(digest);
  const directory = pinDirectory();
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, cid), bytes);
  const bucket = process.env.PULP_PIN_BUCKET?.trim() || null;
  if (bucket) {
    const client = new S3Client({ region: process.env.PULP_PIN_REGION?.trim() || process.env.AWS_REGION || "us-west-2" });
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: cid,
        Body: bytes,
        ContentType: "application/octet-stream",
        Metadata: { sha256 },
      }),
    );
  }
  return { cid, sha256, bytes: bytes.length, local: true, bucket };
}
