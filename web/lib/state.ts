import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { deserializeDatum } from "@meshsdk/core";
import { scriptHashToBech32 } from "@meshsdk/core-cst";
import {
  decodeGame,
  decodeListing,
  decodePosition,
  decodeProposal,
  decodeState,
  decodeVoucher,
  rosterIsOnDatum,
  type Kind,
  type State,
} from "bizarrepulp-off-chain/desk";

import { hexText } from "./format";
import { LOCAL_SCRIPTS } from "./local-devnet";
import type { Press } from "./types";

type YanoUtxo = {
  tx_hash?: string;
  inline_datum?: string | null;
};

const EMPTY: Press = {
  online: false,
  slot: null,
  height: null,
  epoch: null,
  indexer: "http://localhost:7070/api/v1/",
  note: null,
  protocol: null,
  games: [],
  listings: [],
  proposals: [],
  positions: [],
  vouchers: [],
};

export function indexerUrl(): string {
  const fromEnv = process.env.INDEXER_URL?.trim();
  if (fromEnv) return fromEnv.endsWith("/") ? fromEnv : `${fromEnv}/`;
  const envPath = path.join(process.cwd(), "..", ".env");
  if (existsSync(envPath)) {
    const line = readFileSync(envPath, "utf8")
      .split(/\r?\n/)
      .find((item) => item.startsWith("INDEXER_URL="));
    const value = line?.slice("INDEXER_URL=".length).trim();
    if (value) return value.endsWith("/") ? value : `${value}/`;
  }
  return "http://localhost:7070/api/v1/";
}

function scriptAddress(hash: string): string {
  return String(scriptHashToBech32(hash, undefined, 0, false));
}

