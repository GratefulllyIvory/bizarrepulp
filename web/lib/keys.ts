import { resolvePaymentKeyHash } from "@meshsdk/core";
import { keyName } from "bizarrepulp-off-chain/desk";

import { addressUtxos } from "./provider";
import { loadChain } from "./state";

type Asset = { unit?: string; quantity?: string };
type Utxo = { amount?: Asset[] };

export async function editionsHeld(address: string, hash: string): Promise<number[]> {
  const { press } = await loadChain();
  const game = press.games.find((item) => item.hash === hash);
  const policy = press.protocol?.keyPolicy ?? "";
  if (!game || !policy) return [];
  let body: Utxo[];
  try {
    body = await addressUtxos(address);
  } catch {
    return [];
  }
  const units = new Set<string>();
  for (const utxo of body) {
    for (const asset of utxo.amount ?? []) {
      if (asset.unit && asset.quantity && BigInt(asset.quantity) > 0n) units.add(asset.unit);
    }
  }
  const minted = Math.min(Number(game.minted), 400);
  const held: number[] = [];
  for (let edition = 1; edition <= minted; edition += 1) {
    if (units.has(policy + keyName(hash, BigInt(edition)))) held.push(edition);
  }
  return held;
}

export function paymentKey(address: string | null | undefined): string {
  if (!address) return "";
  try {
    return resolvePaymentKeyHash(address);
  } catch {
    return "";
  }
}
