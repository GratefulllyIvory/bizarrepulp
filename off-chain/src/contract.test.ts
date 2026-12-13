import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { deserializeAddress, deserializeDatum, serializeData } from "@meshsdk/core";
import { action, decodeKind, encodeKind } from "./data.js";
import { describe, expect, it } from "vitest";

import {
  applyAdd,
  applyAnnual,
  applyBuy,
  applyCloseQuarter,
  applyExecute,
  applyReplenishSettle,
  COPYRIGHT_BOND,
  COPYRIGHT_MS,
  copyrightKindAtExecute,
  emptyJury,
  JURY_PAUSE,
  JURY_PAY,
  JURY_RESUME,
  applyReleaseIdle,
  applyRemove,
  applySeed,
  applySpent,
  LP_LOCK,
  DAO0,
  FREE0,
  IDLE_MS,
  initialBuckets,
  initialParams,
  LAUNCH_POOLS,
  PLATFORM0,
  PULP_SCALE,
  PRECISION,
  pickReplenish,
  pulpTotal,
  replenishCoversClaim,
  replenishOpenBuckets,
  REWARD0,
  rewardIsLow,
  PURCHASABLE0,
  SEED_CAP,
  STAKE0,
  SUPPLY,
  ANNUAL_DAO,
  ANNUAL_PUBLIC,
  ANNUAL_PURCHASABLE,
  ANNUAL_STAKE,
  ANNUAL_TO_RESERVE,
  DAO_CAP,
  applyFreeClaim,
  applyAppend,
  applyFill,
  applyOperate,
  applyRedraw,
  applySwapAda,
  insertClaim,
  occupied,
  payIsNext,
  saleAmounts,
  stakeDebit,
  stakePayouts,
  stakeShare,
  winningPool,
  type PayRow,
} from "./accounting.js";
import { MAINNET_PAYEE_ADDRESS, MAINNET_PAYEE_PKH } from "./payee.js";
import { bundledBlueprint } from "./blueprint.generated.js";
import { hasBundledBlueprint } from "./contract.js";
import { claimedListOnDatum, decodeBuckets, decodeParams, decodeProposal, decodeState, encodeParams, encodeState, keyName } from "./data.js";
import { seatsOk } from "./pools.js";
import { referenceLovelace } from "./protocol.js";
import { compileScripts } from "./scripts.js";
import { settingsRefFor, type SettingsDeployment } from "./settings.js";

const bundled = hasBundledBlueprint();

const DEPLOYMENT: SettingsDeployment = {
  seedUtxo: {
    txHash: "11".repeat(32),
    outputIndex: 0,
  },
  authKeyHash: "00".repeat(28),
  applyDelay: 0,
};

const params = initialParams({
  purchasablePkh: "aa".repeat(28),
  platformPkh: "bb".repeat(28),
  quarterMs: 1n,
  yearMs: 1n,
  stakeWindowMs: 1n,
  claimSunset: 9n,
});

