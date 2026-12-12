import { resolvePaymentKeyHash } from "@meshsdk/core";
import { keyName } from "bizarrepulp-off-chain/desk";

import { packageArt } from "./daegon-package";
import { packageByHash } from "./packages";
import { artFor } from "./storefront";
import { indexerUrl, loadChain } from "./state";

export type CollectedItem = {
  id: string;
  title: string;
  detail: string;
  art: string | null;
  hash: string | null;
  edition: string;
  pinned: boolean;
  files: string[];
  listed: boolean;
  listPrice: string;
  listCurrency: "ada" | "pulp" | "";
};

export type CreatedItem = {
  id: string;
  title: string;
  detail: string;
  hash: string;
};

export type WalletTx = {
  hash: string;
  summary: string;
};

export type ProfileHoldings = {
  ada: string;
  pulp: string;
  pulpRaw: string;
  collected: CollectedItem[];
  created: CreatedItem[];
  activity: WalletTx[];
  activityNote: string;
};

type Asset = { unit?: string; quantity?: string };
type Utxo = { tx_hash?: string; amount?: Asset[] };

export async function loadProfile(address: string): Promise<ProfileHoldings> {
  const { press } = await loadChain();
  const indexer = indexerUrl();
  const response = await fetch(`${indexer}addresses/${address}/utxos`, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`The wallet balance returned ${response.status}.`);
  const body = (await response.json()) as Utxo[];
  const totals = new Map<string, bigint>();
  for (const utxo of Array.isArray(body) ? body : []) {
    for (const asset of utxo.amount ?? []) {
      if (!asset.unit || asset.quantity === undefined) continue;
      totals.set(asset.unit, (totals.get(asset.unit) ?? 0n) + BigInt(asset.quantity));
    }
  }
  const lovelace = totals.get("lovelace") ?? 0n;
  const pulpUnit = press.protocol ? `${press.protocol.pulpPolicy}50554c50` : "";
  const pulp = pulpUnit ? (totals.get(pulpUnit) ?? 0n) : 0n;
  const keyPolicy = press.protocol?.keyPolicy ?? "";
  const activity = await walletActivity(indexer, address, Array.isArray(body) ? body : [], pulpUnit, keyPolicy);
  const collected: CollectedItem[] = [];
  for (const [unit, quantity] of totals) {
    if (!keyPolicy || !unit.startsWith(keyPolicy) || unit === keyPolicy || quantity <= 0n) continue;
    const name = unit.slice(keyPolicy.length);
    const game = press.games.find((item) => {
      const minted = Number(item.minted);
      if (!Number.isSafeInteger(minted) || minted < 1) return false;
      for (let edition = 1; edition <= Math.min(minted, 400); edition += 1) {
        if (keyName(item.hash, BigInt(edition)) === name) return true;
      }
      return false;
    });
    let edition = "";
    if (game) {
      const minted = Math.min(Number(game.minted), 400);
      for (let number = 1; number <= minted; number += 1) {
        if (keyName(game.hash, BigInt(number)) === name) edition = String(number);
      }
    }
    const packaged = game ? packageByHash(game.hash) : null;
    collected.push({
      id: unit,
      title: game?.title ?? "Edition key",
      detail: game
        ? `Edition ${edition} of ${game.maxCopies}. A held key can download and check the Windows build.`
        : "This key does not match a game record on the press.",
      art: game ? artFor(game.title, packageArt(game.hash)) : null,
      hash: game?.hash ?? null,
      edition,
      pinned: Boolean(packaged?.pin),
      files: packaged?.files.map((file) => file.name) ?? [],
      listed: false,
      listPrice: "",
      listCurrency: "",
    });
  }
  let owner = "";
  try {
    owner = resolvePaymentKeyHash(address);
  } catch {
    owner = "";
  }
  if (owner) {
    for (const listing of press.listings) {
      if (listing.seller !== owner) continue;
      const game = press.games.find((item) => item.hash === listing.gameHash);
      const packaged = game ? packageByHash(game.hash) : null;
      const currency = listing.currency === "ada" ? "ada" : "pulp";
      const priceLabel = currency === "ada" ? `${Number(listing.price) / 1_000_000} ADA` : `${Number(listing.price).toLocaleString("en-US")} PULP`;
      collected.push({
        id: listing.tx,
        title: game?.title ?? "Listed key",
        detail: `Edition ${listing.edition} is listed for ${priceLabel}. Cancel the listing to bring the key back.`,
        art: game ? artFor(game.title, packageArt(game.hash)) : null,
        hash: listing.gameHash,
        edition: listing.edition,
        pinned: Boolean(packaged?.pin),
        files: packaged?.files.map((file) => file.name) ?? [],
        listed: true,
        listPrice: listing.price,
        listCurrency: currency,
      });
    }
  }
  const created: CreatedItem[] = owner
    ? press.games
        .filter((game) => game.owner === owner)
        .map((game) => ({
          id: game.tx,
          title: game.title,
          detail: `Minted ${game.minted} of ${game.maxCopies}. Royalty ${game.royaltyBps / 100}%.`,
          hash: game.hash,
        }))
    : [];
  return {
    ada: (Number(lovelace) / 1_000_000).toLocaleString("en-US"),
    pulp: Number(pulp).toLocaleString("en-US"),
    pulpRaw: pulp.toString(),
    collected,
    created,
    activity: activity.items,
    activityNote: activity.note,
  };
}

