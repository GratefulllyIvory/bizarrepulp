import { mConStr0, mConStr1, mConStr2, resolveDataHash, type Data } from "@meshsdk/core";

import { LAUNCH_POOLS, type Buckets, type Ids, type Kind, type Params, type Seat, type State } from "./accounting.js";

export const no = mConStr0([]);
export const yes = mConStr1([]);
export const boolData = (value: boolean): Data => (value ? yes : no);

type Raw = {
  constructor?: number | bigint;
  alternative?: number | bigint;
  fields?: Raw[];
  int?: number | bigint;
  bytes?: string;
  list?: Raw[];
};

function raw(value: unknown): Raw {
  if (Array.isArray(value)) return { list: value.map((item) => raw(item)) } as Raw;
  if (typeof value === "bigint" || typeof value === "number") return { int: value } as Raw;
  if (typeof value === "string") return { bytes: value } as Raw;
  return (value ?? {}) as Raw;
}

function indexOf(value: Raw): number {
  const index = value.constructor ?? value.alternative;
  if (typeof index !== "number" && typeof index !== "bigint") {
    throw new Error(`expected a constructor, got ${JSON.stringify(value).slice(0, 180)}`);
  }
  return Number(index);
}

function fieldsOf(value: unknown): Raw[] {
  const item = raw(value);
  const fields = item.fields;
  if (!fields) throw new Error(`expected fields, got ${JSON.stringify(value).slice(0, 180)}`);
  return fields;
}

function intOf(value: unknown): bigint {
  const item = raw(value);
  if (item.int === undefined) throw new Error(`expected an int, got ${JSON.stringify(value).slice(0, 180)}`);
  return BigInt(item.int);
}

function bytesOf(value: unknown): string {
  const item = raw(value);
  if (item.bytes === undefined) throw new Error(`expected bytes, got ${JSON.stringify(value).slice(0, 180)}`);
  return item.bytes;
}

function listOf(value: unknown): Raw[] {
  if (Array.isArray(value)) return value.map((item) => raw(item));
  const item = raw(value);
  return item.list ?? [];
}

function boolOf(value: unknown): boolean {
  const index = indexOf(raw(value));
  if (index !== 0 && index !== 1) throw new Error("expected a bool");
  return index === 1;
}

export function encodeParams(p: Params, withPools = true): Data {
  const fields: Data[] = [
    p.freeClaimAmount,
    p.pulpPerAda,
    p.spentPurchasable,
    p.spentDao,
    p.spentStake,
    p.spentRewards,
    p.quarterMs,
    p.yearMs,
    p.stakeWindowMs,
    p.daoMinBps,
    p.platformFeeBps,
    p.royaltyMinBps,
    p.royaltyMaxBps,
    p.purchasablePkh,
    p.platformPkh,
    boolData(p.claimsEnabled),
    p.claimSunset,
  ];
  if (withPools) fields.push(p.pools.map((seat) => mConStr0([seat.poolId, seat.weight])));
  return mConStr0(fields);
}

export function encodeBuckets(b: Buckets): Data {
  return mConStr0([
    b.platform,
    b.dao,
    b.freeClaim,
    b.purchasable,
    b.stake,
    b.rewardReserve,
    b.poolPulp,
    b.poolLovelace,
    b.lpSupply,
    b.accReward,
    b.purchaseLovelace,
    b.daoLovelace,
    b.votingEscrow,
    boolData(b.seeded),
    b.quarter,
    b.quarterStartDao,
    b.quarterSpent,
    b.yearsPaid,
    b.daoYears,
    b.genesis,
    b.claimed,
    b.nextProposal,
  ]);
}

export function encodeIds(ids: Ids): Data {
  return mConStr0([
    ids.pulpPolicy,
    ids.lpPolicy,
    ids.positionHash,
    ids.proposalHash,
    ids.gameHash,
    ids.keyPolicy,
    ids.gamePolicy,
    ids.marketHash,
    ids.voucherHash,
    ids.voteHash,
  ]);
}

export function encodeState(state: State, withPools = true): Data {
  return mConStr0([encodeIds(state.ids), encodeParams(state.params, withPools), encodeBuckets(state.buckets)]);
}

export function decodeParams(value: unknown): Params {
  const f = fieldsOf(value);
  return {
    freeClaimAmount: intOf(f[0]),
    pulpPerAda: intOf(f[1]),
    spentPurchasable: intOf(f[2]),
    spentDao: intOf(f[3]),
    spentStake: intOf(f[4]),
    spentRewards: intOf(f[5]),
    quarterMs: intOf(f[6]),
    yearMs: intOf(f[7]),
    stakeWindowMs: intOf(f[8]),
    daoMinBps: intOf(f[9]),
    platformFeeBps: intOf(f[10]),
    royaltyMinBps: intOf(f[11]),
    royaltyMaxBps: intOf(f[12]),
    purchasablePkh: bytesOf(f[13]),
    platformPkh: bytesOf(f[14]),
    claimsEnabled: boolOf(f[15]),
    claimSunset: intOf(f[16]),
    pools: f.length >= 18 ? decodeSeats(f[17]) : LAUNCH_POOLS.map(({ poolId, weight }) => ({ poolId, weight })),
  };
}

