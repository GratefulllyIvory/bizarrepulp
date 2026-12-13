import { deserializeDatum } from "@meshsdk/core";
import { scriptHashToBech32 } from "@meshsdk/core-cst";
import {
  claimedListOnDatum,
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

import { hexText, pulp } from "./format";
import { LOCAL_SCRIPTS } from "./local-devnet";
import { MAINNET_POLICIES, MAINNET_SCRIPTS } from "./mainnet";
import { PREPROD_POLICIES, PREPROD_SCRIPTS } from "./preprod";
import { addressUtxos, cardanoNetwork, chainTip, providerLabel, type ChainUtxo } from "./provider";
import type { Press } from "./types";

type YanoUtxo = ChainUtxo & {
  slot?: number;
  block_slot?: number;
  blockSlot?: number;
  outputIndex?: number;
};

const EMPTY: Press = {
  online: false,
  slot: null,
  height: null,
  epoch: null,
  indexer: "koios:preprod",
  note: null,
  protocol: null,
  games: [],
  listings: [],
  proposals: [],
  positions: [],
  vouchers: [],
};

export function indexerUrl(): string {
  return providerLabel();
}

function activeScripts() {
  const network = cardanoNetwork();
  if (network === "preprod") {
    return {
      ...LOCAL_SCRIPTS,
      protocol: PREPROD_SCRIPTS.protocol,
      game: PREPROD_SCRIPTS.game,
      market: PREPROD_SCRIPTS.market,
      position: PREPROD_SCRIPTS.position,
      proposal: PREPROD_SCRIPTS.proposal,
      voucher: PREPROD_SCRIPTS.voucher,
    };
  }
  if (network === "mainnet") {
    return {
      ...LOCAL_SCRIPTS,
      protocol: MAINNET_SCRIPTS.protocol,
      game: MAINNET_SCRIPTS.game,
      market: MAINNET_SCRIPTS.market,
      position: MAINNET_SCRIPTS.position,
      proposal: MAINNET_SCRIPTS.proposal,
      voucher: MAINNET_SCRIPTS.voucher,
    };
  }
  return LOCAL_SCRIPTS;
}

function scriptAddress(hash: string): string {
  const networkId = cardanoNetwork() === "mainnet" ? 1 : 0;
  return String(scriptHashToBech32(hash, undefined, networkId, false));
}

async function utxos(hash: string): Promise<YanoUtxo[]> {
  return addressUtxos(scriptAddress(hash));
}

function finite(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function placed(utxo: YanoUtxo): { slot: number | null; outputIndex: number | null } {
  return {
    slot: finite(utxo.slot) ?? finite(utxo.block_slot) ?? finite(utxo.blockSlot),
    outputIndex: finite(utxo.output_index) ?? finite(utxo.outputIndex),
  };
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
  if (kind.kind === "setSplits") return `Splits ${kind.purchasable}/${kind.dao}/${kind.stake}/${kind.rewards}`;
  if (kind.kind === "operate") return `Operate ${kind.pulp.toString()} PULP`;
  if (kind.kind === "setOpsCap") return `Operate cap ${kind.amount.toString()} PULP`;
  if (kind.kind === "migrate") return "Migrate the protocol script";
  if (kind.kind === "issueStake") return `Issue ${kind.amount.toString()} PULP to seated pools`;
  if (kind.kind === "redraw") return "Redraw a seated pool by lottery";
  if (kind.kind === "copyright") return "Copyright claim";
  if (kind.kind === "replenish") return `Replenish the reward pool with ${pulp(kind.amount)} PULP from the DAO reserve`;
  if (kind.kind === "append") return "Open the lowest empty seat into a draw";
  return "Proposal";
}

function channelOf(kind: Kind): "funding" | "rules" | "copyright" | "discretionary" {
  if (kind.kind === "pay") return "funding";
  if (kind.kind === "copyright" || kind.kind === "replenish") return "copyright";
  if (kind.kind === "operate" || kind.kind === "setOpsCap" || kind.kind === "migrate") return "discretionary";
  return "rules";
}

function laneOf(kind: Kind): "datum" | "stake" | "" {
  if (kind.kind === "setClaims" || kind.kind === "setSplits") return "datum";
  if (kind.kind === "issueStake" || kind.kind === "redraw" || kind.kind === "append") return "stake";
  return "";
}

const PULP_SCALE = 1_000_000n;

/// The running devnet stores whole PULP. The pages divide by 1_000_000, so a
/// legacy amount is lifted into base units for display only.
function pulpUnits(value: bigint, legacy: boolean): string {
  return (legacy ? value * PULP_SCALE : value).toString();
}

function present(state: State, tx: string, rosterOnChain: boolean, legacy: boolean, claimedCount: number): Press["protocol"] {
  const { params, buckets, ids } = state;
  return {
    address: scriptAddress(activeScripts().protocol),
    tx,
    pulpPolicy: ids.pulpPolicy,
    keyPolicy: ids.keyPolicy,
    freeClaimAmount: pulpUnits(params.freeClaimAmount, legacy),
    pulpPerAda: params.pulpPerAda.toString(),
    claimsEnabled: params.claimsEnabled,
    royaltyMinBps: Number(params.royaltyMinBps),
    royaltyMaxBps: Number(params.royaltyMaxBps),
    platformFeeBps: Number(params.platformFeeBps),
    daoMinBps: Number(params.daoMinBps),
    spentDen: (
      params.spentPurchasable + params.spentDao + params.spentStake + params.spentRewards
    ).toString(),
    spentPurchasable: params.spentPurchasable.toString(),
    spentDao: params.spentDao.toString(),
    spentStake: params.spentStake.toString(),
    spentRewards: params.spentRewards.toString(),
    claimSunset: params.claimSunset.toString(),
    purchasablePkh: params.purchasablePkh,
    claimedCount,
    rosterOnChain,
    seats: params.seats.map((seat, index) =>
      seat.tag === "filled"
        ? { index, tag: "filled" as const, poolId: seat.poolId, payPkh: seat.payPkh }
        : seat.tag === "drawing"
          ? { index, tag: "drawing" as const }
          : { index, tag: "empty" as const },
    ),
    pools: params.seats.flatMap((seat) =>
      seat.tag === "filled" ? [{ poolId: seat.poolId, weight: "1" }] : [],
    ),
    buckets: {
      platform: pulpUnits(buckets.platform, legacy),
      dao: pulpUnits(buckets.dao, legacy),
      freeClaim: pulpUnits(buckets.freeClaim, legacy),
      purchasable: pulpUnits(buckets.purchasable, legacy),
      stake: pulpUnits(buckets.stake, legacy),
      rewardReserve: pulpUnits(buckets.rewardReserve, legacy),
      rewardOwed: pulpUnits(buckets.rewardOwed, legacy),
      poolPulp: pulpUnits(buckets.poolPulp, legacy),
      poolLovelace: buckets.poolLovelace.toString(),
      lpSupply: pulpUnits(buckets.lpSupply, legacy),
      purchaseLovelace: buckets.purchaseLovelace.toString(),
      daoLovelace: buckets.daoLovelace.toString(),
      votingEscrow: pulpUnits(buckets.votingEscrow, legacy),
      seeded: buckets.seeded,
      quarter: buckets.quarter.toString(),
      quarterSpent: pulpUnits(buckets.quarterSpent, legacy),
      quarterStartDao: pulpUnits(buckets.quarterStartDao, legacy),
    },
  };
}

export async function loadChain(): Promise<{ press: Press; state: State | null }> {
  const indexer = indexerUrl();
  const scripts = activeScripts();
  const press: Press = { ...EMPTY, indexer, games: [], listings: [], proposals: [], positions: [], vouchers: [] };
  let state: State | null = null;
  try {
    const block = await chainTip();
    press.online = true;
    press.slot = block.slot;
    press.height = block.height;
    press.epoch = block.epoch;
  } catch {
    press.online = false;
    press.note = "The chain provider is not answering.";
    return { press, state: null };
  }

  let decoded: unknown = null;
  try {
    const found = await utxos(scripts.protocol);
    const decodedRows: Array<{ item: (typeof found)[number]; value: unknown; state: State }> = [];
    for (const item of found) {
      const value = datum(item);
      if (!value) continue;
      try {
        decodedRows.push({ item, value, state: decodeState(value) });
      } catch {
        // The same script address can hold an output that is not this press.
      }
    }
    const pulpPolicy =
      cardanoNetwork() === "preprod"
        ? PREPROD_POLICIES.pulp
        : cardanoNetwork() === "mainnet"
          ? MAINNET_POLICIES.pulp
          : "";
    const wanted = (pulpPolicy ? decodedRows.find((row) => row.state.ids.pulpPolicy === pulpPolicy) : decodedRows[0]) ?? decodedRows[0];
    if (wanted) {
      decoded = wanted.value;
      state = wanted.state;
      const claimed = claimedListOnDatum(decoded);
      press.protocol = present(
        state,
        wanted.item.tx_hash ?? "",
        rosterIsOnDatum(decoded),
        claimed.legacy,
        claimed.count,
      );
    } else {
      press.note = "The provider is up. No PULP press output was found at the script address for this network.";
    }
  } catch (error) {
    press.note = error instanceof Error ? error.message : "The press output could not be read.";
  }

  const take = async <T>(hash: string, read: (value: unknown) => T): Promise<Array<{ tx: string; slot: number | null; outputIndex: number | null; value: T }>> => {
    try {
      const rows = await utxos(hash);
      return rows.flatMap((row) => {
        const value = datum(row);
        if (!value) return [];
        try {
          const place = placed(row);
          return [{ tx: row.tx_hash ?? "", slot: place.slot, outputIndex: place.outputIndex, value: read(value) }];
        } catch {
          return [];
        }
      });
    } catch {
      return [];
    }
  };

  const [games, listings, proposals, positions, vouchers] = await Promise.all([
    take(scripts.game, decodeGame),
    take(scripts.market, decodeListing),
    take(scripts.proposal, decodeProposal),
    take(scripts.position, decodePosition),
    take(scripts.voucher, decodeVoucher),
  ]);

  const legacy = decoded ? claimedListOnDatum(decoded).legacy : false;
  press.games = games.map(({ tx, slot, outputIndex, value }) => ({
    tx,
    title: hexText(value.meta) || "Untitled edition",
    hash: value.contentHash,
    minted: value.minted.toString(),
    maxCopies: value.maxCopies.toString(),
    royaltyBps: Number(value.royaltyBps),
    allowAda: value.allowAda,
    allowPulp: value.allowPulp,
    mintPrice: pulpUnits(value.mintPrice, legacy),
    owner: value.owner,
    slot,
    outputIndex,
    delisted: Boolean(value.delisted),
  }));
  press.listings = listings.map(({ tx, value }) => ({
    tx,
    edition: value.edition.toString(),
    price: value.currency === "pulp" ? pulpUnits(value.price, legacy) : value.price.toString(),
    currency: value.currency,
    seller: value.seller,
    gameHash: value.gameHash,
  }));
  press.proposals = proposals.map(({ tx, value }) => ({
    tx,
    id: value.id.toString(),
    label: kindLabel(value.kind),
    yes: value.kind.kind === "copyright" ? value.yes.toString() : pulpUnits(value.yes, legacy),
    no: value.kind.kind === "copyright" ? value.no.toString() : pulpUnits(value.no, legacy),
    executed: value.executed,
    voters: value.voters.length,
    channel: channelOf(value.kind),
    lane: laneOf(value.kind),
    end: value.end.toString(),
    gameHash: value.kind.kind === "copyright" ? value.kind.gameHash : "",
    replenish: value.kind.kind === "replenish",
  }));
  press.positions = positions.map(({ tx, value }) => ({
    tx,
    owner: value.owner,
    shares: pulpUnits(value.shares, legacy),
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
