import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { sealZip } from "../lib/content-crypt.ts";

type Row = {
  directory?: string;
  files?: Array<{ name: string; bytes: number; sha256: string }>;
  pin?: { cid: string; sha256: string; bytes: number };
  seal?: { iv: string; wrappedKey: string; cipherName: string; cipherBytes: number; ipfs: string };
};

function dataFile(): string {
  const dir = process.env.PULP_DATA_DIR?.trim();
  if (!dir) throw new Error("NO_DATA_DIR");
  return path.join(dir, "bizarrepulp-packages.json");
}

function pinDir(): string {
  const chosen = process.env.PULP_PIN_DIR?.trim();
  if (chosen) return chosen;
  const dir = process.env.PULP_DATA_DIR?.trim();
  if (!dir) throw new Error("NO_DATA_DIR");
  return path.join(dir, "pins");
}

async function publishCiphertext(bytes: Buffer): Promise<string> {
  const api = process.env.PULP_IPFS_API?.trim();
  if (!api) throw new Error("NO_IPFS");
  const endpoint = new URL("/api/v0/add", api);
  endpoint.searchParams.set("cid-version", "1");
  endpoint.searchParams.set("pin", "true");
  endpoint.searchParams.set("raw-leaves", "true");
  const body = new FormData();
  body.append("file", new Blob([new Uint8Array(bytes)]), "package.enc");
  const response = await fetch(endpoint, { method: "POST", body, signal: AbortSignal.timeout(180_000) });
  const text = await response.text();
  if (!response.ok) throw new Error(`IPFS_${response.status}`);
  const line = text.trim().split(/\r?\n/).filter(Boolean).at(-1);
  const parsed = JSON.parse(line || "{}") as { Hash?: string };
  const hash = parsed.Hash ?? "";
  if (!/^baf[a-z2-7]+$/.test(hash)) throw new Error("IPFS_CID");
  return hash;
}

const file = dataFile();
const document = JSON.parse(readFileSync(file, "utf8")) as { packages?: Record<string, Row> };
const packages = document.packages ?? {};
let sealed = 0;

for (const [hash, packaged] of Object.entries(packages)) {
  if (packaged.seal?.ipfs) {
    console.log("ALREADY", hash.slice(0, 8));
    continue;
  }
  const files = packaged.files ?? [];
  if (files.length !== 1 || !packaged.directory) {
    console.log("SKIP", hash.slice(0, 8), "files", files.length);
    continue;
  }
  const source = path.join(packaged.directory, files[0].name);
  if (!existsSync(source)) {
    console.log("MISSING", hash.slice(0, 8));
    continue;
  }
  const plain = readFileSync(source);
  const digest = createHash("sha256").update(plain).digest("hex");
  if (digest !== hash) {
    console.log("HASH_MISMATCH", hash.slice(0, 8));
    process.exitCode = 2;
    continue;
  }
  const zip = sealZip(plain);
  const ipfs = await publishCiphertext(zip.body);
  const folder = path.join(pinDir(), digest);
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "package.enc"), zip.body);
  packaged.directory = folder;
  packaged.pin = { cid: ipfs, sha256: digest, bytes: plain.length };
  packaged.seal = { iv: zip.iv, wrappedKey: zip.wrappedKey, cipherName: "package.enc", cipherBytes: zip.body.length, ipfs };
  writeFileSync(file, `${JSON.stringify(document, null, 2)}\n`);
  if (source !== path.join(folder, "package.enc")) unlinkSync(source);
  sealed += 1;
  console.log("SEALED", digest.slice(0, 8), "bytes", plain.length, "cipher", zip.body.length);
}

const tempRoot = "/tmp/bizarrepulp-pin";
if (existsSync(tempRoot)) {
  for (const name of readdirSync(tempRoot)) {
    const full = path.join(tempRoot, name);
    try {
      const digest = createHash("sha256").update(readFileSync(full)).digest("hex");
      if (packages[digest]?.seal?.ipfs) {
        unlinkSync(full);
        console.log("REMOVED_PLAIN", digest.slice(0, 8));
      }
    } catch {
      console.log("TEMP_LEFT");
    }
  }
}

console.log("SEAL_DONE", sealed);
