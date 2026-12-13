/// Integer accounting for the PULP protocol. Mirrors `on-chain/lib/accounting.ak`.
/// Division is bigint division, which truncates toward zero the way Aiken does
/// for these positive quantities.
/// PULP constants are base units. 1 PULP = PULP_SCALE (6 decimal places).

import { blake2b256 } from "./blake2b.js";

export const PULP_SCALE = 1_000_000n;
const pulp = (display: bigint) => display * PULP_SCALE;

export const SUPPLY = pulp(330_000_000_000n);
/** Discretionary treasury. The free claim keeps its own opening bucket. */
export const PLATFORM0 = pulp(177_870_000_000n);
export const DAO0 = pulp(3_630_000_000n);
export const FREE0 = pulp(3_000_000n);
/** 33_000_000_000 plus half of the 49_497_000_000 moved out of the free claim. */
export const PURCHASABLE0 = pulp(57_748_500_000n);
/** Stake opening after 2% of supply moves to the reward pool and the locked-pool set-aside. */
export const STAKE0 = pulp(49_490_000_000n);
/** Opening reward pool. The original 16_500_000_000 plus half of the 49_497_000_000 moved out of the free claim. */
export const REWARD0 = pulp(41_248_500_000n);
/** Share of the unvested reward pool vested to redeemable LP each quarter. */
export const REWARD_QUARTER_BPS = 660n;
/** PULP reserved from the stake allocation and locked at the 100:1 floor. */
export const LP_LOCK = pulp(10_000_000n);
/** The free-claim bucket is never increased. The old yearly 4_620_000_000 PULP slice is ANNUAL_TO_RESERVE. */
export const ANNUAL_PURCHASABLE = pulp(9_900_000_000n);
export const ANNUAL_STAKE = pulp(1_980_000_000n);
/** Public release for each of the first five years: purchasable plus stake. */
export const ANNUAL_PUBLIC = pulp(11_880_000_000n);
/** Yearly slice that used to grow the free claim. Added to the DAO draw for each of five years. */
export const ANNUAL_TO_RESERVE = pulp(4_620_000_000n);
export const ANNUAL_DAO = pulp(1_815_000_000n);
/** At the fifth reserve year, 6.15% of supply leaves discretionary and joins the DAO reserve. */
export const YEAR5_DAO_BOOST = pulp(20_295_000_000n);
/** 3_630_000_000 + 5 * 6_435_000_000 + the year-five boost, in PULP, then scaled. */
export const DAO_CAP = pulp(56_100_000_000n);
/** A quarter may spend at most this share of the DAO reserve it opened with. */
export const DAO_MAX_BPS = 4_000n;
/** Yearly operate cap cannot be set above 36_300_000 PULP. */
export const OPS_CAP_MAX = pulp(36_300_000n);
/** PULP bond posted with a lottery commitment. 50,000 PULP is 500 ADA at the floor. */
export const LOTTERY_BOND = 50_000n * PULP_SCALE;
/** Copyright claims run for 7 days. Not a genesis parameter. */
export const COPYRIGHT_MS = 7n * 24n * 60n * 60n * 1000n;
/** PULP the opener locks on a copyright claim. 50,000 PULP is 500 ADA at the floor. */
export const COPYRIGHT_BOND = 50_000n * PULP_SCALE;
/** Seats that have to be selected before a copyright claim can conclude. */
export const JURY_SIZE = 75n;
/** Ballots required. Silence counts as neither yes nor no. */
export const JURY_QUORUM = 11n;
/** First day: salt commitments. Second day: reveals. */
export const JURY_COMMIT_MS = 24n * 60n * 60n * 1000n;
export const JURY_REVEAL_MS = JURY_COMMIT_MS;
/** One voting juror, in base units. */
export const JURY_PAY = 100n * PULP_SCALE;
/** Platform juror pay pauses at or below this unvested balance. */
export const JURY_PAUSE = 100_000_000n * PULP_SCALE;
/** Platform juror pay resumes only above this unvested balance. */
export const JURY_RESUME = 200_000_000n * PULP_SCALE;
/** Open replenishment bids settled in one transaction. */
export const REPLENISH_BID_MAX = 8;
/** A replenishment debate is required below this share of the opening reward pool. */
export const REWARD_LOW_BPS = 3_000n;

/** Opening weight of spent PULP that replenishes the purchasable pool. */
export const SPENT_PURCHASABLE0 = 3n;
export const SEED_CAP = 100_000_000_000n;
export const PRECISION = 1_000_000n;
/** Lovelace left on the protocol UTxO above the accounted pool, seed, and DAO ADA. */
export const SURPLUS = 10_000_000n;

import { LAUNCH_POOLS } from "./pools.js";

export { LAUNCH_POOLS, launchSeats, seatsOk } from "./pools.js";
export type { LaunchPool, Seat } from "./pools.js";

/** One of the ten fixed seats. Empty seats are outside the stake denominator. */
export type Slot =
  | { tag: "empty" }
  | { tag: "filled"; poolId: string; payPkh: string | null }
  | { tag: "drawing" };

export type Params = {
  freeClaimAmount: bigint;
  pulpPerAda: bigint;
  spentPurchasable: bigint;
  spentDao: bigint;
  spentStake: bigint;
  spentRewards: bigint;
  quarterMs: bigint;
  yearMs: bigint;
  stakeWindowMs: bigint;
  daoMinBps: bigint;
  platformFeeBps: bigint;
  royaltyMinBps: bigint;
  royaltyMaxBps: bigint;
  purchasablePkh: string;
  platformPkh: string;
  claimsEnabled: boolean;
  claimSunset: bigint;
  seats: Slot[];
};

