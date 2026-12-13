import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { ensureOrigin, originPacket, payloadIdentity, readOrigin, relistRefusal } from "./origin.js";

function file(text: string) {
  const bytes = Buffer.from(text);
  return { sha256: createHash("sha256").update(bytes).digest("hex"), bytes };
}

const maker = "ab".repeat(28);
const copier = "cd".repeat(28);

describe("origin packet", () => {
  const body = [file("game-bytes-v1")];

  it("stamps a first publish and leaves the packet out of the body hash", () => {
    const stamped = ensureOrigin(body, maker);
    expect(stamped.ok).toBe(true);
    if (!stamped.ok) return;
    expect(stamped.created).toBe(true);
    const packet = file(stamped.packet);
    expect(payloadIdentity([...body, packet])).toBe(stamped.payloadHash);
    expect(readOrigin(packet.bytes)?.publisher).toBe(maker);
    const again = ensureOrigin([...body, packet], maker);
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.created).toBe(false);
    expect(again.payloadHash).toBe(stamped.payloadHash);
  });

  it("flags a copy that still carries the original packet", () => {
    const stamped = ensureOrigin(body, maker);
    expect(stamped.ok).toBe(true);
    if (!stamped.ok) return;
    const copied = ensureOrigin([...body, file(stamped.packet)], copier);
    expect(copied.ok).toBe(false);
    if (copied.ok) return;
    expect(copied.title).toMatch(/another key/);
  });

  it("flags a copy that swaps in its own packet", () => {
    const first = ensureOrigin(body, maker);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const swapped = ensureOrigin([...body, file(originPacket(copier, first.payloadHash))], copier);
    expect(swapped.ok).toBe(true);
    if (!swapped.ok) return;
    expect(swapped.payloadHash).toBe(first.payloadHash);
    expect(relistRefusal(swapped.payloadHash).title).toMatch(/already has an original/);
  });

  it("treats a changed game file as a new body", () => {
    const first = ensureOrigin(body, maker);
    const next = ensureOrigin([file("game-bytes-v2")], maker);
    expect(first.ok && next.ok).toBe(true);
    if (!first.ok || !next.ok) return;
    expect(next.payloadHash).not.toBe(first.payloadHash);
  });
});
