import { createHash } from "node:crypto";

/**
 * Godot 4.6.2 Windows export template. Daegon's Last Call and
 * Vengeance of the Evermore Assassins share this exe byte for byte
 * when embed_pck is false. It is not part of a game's identity.
 */
export const ENGINE_TEMPLATE_SHA256 = new Set([
  "0f62f71cb565b8c52cde789257f84ce37d3a3f1e3b740a1f09e4013ad6e850dc",
]);

export type IdentityFile = { sha256: string; origin?: boolean };

/**
 * SHA-256 of the sorted file hashes. Filenames are ignored. The shared engine
 * template is omitted. An origin packet is omitted too: swapping that packet
 * does not make a new game.
 */
export function packageIdentity(files: IdentityFile[]): string {
  const hashes = files
    .filter((file) => !file.origin)
    .map((file) => file.sha256.trim().toLowerCase())
    .filter((sha) => /^[0-9a-f]{64}$/.test(sha) && !ENGINE_TEMPLATE_SHA256.has(sha))
    .sort();
  if (hashes.length === 0) throw new Error("identity: no package files left after the engine template");
  return createHash("sha256").update(`${hashes.join("\n")}\n`).digest("hex");
}

export function sameIdentity(left: IdentityFile[], right: IdentityFile[]): boolean {
  return packageIdentity(left) === packageIdentity(right);
}