export type Buckets = {
  platform: bigint;
  dao: bigint;
  freeClaim: bigint;
  purchasable: bigint;
  stake: bigint;
  rewardReserve: bigint;
  poolPulp: bigint;
  poolLovelace: bigint;
  lpSupply: bigint;
  accReward: bigint;
  purchaseLovelace: bigint;
  daoLovelace: bigint;
  votingEscrow: bigint;
  seeded: boolean;
  quarter: bigint;
  quarterStartDao: bigint;
  quarterSpent: bigint;
  yearsPaid: bigint;
  daoYears: bigint;
  genesis: bigint;
  nextProposal: bigint;
  opsDrawn: bigint;
  opsYear: bigint;
  opsCap: bigint;
  bondPulp: bigint;
  copyrightPulp: bigint;
  juryPulp: bigint;
  rewardOwed: bigint;
  jurySuspended: boolean;
  replenishEnd: bigint;
  replenishIds: bigint[];
  juryOwed: bigint;
  councilMs: bigint;
  discretionaryMs: bigint;
};

export type Ids = {
  pulpPolicy: string;
  lpPolicy: string;
  positionHash: string;
  proposalHash: string;
  gameHash: string;
  keyPolicy: string;
  gamePolicy: string;
  marketHash: string;
  voucherHash: string;
  voteHash: string;
  claimHash: string;
  claimPolicy: string;
  boardHash: string;
  votePolicy: string;
  poolStake: string;
  governStake: string;
  juryStake: string;
  seatStake: string;
  executeStake: string;
  cycleStake: string;
  payStake: string;
  openStake: string;
};

export type State = {
  ids: Ids;
  params: Params;
  buckets: Buckets;
};

export function pulpTotal(b: Buckets): bigint {
  return (
    b.platform +
    b.dao +
    b.freeClaim +
    b.purchasable +
    b.stake +
    b.rewardReserve +
    b.poolPulp +
    b.votingEscrow +
    b.juryPulp +
    b.rewardOwed +
    b.juryOwed +
    b.bondPulp +
    b.copyrightPulp
  );
}

export function adaAccounted(b: Buckets): bigint {
  return b.poolLovelace + b.purchaseLovelace + b.daoLovelace;
}

export function initialBuckets(genesis: bigint): Buckets {
  return {
    platform: PLATFORM0,
    dao: DAO0,
    freeClaim: FREE0,
    purchasable: PURCHASABLE0,
    stake: STAKE0,
    rewardReserve: REWARD0,
    poolPulp: LP_LOCK,
    poolLovelace: 0n,
    lpSupply: 0n,
    accReward: 0n,
    purchaseLovelace: 0n,
    daoLovelace: 0n,
    votingEscrow: 0n,
    seeded: false,
    quarter: 0n,
    quarterStartDao: DAO0,
    quarterSpent: 0n,
    yearsPaid: 0n,
    daoYears: 0n,
    genesis,
    nextProposal: 0n,
    opsDrawn: 0n,
    opsYear: 0n,
    opsCap: 0n,
    bondPulp: 0n,
    copyrightPulp: 0n,
    juryPulp: 0n,
    rewardOwed: 0n,
    jurySuspended: false,
    replenishEnd: 0n,
    replenishIds: [],
    juryOwed: 0n,
    councilMs: genesis,
    discretionaryMs: genesis,
  };
}

/// Ten 365-day years. Not `yearMs`, so a short preprod year cannot open the idle split.
export const IDLE_MS = 10n * 365n * 24n * 60n * 60n * 1000n;

/** A council signature or a passed Operate. Both idle clocks move together. */
export function noteCouncil(b: Buckets, now: bigint): Buckets {
  if (now < b.councilMs || now < b.discretionaryMs) throw new Error("council: clock");
  return { ...b, councilMs: now, discretionaryMs: now };
}

/** Same clocks as `noteCouncil`. Operate calls this after the spend. */
export function noteDiscretionary(b: Buckets, now: bigint): Buckets {
  return noteCouncil(b, now);
}

export function applyReleaseIdle(b: Buckets, now: bigint): Buckets {
  if (b.platform <= 0n) throw new Error("idle: empty");
  if (now < b.councilMs + IDLE_MS || now < b.discretionaryMs + IDLE_MS) throw new Error("idle: waiting");
  const toPurchasable = b.platform / 2n;
  return {
    ...b,
    platform: 0n,
    purchasable: b.purchasable + toPurchasable,
    dao: b.dao + (b.platform - toPurchasable),
  };
}

export function initialParams(input: {
  purchasablePkh: string;
  platformPkh: string;
  quarterMs: bigint;
  yearMs: bigint;
  stakeWindowMs: bigint;
  claimSunset: bigint;
}): Params {
  return {
    freeClaimAmount: pulp(300n),
    pulpPerAda: pulp(100n),
    spentPurchasable: SPENT_PURCHASABLE0,
    spentDao: 1n,
    spentStake: 1n,
    spentRewards: 1n,
    quarterMs: input.quarterMs,
    yearMs: input.yearMs,
    stakeWindowMs: input.stakeWindowMs,
    daoMinBps: 1000n,
    platformFeeBps: 100n,
    royaltyMinBps: 0n,
    royaltyMaxBps: 4900n,
    purchasablePkh: input.purchasablePkh,
    platformPkh: input.platformPkh,
    claimsEnabled: true,
    claimSunset: input.claimSunset,
    seats: openingSeats(),
  };
}

