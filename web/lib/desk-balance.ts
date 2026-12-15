import { readFileSync } from "node:fs";

import { MeshWallet, YaciProvider } from "@meshsdk/core";

import { pulp as formatPulp } from "@/lib/format";
import { addressUtxos } from "@/lib/provider";
import { loadChain } from "@/lib/state";

const WALLET_FILE = "C:\\Users\\djbb1\\djbb\\bizarrepulp-wallets.json";
const FRESH_MS = 10_000;

export type DeskAsset = { unit: string; quantity: string };

export type DeskBalance = {
  address: string;
  ada: string;
  pulp: string;
  balance: DeskAsset[];
};

type Saved = { wallets?: Record<string, { words?: string }> };
type IndexedUtxo = { amount?: { unit?: string; quantity?: string }[] };

let addressMemo = "";
let policyMemo = "";
let snapshot: { at: number; value: DeskBalance } | null = null;

function formatAda(lovelace: bigint): string {
  return (Number(lovelace) / 1_000_000).toLocaleString("en-US");
}

/** Resolve the desk address once per process. Later reads use the indexer. */
async function rememberAddress(): Promise<string | null> {
  if (addressMemo) return addressMemo;
  let saved: Saved;
  try {
    saved = JSON.parse(readFileSync(WALLET_FILE, "utf8")) as Saved;
  } catch {
    return null;
  }
  const words = saved.wallets?.desk?.words?.trim();
  if (!words) return null;
  const provider = new YaciProvider("http://127.0.0.1:7070/api/v1");
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: words.split(/\s+/) },
  });
  await wallet.init();
  addressMemo = await wallet.getChangeAddress();
  return addressMemo || null;
}

async function pulpPolicy(): Promise<string> {
  if (policyMemo) return policyMemo;
  try {
    const { press } = await loadChain();
    policyMemo = press.protocol?.pulpPolicy ?? "";
  } catch {
    policyMemo = "";
  }
  return policyMemo;
}

async function fromIndexer(address: string): Promise<DeskBalance | null> {
  let body: IndexedUtxo[];
  try {
    body = await addressUtxos(address);
  } catch {
    return null;
  }
  const totals = new Map<string, bigint>();
  for (const utxo of Array.isArray(body) ? body : []) {
    for (const asset of utxo.amount ?? []) {
      if (!asset.unit || asset.quantity === undefined) continue;
      totals.set(asset.unit, (totals.get(asset.unit) ?? 0n) + BigInt(asset.quantity));
    }
  }
  const policy = await pulpPolicy();
  const balance = [...totals.entries()].map(([unit, quantity]) => ({ unit, quantity: quantity.toString() }));
  const pulpQty = policy ? (totals.get(`${policy}50554c50`) ?? 0n) : 0n;
  return {
    address,
    ada: formatAda(totals.get("lovelace") ?? 0n),
    pulp: formatPulp(pulpQty),
    balance,
  };
}

/** Desk ADA and PULP. The address is opened once. A 10 second snapshot serves the header. */
export async function readDeskBalance(): Promise<DeskBalance | null> {
  if ((process.env.CARDANO_NETWORK || "").toLowerCase() === "mainnet") return null;
  if (snapshot && Date.now() - snapshot.at < FRESH_MS) return snapshot.value;
  try {
    const address = await rememberAddress();
    if (!address) return snapshot?.value ?? null;
    const value = await fromIndexer(address);
    if (!value) return snapshot?.value ?? null;
    snapshot = { at: Date.now(), value };
    return value;
  } catch {
    return snapshot?.value ?? null;
  }
}