describe("PULP accounting", () => {
  it("opens at the fixed 330 billion supply", () => {
    expect(pulpTotal(initialBuckets(0n))).toBe(SUPPLY);
  });

  it("sets the locked-pool slice aside from stake", () => {
    const open = initialBuckets(0n);
    expect(open.stake).toBe(STAKE0);
    expect(open.freeClaim).toBe(FREE0);
    expect(open.rewardReserve).toBe(REWARD0);
    expect(open.rewardOwed).toBe(0n);
    expect(open.poolPulp).toBe(LP_LOCK);
    expect(open.purchasable).toBe(PURCHASABLE0);
    expect(pulpTotal(open)).toBe(SUPPLY);
  });

  it("locks the seed pair and leaves the purchasable bucket intact", () => {
    const seeded = applySeed({ ...initialBuckets(0n), purchaseLovelace: SEED_CAP }, params);
    expect(seeded.seeded).toBe(true);
    expect(seeded.purchasable).toBe(PURCHASABLE0);
    expect(seeded.poolPulp).toBe(LP_LOCK);
    expect(seeded.poolLovelace).toBe(SEED_CAP);
    expect(seeded.lpSupply).toBe(LP_LOCK);
    expect(seeded.purchaseLovelace).toBe(0n);
    expect(() => applyRemove(seeded, LP_LOCK)).toThrow(/remove/);
  });

  it("keeps spent rewards unvested while only the locked base exists", () => {
    const seeded = applySeed({ ...initialBuckets(0n), purchaseLovelace: SEED_CAP }, params);
    const out = applySpent(seeded, params, 6n * PULP_SCALE);
    expect(out.rewardReserve).toBe(REWARD0 + PULP_SCALE);
    expect(out.dao).toBe(seeded.dao + PULP_SCALE);
    expect(out.accReward).toBe(0n);
    expect(out.rewardOwed).toBe(0n);
  });

  it("returns a later deposit and keeps the locked base", () => {
    const seeded = applySeed({ ...initialBuckets(0n), purchaseLovelace: SEED_CAP }, params);
    const added = applyAdd(seeded, 1_000_000n, 100n * PULP_SCALE);
    expect(added.shares).toBe(100n * PULP_SCALE);
    const removed = applyRemove(added.buckets, added.shares);
    expect(removed.pulpOut).toBe(100n * PULP_SCALE);
    expect(removed.lovelaceOut).toBe(1_000_000n);
    expect(removed.buckets.lpSupply).toBe(LP_LOCK);
    expect(removed.buckets.poolPulp).toBe(LP_LOCK);
    expect(removed.buckets.poolLovelace).toBe(SEED_CAP);
  });

  it("keeps a 1 ADA buy inside the liquidity seed", () => {
    const bought = applyBuy(initialBuckets(0n), params, 100n * PULP_SCALE);
    expect(bought.toPayee).toBe(0n);
    expect(bought.toSeed).toBe(1_000_000n);
  });

  it("adds the LP slice to the reward pool before anyone provides liquidity", () => {
    const out = applySpent(initialBuckets(0n), params, 6n * PULP_SCALE);
    expect(out.purchasable).toBe(PURCHASABLE0 + 3n * PULP_SCALE);
    expect(out.dao).toBe(DAO0 + PULP_SCALE);
    expect(out.stake).toBe(STAKE0 + PULP_SCALE);
    expect(out.rewardReserve).toBe(REWARD0 + PULP_SCALE);
    expect(out.accReward).toBe(0n);
  });

  it("stores 6 decimal places and rejects a whole PULP that does not divide by 6", () => {
    expect(params.pulpPerAda).toBe(100n * PULP_SCALE);
    expect(params.freeClaimAmount).toBe(300n * PULP_SCALE);
    const dust = applyBuy(initialBuckets(0n), params, 100n);
    expect(dust.toSeed).toBe(1n);
    expect(() => applyBuy(initialBuckets(0n), params, 1n)).toThrow(/divide/);
    expect(() => applySpent(initialBuckets(0n), params, PULP_SCALE)).toThrow(/divide/);
    const tiny = applySpent(initialBuckets(0n), params, 6n);
    expect(tiny.purchasable).toBe(PURCHASABLE0 + 3n);
    expect(tiny.dao).toBe(DAO0 + 1n);
    expect(tiny.rewardReserve).toBe(REWARD0 + 1n);
    expect(tiny.stake).toBe(STAKE0 + 1n);
  });

  it("sends an unmet quarterly minimum entirely to the purchasable pool", () => {
    const out = applyCloseQuarter(initialBuckets(0n), params, 1n);
    expect(params.daoMinBps).toBe(1000n);
    expect(out.dao).toBe(DAO0 - 363_000_000n * PULP_SCALE);
    expect(out.purchasable).toBe(PURCHASABLE0 + 363_000_000n * PULP_SCALE);
    expect(out.stake).toBe(STAKE0);
    expect(out.rewardReserve).toBe(REWARD0);
    expect(out.rewardOwed).toBe(0n);
  });

  it("vests 6.60% of the unvested reward pool to redeemable LP", () => {
    const open = {
      ...initialBuckets(0n),
      seeded: true,
      poolLovelace: SEED_CAP,
      lpSupply: LP_LOCK + 1000n,
      rewardReserve: 10_000n * PULP_SCALE,
      quarterSpent: DAO0,
    };
    const out = applyCloseQuarter(open, params, 1n);
    const drip = 660n * PULP_SCALE;
    expect(out.rewardReserve).toBe(open.rewardReserve - drip);
    expect(out.rewardOwed).toBe(drip);
    expect(out.accReward).toBe((drip * PRECISION) / 1000n);
    expect(out.dao).toBe(open.dao);
    expect(out.jurySuspended).toBe(true);
  });

  it("releases one annual slice and adds the former claim slice to the reserve", () => {
    const out = applyAnnual(initialBuckets(0n), params, 1n);
    expect(out.yearsPaid).toBe(1n);
    expect(out.daoYears).toBe(1n);
    expect(out.freeClaim).toBe(FREE0);
    expect(FREE0).toBe(3_000_000n * PULP_SCALE);
    expect(PURCHASABLE0).toBe(57_748_500_000n * PULP_SCALE);
    expect(STAKE0).toBe(49_490_000_000n * PULP_SCALE);
    expect(REWARD0).toBe(41_248_500_000n * PULP_SCALE);
    expect(out.purchasable).toBe(PURCHASABLE0 + ANNUAL_PURCHASABLE);
    expect(out.stake).toBe(STAKE0 + ANNUAL_STAKE);
    expect(out.platform).toBe(PLATFORM0 - ANNUAL_PUBLIC - ANNUAL_DAO - ANNUAL_TO_RESERVE);
    expect(out.dao).toBe(DAO0 + ANNUAL_DAO + ANNUAL_TO_RESERVE);
    expect(out.councilMs).toBe(0n);
    expect(out.discretionaryMs).toBe(0n);
  });

  it("leaves the free claim unchanged when a vote tries to change it", () => {
    const state = { ids: blankIds(), params, buckets: initialBuckets(0n) };
    const out = applyExecute(state, { kind: "setClaims", enabled: false, sunset: 9n, amount: 0n }, true);
    expect(out.params.freeClaimAmount).toBe(300n * PULP_SCALE);
    expect(out.params.claimsEnabled).toBe(true);
    expect(out.buckets.freeClaim).toBe(FREE0);
  });

  it("splits an idle discretionary treasury in half after ten years", () => {
    const open = initialBuckets(0n);
    expect(() => applyReleaseIdle(open, IDLE_MS - 1n)).toThrow(/waiting/);
    const out = applyReleaseIdle(open, IDLE_MS);
    const half = PLATFORM0 / 2n;
    expect(out.platform).toBe(0n);
    expect(out.purchasable).toBe(PURCHASABLE0 + half);
    expect(out.dao).toBe(DAO0 + PLATFORM0 - half);
    expect(pulpTotal(out)).toBe(pulpTotal(open));
    const odd = applyReleaseIdle({ ...open, platform: 5n }, IDLE_MS);
    expect(odd.purchasable).toBe(PURCHASABLE0 + 2n);
    expect(odd.dao).toBe(DAO0 + 3n);
  });

  it("moves 6.15% into the reserve at year five and stops there", () => {
    let buckets = initialBuckets(0n);
    for (let year = 0; year < 5; year += 1) buckets = applyAnnual(buckets, params, 100n);
    expect(buckets.freeClaim).toBe(FREE0);
    expect(buckets.yearsPaid).toBe(5n);
    expect(buckets.daoYears).toBe(5n);
    expect(buckets.dao).toBe(DAO_CAP);
    expect(buckets.platform).toBe(66_000_000_000n * PULP_SCALE);
    expect(() => applyAnnual(buckets, params, 100n)).toThrow(/annual/);
  });

  it("rejects a payout above 40% of the quarter's opening reserve", () => {
    const state = { ids: blankIds(), params, buckets: initialBuckets(0n) };
    const atCap = applyExecute(state, { kind: "pay", recipient: "cc", pulp: 1_452_000_000n * PULP_SCALE, lovelace: 0n }, true);
    expect(atCap.buckets.dao).toBe(DAO0 - 1_452_000_000n * PULP_SCALE);
    expect(atCap.buckets.quarterSpent).toBe(1_452_000_000n * PULP_SCALE);
    expect(() => applyExecute(state, { kind: "pay", recipient: "cc", pulp: 1_452_000_000n * PULP_SCALE + 1n, lovelace: 0n }, true)).toThrow(/quarter cap/);
    expect(applyFreeClaim(initialBuckets(0n), params, "cc", 0n).freeClaim).toBe(FREE0 - 300n * PULP_SCALE);
  });

  it("releases a copyright bond whether the claim passes", () => {
    const kind = { kind: "copyright" as const, gameHash: "00".repeat(32), opener: "11".repeat(28), jury: emptyJury() };
    const buckets = { ...initialBuckets(0n), copyrightPulp: COPYRIGHT_BOND };
    const state = { ids: blankIds(), params, buckets };
    const won = applyExecute(state, kind, true);
    const lost = applyExecute(state, kind, false);
    expect(won.buckets.copyrightPulp).toBe(0n);
    expect(lost.buckets.copyrightPulp).toBe(0n);
    expect(won.buckets.dao).toBe(buckets.dao);
    expect(won.buckets.rewardReserve).toBe(REWARD0);
    expect(won.buckets.juryPulp).toBe(0n);
    expect(won.buckets.juryOwed).toBe(0n);
    expect(lost.buckets.bondPulp).toBe(0n);
    expect(applyExecute(state, { kind: "pay", recipient: "cc", pulp: 1n, lovelace: 0n }, false).buckets.copyrightPulp).toBe(COPYRIGHT_BOND);
    expect(() => applyExecute({ ...state, buckets: initialBuckets(0n) }, kind, false)).toThrow(/bond/);
    const encoded = encodeKind(kind) as { alternative: number; fields: unknown[] };
    expect(encoded.alternative).toBe(9);
    expect(encoded.fields[0]).toBe(kind.gameHash);
    expect(encoded.fields[1]).toBe(kind.opener);
    expect(encoded.fields).toHaveLength(3);
    expect(decodeKind({ constructor: 9, fields: [kind.gameHash, kind.opener] })).toEqual(kind);
  });

  it("pays voting jurors from the reward reserve and splits the accuser bounty", () => {
    const jury = {
      ...emptyJury(10n),
      drawn: true,
      accepting: false,
      panel: [
        { pkh: "aa", vote: true },
        { pkh: "bb", vote: true },
        { pkh: "cc", vote: null },
      ],
    };
    const kind = { kind: "copyright" as const, gameHash: "00".repeat(32), opener: "11".repeat(28), jury };
    const buckets = { ...initialBuckets(0n), copyrightPulp: COPYRIGHT_BOND, rewardReserve: 50n * PULP_SCALE + 1n, juryPulp: 10n };
    const next = applyExecute({ ids: blankIds(), params, buckets }, kind, true);
    expect(next.buckets.rewardReserve).toBe(50n * PULP_SCALE + 1n);
    expect(next.buckets.jurySuspended).toBe(true);
    expect(next.buckets.juryPulp).toBe(10n);
    expect(next.buckets.juryOwed).toBe(0n);
    expect(next.buckets.dao).toBe(buckets.dao);
    const covered = applyExecute(
      { ids: blankIds(), params, buckets: { ...buckets, rewardReserve: JURY_PAUSE + 300n * PULP_SCALE, juryPulp: 0n } },
      { ...kind, jury: { ...jury, bounty: 0n } },
      false,
    );
    expect(covered.buckets.rewardReserve).toBe(JURY_PAUSE + 300n * PULP_SCALE - JURY_PAY * 2n);
    expect(covered.buckets.juryOwed).toBe(JURY_PAY * 2n);
    expect(covered.buckets.jurySuspended).toBe(false);
  });

  it("pauses platform juror pay at 100 million and resumes only above 200 million", () => {
    const jury = { ...emptyJury(0n), drawn: true, accepting: false, panel: [{ pkh: "aa", vote: true }, { pkh: "bb", vote: true }] };
    const kind = { kind: "copyright" as const, gameHash: "00".repeat(32), opener: "11".repeat(28), jury };
    const paused = applyExecute(
      { ids: blankIds(), params, buckets: { ...initialBuckets(0n), copyrightPulp: COPYRIGHT_BOND, rewardReserve: JURY_PAUSE } },
      kind,
      true,
    );
    expect(paused.buckets.rewardReserve).toBe(JURY_PAUSE);
    expect(paused.buckets.jurySuspended).toBe(true);
    const mid = 150_000_000n * PULP_SCALE;
    const held = applyExecute(
      { ids: blankIds(), params, buckets: { ...initialBuckets(0n), copyrightPulp: COPYRIGHT_BOND, rewardReserve: mid, jurySuspended: true } },
      kind,
      false,
    );
    expect(held.buckets.rewardReserve).toBe(mid);
    expect(held.buckets.jurySuspended).toBe(true);
    const resumed = applyExecute(
      { ids: blankIds(), params, buckets: { ...initialBuckets(0n), copyrightPulp: COPYRIGHT_BOND, rewardReserve: JURY_RESUME + 1n, jurySuspended: true } },
      kind,
      true,
    );
    expect(resumed.buckets.rewardReserve).toBe(JURY_RESUME + 1n - JURY_PAY * 2n);
    expect(resumed.buckets.juryOwed).toBe(JURY_PAY * 2n);
    const opened = copyrightKindAtExecute(kind, initialBuckets(0n));
    if (opened.kind !== "copyright") throw new Error("copyright kind");
    expect(opened.jury.payOpen).toBe(true);
    expect(opened.jury.rewardEach).toBe(JURY_PAY);
    expect(kind.jury.payOpen).toBe(false);
    const encoded = encodeKind(opened) as { alternative: number; fields: Array<{ fields: unknown[] }> };
    expect(encoded.alternative).toBe(9);
    expect(encoded.fields[2].fields[7]).toBe(JURY_PAY);
    expect((encoded.fields[2].fields[8] as { alternative: number }).alternative).toBe(1);
    const pausedKind = copyrightKindAtExecute(kind, { ...initialBuckets(0n), rewardReserve: JURY_PAUSE });
    if (pausedKind.kind !== "copyright") throw new Error("copyright kind");
    expect(pausedKind.jury.payOpen).toBe(true);
    expect(pausedKind.jury.rewardEach).toBe(0n);
    expect(() => copyrightKindAtExecute(opened, initialBuckets(0n))).toThrow(/already open/);
    expect(resumed.buckets.jurySuspended).toBe(false);
    expect(() => applyExecute({ ids: blankIds(), params, buckets: initialBuckets(0n) }, { kind: "replenish", amount: 1n }, true)).toThrow(/settle the whole debate/);
  });

  it("picks the replenishment bid with the highest fitting yes delta", () => {
    const low = (REWARD0 * 2_999n) / 10_000n;
    expect(rewardIsLow(low)).toBe(true);
    expect(rewardIsLow((REWARD0 * 3_000n) / 10_000n)).toBe(false);
    const start = 1_000n;
    const end = start + COPYRIGHT_MS;
    const opened = replenishOpenBuckets({ ...initialBuckets(0n), rewardReserve: low }, start, end, 10n * PULP_SCALE, start);
    const again = replenishOpenBuckets(opened, start + 10n, end, 20n * PULP_SCALE, start + 10n);
    expect(opened.replenishIds).toEqual([0n]);
    expect(again.replenishEnd).toBe(end);
    expect(again.replenishIds).toEqual([0n, 1n]);
    expect(replenishCoversClaim(again, end, start + 10n)).toBe(true);
    expect(replenishCoversClaim(again, end + 1n, start + 10n)).toBe(false);
    expect(() => replenishOpenBuckets(initialBuckets(0n), start, end, 1n, start)).toThrow(/debate line/);
    const skipped = { id: 3n, amount: 100n, yes: 100n, no: 10n, start: 0n, end: 1n };
    const later = { id: 2n, amount: 10n, yes: 50n, no: 10n, start: 0n, end: 1n };
    const earlier = { id: 1n, amount: 4n, yes: 40n, no: 0n, start: 0n, end: 1n };
    expect(pickReplenish([later, earlier, skipped], 20n)?.id).toBe(1n);
    const settled = applyReplenishSettle(
      { ...initialBuckets(0n), rewardReserve: JURY_PAUSE, jurySuspended: true, replenishEnd: 1_000n, replenishIds: [1n] },
      { id: 1n, amount: JURY_RESUME, yes: 2n, no: 1n, start: 0n, end: 1_000n },
      1_000n,
    );
    expect(settled.dao).toBe(DAO0 - JURY_RESUME);
    expect(settled.rewardReserve).toBe(JURY_PAUSE + JURY_RESUME);
    expect(settled.jurySuspended).toBe(false);
    expect(settled.replenishEnd).toBe(0n);
    expect(settled.quarterSpent).toBe(0n);
    const encoded = encodeKind({ kind: "replenish", amount: 5n }) as { alternative: number; fields: unknown[] };
    expect(encoded.alternative).toBe(10);
    expect(decodeKind({ constructor: 10, fields: [5n] })).toEqual({ kind: "replenish", amount: 5n });
    expect((action.settleReplenish() as { alternative: number }).alternative).toBe(31);
  });

  it("opens on the same nine pool ids as the validator", () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../on-chain/lib/seats.ak"), "utf8");
    const start = source.indexOf("pub fn opening_seats");
    const body = source.slice(start, source.indexOf("pub fn", start + 10));
    const ids = [...body.matchAll(/#"([0-9a-f]{56})"/g)].map((match) => match[1]);
    expect(ids).toEqual(LAUNCH_POOLS.map((pool) => pool.poolId));
    expect(seatsOk(LAUNCH_POOLS.map(({ poolId, weight }) => ({ poolId, weight })))).toBe(true);
    expect(params.seats.flatMap((seat) => (seat.tag === "filled" ? [seat.poolId] : []))).toEqual(ids);
    expect(params.seats.filter((seat) => seat.tag === "empty")).toHaveLength(1);
  });

  it("names the mainnet purchasable payee", () => {
    const decoded = deserializeAddress(MAINNET_PAYEE_ADDRESS);
    expect(decoded.pubKeyHash).toBe(MAINNET_PAYEE_PKH);
    expect(decoded.scriptHash ?? "").toBe("");
  });

  it("raises the purchasable spent share and rejects a cut below it", () => {
    const state = { ids: blankIds(), params, buckets: initialBuckets(0n) };
    const matched = applyExecute(state, { kind: "setSplits", purchasable: 4n, dao: 1n, stake: 1n, rewards: 0n }, true);
    expect(matched.params.spentPurchasable).toBe(4n);
    expect(matched.params.spentRewards).toBe(0n);
    const wider = applyExecute(state, { kind: "setSplits", purchasable: 5n, dao: 0n, stake: 1n, rewards: 0n }, true);
    expect(wider.params.spentPurchasable).toBe(5n);
    expect(wider.params.spentDao).toBe(0n);
    const fromStake = applyExecute(state, { kind: "setSplits", purchasable: 3n, dao: 1n, stake: 0n, rewards: 2n }, true);
    expect(fromStake.params.spentRewards).toBe(2n);
    expect(fromStake.params.spentPurchasable).toBe(3n);
    expect(() => applyExecute(state, { kind: "setSplits", purchasable: 2n, dao: 1n, stake: 1n, rewards: 2n }, true)).toThrow(/splits/);
    expect(() => applyExecute(state, { kind: "setSplits", purchasable: 3n, dao: 2n, stake: 1n, rewards: 0n }, true)).toThrow(/splits/);
    expect(applyExecute(state, { kind: "setSplits", purchasable: 2n, dao: 1n, stake: 1n, rewards: 2n }, false).params.spentPurchasable).toBe(3n);
  });

  it("appends the tenth seat and moves the share from 1/9 to 1/10", () => {
    expect(stakeShare(90n, params.seats)).toBe(10n);
    const appended = applyAppend(params.seats);
    expect(occupied(appended)).toBe(10);
    expect(stakeShare(90n, appended)).toBe(9n);
    expect(stakeShare(100n, appended)).toBe(10n);
    const keyed = appended.map((seat) => (seat.tag === "filled" ? { ...seat, payPkh: seat.poolId } : seat));
    expect(stakeDebit(keyed, 100n)).toBe(90n);
  });

  it("does not pay a stranger from the stake bucket", () => {
    const keyed = params.seats.map((seat) => (seat.tag === "filled" ? { ...seat, payPkh: seat.poolId } : seat));
    const payouts = stakePayouts(keyed, 90n);
    expect(payouts).toHaveLength(9);
    expect(payouts.some((row) => row.pkh === "ff".repeat(28))).toBe(false);
    expect(stakeDebit(keyed, 90n)).toBe(90n);
  });

  it("rejects a second claim by the same key", () => {
    const first = insertClaim([{ pkh: "", nextPkh: "" }], "aa");
    expect(() => insertClaim(first, "aa")).toThrow(/already claimed/);
    expect(insertClaim(first, "bb")).toHaveLength(3);
  });

  it("pays a primary sale to the seller once when the royalty key matches", () => {
    const amounts = saleAmounts({
      seller: "aa",
      owner: "aa",
      royaltyPkh: "aa",
      platformPkh: "bb",
      price: 10_000n,
      royaltyBps: 500n,
      feeBps: 100n,
    });
    expect(amounts).toEqual({ seller: 9_900n, royalty: 0n, platform: 100n });
    expect(amounts.seller + amounts.royalty + amounts.platform).toBe(10_000n);
  });

  it("rounds the swap reserve up so the pool product does not fall", () => {
    const pool = { ...initialBuckets(0n), seeded: true, poolPulp: 100n, poolLovelace: 100n };
    const swap = applySwapAda(pool, 10n);
    const floored = (100n * 100n) / 110n;
    expect(floored).toBe(90n);
    expect(floored * 110n < 10_000n).toBe(true);
    expect(swap.buckets.poolPulp).toBe(91n);
    expect(swap.pulpOut).toBe(9n);
    expect(swap.buckets.poolPulp * swap.buckets.poolLovelace >= 10_000n).toBe(true);
  });

  it("rejects a lower-delta pay while a higher one still fits", () => {
    const row = (id: bigint, yes: bigint, no: bigint): PayRow => ({
      id,
      recipient: "aa",
      pulp: 100n,
      lovelace: 0n,
      yes,
      no,
      paid: false,
      blocked: false,
    });
    const rows = [row(1n, 10n, 3n), row(2n, 9n, 1n)];
    expect(payIsNext(rows, 1n, 1_000n)).toBe(false);
    expect(payIsNext(rows, 2n, 1_000n)).toBe(true);
  });

  it("rejects operate while the cap is zero", () => {
    const state = { ids: blankIds(), params, buckets: initialBuckets(0n) };
    expect(() => applyOperate(initialBuckets(0n), params, 1n, 0n)).toThrow(/cap/);
    expect(() => applyExecute(state, { kind: "operate", pulp: 1n }, true, 0n)).toThrow(/cap/);
  });

  it("rejects a fill that is not the winning pool", () => {
    const drawing = applyRedraw(params.seats, 0);
    const seed = "ab".repeat(32);
    const revealed = [
      { poolId: "11".repeat(28), payPkh: "22".repeat(28) },
      { poolId: "33".repeat(28), payPkh: "44".repeat(28) },
    ];
    expect(blake2b256("")).toBe("0e5751c026e543b2e8ab2eb06099daa1d1e5df47778f7787faab45cdf12fe3a8");
    const win = winningPool(seed, 0, revealed, [], blake2b256);
    const loser = revealed.find((row) => row.poolId !== win)?.poolId ?? "";
    expect(() => applyFill(drawing, 0, loser, seed, revealed, blake2b256)).toThrow(/winner/);
    expect(applyFill(drawing, 0, win, seed, revealed, blake2b256)[0]).toMatchObject({ tag: "filled", poolId: win });
  });

  it("fills the empty seat without a prior opening vote", () => {
    const seed = "ab".repeat(32);
    const revealed = [
      { poolId: "11".repeat(28), payPkh: "22".repeat(28) },
      { poolId: "33".repeat(28), payPkh: "44".repeat(28) },
    ];
    const seated = params.seats.flatMap((seat) => (seat.tag === "filled" ? [seat.poolId] : []));
    const win = winningPool(seed, 9, revealed, seated, blake2b256);
    expect(applyFill(params.seats, 9, win, seed, revealed, blake2b256)[9]).toMatchObject({ tag: "filled", poolId: win });
    expect(() => applyFill(params.seats, 0, win, seed, revealed, blake2b256)).toThrow(/order/);
  });
});

const MASK64 = (1n << 64n) - 1n;
const BLAKE2B_IV = [
  0x6a09e667f3bcc908n,
  0xbb67ae8584caa73bn,
  0x3c6ef372fe94f82bn,
  0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n,
  0x9b05688c2b3e6c1fn,
  0x1f83d9abfb41bd6bn,
  0x5be0cd19137e2179n,
];
const BLAKE2B_SIGMA = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];