/** Nine launch pools, pay key unset, and one empty tenth seat. */
export function openingSeats(): Slot[] {
  return [
    ...LAUNCH_POOLS.map((pool) => ({ tag: "filled" as const, poolId: pool.poolId, payPkh: null })),
    { tag: "empty" },
  ];
}

export function denom(p: Params): bigint {
  return p.spentPurchasable + p.spentDao + p.spentStake + p.spentRewards;
}

/** A passed split can raise the purchasable weight and cannot cut it below the opening weight. A cut to the LP reward weight has to be matched by an equal or larger rise in the purchasable weight. */
export function splitsChangeOk(
  before: Params,
  next: { purchasable: bigint; dao: bigint; stake: bigint; rewards: bigint },
): boolean {
  const old = denom(before);
  const rewardCut = before.spentRewards - next.rewards;
  const purchasableGain = next.purchasable - before.spentPurchasable;
  return (
    next.purchasable >= SPENT_PURCHASABLE0 &&
    next.purchasable >= before.spentPurchasable &&
    next.dao >= 0n &&
    next.stake >= 0n &&
    next.rewards >= 0n &&
    next.purchasable + next.dao + next.stake + next.rewards === old &&
    old > 0n &&
    (rewardCut <= 0n || purchasableGain >= rewardCut)
  );
}

export function buyCost(p: Params, pulp: bigint): bigint {
  return (pulp * 1_000_000n) / p.pulpPerAda;
}

export function applyBuy(
  b: Buckets,
  p: Params,
  pulp: bigint,
): { buckets: Buckets; toPayee: bigint; toSeed: bigint } {
  if (pulp <= 0n || pulp > b.purchasable) throw new Error("buy: pulp out of range");
  if ((pulp * 1_000_000n) % p.pulpPerAda !== 0n) throw new Error("buy: price does not divide");
  const paid = buyCost(p, pulp);
  const room = b.seeded ? 0n : SEED_CAP - b.purchaseLovelace;
  if (room < 0n) throw new Error("buy: purchase bucket is above the seed cap");
  const toSeed = paid < room ? paid : room;
  return {
    buckets: {
      ...b,
      purchasable: b.purchasable - pulp,
      purchaseLovelace: b.purchaseLovelace + toSeed,
    },
    toPayee: paid - toSeed,
    toSeed,
  };
}

export function redeemableShares(b: Buckets): bigint {
  return b.lpSupply > LP_LOCK ? b.lpSupply - LP_LOCK : 0n;
}

export function applySpent(b: Buckets, p: Params, pulp: bigint): Buckets {
  const d = denom(p);
  if (p.spentPurchasable < SPENT_PURCHASABLE0 || p.spentDao < 0n || p.spentStake < 0n || p.spentRewards < 0n) {
    throw new Error("spent: split is below its floor");
  }
  if (d <= 0n || pulp <= 0n || pulp % d !== 0n) throw new Error("spent: pulp must divide by the split");
  const addP = (pulp * p.spentPurchasable) / d;
  const addD = (pulp * p.spentDao) / d;
  const addS = (pulp * p.spentStake) / d;
  const addR = (pulp * p.spentRewards) / d;
  return syncJuryPay({
    ...b,
    purchasable: b.purchasable + addP,
    dao: b.dao + addD,
    stake: b.stake + addS,
    rewardReserve: b.rewardReserve + addR,
  });
}

/** Vest REWARD_QUARTER_BPS of the unvested pool to redeemable LP. The locked base earns none. */
export function vestRewards(b: Buckets): Buckets {
  const free = redeemableShares(b);
  if (free <= 0n || b.rewardReserve <= 0n) return syncJuryPay(b);
  const drip = (b.rewardReserve * REWARD_QUARTER_BPS) / 10_000n;
  const step = (drip * PRECISION) / free;
  const assigned = (step * free) / PRECISION;
  if (assigned <= 0n) return syncJuryPay(b);
  return syncJuryPay({
    ...b,
    rewardReserve: b.rewardReserve - assigned,
    rewardOwed: b.rewardOwed + assigned,
    accReward: b.accReward + step,
  });
}

export function applySeed(b: Buckets, p: Params): Buckets {
  if (b.seeded || b.purchaseLovelace < SEED_CAP || b.lpSupply !== 0n || b.poolLovelace !== 0n) {
    throw new Error("seed: the purchase bucket has not reached the cap");
  }
  const pulpIn = (SEED_CAP / 1_000_000n) * p.pulpPerAda;
  if (pulpIn !== LP_LOCK || b.poolPulp !== LP_LOCK) throw new Error("seed: the stake set-aside is not the 100:1 lock");
  return {
    ...b,
    seeded: true,
    purchaseLovelace: b.purchaseLovelace - SEED_CAP,
    poolLovelace: b.poolLovelace + SEED_CAP,
    lpSupply: LP_LOCK,
  };
}

/** Positive integer division that rounds away from zero. */
export function ceilDiv(num: bigint, den: bigint): bigint {
  if (den <= 0n || num < 0n) throw new Error("ceil: divisor");
  return (num + den - 1n) / den;
}

