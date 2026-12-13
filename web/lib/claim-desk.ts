import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { pulpDataDir } from "./data-dir";

const ROOT = path.join(pulpDataDir(), "bizarrepulp-claims");
const IMAGE_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export const CLAIM_IMAGE_LIMIT = 5;
export const CLAIM_IMAGE_BYTES = 4_000_000;

export type ClaimPacket = {
  id: string;
  gameHash: string;
  justification: string;
  bounty: string;
  images: string[];
  created: string;
};

export type RuleDraft = {
  id: string;
  lane: "datum" | "stake";
  kind: string;
  label: string;
  created: string;
};

export function claimImageType(file: string): string | null {
  if (!/^[\w.-]+$/.test(file) || file.includes("..")) return null;
  return IMAGE_TYPES[path.extname(file).toLowerCase()] ?? null;
}

export function listClaimPackets(): ClaimPacket[] {
  const index = path.join(ROOT, "packets.json");
  if (!existsSync(index)) return [];
  const parsed = JSON.parse(readFileSync(index, "utf8")) as ClaimPacket[];
  return Array.isArray(parsed) ? parsed : [];
}

export function readClaimImage(id: string, file: string): { bytes: Buffer; type: string } | null {
  const type = claimImageType(file);
  if (!/^[0-9a-f-]{36}$/i.test(id) || !type) return null;
  const full = path.join(ROOT, id, file);
  if (!existsSync(full)) return null;
  return { bytes: readFileSync(full), type };
}

export function saveClaimPacket(input: {
  gameHash: string;
  justification: string;
  bounty: string;
  files: Array<{ name: string; bytes: Buffer }>;
}): ClaimPacket {
  if (input.files.length > CLAIM_IMAGE_LIMIT) throw new Error("A claim can include 5 images.");
  const id = randomUUID();
  const dir = path.join(ROOT, id);
  mkdirSync(dir, { recursive: true });
  const images = input.files.map((file) => {
    const ext = path.extname(file.name).toLowerCase();
    const name = `${randomUUID()}${ext}`;
    writeFileSync(path.join(dir, name), file.bytes);
    return name;
  });
  const packet: ClaimPacket = {
    id,
    gameHash: input.gameHash,
    justification: input.justification,
    bounty: input.bounty,
    images,
    created: new Date().toISOString(),
  };
  const packets = listClaimPackets();
  packets.unshift(packet);
  mkdirSync(ROOT, { recursive: true });
  writeFileSync(path.join(ROOT, "packets.json"), JSON.stringify(packets, null, 2));
  return packet;
}

export function listRuleDrafts(): RuleDraft[] {
  const index = path.join(ROOT, "drafts.json");
  if (!existsSync(index)) return [];
  const parsed = JSON.parse(readFileSync(index, "utf8")) as RuleDraft[];
  return Array.isArray(parsed) ? parsed : [];
}

export function saveRuleDraft(draft: Omit<RuleDraft, "id" | "created">): RuleDraft {
  const row: RuleDraft = { ...draft, id: randomUUID(), created: new Date().toISOString() };
  const drafts = listRuleDrafts();
  drafts.unshift(row);
  mkdirSync(ROOT, { recursive: true });
  writeFileSync(path.join(ROOT, "drafts.json"), JSON.stringify(drafts, null, 2));
  return row;
}