function rotr64(x: bigint, n: bigint): bigint {
  return ((x >> n) | (x << (64n - n))) & MASK64;
}

function blakeG(v: bigint[], a: number, b: number, c: number, d: number, x: bigint, y: bigint) {
  v[a] = (v[a] + v[b] + x) & MASK64;
  v[d] = rotr64(v[d] ^ v[a], 32n);
  v[c] = (v[c] + v[d]) & MASK64;
  v[b] = rotr64(v[b] ^ v[c], 24n);
  v[a] = (v[a] + v[b] + y) & MASK64;
  v[d] = rotr64(v[d] ^ v[a], 16n);
  v[c] = (v[c] + v[d]) & MASK64;
  v[b] = rotr64(v[b] ^ v[c], 63n);
}

function blakeCompress(h: bigint[], block: Uint8Array, bytes: bigint, last: boolean) {
  const m: bigint[] = [];
  for (let i = 0; i < 16; i += 1) {
    let word = 0n;
    for (let b = 0; b < 8; b += 1) word |= BigInt(block[i * 8 + b] ?? 0) << BigInt(8 * b);
    m.push(word);
  }
  const v = h.slice();
  for (let i = 0; i < 8; i += 1) v.push(BLAKE2B_IV[i]);
  v[12] = (v[12] ^ (bytes & MASK64)) & MASK64;
  v[13] = (v[13] ^ ((bytes >> 64n) & MASK64)) & MASK64;
  if (last) v[14] = (v[14] ^ MASK64) & MASK64;
  for (let r = 0; r < 12; r += 1) {
    const s = BLAKE2B_SIGMA[r % 10];
    blakeG(v, 0, 4, 8, 12, m[s[0]], m[s[1]]);
    blakeG(v, 1, 5, 9, 13, m[s[2]], m[s[3]]);
    blakeG(v, 2, 6, 10, 14, m[s[4]], m[s[5]]);
    blakeG(v, 3, 7, 11, 15, m[s[6]], m[s[7]]);
    blakeG(v, 0, 5, 10, 15, m[s[8]], m[s[9]]);
    blakeG(v, 1, 6, 11, 12, m[s[10]], m[s[11]]);
    blakeG(v, 2, 7, 8, 13, m[s[12]], m[s[13]]);
    blakeG(v, 3, 4, 9, 14, m[s[14]], m[s[15]]);
  }
  for (let i = 0; i < 8; i += 1) h[i] = (h[i] ^ v[i] ^ v[i + 8]) & MASK64;
}