export function applySwapAda(b: Buckets, lovelace: bigint): { buckets: Buckets; pulpOut: bigint } {
  const newL = b.poolLovelace + lovelace;
  const newP = ceilDiv(b.poolPulp * b.poolLovelace, newL);
  if (!(b.seeded && newP > 0n && newP < b.poolPulp && newP * newL >= b.poolPulp * b.poolLovelace)) {
    throw new Error("swap ada: pool rejected it");
  }
  return {
    buckets: { ...b, poolLovelace: newL, poolPulp: newP },
    pulpOut: b.poolPulp - newP,
  };
}

export function applySwapPulp(b: Buckets, pulp: bigint): { buckets: Buckets; lovelaceOut: bigint } {
  const newP = b.poolPulp + pulp;
  const newL = ceilDiv(b.poolPulp * b.poolLovelace, newP);
  if (!(b.seeded && newL > 0n && newL < b.poolLovelace && newP * newL >= b.poolPulp * b.poolLovelace)) {
    throw new Error("swap pulp: pool rejected it");
  }
  return {
    buckets: { ...b, poolPulp: newP, poolLovelace: newL },
    lovelaceOut: b.poolLovelace - newL,
  };
}

export function sharesFor(b: Buckets, lovelace: bigint): bigint {
  return (b.lpSupply * lovelace) / b.poolLovelace;
}

export function pulpForShares(b: Buckets, shares: bigint): bigint {
  return (b.poolPulp * shares) / b.lpSupply;
}

export function lovelaceForShares(b: Buckets, shares: bigint): bigint {
  return (b.poolLovelace * shares) / b.lpSupply;
}

export function applyAdd(b: Buckets, lovelace: bigint, pulp: bigint): { buckets: Buckets; shares: bigint } {
  const shares = sharesFor(b, lovelace);
  const need = pulpForShares(b, shares);
  if (shares <= 0n || pulp !== need) throw new Error("add: pulp does not match the share price");
  return {
    shares,
    buckets: {
      ...b,
      poolLovelace: b.poolLovelace + lovelace,
      poolPulp: b.poolPulp + pulp,
      lpSupply: b.lpSupply + shares,
    },
  };
}

export function applyRemove(
  b: Buckets,
  shares: bigint,
): { buckets: Buckets; pulpOut: bigint; lovelaceOut: bigint } {
  const pulpOut = pulpForShares(b, shares);
  const lovelaceOut = lovelaceForShares(b, shares);
  if (shares <= 0n || shares > redeemableShares(b) || pulpOut <= 0n || lovelaceOut <= 0n) {
    throw new Error("remove: shares out of range");
  }
  return {
    buckets: {
      ...b,
      poolPulp: b.poolPulp - pulpOut,
      poolLovelace: b.poolLovelace - lovelaceOut,
      lpSupply: b.lpSupply - shares,
    },
    pulpOut,
    lovelaceOut,
  };
}

export function applyClaim(b: Buckets, shares: bigint, debt: bigint): bigint {
  const owed = (shares * b.accReward) / PRECISION - debt;
  if (owed <= 0n || b.rewardOwed < owed || shares <= 0n || shares > redeemableShares(b)) throw new Error("claim: nothing owed");
  return owed;
}

/** The bucket only shrinks. One claim per key is the ordered claim-node list. */
export function applyFreeClaim(b: Buckets, p: Params, _claimant: string, now: bigint): Buckets {
  if (!p.claimsEnabled || p.freeClaimAmount <= 0n || now >= p.claimSunset) throw new Error("claim: closed");
  if (b.freeClaim < p.freeClaimAmount) throw new Error("claim: bucket empty");
  return { ...b, freeClaim: b.freeClaim - p.freeClaimAmount };
}

export function applyCloseQuarter(b: Buckets, p: Params, now: bigint): Buckets {
  if (now < b.genesis + (b.quarter + 1n) * p.quarterMs) throw new Error("quarter: too early");
  const required = (b.quarterStartDao * p.daoMinBps) / 10_000n;
  const short = b.quarterSpent < required ? required - b.quarterSpent : 0n;
  const dao = b.dao - short;
  const vested = vestRewards(b);
  return {
    ...vested,
    dao,
    purchasable: vested.purchasable + short,
    quarter: b.quarter + 1n,
    quarterStartDao: dao,
    quarterSpent: 0n,
  };
}

/** First five reserve years include the former free-claim slice. Later years do not. */
export function reserveDraw(daoYears: bigint): bigint {
  return daoYears < 5n ? ANNUAL_DAO + ANNUAL_TO_RESERVE : ANNUAL_DAO;
}

export function applyAnnual(b: Buckets, p: Params, now: bigint): Buckets {
  const draw = reserveDraw(b.daoYears);
  const payYear = b.yearsPaid < 5n && now >= b.genesis + (b.yearsPaid + 1n) * p.yearMs;
  const payDao = b.dao < DAO_CAP && b.platform >= draw && now >= b.genesis + (b.daoYears + 1n) * p.yearMs;
  if (!payYear && !payDao) throw new Error("annual: nothing due");
  let next = b;
  if (payYear) {
    if (next.platform < ANNUAL_PUBLIC) throw new Error("annual: short");
    next = {
      ...next,
      platform: next.platform - ANNUAL_PUBLIC,
      purchasable: next.purchasable + ANNUAL_PURCHASABLE,
      stake: next.stake + ANNUAL_STAKE,
      yearsPaid: next.yearsPaid + 1n,
    };
  }
  if (payDao) {
    const room = DAO_CAP - next.dao;
    const boost = next.daoYears === 4n ? YEAR5_DAO_BOOST : 0n;
    const scheduled = reserveDraw(next.daoYears) + boost;
    const move = scheduled < room ? scheduled : room;
    if (move <= 0n || next.platform < move) throw new Error("annual: short");
    next = {
      ...next,
      platform: next.platform - move,
      dao: next.dao + move,
      daoYears: next.daoYears + 1n,
    };
  }
  return next;
}

