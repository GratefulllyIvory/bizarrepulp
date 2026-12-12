/// Integer accounting for the PULP protocol. Mirrors `on-chain/lib/accounting.ak`.
/// Division is bigint division, which truncates toward zero the way Aiken does
/// for these positive quantities.

export const SUPPLY = 330_000_000_000n;
/** Discretionary treasury. The free claim keeps its own opening bucket. */
export const PLATFORM0 = 177_870_000_000n;
export const DAO0 = 3_630_000_000n;
export const FREE0 = 59_400_000_000n;
export const PURCHASABLE0 = 33_000_000_000n;
/** Stake opening after 7_854_000_000 PULP is set aside for the locked pool. */
export const STAKE0 = 48_246_000_000n;
/** PULP reserved from the stake allocation and locked at the 100:1 floor. */
export const LP_LOCK = 7_854_000_000n;
/** The free-claim bucket does not grow. The old yearly 4_620_000_000 slice is ANNUAL_TO_RESERVE. */
export const ANNUAL_FREE = 0n;
export const ANNUAL_PURCHASABLE = 9_900_000_000n;
export const ANNUAL_STAKE = 1_980_000_000n;
/** Public release for each of the first five years: purchasable plus stake. */
export const ANNUAL_PUBLIC = 11_880_000_000n;
/** Yearly slice that used to grow the free claim. Added to the DAO draw for each of five years. */
export const ANNUAL_TO_RESERVE = 4_620_000_000n;
export const ANNUAL_DAO = 1_815_000_000n;
/** 3_630_000_000 + 5 * 6_435_000_000 + 3 * 1_815_000_000. */
export const DAO_CAP = 41_250_000_000n;
/** A quarter may spend at most this share of the DAO reserve it opened with. */
export const DAO_MAX_BPS = 4_000n;

/** Opening weight of spent PULP that replenishes the purchasable pool. */
export const SPENT_PURCHASABLE0 = 3n;
export const SEED_CAP = 78_540_000_000_000n;
export const PRECISION = 1_000_000n;
/** Lovelace left on the protocol UTxO above the accounted pool, seed, and DAO ADA. */
export const SURPLUS = 10_000_000n;

import { launchSeats, seatsOk, type Seat } from "./pools.js";

export { LAUNCH_POOLS, launchSeats, seatsOk } from "./pools.js";
export type { LaunchPool, Seat } from "./pools.js";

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
  pools: Seat[];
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
  claimed: string[];
  nextProposal: bigint;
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
    b.votingEscrow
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
    rewardReserve: 0n,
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
    claimed: [],
    nextProposal: 0n,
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
    freeClaimAmount: 300n,
    pulpPerAda: 100n,
    spentPurchasable: SPENT_PURCHASABLE0,
    spentDao: 1n,
    spentStake: 1n,
    spentRewards: 1n,
    quarterMs: input.quarterMs,
    yearMs: input.yearMs,
    stakeWindowMs: input.stakeWindowMs,
    daoMinBps: 2000n,
    platformFeeBps: 100n,
    royaltyMinBps: 500n,
    royaltyMaxBps: 4900n,
    purchasablePkh: input.purchasablePkh,
    platformPkh: input.platformPkh,
    claimsEnabled: true,
    claimSunset: input.claimSunset,
    pools: launchSeats(),
  };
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
  const free = redeemableShares(b);
  if (free === 0n) {
    return {
      ...b,
      purchasable: b.purchasable + addP,
      dao: b.dao + addD + addR,
      stake: b.stake + addS,
    };
  }
  const assigned = (((addR * PRECISION) / free) * free) / PRECISION;
  return {
    ...b,
    purchasable: b.purchasable + addP,
    dao: b.dao + addD + addR - assigned,
    stake: b.stake + addS,
    rewardReserve: b.rewardReserve + assigned,
    accReward: b.accReward + (addR * PRECISION) / free,
  };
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

export function applySwapAda(b: Buckets, lovelace: bigint): { buckets: Buckets; pulpOut: bigint } {
  const newL = b.poolLovelace + lovelace;
  const newP = (b.poolPulp * b.poolLovelace) / newL;
  if (!(b.seeded && newP > 0n && newP < b.poolPulp)) throw new Error("swap ada: pool rejected it");
  return {
    buckets: { ...b, poolLovelace: newL, poolPulp: newP },
    pulpOut: b.poolPulp - newP,
  };
}

export function applySwapPulp(b: Buckets, pulp: bigint): { buckets: Buckets; lovelaceOut: bigint } {
  const newP = b.poolPulp + pulp;
  const newL = (b.poolPulp * b.poolLovelace) / newP;
  if (!(b.seeded && newL > 0n && newL < b.poolLovelace)) throw new Error("swap pulp: pool rejected it");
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
  if (owed <= 0n || b.rewardReserve < owed || shares <= 0n || shares > redeemableShares(b)) throw new Error("claim: nothing owed");
  return owed;
}

export function applyFreeClaim(b: Buckets, p: Params, claimant: string, now: bigint): Buckets {
  if (!p.claimsEnabled || p.freeClaimAmount <= 0n || now >= p.claimSunset) throw new Error("claim: closed");
  if (b.claimed.includes(claimant)) throw new Error("claim: already claimed");
  if (b.freeClaim < p.freeClaimAmount) throw new Error("claim: bucket empty");
  return {
    ...b,
    freeClaim: b.freeClaim - p.freeClaimAmount,
    claimed: [...b.claimed, claimant],
  };
}

export function applyCloseQuarter(b: Buckets, p: Params, now: bigint): Buckets {
  if (now < b.genesis + (b.quarter + 1n) * p.quarterMs) throw new Error("quarter: too early");
  const required = (b.quarterStartDao * p.daoMinBps) / 10_000n;
  const short = b.quarterSpent < required ? required - b.quarterSpent : 0n;
  const dao = b.dao - short;
  return {
    ...b,
    dao,
    purchasable: b.purchasable + short,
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
      freeClaim: next.freeClaim + ANNUAL_FREE,
      purchasable: next.purchasable + ANNUAL_PURCHASABLE,
      stake: next.stake + ANNUAL_STAKE,
      yearsPaid: next.yearsPaid + 1n,
    };
  }
  if (payDao) {
    const room = DAO_CAP - next.dao;
    const scheduled = reserveDraw(next.daoYears);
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

export function applyIssue(b: Buckets, amount: bigint): Buckets {
  if (amount <= 0n || amount > b.stake) throw new Error("stake: amount out of range");
  return { ...b, stake: b.stake - amount };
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

export type Kind =
  | { kind: "pay"; recipient: string; pulp: bigint; lovelace: bigint }
  | { kind: "setClaims"; enabled: boolean; sunset: bigint; amount: bigint }
  | { kind: "setSplits"; purchasable: bigint; dao: bigint; stake: bigint; rewards: bigint }
  | { kind: "setPools"; pools: Seat[] };

export function applyExecute(state: State, kind: Kind, passed: boolean): State {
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
  if (kind.kind === "setClaims") {
    return {
      ...state,
      params: {
        ...state.params,
        claimsEnabled: kind.enabled,
        claimSunset: kind.sunset,
        freeClaimAmount: kind.amount,
      },
    };
  }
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
  if (!seatsOk(kind.pools)) throw new Error("pools: roster rejected");
  return { ...state, params: { ...state.params, pools: kind.pools } };
}
