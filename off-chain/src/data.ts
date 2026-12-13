import { mConStr0, mConStr1, mConStr2, resolveDataHash, type Data } from "@meshsdk/core";

import {
  emptyJury,
  openingSeats,
  type Buckets,
  type Ids,
  type Jury,
  type JuryBallot,
  type JuryCommit,
  type Kind,
  type Params,
  type Slot,
  type State,
} from "./accounting.js";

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

function isList(value: unknown): boolean {
  if (Array.isArray(value)) return true;
  return Array.isArray(raw(value).list);
}

function boolOf(value: unknown): boolean {
  const index = indexOf(raw(value));
  if (index !== 0 && index !== 1) throw new Error("expected a bool");
  return index === 1;
}

function encodeOption(value: string | null): Data {
  return value === null ? mConStr1([]) : mConStr0([value]);
}

function decodeOption(value: unknown): string | null {
  if (indexOf(raw(value)) === 1) return null;
  return bytesOf(fieldsOf(value)[0]);
}

export function encodeSlot(slot: Slot): Data {
  if (slot.tag === "empty") return mConStr0([]);
  if (slot.tag === "drawing") return mConStr2([]);
  return mConStr1([slot.poolId, encodeOption(slot.payPkh)]);
}

export function decodeSlot(value: unknown): Slot {
  const item = raw(value);
  const index = indexOf(item);
  if (index === 0) return { tag: "empty" };
  if (index === 2) return { tag: "drawing" };
  const fields = item.fields ?? [];
  return { tag: "filled", poolId: bytesOf(fields[0]), payPkh: decodeOption(fields[1]) };
}

export function encodeParams(p: Params, _withSeats = true): Data {
  return mConStr0([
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
    p.seats.map(encodeSlot),
  ]);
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
    b.nextProposal,
    b.opsDrawn,
    b.opsYear,
    b.opsCap,
    b.bondPulp,
    b.copyrightPulp,
    b.juryPulp,
    b.rewardOwed,
    boolData(b.jurySuspended),
    b.replenishEnd,
    b.replenishIds,
    b.juryOwed,
    b.councilMs,
    b.discretionaryMs,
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
    ids.claimHash,
    ids.claimPolicy,
    ids.boardHash,
    ids.votePolicy,
    ids.poolStake,
    ids.governStake,
    ids.juryStake,
    ids.seatStake,
    ids.executeStake,
    ids.cycleStake,
    ids.payStake,
    ids.openStake,
  ]);
}

export function encodeState(state: State, _withSeats = true): Data {
  return mConStr0([encodeIds(state.ids), encodeParams(state.params), encodeBuckets(state.buckets)]);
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
    seats: f.length >= 18 ? listOf(f[17]).map((item) => decodeSlot(item)) : openingSeats(),
  };
}

/// A press bootstrapped before the roster field has 17 params. The launch list fills that gap.
export function rosterIsOnDatum(stateValue: unknown): boolean {
  try {
    return fieldsOf(fieldsOf(stateValue)[1]).length >= 18;
  } catch {
    return false;
  }
}

/// A press minted before the operate fields stores claimed payment keys at
/// field 20 and the next proposal id at field 21. A new press stores the
/// proposal id at field 20. The two shapes cannot be confused: one is a list.
export function claimedListOnDatum(stateValue: unknown): { legacy: boolean; count: number } {
  try {
    const buckets = fieldsOf(fieldsOf(stateValue)[2]);
    if (!isList(buckets[20])) return { legacy: false, count: 0 };
    return { legacy: true, count: listOf(buckets[20]).length };
  } catch {
    return { legacy: false, count: 0 };
  }
}

