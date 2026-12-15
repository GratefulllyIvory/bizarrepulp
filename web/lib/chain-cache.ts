import { readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { scriptHashToBech32 } from "@meshsdk/core-cst";
import { unstable_noStore as noStore } from "next/cache";

import { pulpDataFile } from "./data-dir";
import { LOCAL_SCRIPTS } from "./local-devnet";
import { MAINNET_SCRIPTS } from "./mainnet";
import { PREPROD_SCRIPTS } from "./preprod";
import { addressUtxos, cardanoNetwork, chainTip, type ChainTip, type ChainUtxo } from "./provider";

/** A fresh read is reused for this long. The public provider allowance is
 * small, and the banner asks for the tip on a short timer. */
const FRESH_MS = 10 * 60 * 1000;

/** After a failed read, wait this long before asking again. Failed calls
 * still count, so a short retry would keep the desk over the daily cap. */
const RETRY_MS = 30 * 60 * 1000;

/** After a wallet submit, look for that transaction until this deadline.
 * A miss waits WATCH_RETRY_MS and does not replace the saved copy. */
const WATCH_MS = 3 * 60 * 1000;
const WATCH_RETRY_MS = 20 * 1000;

const FILE_NAME = "chain-cache.json";

const ROLES = ["protocol", "game", "market", "position", "proposal", "voucher"] as const;

type Watch = { txHash: string; until: number; nextTry: number; fingerprint: string };

export type ChainSnapshot = {
  version: 1;
  savedAt: number;
  network: string;
  tip: ChainTip;
  utxos: Record<string, ChainUtxo[]>;
  retryAfter?: number;
  watch?: Watch;
};

type CacheHit = { snapshot: ChainSnapshot; fresh: boolean };

let memory: ChainSnapshot | null = null;
let inflight: Promise<CacheHit> | null = null;
let pendingWatch: Watch | null = null;

export function deskScriptHashes(): Record<(typeof ROLES)[number], string> {
  const network = cardanoNetwork();
  const source = network === "mainnet" ? MAINNET_SCRIPTS : network === "preprod" ? PREPROD_SCRIPTS : LOCAL_SCRIPTS;
  return {
    protocol: source.protocol,
    game: source.game,
    market: source.market,
    position: source.position,
    proposal: source.proposal,
    voucher: source.voucher,
  };
}

export function scriptAddress(hash: string): string {
  const networkId = cardanoNetwork() === "mainnet" ? 1 : 0;
  return String(scriptHashToBech32(hash, undefined, networkId, false));
}

function finiteOrNull(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return undefined;
}

function usable(value: unknown): value is ChainSnapshot {
  if (!value || typeof value !== "object") return false;
  const snap = value as ChainSnapshot;
  if (snap.version !== 1 || snap.network !== cardanoNetwork() || typeof snap.savedAt !== "number") return false;
  const slot = finiteOrNull(snap.tip?.slot);
  const height = finiteOrNull(snap.tip?.height);
  const epoch = finiteOrNull(snap.tip?.epoch);
  if (slot === undefined || height === undefined || epoch === undefined) return false;
  if (!snap.utxos || typeof snap.utxos !== "object") return false;
  return Object.values(deskScriptHashes()).every((hash) => Array.isArray(snap.utxos[hash]));
}

function cacheFile(): string {
  return pulpDataFile(FILE_NAME);
}

function readDisk(): ChainSnapshot | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(cacheFile(), "utf8"));
    return usable(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function fingerprint(utxos: Record<string, ChainUtxo[]>): string {
  const refs: string[] = [];
  for (const rows of Object.values(utxos)) {
    for (const row of rows) refs.push(`${row.tx_hash}:${row.output_index}`);
  }
  refs.sort();
  return refs.join(",");
}

function includesTx(utxos: Record<string, ChainUtxo[]>, txHash: string): boolean {
  for (const rows of Object.values(utxos)) {
    for (const row of rows) {
      if (row.tx_hash.toLowerCase() === txHash) return true;
    }
  }
  return false;
}

function activeWatch(snap: ChainSnapshot | null, now: number): Watch | null {
  const watch = snap?.watch;
  if (!watch || typeof watch.txHash !== "string" || !/^[0-9a-f]{64}$/.test(watch.txHash)) return null;
  if (typeof watch.until !== "number" || now >= watch.until) return null;
  if (typeof watch.nextTry !== "number" || typeof watch.fingerprint !== "string") return null;
  return watch;
}

function loadCurrent(): ChainSnapshot | null {
  const disk = readDisk();
  const mem = usable(memory) ? memory : null;
  const now = Date.now();
  if (activeWatch(disk, now)) return disk;
  if (activeWatch(mem, now)) return mem;
  if (mem && disk) return mem.savedAt >= disk.savedAt ? mem : disk;
  return mem ?? disk;
}

function remember(snap: ChainSnapshot): void {
  memory = snap;
  try {
    writeDisk(snap);
  } catch {
    // The in-memory copy still covers this process.
  }
}

/** Remember a submitted transaction so the next reads look for it. A miss
 * keeps the saved copy. The public allowance stays intact because this is
 * one short watch per submit, not a read on every page view. */
export function watchSubmittedTx(txHash: string): void {
  const hash = txHash.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash)) return;
  const now = Date.now();
  const current = loadCurrent();
  const watch: Watch = {
    txHash: hash,
    until: now + WATCH_MS,
    nextTry: now,
    fingerprint: current ? fingerprint(current.utxos) : "",
  };
  pendingWatch = watch;
  if (!current) return;
  remember({ ...current, watch });
}