export function applyOperate(b: Buckets, p: Params, pulp: bigint, now: bigint): Buckets {
  if (pulp <= 0n || p.yearMs <= 0n) throw new Error("operate: amount");
  const year = now < b.genesis ? 0n : (now - b.genesis) / p.yearMs;
  const drawn = year === b.opsYear ? b.opsDrawn : 0n;
  if (b.opsCap <= 0n || drawn + pulp > b.opsCap || pulp > b.platform) throw new Error("operate: cap");
  return { ...b, platform: b.platform - pulp, opsDrawn: drawn + pulp, opsYear: year };
}

export function applyOpsCap(b: Buckets, amount: bigint): Buckets {
  if (amount < 0n || amount > OPS_CAP_MAX) throw new Error("operate: cap");
  return { ...b, opsCap: amount };
}

export function applyReclaimStake(b: Buckets, amount: bigint): Buckets {
  return { ...b, dao: b.dao + amount };
}

export function applyFundDao(b: Buckets, lovelace: bigint): Buckets {
  return { ...b, daoLovelace: b.daoLovelace + lovelace };
}

export function applyEscrow(b: Buckets, pulp: bigint): Buckets {
  return { ...b, votingEscrow: b.votingEscrow + pulp };
}

export function applyReleaseEscrow(b: Buckets, pulp: bigint): Buckets {
  return { ...b, votingEscrow: b.votingEscrow - pulp };
}

/** Below 30% of the opening reward pool. The pause line is separate and much lower. */
export function rewardIsLow(reserve: bigint): boolean {
  return reserve < (REWARD0 * REWARD_LOW_BPS) / 10_000n;
}

/** At or below 100,000,000 PULP, pause. Above 200,000,000, resume. Between them, keep the flag. */
export function syncJuryPay(b: Buckets): Buckets {
  const jurySuspended =
    b.rewardReserve <= JURY_PAUSE ? true : b.rewardReserve > JURY_RESUME ? false : b.jurySuspended;
  return { ...b, jurySuspended };
}

/** Platform PULP for one voting juror after the pause line is applied. */
export function platformJurorPay(b: Buckets, voters: bigint): bigint {
  const ready = syncJuryPay(b);
  return juryRewardEach(ready.rewardReserve, voters, ready.jurySuspended);
}

/** A low or paused pool can open a claim only inside a debate that is still running and outlasts the claim. */
export function replenishCoversClaim(b: Buckets, claimEnd: bigint, now: bigint): boolean {
  if (rewardIsLow(b.rewardReserve) || b.jurySuspended) {
    return b.replenishEnd > now && claimEnd <= b.replenishEnd;
  }
  return true;
}

/** Open the week's debate, or join the one already open. A finished debate has to be settled first. */
export function replenishOpenBuckets(b: Buckets, start: bigint, end: bigint, amount: bigint, now: bigint): Buckets {
  if (amount <= 0n) throw new Error("replenish: amount");
  if (!rewardIsLow(b.rewardReserve) && !b.jurySuspended) throw new Error("replenish: the reward pool is above the debate line");
  if (!(b.replenishEnd === 0n || now < b.replenishEnd)) throw new Error("replenish: settle the open debate first");
  if (b.replenishIds.length >= REPLENISH_BID_MAX) throw new Error("replenish: the debate is full");
  const id = b.nextProposal;
  if (b.replenishEnd > now) {
    if (end !== b.replenishEnd) throw new Error("replenish: the debate already has a deadline");
    return { ...b, nextProposal: id + 1n, replenishIds: [...b.replenishIds, id] };
  }
  if (end !== start + COPYRIGHT_MS || end <= now) throw new Error("replenish: deadline");
  return { ...b, nextProposal: id + 1n, replenishEnd: end, replenishIds: [id] };
}

export type ReplenishBid = {
  id: bigint;
  amount: bigint;
  yes: bigint;
  no: bigint;
  start: bigint;
  end: bigint;
};

function bidFits(bid: ReplenishBid, dao: bigint): boolean {
  return bid.yes > bid.no && bid.amount > 0n && bid.amount <= dao;
}

/** Highest yes-minus-no among bids the DAO reserve can pay. An equal margin keeps the smaller id. */
export function pickReplenish(bids: ReplenishBid[], dao: bigint): ReplenishBid | null {
  let best: ReplenishBid | null = null;
  for (const bid of bids) {
    if (!bidFits(bid, dao)) continue;
    if (!best) {
      best = bid;
      continue;
    }
    const delta = bid.yes - bid.no;
    const champ = best.yes - best.no;
    if (delta > champ || (delta === champ && bid.id < best.id)) best = bid;
  }
  return best;
}