/** Blake2b-256 of a hex string. Node's OpenSSL build does not expose this digest. */
function blake2b256(hex: string): string {
  const input = Buffer.from(hex, "hex");
  const h = BLAKE2B_IV.slice();
  h[0] = (h[0] ^ 0x01010020n) & MASK64;
  const block = new Uint8Array(128);
  let offset = 0;
  let seen = 0n;
  while (offset < input.length) {
    block.fill(0);
    const take = Math.min(128, input.length - offset);
    block.set(input.subarray(offset, offset + take));
    offset += take;
    seen += BigInt(take);
    if (offset === input.length) break;
    blakeCompress(h, block, seen, false);
  }
  blakeCompress(h, block, seen, true);
  let out = "";
  for (let i = 0; i < 4; i += 1) {
    let word = h[i];
    for (let b = 0; b < 8; b += 1) {
      out += Number(word & 0xffn).toString(16).padStart(2, "0");
      word >>= 8n;
    }
  }
  return out;
}

function blankIds() {
  const id = "aa".repeat(28);
  return {
    pulpPolicy: id,
    lpPolicy: id,
    positionHash: id,
    proposalHash: id,
    gameHash: id,
    keyPolicy: id,
    gamePolicy: id,
    marketHash: id,
    voucherHash: id,
    voteHash: id,
    claimHash: id,
    claimPolicy: id,
    boardHash: id,
    votePolicy: id,
    poolStake: id,
    governStake: id,
    juryStake: id,
    seatStake: id,
    executeStake: id,
    cycleStake: id,
    payStake: id,
    openStake: id,
  };
}

