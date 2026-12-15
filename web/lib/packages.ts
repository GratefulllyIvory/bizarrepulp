import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { pulpDataFile } from "./data-dir";

const FILE = pulpDataFile("bizarrepulp-packages.json");

export type PinnedFile = { name: string; bytes: number; sha256: string };

export type ContentSeal = {
  /** AES-GCM nonce for the zip, base64. */
  iv: string;
  /** Content key wrapped by the desk secret. This is not the NFT. */
  wrappedKey: string;
  cipherName: string;
  cipherBytes: number;
  /** Public IPFS address of the encrypted zip. */
  ipfs: string;
};

export type PinnedPackage = {
  title: string;
  directory: string;
  files: PinnedFile[];
  scan?: { clean: boolean; at: string; detail: string };
  pin?: { cid: string; sha256: string; bytes: number };
  seal?: ContentSeal;
};

function readPackages(): Record<string, PinnedPackage> {
  if (!existsSync(FILE)) return {};
  try {
    const parsed = JSON.parse(readFileSync(FILE, "utf8")) as { packages?: Record<string, PinnedPackage> };
    return parsed.packages && typeof parsed.packages === "object" ? parsed.packages : {};
  } catch {
    return {};
  }
}

export function packageByHash(hash: string): PinnedPackage | null {
  for (const packaged of Object.values(readPackages())) {
    if (packaged.pin?.sha256 === hash) return packaged;
  }
  return null;
}

export function cleanPackage(hash: string): PinnedPackage | null {
  const found = packageByHash(hash);
  if (!found?.pin || !found.scan?.clean || found.pin.sha256 !== hash) return null;
  if (!found.seal?.wrappedKey || !/^baf[a-z2-7]+$/.test(found.seal.ipfs)) return null;
  return found;
}

export function savePinnedPackage(packaged: PinnedPackage) {
  const hash = packaged.pin?.sha256 ?? "";
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("The pin has no package hash.");
  if (!packaged.seal?.wrappedKey || !/^baf[a-z2-7]+$/.test(packaged.seal.ipfs)) {
    throw new Error("The pin has no encrypted copy.");
  }
  const packages = readPackages();
  packages[hash] = packaged;
  writeFileSync(FILE, `${JSON.stringify({ packages }, null, 2)}\n`);
}
