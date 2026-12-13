import { createHash } from "node:crypto";

/**
 * Godot 4.6.2 Windows export template. It is shared by more than one game
 * when embed_pck is false, so it is not part of a game body.
 */
export const ENGINE_TEMPLATE_SHA256 = "0f62f71cb565b8c52cde789257f84ce37d3a3f1e3b740a1f09e4013ad6e850dc";

export const ORIGIN_MARK = "BIZARREPULP-ORIGIN-v1";
export const ORIGIN_FILE = "bizarrepulp.origin";

export type OriginFile = { sha256: string; bytes: Uint8Array };

export type OriginStamp = {
  ok: true;
  payloadHash: string;
  packet: string;
  created: boolean;
};

export type OriginRefusal = { ok: false; title: string; lines: string[] };

const publisherPattern = /^[0-9a-f]{56}$/;
const payloadPattern = /^[0-9a-f]{64}$/;

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The packet is recognized by this text, not by its filename. */
export function originPacket(publisher: string, payload: string): string {
  return `${ORIGIN_MARK}\npublisher ${publisher.toLowerCase()}\npayload ${payload.toLowerCase()}\n`;
}

export function readOrigin(bytes: Uint8Array): { publisher: string; payload: string } | null {
  const lines = Buffer.from(bytes).toString("utf8").split("\n");
  if (lines[0] !== ORIGIN_MARK) return null;
  const publisher = /^publisher ([0-9a-f]{56})$/.exec(lines[1] ?? "");
  const payload = /^payload ([0-9a-f]{64})$/.exec(lines[2] ?? "");
  if (!publisher || !payload) return null;
  if (lines.length > 4) return null;
  if (lines.length === 4 && lines[3] !== "") return null;
  return { publisher: publisher[1], payload: payload[1] };
}

/** Hash of the game files. The origin packet and the shared engine exe are omitted. */
export function payloadIdentity(files: OriginFile[]): string {
  const hashes = files
    .filter((file) => readOrigin(file.bytes) === null)
    .map((file) => file.sha256.trim().toLowerCase())
    .filter((hash) => payloadPattern.test(hash) && hash !== ENGINE_TEMPLATE_SHA256)
    .sort();
  if (hashes.length === 0) throw new Error("origin: no game files left beside the origin packet");
  return sha256(Buffer.from(`${hashes.join("\n")}\n`));
}

/**
 * A first publish may add the packet. A packet that names another key, or a
 * packet that does not match this body, is refused. Replacing the packet
 * does not change the payload hash.
 */
export function ensureOrigin(files: OriginFile[], publisher: string): OriginStamp | OriginRefusal {
  const key = publisher.trim().toLowerCase();
  if (!publisherPattern.test(key)) {
    return { ok: false, title: "The publisher key is not a 28-byte key hash.", lines: [] };
  }
  const packets = files.filter((file) => readOrigin(file.bytes) !== null);
  let payloadHash: string;
  try {
    payloadHash = payloadIdentity(files);
  } catch (error) {
    return { ok: false, title: "The package has no game files to mark.", lines: [error instanceof Error ? error.message : "empty package"] };
  }
  if (packets.length > 1) {
    return {
      ok: false,
      title: "The package has more than one origin packet.",
      lines: ["One game body carries one original mark."],
    };
  }
  if (packets.length === 0) {
    return { ok: true, payloadHash, packet: originPacket(key, payloadHash), created: true };
  }
  const origin = readOrigin(packets[0].bytes);
  if (!origin || origin.payload !== payloadHash) {
    return {
      ok: false,
      title: "The origin packet does not match this game body.",
      lines: ["The packet has to name the hash of these files, with the packet itself left out."],
    };
  }
  if (origin.publisher !== key) {
    return {
      ok: false,
      title: "This package is marked as an original by another key.",
      lines: [
        "The origin packet survived the copy.",
        "Publishing it under a new key would send the royalty to the copy.",
        `Original key ${origin.publisher}.`,
      ],
    };
  }
  return { ok: true, payloadHash, packet: originPacket(key, payloadHash), created: false };
}

/** Second collection of a body that is already on the press. */
export function relistRefusal(payloadHash: string): OriginRefusal {
  return {
    ok: false,
    title: "This game body already has an original.",
    lines: [
      "Those files match a game already on the press.",
      "Deleting the origin packet, or writing a new one, does not open a second collection.",
      "The royalty stays on the original record.",
      `Payload ${payloadHash}.`,
    ],
  };
}