function writeDisk(snap: ChainSnapshot): void {
  const file = cacheFile();
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(snap));
  try {
    unlinkSync(file);
  } catch {
    // The first save has nothing to replace.
  }
  renameSync(tmp, file);
}

async function collect(): Promise<ChainSnapshot> {
  const hashes = Object.values(deskScriptHashes());
  const tip = await chainTip();
  const rows = await Promise.all(hashes.map(async (hash) => [hash, await addressUtxos(scriptAddress(hash))] as const));
  const utxos: Record<string, ChainUtxo[]> = {};
  for (const [hash, found] of rows) utxos[hash] = found;
  return { version: 1, savedAt: Date.now(), network: cardanoNetwork(), tip, utxos };
}

async function resolve(): Promise<CacheHit> {
  const now = Date.now();
  let current = loadCurrent();
  if (pendingWatch && current && !activeWatch(current, now)) {
    current = { ...current, watch: pendingWatch };
    remember(current);
  }
  const watch = activeWatch(current, now) ?? (pendingWatch && now < pendingWatch.until ? pendingWatch : null);
  if (current?.retryAfter && now < current.retryAfter) {
    memory = current;
    return { snapshot: current, fresh: false };
  }
  if (current && !watch && now < current.savedAt + FRESH_MS) {
    memory = current;
    return { snapshot: current, fresh: true };
  }
  if (watch && current && now < watch.nextTry) {
    memory = current;
    return { snapshot: current, fresh: true };
  }
  try {
    const snap = await collect();
    const moved = watch
      ? includesTx(snap.utxos, watch.txHash) || (watch.fingerprint !== "" && fingerprint(snap.utxos) !== watch.fingerprint)
      : true;
    if (watch && !moved) {
      const held: ChainSnapshot = {
        ...(current ?? snap),
        watch: { ...watch, nextTry: Date.now() + WATCH_RETRY_MS },
      };
      delete held.retryAfter;
      remember(held);
      pendingWatch = null;
      return { snapshot: held, fresh: true };
    }
    const saved: ChainSnapshot = { ...snap };
    delete saved.watch;
    delete saved.retryAfter;
    remember(saved);
    pendingWatch = null;
    return { snapshot: saved, fresh: true };
  } catch (error) {
    pendingWatch = watch;
    if (!current) throw error;
    const held: ChainSnapshot = { ...current, retryAfter: Date.now() + RETRY_MS };
    if (watch) held.watch = watch;
    remember(held);
    return { snapshot: held, fresh: false };
  }
}

/** The last good press read. Pages and the tip banner share it. A provider
 * failure returns that copy instead of an empty desk. */
export function chainSnapshot(): Promise<CacheHit> {
  noStore();
  if (!inflight) {
    inflight = resolve().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}