export function decodeBuckets(value: unknown): Buckets {
  const f = fieldsOf(value);
  const legacy = isList(f[20]);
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
    nextProposal: intOf(legacy ? f[21] : f[20]),
    opsDrawn: legacy ? 0n : intOf(f[21]),
    opsYear: legacy ? 0n : intOf(f[22]),
    opsCap: legacy ? 0n : intOf(f[23]),
    bondPulp: legacy ? 0n : intOf(f[24]),
    copyrightPulp: legacy || f.length <= 25 ? 0n : intOf(f[25]),
    juryPulp: legacy || f.length <= 26 ? 0n : intOf(f[26]),
    rewardOwed: legacy || f.length <= 27 ? 0n : intOf(f[27]),
    jurySuspended: !legacy && f.length > 28 ? boolOf(f[28]) : false,
    replenishEnd: !legacy && f.length > 29 ? intOf(f[29]) : 0n,
    replenishIds: !legacy && f.length > 30 ? listOf(f[30]).map((item) => intOf(item)) : [],
    juryOwed: !legacy && f.length > 31 ? intOf(f[31]) : 0n,
    councilMs: !legacy && f.length > 32 ? intOf(f[32]) : intOf(f[19]),
    discretionaryMs: !legacy && f.length > 33 ? intOf(f[33]) : intOf(f[19]),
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
    claimHash: f.length > 10 ? bytesOf(f[10]) : "",
    claimPolicy: f.length > 11 ? bytesOf(f[11]) : "",
    boardHash: f.length > 12 ? bytesOf(f[12]) : "",
    votePolicy: f.length > 13 ? bytesOf(f[13]) : "",
    poolStake: f.length > 14 ? bytesOf(f[14]) : "",
    governStake: f.length > 15 ? bytesOf(f[15]) : "",
    juryStake: f.length > 16 ? bytesOf(f[16]) : "",
    seatStake: f.length > 17 ? bytesOf(f[17]) : "",
    executeStake: f.length > 18 ? bytesOf(f[18]) : "",
    cycleStake: f.length > 19 ? bytesOf(f[19]) : "",
    payStake: f.length > 20 ? bytesOf(f[20]) : "",
    openStake: f.length > 21 ? bytesOf(f[21]) : "",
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
  tags?: bigint;
  adult?: boolean;
  delisted?: boolean;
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
    game.tags ?? 0n,
    boolData(game.adult ?? false),
    boolData(game.delisted ?? false),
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
    tags: f.length > 10 ? intOf(f[10]) : 0n,
    adult: f.length > 11 ? boolOf(f[11]) : false,
    delisted: f.length > 12 ? boolOf(f[12]) : false,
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
  if (kind.kind === "operate") return mConStr(3, [kind.pulp]);
  if (kind.kind === "setOpsCap") return mConStr(4, [kind.amount]);
  if (kind.kind === "migrate") return mConStr(5, [kind.scriptHash]);
  if (kind.kind === "issueStake") return mConStr(6, [kind.amount]);
  if (kind.kind === "redraw") return mConStr(7, [kind.seat]);
  if (kind.kind === "append") return mConStr(8, []);
  if (kind.kind === "replenish") return mConStr(10, [kind.amount]);
  return mConStr(9, [kind.gameHash, kind.opener, encodeJury(kind.jury)]);
}

function encodeJury(jury: Jury): Data {
  return mConStr0([
    jury.commits.map((row) => mConStr0([row.pkh, row.hash])),
    jury.seed,
    jury.panel.map((row) => mConStr0([row.pkh, encodeVote(row.vote), boolData(row.paid === true)])),
    boolData(jury.accepting),
    boolData(jury.drawn),
    boolData(jury.trimming),
    jury.bounty,
    jury.rewardEach,
    boolData(jury.payOpen),
  ]);
}