describe("PULP datums", () => {
  it("round-trips a protocol state through Plutus data", () => {
    const state = {
      ids: {
        pulpPolicy: "01".repeat(28),
        lpPolicy: "02".repeat(28),
        positionHash: "03".repeat(28),
        proposalHash: "04".repeat(28),
        gameHash: "05".repeat(28),
        keyPolicy: "06".repeat(28),
        gamePolicy: "07".repeat(28),
        marketHash: "08".repeat(28),
        voucherHash: "09".repeat(28),
        voteHash: "0a".repeat(28),
        claimHash: "0b".repeat(28),
        claimPolicy: "0c".repeat(28),
        boardHash: "0d".repeat(28),
        votePolicy: "0e".repeat(28),
        poolStake: "0f".repeat(28),
        governStake: "10".repeat(28),
        juryStake: "11".repeat(28),
        seatStake: "12".repeat(28),
        executeStake: "13".repeat(28),
        cycleStake: "14".repeat(28),
        payStake: "15".repeat(28),
        openStake: "16".repeat(28),
      },
      params,
      buckets: initialBuckets(1_000_000n),
    };
    const decoded = decodeState(deserializeDatum(serializeData(encodeState(state))));
    expect(decoded).toEqual(state);
  });

  it("reads a claimed-key list as the older bucket layout", () => {
    const int = (value: bigint) => ({ int: value });
    const fields = [
      int(1n), int(2n), int(3n), int(4n), int(5n), int(6n), int(7n), int(8n), int(9n), int(10n),
      int(11n), int(12n), int(13n), { constructor: 0, fields: [] }, int(15n), int(16n), int(17n),
      int(18n), int(19n), int(20n), { list: [{ bytes: "ab" }, { bytes: "cd" }] }, int(2n),
    ];
    const buckets = decodeBuckets({ constructor: 0, fields });
    expect(buckets.nextProposal).toBe(2n);
    expect(buckets.platform).toBe(1n);
    expect(buckets.opsDrawn).toBe(0n);
    expect(buckets.rewardOwed).toBe(0n);
    expect(buckets.jurySuspended).toBe(false);
    expect(buckets.replenishEnd).toBe(0n);
    expect(buckets.replenishIds).toEqual([]);
    const state = { constructor: 0, fields: [{ constructor: 0, fields: [] }, { constructor: 0, fields: [] }, { constructor: 0, fields }] };
    expect(claimedListOnDatum(state)).toEqual({ legacy: true, count: 2 });
  });

  it("reads voters stored ahead of the executed flag", () => {
    const int = (value: bigint) => ({ int: value });
    const older = decodeProposal({
      constructor: 0,
      fields: [
        int(0n),
        { constructor: 0, fields: [{ bytes: "aa" }, int(1000n), int(2n)] },
        int(100n),
        int(0n),
        int(1n),
        int(2n),
        { list: [{ bytes: "bb" }] },
        { constructor: 1, fields: [] },
      ],
    });
    expect(older.voters).toEqual(["bb"]);
    expect(older.executed).toBe(true);
    expect(older.kind).toEqual({ kind: "pay", recipient: "aa", pulp: 1000n, lovelace: 2n });
    const current = decodeProposal({
      constructor: 0,
      fields: [int(1n), { constructor: 8, fields: [] }, int(0n), int(0n), int(1n), int(2n), { constructor: 0, fields: [] }],
    });
    expect(current.voters).toEqual([]);
    expect(current.executed).toBe(false);
    expect(current.kind).toEqual({ kind: "append" });
  });

  it("reads a 17-field params datum as the launch roster", () => {
    const encoded = deserializeDatum(serializeData(encodeParams(params))) as { fields?: unknown[] };
    expect(encoded.fields).toHaveLength(18);
    const legacy = { constructor: 0, fields: encoded.fields?.slice(0, 17) };
    expect(decodeParams(legacy).seats).toEqual(params.seats);
  });

  it("names an edition with 32 bytes", () => {
    expect(keyName("ab".repeat(32), 1n)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("PULP scripts", () => {
  it.runIf(bundled)("derives a distinct script for each settings instance", () => {
    const blueprint = bundledBlueprint;
    if (blueprint === null) throw new Error("blueprint missing");
    const settings = settingsRefFor(DEPLOYMENT, 0);
    const other = settingsRefFor(
      { ...DEPLOYMENT, seedUtxo: { ...DEPLOYMENT.seedUtxo, outputIndex: 1 } },
      0,
    );
    const seed = { txHash: "00".repeat(32), outputIndex: 0 };
    const council = "cc".repeat(28);
    const first = compileScripts(blueprint, settings, seed, "preview", council);
    const second = compileScripts(blueprint, other, seed, "preview", council);
    expect(first.protocolHash).toMatch(/^[0-9a-f]{56}$/);
    expect(first.pulpPolicy).toMatch(/^[0-9a-f]{56}$/);
    expect(first.protocolAddress.startsWith("addr_test")).toBe(true);
    expect(second.protocolHash).not.toBe(first.protocolHash);
    expect(first.lpPolicy).not.toBe(first.protocolHash);
  });

  it.runIf(bundled)("locks every reference script at min-UTxO, under the old 90 ADA pad", () => {
    const blueprint = bundledBlueprint;
    if (blueprint === null) throw new Error("blueprint missing");
    const settings = settingsRefFor(DEPLOYMENT, 0);
    const scripts = compileScripts(
      blueprint,
      settings,
      { txHash: "00".repeat(32), outputIndex: 0 },
      "preview",
      "cc".repeat(28),
    );
    const codes = [
      scripts.protocol,
      scripts.lp,
      scripts.position,
      scripts.proposal,
      scripts.gameNft,
      scripts.game,
      scripts.key,
      scripts.market,
      scripts.voucher,
      scripts.vote,
      scripts.voteMint,
      scripts.board,
      scripts.claim,
      scripts.claimMint,
      scripts.poolLane,
      scripts.openLane,
      scripts.governLane,
      scripts.executeLane,
      scripts.payLane,
      scripts.cycleLane,
      scripts.juryLane,
      scripts.seatLane,
    ];
    let lock = 0n;
    for (const code of codes) {
      expect(code.length / 2).toBeLessThanOrEqual(16384);
      const lovelace = referenceLovelace(MAINNET_PAYEE_ADDRESS, code, 4310);
      expect(lovelace).toBeGreaterThan(0n);
      expect(lovelace).toBeLessThan(90_000_000n);
      lock += lovelace;
    }
    expect(lock).toBeLessThan(800_000_000n);
  });
});