export function decodeSeats(value: unknown): Seat[] {
  return listOf(value).map((item) => {
    const fields = fieldsOf(item);
    return { poolId: bytesOf(fields[0]), weight: intOf(fields[1]) };
  });
}

/// A press bootstrapped before the roster field has 17 params. The launch list fills that gap.
export function rosterIsOnDatum(stateValue: unknown): boolean {
  try {
    return fieldsOf(fieldsOf(stateValue)[1]).length >= 18;
  } catch {
    return false;
  }
}

export function decodeBuckets(value: unknown): Buckets {
  const f = fieldsOf(value);
  return {
    platform: intOf(f[0]),
    dao: intOf(f[1]),
    freeClaim: intOf(f[2]),
    purchasable: intOf(f[3]),
    stake: intOf(f[4]),
    rewardReserve: intOf(f[5]),
    poolPulp: intOf(f[6]),
    poolLovelace: intOf(f[7]),
    lpSupply: intOf(f[8]),
    accReward: intOf(f[9]),
    purchaseLovelace: intOf(f[10]),
    daoLovelace: intOf(f[11]),
    votingEscrow: intOf(f[12]),
    seeded: boolOf(f[13]),
    quarter: intOf(f[14]),
    quarterStartDao: intOf(f[15]),
    quarterSpent: intOf(f[16]),
    yearsPaid: intOf(f[17]),
    daoYears: intOf(f[18]),
    genesis: intOf(f[19]),
    claimed: listOf(f[20]).map((item) => bytesOf(item)),
    nextProposal: intOf(f[21]),
  };
}

export function decodeIds(value: unknown): Ids {
  const f = fieldsOf(value);
  return {
    pulpPolicy: bytesOf(f[0]),
    lpPolicy: bytesOf(f[1]),
    positionHash: bytesOf(f[2]),
    proposalHash: bytesOf(f[3]),
    gameHash: bytesOf(f[4]),
    keyPolicy: bytesOf(f[5]),
    gamePolicy: bytesOf(f[6]),
    marketHash: bytesOf(f[7]),
    voucherHash: bytesOf(f[8]),
    voteHash: bytesOf(f[9]),
  };
}

export function decodeState(value: unknown): State {
  const f = fieldsOf(value);
  return { ids: decodeIds(f[0]), params: decodeParams(f[1]), buckets: decodeBuckets(f[2]) };
}

export type GameData = {
  owner: string;
  contentHash: string;
  meta: string;
  maxCopies: bigint;
  minted: bigint;
  royaltyBps: bigint;
  allowAda: boolean;
  allowPulp: boolean;
  royaltyPkh: string;
  mintPrice: bigint;
};

export function encodeGame(game: GameData): Data {
  return mConStr0([
    game.owner,
    game.contentHash,
    game.meta,
    game.maxCopies,
    game.minted,
    game.royaltyBps,
    boolData(game.allowAda),
    boolData(game.allowPulp),
    game.royaltyPkh,
    game.mintPrice,
  ]);
}

export function decodeGame(value: unknown): GameData {
  const f = fieldsOf(value);
  return {
    owner: bytesOf(f[0]),
    contentHash: bytesOf(f[1]),
    meta: bytesOf(f[2]),
    maxCopies: intOf(f[3]),
    minted: intOf(f[4]),
    royaltyBps: intOf(f[5]),
    allowAda: boolOf(f[6]),
    allowPulp: boolOf(f[7]),
    royaltyPkh: bytesOf(f[8]),
    mintPrice: intOf(f[9]),
  };
}

export type ListingData = {
  seller: string;
  gameHash: string;
  edition: bigint;
  price: bigint;
  currency: "ada" | "pulp";
};

export function encodeListing(listing: ListingData): Data {
  return mConStr0([
    listing.seller,
    listing.gameHash,
    listing.edition,
    listing.price,
    listing.currency === "ada" ? mConStr0([]) : mConStr1([]),
  ]);
}

export function decodeListing(value: unknown): ListingData {
  const f = fieldsOf(value);
  return {
    seller: bytesOf(f[0]),
    gameHash: bytesOf(f[1]),
    edition: intOf(f[2]),
    price: intOf(f[3]),
    currency: indexOf(raw(f[4])) === 0 ? "ada" : "pulp",
  };
}

export function encodeKind(kind: Kind): Data {
  if (kind.kind === "pay") return mConStr0([kind.recipient, kind.pulp, kind.lovelace]);
  if (kind.kind === "setClaims") {
    return mConStr1([boolData(kind.enabled), kind.sunset, kind.amount]);
  }
  if (kind.kind === "setSplits") return mConStr2([kind.purchasable, kind.dao, kind.stake, kind.rewards]);
  return mConStr(3, [kind.pools.map((seat) => mConStr0([seat.poolId, seat.weight]))]);
}

export function encodePosition(owner: string, shares: bigint, debt: bigint): Data {
  return mConStr0([owner, shares, debt]);
}