/** Move the winning amount, or nothing. Then close the debate and apply the pause line. */
export function applyReplenishSettle(b: Buckets, winner: ReplenishBid | null, now: bigint): Buckets {
  if (b.replenishEnd <= 0n || now < b.replenishEnd) throw new Error("replenish: the debate is still open");
  const moved = winner
    ? {
        ...b,
        dao: b.dao - winner.amount,
        rewardReserve: b.rewardReserve + winner.amount,
      }
    : b;
  if (winner && (winner.yes <= winner.no || winner.amount <= 0n || winner.amount > b.dao)) {
    throw new Error("replenish: the reserve cannot cover that amount");
  }
  return syncJuryPay({ ...moved, replenishEnd: 0n, replenishIds: [] });
}

export type Kind =
  | { kind: "pay"; recipient: string; pulp: bigint; lovelace: bigint }
  | { kind: "setClaims"; enabled: boolean; sunset: bigint; amount: bigint }
  | { kind: "setSplits"; purchasable: bigint; dao: bigint; stake: bigint; rewards: bigint }
  | { kind: "operate"; pulp: bigint }
  | { kind: "setOpsCap"; amount: bigint }
  | { kind: "migrate"; scriptHash: string }
  | { kind: "issueStake"; amount: bigint }
  | { kind: "redraw" }
  | { kind: "append" }
  | { kind: "copyright"; gameHash: string; opener: string; jury: Jury }
  | { kind: "replenish"; amount: bigint };

export type JuryCommit = { pkh: string; hash: string };
export type JuryBallot = { pkh: string; vote: boolean | null; paid?: boolean };
export type Jury = {
  commits: JuryCommit[];
  seed: string;
  panel: JuryBallot[];
  accepting: boolean;
  drawn: boolean;
  trimming: boolean;
  bounty: bigint;
  rewardEach: bigint;
  payOpen: boolean;
};

export function emptyJury(bounty = 0n): Jury {
  if (bounty < 0n) throw new Error("copyright: bounty");
  return {
    commits: [],
    seed: "",
    panel: [],
    accepting: true,
    drawn: false,
    trimming: false,
    bounty,
    rewardEach: 0n,
    payOpen: false,
  };
}

export function juryTally(jury: Jury): { yes: bigint; no: bigint } {
  let yes = 0n;
  let no = 0n;
  for (const row of jury.panel) {
    if (row.vote === true) yes += 1n;
    else if (row.vote === false) no += 1n;
  }
  return { yes, no };
}

export function juryVoters(jury: Jury): bigint {
  const tally = juryTally(jury);
  return tally.yes + tally.no;
}

export function copyrightHeard(jury: Jury, yes: bigint, no: bigint): boolean {
  const tally = juryTally(jury);
  return jury.drawn && BigInt(jury.panel.length) === JURY_SIZE && tally.yes === yes && tally.no === no && yes + no >= JURY_QUORUM;
}

export function copyrightDelists(jury: Jury, yes: bigint, no: bigint): boolean {
  return copyrightHeard(jury, yes, no) && yes > no;
}

/** Unheard claims return the bond to the opener. A heard loss pays the publisher. */
export function copyrightBondToOpener(jury: Jury, yes: bigint, no: bigint): boolean {
  const tally = juryTally(jury);
  if (tally.yes !== yes || tally.no !== no) throw new Error("copyright: tally");
  return !copyrightHeard(jury, yes, no) || yes > no;
}

/** Proposal kind stored when a claim closes. Mirrors `kind_with_pay` and `open_pay`. */
export function copyrightKindAtExecute(kind: Extract<Kind, { kind: "copyright" }>, buckets: Buckets): Kind {
  if (kind.jury.payOpen) throw new Error("copyright: pay is already open");
  if (kind.jury.panel.some((row) => row.paid)) throw new Error("copyright: a juror is already marked paid");
  return {
    ...kind,
    jury: {
      ...kind.jury,
      rewardEach: platformJurorPay(buckets, juryVoters(kind.jury)),
      payOpen: true,
    },
  };
}

export function juryRewardEach(reserve: bigint, voters: bigint, suspended: boolean): bigint {
  if (suspended || voters <= 0n) return 0n;
  const want = voters * JURY_PAY;
  return reserve >= want ? JURY_PAY : 0n;
}

export function juryBountyEach(bounty: bigint, voters: bigint): bigint {
  if (voters <= 0n || bounty <= 0n) return 0n;
  return bounty / voters;
}

/** Platform pay and the juror's bounty share leave when that juror collects. */
export function applyJuryWithdraw(b: Buckets, reward: bigint, share: bigint): Buckets {
  if (reward < 0n || share < 0n || (reward === 0n && share === 0n)) throw new Error("copyright: nothing to collect");
  if (b.juryOwed < reward || b.juryPulp < share) throw new Error("copyright: pay already collected");
  return { ...b, juryOwed: b.juryOwed - reward, juryPulp: b.juryPulp - share };
}