function encodeVote(vote: boolean | null): Data {
  return vote === null ? mConStr1([]) : mConStr0([boolData(vote)]);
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
  executed: boolean;
  voters?: string[];
}): Data {
  return mConStr0([
    input.id,
    encodeKind(input.kind),
    input.yes,
    input.no,
    input.start,
    input.end,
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
  if (index === 3) return { kind: "operate", pulp: intOf(fields[0]) };
  if (index === 4) return { kind: "setOpsCap", amount: intOf(fields[0]) };
  if (index === 5) return { kind: "migrate", scriptHash: bytesOf(fields[0]) };
  if (index === 6) return { kind: "issueStake", amount: intOf(fields[0]) };
  if (index === 7) return { kind: "redraw", seat: intOf(fields[0]) };
  if (index === 8) return { kind: "append" };
  if (index === 9) {
    return {
      kind: "copyright",
      gameHash: bytesOf(fields[0]),
      opener: bytesOf(fields[1]),
      jury: fields.length > 2 ? decodeJury(fields[2]) : emptyJury(),
    };
  }
  if (index === 10) return { kind: "replenish", amount: intOf(fields[0]) };
  throw new Error("unknown proposal kind");
}

export function decodeProposal(value: unknown): ProposalData {
  const f = fieldsOf(value);
  const votersOnDatum = isList(f[6]);
  return {
    id: intOf(f[0]),
    kind: decodeKind(f[1]),
    yes: intOf(f[2]),
    no: intOf(f[3]),
    start: intOf(f[4]),
    end: intOf(f[5]),
    voters: votersOnDatum ? listOf(f[6]).map((item) => bytesOf(item)) : [],
    executed: boolOf(votersOnDatum ? f[7] : f[6]),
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
  reclaimStake: (): Data => mConStr(15),
  fundDao: (lovelace: bigint): Data => mConStr(16, [lovelace]),
  leave: (seat: bigint): Data => mConStr(17, [seat]),
  attachPay: (seat: bigint, payPkh: string): Data => mConStr(18, [seat, payPkh]),
  commit: (hash: string): Data => mConStr(19, [hash]),
  reveal: (poolId: string, salt: string, payPkh: string): Data => mConStr(20, [poolId, salt, payPkh]),
  withdraw: (poolId: string, salt: string, payPkh: string): Data => mConStr(21, [poolId, salt, payPkh]),
  fill: (seat: bigint, poolId: string): Data => mConStr(22, [seat, poolId]),
  block: (id: bigint, blocked: boolean): Data => mConStr(23, [id, boolData(blocked)]),
  joinJury: (juror: string): Data => mConStr(24, [juror]),
  leaveJury: (juror: string): Data => mConStr(25, [juror]),
  commitJury: (proposalId: bigint, juror: string, commitment: string): Data => mConStr(26, [proposalId, juror, commitment]),
  sealJury: (proposalId: bigint): Data => mConStr(27, [proposalId]),
  revealJury: (proposalId: bigint, juror: string, salt: string): Data => mConStr(28, [proposalId, juror, salt]),
  drawJury: (proposalId: bigint): Data => mConStr(29, [proposalId]),
  castJury: (proposalId: bigint, juror: string, yesVote: boolean): Data =>
    mConStr(30, [proposalId, juror, boolData(yesVote)]),
  settleReplenish: (): Data => mConStr(31, []),
  // 32 is WithdrawJury. These two follow it so the older indexes stay put.
  attest: (): Data => mConStr(33, []),
  releaseIdle: (): Data => mConStr(34, []),
};

function mConStr(alternative: number, fields: Data[] = []): Data {
  return { alternative, fields };
}

export function encodeClaimNode(pkh = "", nextPkh = ""): Data {
  return mConStr0([pkh, nextPkh]);
}

export function encodeVoteNode(input: {
  proposalId: bigint;
  pkh: string;
  nextPkh: string;
  pulp: bigint;
  yes: boolean;
}): Data {
  return mConStr0([input.proposalId, input.pkh, input.nextPkh, input.pulp, boolData(input.yes)]);
}

export function encodeInitialBoard(): Data {
  return mConStr0([[], mConStr0([[], [], "", yes, 0n]), []]);
}

export type BoardDatum = {
  rows: {
    id: bigint;
    recipient: string;
    pulp: bigint;
    lovelace: bigint;
    yes: bigint;
    no: bigint;
    paid: boolean;
    blocked: boolean;
  }[];
  registry: {
    commits: string[];
    revealed: { poolId: string; payPkh: string }[];
    seed: string;
    accepting: boolean;
    bonds: bigint;
  };
  roll: { pkh: string; joinedBefore: bigint }[];
};

export function encodeBoard(board: BoardDatum): Data {
  return mConStr0([
    board.rows.map((row) =>
      mConStr0([
        row.id,
        row.recipient,
        row.pulp,
        row.lovelace,
        row.yes,
        row.no,
        boolData(row.paid),
        boolData(row.blocked),
      ]),
    ),
    mConStr0([
      board.registry.commits,
      board.registry.revealed.map((row) => mConStr0([row.poolId, row.payPkh])),
      board.registry.seed,
      boolData(board.registry.accepting),
      board.registry.bonds,
    ]),
    board.roll.map((row) => mConStr0([row.pkh, row.joinedBefore])),
  ]);
}

export function decodeBoard(value: unknown): BoardDatum {
  const f = fieldsOf(value);
  const reg = fieldsOf(f[1]);
  return {
    rows: listOf(f[0]).map((row) => {
      const c = fieldsOf(row);
      return {
        id: intOf(c[0]),
        recipient: bytesOf(c[1]),
        pulp: intOf(c[2]),
        lovelace: intOf(c[3]),
        yes: intOf(c[4]),
        no: intOf(c[5]),
        paid: boolOf(c[6]),
        blocked: boolOf(c[7]),
      };
    }),
    registry: {
      commits: listOf(reg[0]).map((item) => bytesOf(item)),
      revealed: listOf(reg[1]).map((item) => {
        const c = fieldsOf(item);
        return { poolId: bytesOf(c[0]), payPkh: bytesOf(c[1]) };
      }),
      seed: bytesOf(reg[2]),
      accepting: boolOf(reg[3]),
      bonds: intOf(reg[4]),
    },
    roll: listOf(f[2]).map((item) => {
      const c = fieldsOf(item);
      return { pkh: bytesOf(c[0]), joinedBefore: intOf(c[1]) };
    }),
  };
}

/** Blake2b-256 of empty bytes. An empty lottery roll seals to this seed. */
const EMPTY_LOTTERY_SEED = "0e5751c026e543b2e8ab2eb06099daa1d1e5df47778f7787faab45cdf12fe3a8";

export function sealBoard(value: unknown): Data {
  const board = decodeBoard(value);
  if (!board.registry.accepting) return encodeBoard(board);
  if (board.registry.commits.length !== 0) {
    throw new Error("seal: a lottery commitment needs its sorted blake2b seed");
  }
  return encodeBoard({
    ...board,
    registry: { ...board.registry, accepting: false, seed: EMPTY_LOTTERY_SEED },
  });
}

export function withJuror(value: unknown, pkh: string, joinedBefore: bigint): Data {
  const board = decodeBoard(value);
  if (board.roll.some((row) => row.pkh === pkh)) throw new Error("jury: this key is already on the roll");
  return encodeBoard({ ...board, roll: [...board.roll, { pkh, joinedBefore }] });
}

export function withPayOpen(
  value: unknown,
  row: { id: bigint; recipient: string; pulp: bigint; lovelace: bigint },
): Data {
  const board = decodeBoard(value);
  return encodeBoard({
    ...board,
    rows: [...board.rows, { ...row, yes: 0n, no: 0n, paid: false, blocked: false }],
  });
}

export function withPayVote(value: unknown, id: bigint, pulp: bigint, yesVote: boolean): Data {
  const board = decodeBoard(value);
  return encodeBoard({
    ...board,
    rows: board.rows.map((row) =>
      row.id === id
        ? { ...row, yes: row.yes + (yesVote ? pulp : 0n), no: row.no + (yesVote ? 0n : pulp) }
        : row,
    ),
  });
}

function decodeJury(value: unknown): Jury {
  const f = fieldsOf(value);
  return {
    commits: listOf(f[0]).map(decodeCommit),
    seed: bytesOf(f[1]),
    panel: listOf(f[2]).map(decodeBallotRow),
    accepting: boolOf(f[3]),
    drawn: boolOf(f[4]),
    trimming: f.length >= 7 ? boolOf(f[5]) : false,
    bounty: intOf(f.length >= 7 ? f[6] : f[5]),
    rewardEach: f.length >= 9 ? intOf(f[7]) : 0n,
    payOpen: f.length >= 9 ? boolOf(f[8]) : false,
  };
}

function decodeCommit(value: unknown): JuryCommit {
  const f = fieldsOf(value);
  return { pkh: bytesOf(f[0]), hash: bytesOf(f[1]) };
}

function decodeBallotRow(value: unknown): JuryBallot {
  const f = fieldsOf(value);
  return { pkh: bytesOf(f[0]), vote: decodeVote(f[1]), paid: f.length >= 3 ? boolOf(f[2]) : false };
}

function decodeVote(value: unknown): boolean | null {
  if (indexOf(raw(value)) === 1) return null;
  return boolOf(fieldsOf(value)[0]);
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
