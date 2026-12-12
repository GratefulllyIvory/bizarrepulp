import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { deserializeAddress, deserializeDatum, serializeData } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  applyAdd,
  applyAnnual,
  applyBuy,
  applyCloseQuarter,
  applyExecute,
  applyRemove,
  applySeed,
  applySpent,
  LP_LOCK,
  DAO0,
  FREE0,
  initialBuckets,
  initialParams,
  LAUNCH_POOLS,
  PLATFORM0,
  pulpTotal,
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
} from "./accounting.js";
import { MAINNET_PAYEE_ADDRESS, MAINNET_PAYEE_PKH } from "./payee.js";
import { bundledBlueprint } from "./blueprint.generated.js";
import { hasBundledBlueprint } from "./contract.js";
import { decodeParams, decodeState, encodeParams, encodeState, keyName } from "./data.js";
import { seatsOk } from "./pools.js";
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
    expect(open.stake).toBe(48_246_000_000n);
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

  it("pays LP rewards to the DAO while only the locked base exists", () => {
    const seeded = applySeed({ ...initialBuckets(0n), purchaseLovelace: SEED_CAP }, params);
    const out = applySpent(seeded, params, 6n);
    expect(out.rewardReserve).toBe(0n);
    expect(out.dao).toBe(seeded.dao + 2n);
  });

  it("returns a later deposit and keeps the locked base", () => {
    const seeded = applySeed({ ...initialBuckets(0n), purchaseLovelace: SEED_CAP }, params);
    const added = applyAdd(seeded, 1_000_000n, 100n);
    expect(added.shares).toBe(100n);
    const removed = applyRemove(added.buckets, added.shares);
    expect(removed.pulpOut).toBe(100n);
    expect(removed.lovelaceOut).toBe(1_000_000n);
    expect(removed.buckets.lpSupply).toBe(LP_LOCK);
    expect(removed.buckets.poolPulp).toBe(LP_LOCK);
    expect(removed.buckets.poolLovelace).toBe(SEED_CAP);
  });

  it("keeps a 1 ADA buy inside the liquidity seed", () => {
    const bought = applyBuy(initialBuckets(0n), params, 100n);
    expect(bought.toPayee).toBe(0n);
    expect(bought.toSeed).toBe(1_000_000n);
  });

  it("sends the LP slice to the DAO before anyone provides liquidity", () => {
    const out = applySpent(initialBuckets(0n), params, 6n);
    expect(out.purchasable).toBe(PURCHASABLE0 + 3n);
    expect(out.dao).toBe(DAO0 + 2n);
    expect(out.stake).toBe(STAKE0 + 1n);
  });

  it("sends an unmet quarterly minimum entirely to the purchasable pool", () => {
    const out = applyCloseQuarter(initialBuckets(0n), params, 1n);
    expect(out.dao).toBe(DAO0 - 726_000_000n);
    expect(out.purchasable).toBe(PURCHASABLE0 + 726_000_000n);
    expect(out.stake).toBe(STAKE0);
  });

  it("releases one annual slice and adds the former claim slice to the reserve", () => {
    const out = applyAnnual(initialBuckets(0n), params, 1n);
    expect(out.yearsPaid).toBe(1n);
    expect(out.daoYears).toBe(1n);
    expect(out.freeClaim).toBe(FREE0);
    expect(FREE0).toBe(59_400_000_000n);
    expect(out.purchasable).toBe(PURCHASABLE0 + ANNUAL_PURCHASABLE);
    expect(out.stake).toBe(STAKE0 + ANNUAL_STAKE);
    expect(out.platform).toBe(PLATFORM0 - ANNUAL_PUBLIC - ANNUAL_DAO - ANNUAL_TO_RESERVE);
    expect(out.dao).toBe(DAO0 + ANNUAL_DAO + ANNUAL_TO_RESERVE);
  });

  it("stops the extra reserve slice after five years and caps the reserve at year eight", () => {
    let buckets = initialBuckets(0n);
    for (let year = 0; year < 5; year += 1) buckets = applyAnnual(buckets, params, 100n);
    expect(buckets.freeClaim).toBe(FREE0);
    expect(buckets.dao).toBe(DAO0 + 5n * (ANNUAL_DAO + ANNUAL_TO_RESERVE));
    const sixth = applyAnnual(buckets, params, 100n);
    expect(sixth.yearsPaid).toBe(5n);
    expect(sixth.dao).toBe(buckets.dao + ANNUAL_DAO);
    expect(sixth.platform).toBe(buckets.platform - ANNUAL_DAO);
    let capped = initialBuckets(0n);
    for (let year = 0; year < 8; year += 1) capped = applyAnnual(capped, params, 100n);
    expect(capped.dao).toBe(DAO_CAP);
    expect(capped.freeClaim).toBe(FREE0);
    expect(capped.platform).toBe(80_850_000_000n);
    expect(() => applyAnnual(capped, params, 100n)).toThrow(/annual/);
  });

  it("rejects a payout above 40% of the quarter's opening reserve", () => {
    const state = { ids: blankIds(), params, buckets: initialBuckets(0n) };
    const atCap = applyExecute(state, { kind: "pay", recipient: "cc", pulp: 1_452_000_000n, lovelace: 0n }, true);
    expect(atCap.buckets.dao).toBe(DAO0 - 1_452_000_000n);
    expect(atCap.buckets.quarterSpent).toBe(1_452_000_000n);
    expect(() => applyExecute(state, { kind: "pay", recipient: "cc", pulp: 1_452_000_001n, lovelace: 0n }, true)).toThrow(/quarter cap/);
    expect(applyFreeClaim(initialBuckets(0n), params, "cc", 0n).freeClaim).toBe(FREE0 - 300n);
  });

  it("opens on the same nine pool ids as the validator", () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../on-chain/lib/accounting.ak"), "utf8");
    const body = source.slice(source.indexOf("pub fn opening_seats"), source.indexOf("pub fn replace_pools"));
    const ids = [...body.matchAll(/pool_id: #"([0-9a-f]{56})"/g)].map((match) => match[1]);
    expect(ids).toEqual(LAUNCH_POOLS.map((pool) => pool.poolId));
    expect(seatsOk(params.pools)).toBe(true);
    expect(params.pools).toEqual(LAUNCH_POOLS.map(({ poolId, weight }) => ({ poolId, weight })));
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

  it("replaces the roster only when the proposal passes", () => {
    const state = { ids: blankIds(), params, buckets: initialBuckets(0n) };
    const one = [{ poolId: "11".repeat(28), weight: 2n }];
    expect(applyExecute(state, { kind: "setPools", pools: one }, true).params.pools).toEqual(one);
    expect(applyExecute(state, { kind: "setPools", pools: one }, false).params.pools).toEqual(params.pools);
    expect(() => applyExecute(state, { kind: "setPools", pools: [] }, true)).toThrow(/roster/);
  });
});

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
      },
      params,
      buckets: { ...initialBuckets(1_000_000n), claimed: ["aa".repeat(28)] },
    };
    const decoded = decodeState(deserializeDatum(serializeData(encodeState(state))));
    expect(decoded).toEqual(state);
  });

  it("reads a 17-field params datum as the launch roster", () => {
    const encoded = deserializeDatum(serializeData(encodeParams(params))) as { fields?: unknown[] };
    expect(encoded.fields).toHaveLength(18);
    const legacy = { constructor: 0, fields: encoded.fields?.slice(0, 17) };
    expect(decodeParams(legacy).pools).toEqual(params.pools);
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
    const first = compileScripts(blueprint, settings, seed, "preview");
    const second = compileScripts(blueprint, other, seed, "preview");
    expect(first.protocolHash).toMatch(/^[0-9a-f]{56}$/);
    expect(first.pulpPolicy).toMatch(/^[0-9a-f]{56}$/);
    expect(first.protocolAddress.startsWith("addr_test")).toBe(true);
    expect(second.protocolHash).not.toBe(first.protocolHash);
    expect(first.lpPolicy).not.toBe(first.protocolHash);
  });
});