export function applyExecute(
  state: State,
  kind: Kind,
  passed: boolean,
  now = 0n,
  lottery?: { seed: string; revealed: DrawnPool[] },
): State {
  if (kind.kind === "replenish") throw new Error("replenish: settle the whole debate, not one proposal");
  if (kind.kind === "copyright") {
    if (kind.gameHash.length !== 64 || kind.opener.length !== 56) throw new Error("copyright: names");
    if (kind.jury.bounty < 0n) throw new Error("copyright: bounty");
    const ready = syncJuryPay(state.buckets);
    if (ready.copyrightPulp < COPYRIGHT_BOND) throw new Error("copyright: bond");
    if (ready.juryPulp < kind.jury.bounty) throw new Error("copyright: bounty locked");
    const voters = juryVoters(kind.jury);
    const each = juryRewardEach(ready.rewardReserve, voters, ready.jurySuspended);
    const rewardTotal = each * voters;
    const share = juryBountyEach(kind.jury.bounty, voters);
    const back = kind.jury.bounty - share * voters;
    if (ready.rewardReserve < rewardTotal) throw new Error("copyright: rewards");
    const paid = {
      ...ready,
      copyrightPulp: ready.copyrightPulp - COPYRIGHT_BOND,
      rewardReserve: ready.rewardReserve - rewardTotal,
      juryPulp: ready.juryPulp - back,
      juryOwed: ready.juryOwed + rewardTotal,
    };
    return { ...state, buckets: syncJuryPay(paid) };
  }
  if (!passed) return state;
  if (kind.kind === "pay") {
    if (kind.pulp < 0n || kind.lovelace < 0n || (kind.pulp === 0n && kind.lovelace === 0n)) throw new Error("pay: empty");
    const cap = (state.buckets.quarterStartDao * DAO_MAX_BPS) / 10_000n;
    if (kind.pulp > state.buckets.dao || kind.lovelace > state.buckets.daoLovelace) throw new Error("pay: short");
    if (state.buckets.quarterSpent + kind.pulp > cap) throw new Error("pay: quarter cap");
    return {
      ...state,
      buckets: {
        ...state.buckets,
        dao: state.buckets.dao - kind.pulp,
        daoLovelace: state.buckets.daoLovelace - kind.lovelace,
        quarterSpent: state.buckets.quarterSpent + kind.pulp,
      },
    };
  }
  if (kind.kind === "setClaims") return state;
  if (kind.kind === "setSplits") {
    if (!splitsChangeOk(state.params, kind)) throw new Error("splits: purchasable share cannot fall, and a reward cut has to replenish it");
    return {
      ...state,
      params: {
        ...state.params,
        spentPurchasable: kind.purchasable,
        spentDao: kind.dao,
        spentStake: kind.stake,
        spentRewards: kind.rewards,
      },
    };
  }
  if (kind.kind === "operate") {
    const moved = applyOperate(state.buckets, state.params, kind.pulp, now);
    return { ...state, buckets: noteDiscretionary(noteCouncil(moved, now), now) };
  }
  if (kind.kind === "setOpsCap") {
    return { ...state, buckets: noteCouncil(applyOpsCap(state.buckets, kind.amount), now) };
  }
  if (kind.kind === "migrate") {
    if (kind.scriptHash.length !== 56) throw new Error("migrate: script hash");
    return { ...state, buckets: noteCouncil(state.buckets, now) };
  }
  if (kind.kind === "issueStake") {
    const debit = stakeDebit(state.params.seats, kind.amount);
    if (debit > state.buckets.stake) throw new Error("stake: amount out of range");
    return { ...state, buckets: { ...state.buckets, stake: state.buckets.stake - debit } };
  }
  if (kind.kind === "redraw") {
    return {
      ...state,
      params: {
        ...state.params,
        seats: lotteryRedraw(state.params.seats, lottery?.seed ?? "", lottery?.revealed ?? []),
      },
    };
  }
  return { ...state, params: { ...state.params, seats: applyAppend(state.params.seats) } };
}

export function occupied(seats: Slot[]): number {
  return seats.filter((seat) => seat.tag !== "empty").length;
}

export function stakeShare(amount: bigint, seats: Slot[]): bigint {
  const count = BigInt(occupied(seats));
  if (amount <= 0n || count <= 0n) throw new Error("stake: empty");
  return amount / count;
}

export function stakePayouts(seats: Slot[], amount: bigint): Array<{ pkh: string; amount: bigint }> {
  const share = stakeShare(amount, seats);
  if (share === 0n) return [];
  const rows: Array<{ pkh: string; amount: bigint }> = [];
  for (const seat of seats) {
    if (seat.tag !== "filled" || seat.payPkh === null) continue;
    const found = rows.find((row) => row.pkh === seat.payPkh);
    if (found) found.amount += share;
    else rows.push({ pkh: seat.payPkh, amount: share });
  }
  return rows;
}

export function stakeDebit(seats: Slot[], amount: bigint): bigint {
  return stakePayouts(seats, amount).reduce((sum, row) => sum + row.amount, 0n);
}

/** The sealed lottery picks one filled seat. It opens only when a revealed challenger beats that pool. */
export function lotteryRedraw(seats: Slot[], seed: string, revealed: DrawnPool[]): Slot[] {
  if (seed.length !== 64) return seats;
  let chosen = -1;
  let chosenScore = "";
  seats.forEach((seat, index) => {
    if (seat.tag !== "filled") return;
    const score = poolScore(seed, index, seat.poolId, blake2b256);
    if (chosen < 0 || score < chosenScore) {
      chosen = index;
      chosenScore = score;
    }
  });
  if (chosen < 0) return seats;
  const seated = seats.flatMap((seat) => (seat.tag === "filled" ? [seat.poolId] : []));
  let challenger = "";
  let challengerScore = "";
  for (const row of revealed) {
    if (seated.includes(row.poolId)) continue;
    const score = poolScore(seed, chosen, row.poolId, blake2b256);
    if (!challenger || score < challengerScore) {
      challenger = row.poolId;
      challengerScore = score;
    }
  }
  const held = seats[chosen];
  if (!challenger || !held || held.tag !== "filled" || !(challengerScore < chosenScore)) return seats;
  return applyRedraw(seats, chosen);
}

