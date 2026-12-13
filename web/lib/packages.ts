import { existsSync, readFileSync } from "node:fs";

import { pulpDataFile } from "./data-dir";

const FILE = pulpDataFile("bizarrepulp-packages.json");

export type PinnedFile = { name: string; bytes: number; sha256: string };

export type PinnedPackage = {
  title: string;
  directory: string;
  files: PinnedFile[];
  scan?: { clean: boolean; at: string; detail: string };
  pin?: { cid: string; sha256: string; bytes: number };
};

export function packageByHash(hash: string): PinnedPackage | null {
  if (!existsSync(FILE)) return null;
  try {
    const parsed = JSON.parse(readFileSync(FILE, "utf8")) as { packages?: Record<string, PinnedPackage> };
    for (const packaged of Object.values(parsed.packages ?? {})) {
      if (packaged.pin?.sha256 === hash) return packaged;
    }
  } catch {
    return null;
  }
  return null;
}