function adaLabel(lovelace: bigint): string {
  return (Number(lovelace) / 1_000_000).toLocaleString("en-US");
}

function unspentActivity(utxos: Utxo[], pulpUnit: string, keyPolicy: string): WalletTx[] {
  const groups = new Map<string, { lovelace: bigint; pulp: bigint; keys: number }>();
  for (const utxo of utxos) {
    const hash = utxo.tx_hash ?? "";
    if (!/^[0-9a-f]{64}$/.test(hash)) continue;
    const group = groups.get(hash) ?? { lovelace: 0n, pulp: 0n, keys: 0 };
    for (const asset of utxo.amount ?? []) {
      if (!asset.unit || asset.quantity === undefined) continue;
      const quantity = BigInt(asset.quantity);
      if (asset.unit === "lovelace") group.lovelace += quantity;
      else if (pulpUnit && asset.unit === pulpUnit) group.pulp += quantity;
      else if (keyPolicy && asset.unit.startsWith(keyPolicy) && asset.unit !== keyPolicy && quantity > 0n) group.keys += 1;
    }
    groups.set(hash, group);
  }
  return [...groups.entries()].slice(0, 20).map(([hash, group]) => {
    const parts = [`${adaLabel(group.lovelace)} ADA`];
    if (group.pulp > 0n) parts.push(`${Number(group.pulp).toLocaleString("en-US")} PULP`);
    if (group.keys > 0) parts.push(group.keys === 1 ? "1 key" : `${group.keys} keys`);
    return { hash, summary: `Still at this wallet: ${parts.join(" · ")}` };
  });
}

async function walletActivity(
  indexer: string,
  address: string,
  utxos: Utxo[],
  pulpUnit: string,
  keyPolicy: string,
): Promise<{ items: WalletTx[]; note: string }> {
  const unspent = unspentActivity(utxos, pulpUnit, keyPolicy);
  try {
    const response = await fetch(`${indexer}addresses/${encodeURIComponent(address)}/transactions?count=20&order=desc`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const body = (await response.json()) as unknown;
      const items = Array.isArray(body)
        ? body
            .map((item) => {
              const record = item && typeof item === "object" ? (item as Record<string, unknown>) : null;
              const hash = typeof record?.tx_hash === "string" ? record.tx_hash : "";
              if (!/^[0-9a-f]{64}$/.test(hash)) return null;
              const height = typeof record?.block_height === "number" ? `Block ${record.block_height}` : "On chain";
              return { hash, summary: height };
            })
            .filter((item): item is WalletTx => item !== null)
            .slice(0, 20)
        : [];
      if (items.length > 0) {
        return { items, note: "Recent transactions recorded for this address." };
      }
    }
  } catch {
    // The unspent outputs below still describe what the wallet holds.
  }
  return {
    items: unspent,
    note: "These are the transactions still holding ADA, PULP, or keys at this wallet. This devnet does not keep an archive of spent transactions.",
  };
}