export function applyRedraw(seats: Slot[], index: number): Slot[] {
  const seat = seats[index];
  if (!seat || seat.tag !== "filled") throw new Error("redraw: seat");
  const next = seats.slice();
  next[index] = { tag: "drawing" };
  return next;
}

export function applyAppend(seats: Slot[]): Slot[] {
  const index = seats.findIndex((seat) => seat.tag === "empty");
  if (index < 0) throw new Error("append: no empty seat");
  const next = seats.slice();
  next[index] = { tag: "drawing" };
  return next;
}

export type ClaimLink = { pkh: string; nextPkh: string };

/** Empty `next` is the tail. Bytewise order matches lowercase hex of equal-width keys. */
export function betweenPkh(pred: string, key: string, next: string): boolean {
  return key.length > 0 && pred < key && (next.length === 0 || key < next);
}

export function insertClaim(nodes: ClaimLink[], key: string): ClaimLink[] {
  const pred = nodes.find((node) => betweenPkh(node.pkh, key, node.nextPkh));
  if (!pred) throw new Error("claim: already claimed");
  return [
    ...nodes.map((node) => (node.pkh === pred.pkh ? { ...node, nextPkh: key } : node)),
    { pkh: key, nextPkh: pred.nextPkh },
  ];
}

export type PayRow = {
  id: bigint;
  recipient: string;
  pulp: bigint;
  lovelace: bigint;
  yes: bigint;
  no: bigint;
  paid: boolean;
  blocked: boolean;
};

function payFits(row: PayRow, remaining: bigint): boolean {
  return (
    !row.paid &&
    !row.blocked &&
    row.yes > row.no &&
    row.pulp >= 0n &&
    row.lovelace >= 0n &&
    (row.pulp > 0n || row.lovelace > 0n) &&
    row.pulp <= remaining
  );
}

function payBeats(left: PayRow, right: PayRow): boolean {
  const dl = left.yes - left.no;
  const dr = right.yes - right.no;
  return dl > dr || (dl === dr && left.yes > right.yes) || (dl === dr && left.yes === right.yes && left.id < right.id);
}

/** True when this unpaid row is the next one the quarter may execute. */
export function payIsNext(rows: PayRow[], id: bigint, remaining: bigint): boolean {
  const row = rows.find((item) => item.id === id);
  if (!row || !payFits(row, remaining)) return false;
  return rows.every((other) => other.id === id || !payFits(other, remaining) || !payBeats(other, row));
}

export function saleAmounts(input: {
  seller: string;
  owner: string;
  royaltyPkh: string;
  platformPkh: string;
  price: bigint;
  royaltyBps: bigint;
  feeBps: bigint;
}): { seller: bigint; royalty: bigint; platform: bigint } {
  if (input.price <= 0n || input.royaltyBps < 0n || input.feeBps < 0n) throw new Error("sale");
  const rate = input.seller === input.owner ? 0n : input.royaltyBps;
  const royalty = (input.price * rate) / 10_000n;
  const fee = (input.price * input.feeBps) / 10_000n;
  if (royalty + fee >= input.price) throw new Error("sale");
  const rest = input.price - royalty - fee;
  const same = (left: string, right: string, amount: bigint) => (left === right ? amount : 0n);
  return {
    seller: rest + same(input.seller, input.royaltyPkh, royalty) + same(input.seller, input.platformPkh, fee),
    royalty: input.royaltyPkh === input.seller ? 0n : royalty + same(input.royaltyPkh, input.platformPkh, fee),
    platform: input.platformPkh === input.seller || input.platformPkh === input.royaltyPkh ? 0n : fee,
  };
}

export type DrawnPool = { poolId: string; payPkh: string };

export function poolScore(seed: string, seat: number, poolId: string, hash: (hex: string) => string): string {
  const seatByte = seat.toString(16).padStart(2, "0");
  return hash(`${seed}${seatByte}${poolId}`);
}

export function winningPool(
  seed: string,
  seat: number,
  revealed: DrawnPool[],
  seated: string[],
  hash: (hex: string) => string,
): string {
  let best: string | null = null;
  let bestScore = "";
  for (const row of revealed) {
    if (seated.includes(row.poolId)) continue;
    const score = poolScore(seed, seat, row.poolId, hash);
    if (best === null || score < bestScore) {
      best = row.poolId;
      bestScore = score;
    }
  }
  if (best === null) throw new Error("fill: no winner");
  return best;
}

export function applyFill(
  seats: Slot[],
  index: number,
  poolId: string,
  seed: string,
  revealed: DrawnPool[],
  hash: (hex: string) => string,
): Slot[] {
  if (seed.length !== 64) throw new Error("fill: seed");
  const lowest = seats.findIndex((seat) => seat.tag === "empty" || seat.tag === "drawing");
  const open = seats[index]?.tag === "empty" || seats[index]?.tag === "drawing";
  if (lowest !== index || !open) throw new Error("fill: order");
  const seated = seats.flatMap((seat) => (seat.tag === "filled" ? [seat.poolId] : []));
  const win = winningPool(seed, index, revealed, seated, hash);
  if (poolId !== win) throw new Error("fill: not the winner");
  const pay = revealed.find((row) => row.poolId === poolId);
  if (!pay) throw new Error("fill: not the winner");
  const next = seats.slice();
  next[index] = { tag: "filled", poolId, payPkh: pay.payPkh };
  return next;
}