async function yano(indexer: string, suffix: string): Promise<unknown> {
  const response = await fetch(`${indexer}${suffix}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`${suffix} returned ${response.status}`);
  return response.json();
}

async function utxos(indexer: string, hash: string): Promise<YanoUtxo[]> {
  const address = scriptAddress(hash);
  const body = await yano(indexer, `addresses/${address}/utxos`);
  return Array.isArray(body) ? (body as YanoUtxo[]) : [];
}

function datum(utxo: YanoUtxo): unknown | null {
  if (!utxo.inline_datum) return null;
  try {
    return deserializeDatum(utxo.inline_datum);
  } catch {
    return null;
  }
}

function kindLabel(kind: Kind): string {
  if (kind.kind === "pay") return `Pay ${kind.pulp.toString()} PULP and ${kind.lovelace.toString()} lovelace`;
  if (kind.kind === "setClaims") {
    return kind.enabled ? `Claims open at ${kind.amount.toString()} PULP` : "Claims closed";
  }
  if (kind.kind === "setPools") return `Replace the stake roster (${kind.pools.length} pools)`;
  return `Splits ${kind.purchasable}/${kind.dao}/${kind.stake}/${kind.rewards}`;
}

function present(state: State, tx: string, rosterOnChain: boolean): Press["protocol"] {
  const { params, buckets, ids } = state;
  return {
    address: scriptAddress(LOCAL_SCRIPTS.protocol),
    tx,
    pulpPolicy: ids.pulpPolicy,
    keyPolicy: ids.keyPolicy,
    freeClaimAmount: params.freeClaimAmount.toString(),
    pulpPerAda: params.pulpPerAda.toString(),
    claimsEnabled: params.claimsEnabled,
    royaltyMinBps: Number(params.royaltyMinBps),
    royaltyMaxBps: Number(params.royaltyMaxBps),
    platformFeeBps: Number(params.platformFeeBps),
    daoMinBps: Number(params.daoMinBps),
    spentDen: (
      params.spentPurchasable + params.spentDao + params.spentStake + params.spentRewards
    ).toString(),
    spentRewards: params.spentRewards.toString(),
    purchasablePkh: params.purchasablePkh,
    claimedCount: buckets.claimed.length,
    rosterOnChain,
    pools: params.pools.map((seat) => ({ poolId: seat.poolId, weight: seat.weight.toString() })),
    buckets: {
      platform: buckets.platform.toString(),
      dao: buckets.dao.toString(),
      freeClaim: buckets.freeClaim.toString(),
      purchasable: buckets.purchasable.toString(),
      stake: buckets.stake.toString(),
      rewardReserve: buckets.rewardReserve.toString(),
      poolPulp: buckets.poolPulp.toString(),
      poolLovelace: buckets.poolLovelace.toString(),
      lpSupply: buckets.lpSupply.toString(),
      purchaseLovelace: buckets.purchaseLovelace.toString(),
      daoLovelace: buckets.daoLovelace.toString(),
      votingEscrow: buckets.votingEscrow.toString(),
      seeded: buckets.seeded,
      quarter: buckets.quarter.toString(),
      quarterSpent: buckets.quarterSpent.toString(),
      quarterStartDao: buckets.quarterStartDao.toString(),
    },
  };
}

export async function loadChain(): Promise<{ press: Press; state: State | null }> {
  const indexer = indexerUrl();
  const press: Press = { ...EMPTY, indexer, games: [], listings: [], proposals: [], positions: [], vouchers: [] };
  let state: State | null = null;
  try {
    const block = (await yano(indexer, "blocks/latest")) as {
      slot?: number;
      height?: number;
      epoch?: number;
    };
    press.online = true;
    press.slot = Number.isFinite(Number(block.slot)) ? Number(block.slot) : null;
    press.height = Number.isFinite(Number(block.height)) ? Number(block.height) : null;
    press.epoch = Number.isFinite(Number(block.epoch)) ? Number(block.epoch) : null;
  } catch {
    press.online = false;
    press.note = "The local indexer is not answering. Start Yano, then refresh.";
    return { press, state: null };
  }

  try {
    const found = await utxos(indexer, LOCAL_SCRIPTS.protocol);
    const carrying = found.find((item) => item.inline_datum);
    const decoded = carrying ? datum(carrying) : null;
    if (carrying && decoded) {
      state = decodeState(decoded);
      press.protocol = present(state, carrying.tx_hash ?? "", rosterIsOnDatum(decoded));
    } else {
      press.note = "Yano is up. No PULP press output was found at the last local script address.";
    }
  } catch (error) {
    press.note = error instanceof Error ? error.message : "The press output could not be read.";
  }

  const take = async <T>(hash: string, read: (value: unknown) => T): Promise<Array<{ tx: string; value: T }>> => {
    try {
      const rows = await utxos(indexer, hash);
      return rows.flatMap((row) => {
        const value = datum(row);
        if (!value) return [];
        try {
          return [{ tx: row.tx_hash ?? "", value: read(value) }];
        } catch {
          return [];
        }
      });
    } catch {
      return [];
    }
  };

  const [games, listings, proposals, positions, vouchers] = await Promise.all([
    take(LOCAL_SCRIPTS.game, decodeGame),
    take(LOCAL_SCRIPTS.market, decodeListing),
    take(LOCAL_SCRIPTS.proposal, decodeProposal),
    take(LOCAL_SCRIPTS.position, decodePosition),
    take(LOCAL_SCRIPTS.voucher, decodeVoucher),
  ]);

  press.games = games.map(({ tx, value }) => ({
    tx,
    title: hexText(value.meta) || "Untitled edition",
    hash: value.contentHash,
    minted: value.minted.toString(),
    maxCopies: value.maxCopies.toString(),
    royaltyBps: Number(value.royaltyBps),
    allowAda: value.allowAda,
    allowPulp: value.allowPulp,
    mintPrice: value.mintPrice.toString(),
    owner: value.owner,
  }));
  press.listings = listings.map(({ tx, value }) => ({
    tx,
    edition: value.edition.toString(),
    price: value.price.toString(),
    currency: value.currency,
    seller: value.seller,
    gameHash: value.gameHash,
  }));
  press.proposals = proposals.map(({ tx, value }) => ({
    tx,
    id: value.id.toString(),
    label: kindLabel(value.kind),
    yes: value.yes.toString(),
    no: value.no.toString(),
    executed: value.executed,
    voters: value.voters.length,
  }));
  press.positions = positions.map(({ tx, value }) => ({
    tx,
    owner: value.owner,
    shares: value.shares.toString(),
    debt: value.debt.toString(),
  }));
  press.vouchers = vouchers.map(({ tx, value }) => ({
    tx,
    recipient: value.recipient,
    amount: value.amount.toString(),
    expire: value.expire.toString(),
  }));

  return { press, state };
}