export function encodeProposal(input: {
  id: bigint;
  kind: Kind;
  yes: bigint;
  no: bigint;
  start: bigint;
  end: bigint;
  voters: string[];
  executed: boolean;
}): Data {
  return mConStr0([
    input.id,
    encodeKind(input.kind),
    input.yes,
    input.no,
    input.start,
    input.end,
    input.voters,
    boolData(input.executed),
  ]);
}

export type ProposalData = {
  id: bigint;
  kind: Kind;
  yes: bigint;
  no: bigint;
  start: bigint;
  end: bigint;
  voters: string[];
  executed: boolean;
};

export function decodeKind(value: unknown): Kind {
  const item = raw(value);
  const fields = item.fields ?? [];
  const index = indexOf(item);
  if (index === 0) {
    return { kind: "pay", recipient: bytesOf(fields[0]), pulp: intOf(fields[1]), lovelace: intOf(fields[2]) };
  }
  if (index === 1) {
    return { kind: "setClaims", enabled: boolOf(fields[0]), sunset: intOf(fields[1]), amount: intOf(fields[2]) };
  }
  if (index === 2) {
    return {
      kind: "setSplits",
      purchasable: intOf(fields[0]),
      dao: intOf(fields[1]),
      stake: intOf(fields[2]),
      rewards: intOf(fields[3]),
    };
  }
  if (index === 3) return { kind: "setPools", pools: decodeSeats(fields[0]) };
  throw new Error("unknown proposal kind");
}

export function decodeProposal(value: unknown): ProposalData {
  const f = fieldsOf(value);
  return {
    id: intOf(f[0]),
    kind: decodeKind(f[1]),
    yes: intOf(f[2]),
    no: intOf(f[3]),
    start: intOf(f[4]),
    end: intOf(f[5]),
    voters: listOf(f[6]).map((item) => bytesOf(item)),
    executed: boolOf(f[7]),
  };
}

export function decodePosition(value: unknown): { owner: string; shares: bigint; debt: bigint } {
  const f = fieldsOf(value);
  return { owner: bytesOf(f[0]), shares: intOf(f[1]), debt: intOf(f[2]) };
}

export function encodeBallot(input: {
  proposalId: bigint;
  voter: string;
  pulp: bigint;
  yes: boolean;
}): Data {
  return mConStr0([input.proposalId, input.voter, input.pulp, boolData(input.yes)]);
}

export function encodeVoucher(recipient: string, amount: bigint, expire: bigint): Data {
  return mConStr0([recipient, amount, expire]);
}

export function decodeVoucher(value: unknown): { recipient: string; amount: bigint; expire: bigint } {
  const f = fieldsOf(value);
  return { recipient: bytesOf(f[0]), amount: intOf(f[1]), expire: intOf(f[2]) };
}

/// `blake2b_256(serialise_data(NameParts { hash, edition }))`, as the key policy names editions.
export function keyName(contentHash: string, edition: bigint): string {
  return resolveDataHash(mConStr0([contentHash, edition]));
}

export const action = {
  freeClaim: (claimant: string): Data => mConStr0([claimant]),
  buy: (pulp: bigint, buyer: string): Data => mConStr1([pulp, buyer]),
  receiveSpent: (pulp: bigint): Data => mConStr2([pulp]),
  seed: (): Data => mConStr(3),
  swapAda: (lovelace: bigint, trader: string): Data => mConStr(4, [lovelace, trader]),
  swapPulp: (pulp: bigint, trader: string): Data => mConStr(5, [pulp, trader]),
  addLiquidity: (lovelace: bigint, pulp: bigint, provider: string): Data =>
    mConStr(6, [lovelace, pulp, provider]),
  removeLiquidity: (shares: bigint, provider: string): Data => mConStr(7, [shares, provider]),
  claimRewards: (shares: bigint): Data => mConStr(8, [shares]),
  openProposal: (kind: Kind): Data => mConStr(9, [encodeKind(kind)]),
  castVote: (proposalId: bigint, voter: string, pulp: bigint, yesVote: boolean): Data =>
    mConStr(10, [proposalId, voter, pulp, boolData(yesVote)]),
  reclaimVote: (proposalId: bigint, voter: string): Data => mConStr(11, [proposalId, voter]),
  execute: (): Data => mConStr(12),
  closeQuarter: (): Data => mConStr(13),
  annual: (): Data => mConStr(14),
  issueStake: (recipient: string, amount: bigint): Data => mConStr(15, [recipient, amount]),
  reclaimStake: (): Data => mConStr(16),
  fundDao: (lovelace: bigint): Data => mConStr(17, [lovelace]),
};

function mConStr(alternative: number, fields: Data[] = []): Data {
  return { alternative, fields };
}

export function encodeBirth(input: {
  purchasablePkh: string;
  platformPkh: string;
  quarterMs: bigint;
  yearMs: bigint;
  stakeWindowMs: bigint;
  claimSunset: bigint;
  genesis: bigint;
}): Data {
  return mConStr0([
    input.purchasablePkh,
    input.platformPkh,
    input.quarterMs,
    input.yearMs,
    input.stakeWindowMs,
    input.claimSunset,
    input.genesis,
  ]);
}
