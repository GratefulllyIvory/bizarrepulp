import { resolvePaymentKeyHash } from "@meshsdk/core";
import {
  applyAdd,
  applyBuy,
  applyFreeClaim,
  applyRemove,
  applySwapAda,
  applySwapPulp,
  pulpForShares,
  seatsOk,
  sharesFor,
} from "bizarrepulp-off-chain/desk";

import { ada, lovelaceOf, pulp } from "@/lib/format";
import { loadChain } from "@/lib/state";
import type { Quote } from "@/lib/types";

export const dynamic = "force-dynamic";

/** 100,000 ADA. Purchase ADA after this is paid to the mainnet payee. */
const SEED_CAP = 100_000_000_000n;
/** 10,000,000 PULP locked at genesis as the non-redeemable base. */
const LOCKED_BASE = 10_000_000n * 1_000_000n;

function quote(body: Quote, status = 200) {
  return Response.json(body, { status });
}

function field(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value.trim() : "";
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("object");
    body = parsed as Record<string, unknown>;
  } catch {
    return quote({ ok: false, title: "That request could not be read.", lines: [] });
  }

  const { press, state } = await loadChain();
  if (!state || !press.protocol) {
    return quote({
      ok: false,
      title: "No press is loaded on this devnet.",
      lines: [press.note ?? "The protocol output was not found."],
    });
  }

  const action = field(body, "action");
  try {
    if (action === "buy") return quote(buy(state, press.protocol.pulpPerAda, field(body, "pulp")));
    if (action === "claim") return quote(claim(state, field(body, "address")));
    if (action === "swap") return quote(swap(state, field(body, "side"), field(body, "amount"), field(body, "slippage")));
    if (action === "liquidity") return quote(liquidity(state, field(body, "mode"), field(body, "amount"), field(body, "pulp")));
    if (action === "publish") return quote(publish(press, body));
    if (action === "pay") return quote(pay(state, press, field(body, "pulp"), field(body, "ada"), field(body, "address")));
    if (action === "pools") return quote(roster(field(body, "roster")));
    return quote({ ok: false, title: "Unknown desk action.", lines: [] });
  } catch (error) {
    return quote({ ok: false, title: "The press rejects this.", lines: [explain(error)] });
  }
}

function explain(error: unknown): string {
  const message = error instanceof Error ? error.message : "The check failed.";
  if (message === "claim: closed") return "Claims are closed on this press.";
  if (message === "claim: already claimed") return "This payment key has already claimed.";
  if (message === "claim: bucket empty") return "The free-claim bucket is empty.";
  if (message.startsWith("buy:")) return "That amount is outside the purchasable bucket, or it does not divide into the floor.";
  if (message.includes("pool rejected") || message.startsWith("swap")) return "The pool is not seeded, or this swap would empty a reserve.";
  if (message.startsWith("add:")) return "The ADA and PULP do not match this pool's stake price.";
  if (message.startsWith("remove:")) return "Those shares are outside the pool.";
  if (message.startsWith("pools:")) return "The roster needs 1 to 10 unique 28-byte pool ids, each with a weight above 0.";
  return message;
}

function buy(
  state: NonNullable<Awaited<ReturnType<typeof loadChain>>["state"]>,
  pulpPerAda: string,
  amount: string,
): Quote {
  if (!/^\d+$/.test(amount) || amount === "0") {
    return { ok: false, title: "Enter a whole number of PULP.", lines: [] };
  }
  const pulpAmount = BigInt(amount);
  const result = applyBuy(state.buckets, state.params, pulpAmount);
  const paid = result.toSeed + result.toPayee;
  const room = state.buckets.seeded
    ? 0n
    : SEED_CAP > state.buckets.purchaseLovelace
      ? SEED_CAP - state.buckets.purchaseLovelace
      : 0n;
  const toSeed = paid < room ? paid : room;
  const toPayee = paid - toSeed;
  const lines = [
    `${pulp(pulpAmount)} PULP costs ${ada(paid)} ADA at ${pulpPerAda} PULP per ADA.`,
    toSeed > 0n
      ? `${ada(toSeed)} ADA stays in the purchase pool toward the ${ada(SEED_CAP)} ADA seed.`
      : "The seed cap is already filled. None of this ADA is paired into the pool.",
  ];
  if (toPayee > 0n) {
    lines.push(`${ada(toPayee)} ADA is paid to the mainnet payee in the same transaction.`);
  }
  lines.push(`${pulp(result.buckets.purchasable)} PULP would remain in the purchasable bucket.`);
  return { ok: true, title: "This purchase fits the floor.", lines };
}

function claim(state: NonNullable<Awaited<ReturnType<typeof loadChain>>["state"]>, address: string): Quote {
  if (!address.startsWith("addr")) {
    return { ok: false, title: "Paste a Cardano address.", lines: [] };
  }
  let pkh = "";
  try {
    pkh = resolvePaymentKeyHash(address);
  } catch {
    return { ok: false, title: "That address has no payment key.", lines: [] };
  }
  const now = 1_000_000n;
  applyFreeClaim(state.buckets, state.params, pkh, now);
  return {
    ok: true,
    title: "This key can still claim.",
    lines: [
      `The claim pays ${state.params.freeClaimAmount.toString()} PULP once.`,
      "A second claim from the same payment key is rejected.",
      "The devnet clock used here is the opening instant. A sunset in the past closes the desk.",
    ],
  };
}

function percentFromBps(bps: bigint): string {
  const whole = bps / 100n;
  const frac = (bps % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}%` : `${whole}%`;
}

function slippageBps(text: string): bigint | null {
  const raw = text.trim().replace(/%$/, "");
  if (raw === "") return 100n;
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [whole, frac = ""] = raw.split(".");
  const bps = BigInt(whole) * 100n + BigInt((frac + "00").slice(0, 2));
  if (bps > 5_000n) return null;
  return bps;
}

function impactBps(spot: bigint, actual: bigint): bigint {
  if (spot <= 0n) return 0n;
  const lost = spot > actual ? spot - actual : 0n;
  return (lost * 10_000n) / spot;
}

function swap(
  state: NonNullable<Awaited<ReturnType<typeof loadChain>>["state"]>,
  side: string,
  amount: string,
  slippageText: string,
): Quote {
  const slippage = slippageBps(slippageText);
  if (slippage === null) return { ok: false, title: "Slippage is a percent from 0 to 50.", lines: [] };
  const floor = `${state.params.pulpPerAda.toString()} PULP per ADA`;
  const reserves = state.buckets;
  const spotRate = reserves.poolLovelace > 0n ? (reserves.poolPulp * 1_000_000n) / reserves.poolLovelace : 0n;
  if (side === "ada") {
    const lovelace = lovelaceOf(amount);
    const result = applySwapAda(state.buckets, lovelace);
    const spotOut = (lovelace * reserves.poolPulp) / reserves.poolLovelace;
    const impact = impactBps(spotOut, result.pulpOut);
    const lines = [
      `The floor is ${floor}. The pool spot is ${spotRate.toString()} PULP per ADA.`,
      `${ada(lovelace)} ADA buys ${pulp(result.pulpOut)} PULP. At the spot price this size would be ${pulp(spotOut)} PULP.`,
      `Price impact is ${percentFromBps(impact)}. The slippage setting is ${percentFromBps(slippage)}.`,
      `Reserves would become ${pulp(result.buckets.poolPulp)} PULP and ${ada(result.buckets.poolLovelace)} ADA.`,
    ];
    if (impact > slippage) {
      return { ok: false, title: "This move is larger than the slippage setting.", lines };
    }
    return { ok: true, title: "The swap fits the slippage setting.", lines };
  }
  if (side === "pulp") {
    if (!/^\d+$/.test(amount) || amount === "0") {
      return { ok: false, title: "Enter a whole number of PULP.", lines: [] };
    }
    const pulpIn = BigInt(amount);
    const result = applySwapPulp(state.buckets, pulpIn);
    const spotOut = (pulpIn * reserves.poolLovelace) / reserves.poolPulp;
    const impact = impactBps(spotOut, result.lovelaceOut);
    const lines = [
      `The floor is ${floor}. The pool spot is ${spotRate.toString()} PULP per ADA.`,
      `${pulp(pulpIn)} PULP returns ${ada(result.lovelaceOut)} ADA. At the spot price this size would be ${ada(spotOut)} ADA.`,
      `Price impact is ${percentFromBps(impact)}. The slippage setting is ${percentFromBps(slippage)}.`,
      `Reserves would become ${pulp(result.buckets.poolPulp)} PULP and ${ada(result.buckets.poolLovelace)} ADA.`,
    ];
    if (impact > slippage) {
      return { ok: false, title: "This move is larger than the slippage setting.", lines };
    }
    return { ok: true, title: "The swap fits the slippage setting.", lines };
  }
  return { ok: false, title: "Choose ADA or PULP.", lines: [] };
}

function liquidity(
  state: NonNullable<Awaited<ReturnType<typeof loadChain>>["state"]>,
  mode: string,
  amount: string,
  pulpText: string,
): Quote {
  if (!state.buckets.seeded) {
    return {
      ok: false,
      title: "The pool is not seeded yet.",
      lines: [`A stake lock opens after the first ${ada(SEED_CAP)} ADA of purchasable sales is paired.`],
    };
  }
  if (mode === "add") {
    let lovelace: bigint;
    try {
      lovelace = lovelaceOf(amount);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Enter the ADA to lock.";
      return { ok: false, title: message, lines: [] };
    }
    if (lovelace <= 0n) return { ok: false, title: "Enter the ADA to lock.", lines: [] };
    if (!/^\d+$/.test(pulpText) || pulpText === "0") return { ok: false, title: "Enter the PULP to lock.", lines: [] };
    const pulpIn = BigInt(pulpText);
    const shares = sharesFor(state.buckets, lovelace);
    const pulpNeed = pulpForShares(state.buckets, shares);
    if (shares <= 0n || pulpIn !== pulpNeed) {
      return {
        ok: false,
        title: "Those amounts do not match the pool.",
        lines: [`${ada(lovelace)} ADA locks with ${pulp(pulpNeed)} PULP at the current reserves.`],
      };
    }
    const result = applyAdd(state.buckets, lovelace, pulpIn);
    const nextLock = LOCKED_BASE;
    const deskLock = 10_000_000n;
    const locked = result.buckets.lpSupply > nextLock ? nextLock : deskLock;
    const redeemable = result.buckets.lpSupply > locked ? result.buckets.lpSupply - locked : result.buckets.lpSupply;
    const bps = redeemable > 0n ? (result.shares * 10_000n) / redeemable : 0n;
    const rewards = state.params.spentRewards;
    const den = rewards + state.params.spentPurchasable + state.params.spentDao + state.params.spentStake;
    return {
      ok: true,
      title: "This stake matches the pool.",
      lines: [
        `${ada(lovelace)} ADA and ${pulp(pulpIn)} PULP would lock as ${pulp(result.shares)} shares.`,
        `That is ${(Number(bps) / 100).toFixed(2)}% of the redeemable stake.`,
        `Each quarter vests 6.60% of the unvested rewards wallet, and this stake would take that percent of it. Spent PULP replenishes the wallet at ${rewards.toString()} of ${den.toString()}.`,
        `The rewards wallet holds ${pulp(result.buckets.rewardReserve)} PULP.`,
        "This quote does not submit the lock.",
      ],
    };
  }
  if (mode === "remove") {
    if (!/^\d+$/.test(amount) || amount === "0") return { ok: false, title: "Enter a whole number of LP shares.", lines: [] };
    const result = applyRemove(state.buckets, BigInt(amount));
    return {
      ok: true,
      title: "This withdrawal fits the pool.",
      lines: [
        `${pulp(amount)} shares return ${pulp(result.pulpOut)} PULP and ${ada(result.lovelaceOut)} ADA.`,
        `${pulp(result.buckets.lpSupply)} shares would remain.`,
        "This quote does not submit the withdrawal.",
      ],
    };
  }
  return { ok: false, title: "Choose add or remove.", lines: [] };
}

function roster(text: string): Quote {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const seats: { poolId: string; weight: bigint }[] = [];
  for (const line of lines) {
    const parts = line.split(/[\s,]+/);
    if (parts.length !== 2) {
      return { ok: false, title: "Each line is a pool id and a weight.", lines: [] };
    }
    const poolId = parts[0].toLowerCase().replace(/^0x/, "");
    if (!/^[0-9a-f]{56}$/.test(poolId)) {
      return { ok: false, title: "A pool id is 56 hex characters.", lines: [parts[0]] };
    }
    if (!/^\d+$/.test(parts[1]) || BigInt(parts[1]) <= 0n) {
      return { ok: false, title: "Each weight is a whole number above 0.", lines: [line] };
    }
    seats.push({ poolId, weight: BigInt(parts[1]) });
  }
  if (!seatsOk(seats)) {
    return {
      ok: false,
      title: "The roster was rejected.",
      lines: ["Use 1 to 10 pools. Ids must be unique. An empty list is not accepted."],
    };
  }
  const weight = seats.reduce((sum, seat) => sum + seat.weight, 0n);
  return {
    ok: true,
    title: "A passed proposal can store this roster.",
    lines: [
      `${seats.length} pools, weights summing to ${weight.toString()}.`,
      "SetPools replaces the whole list. It does not pay the pools by itself.",
      "This check does not open a proposal.",
    ],
  };
}

function publish(press: Awaited<ReturnType<typeof loadChain>>["press"], body: Record<string, unknown>): Quote {
  if (body.acknowledged !== true) {
    return {
      ok: false,
      title: "Acknowledge the permanent upload first.",
      lines: ["A pinned package cannot be replaced. A fix is a new hash and new keys."],
    };
  }
  const protocol = press.protocol;
  if (!protocol) return { ok: false, title: "No press is loaded.", lines: [] };
  const title = field(body, "title");
  const hash = field(body, "hash").toLowerCase();
  const copies = field(body, "copies");
  const price = field(body, "price");
  const royalty = field(body, "royalty");
  const address = field(body, "address");
  const lines: string[] = [];
  if (!title) lines.push("Give the edition a title.");
  if (!/^[0-9a-f]{32,128}$/.test(hash) || hash.length % 2 !== 0) {
    lines.push("The package hash must be an even-length hex string, 32 to 128 characters.");
  }
  if (!/^\d+$/.test(copies) || BigInt(copies) < 1n) lines.push("Max copies starts at 1. It can only be raised later.");
  const den = BigInt(protocol.spentDen);
  if (!/^\d+$/.test(price) || BigInt(price) <= 0n || BigInt(price) % den !== 0n) {
    lines.push(`The mint price in PULP must divide evenly by ${den.toString()}.`);
  }
  const percent = Number(royalty);
  const min = protocol.royaltyMinBps / 100;
  const max = protocol.royaltyMaxBps / 100;
  if (!Number.isInteger(percent) || percent < min || percent > max) {
    lines.push(`Royalty is a whole percent from ${min} to ${max}.`);
  }
  if (body.allowAda !== true && body.allowPulp !== true) lines.push("Allow ADA, PULP, or both.");
  try {
    if (!address.startsWith("addr")) throw new Error("address");
    resolvePaymentKeyHash(address);
  } catch {
    lines.push("The royalty address must be a payment key.");
  }
  if (lines.length > 0) return { ok: false, title: "This edition is not ready.", lines };
  return {
    ok: true,
    title: "The mint rules accept this edition.",
    lines: [
      `${title} can be registered under that package hash.`,
      `${copies} copies, ${price} PULP each, ${percent}% royalty.`,
      "The package also needs an origin packet bound to this publisher. A copy of a game body that is already on the press is refused.",
      "Signing the mint needs a wallet on this devnet. This check does not submit a transaction.",
    ],
  };
}

function pay(
  state: NonNullable<Awaited<ReturnType<typeof loadChain>>["state"]>,
  press: Awaited<ReturnType<typeof loadChain>>["press"],
  pulpText: string,
  adaText: string,
  address: string,
): Quote {
  const protocol = press.protocol;
  if (!protocol) return { ok: false, title: "No press is loaded.", lines: [] };
  if (!/^\d+$/.test(pulpText)) return { ok: false, title: "PULP must be a whole number.", lines: [] };
  let lovelace = 0n;
  try {
    lovelace = adaText.trim() === "" ? 0n : lovelaceOf(adaText);
  } catch (error) {
    return { ok: false, title: "Check the ADA amount.", lines: [error instanceof Error ? error.message : "ADA"] };
  }
  const pulpAmount = BigInt(pulpText);
  if (pulpAmount === 0n && lovelace === 0n) {
    return { ok: false, title: "A payout needs PULP or ADA.", lines: [] };
  }
  if (!address.startsWith("addr")) return { ok: false, title: "Name the receiving address.", lines: [] };
  try {
    resolvePaymentKeyHash(address);
  } catch {
    return { ok: false, title: "The receiver must be a payment key.", lines: [] };
  }
  if (pulpAmount > state.buckets.dao) {
    return { ok: false, title: "The DAO does not hold that much PULP.", lines: [] };
  }
  if (lovelace > state.buckets.daoLovelace) {
    return { ok: false, title: "The DAO does not hold that much ADA.", lines: [] };
  }
  const required = (state.buckets.quarterStartDao * BigInt(protocol.daoMinBps)) / 10_000n;
  // Mirrors on-chain dao_max_bps. Not a datum field, so the running press script does not enforce it yet.
  const cap = (state.buckets.quarterStartDao * 4_000n) / 10_000n;
  const spent = state.buckets.quarterSpent + pulpAmount;
  if (spent > cap) {
    return {
      ok: false,
      title: "That payout is over this quarter's 40% reserve cap.",
      lines: [
        `This quarter opened with ${pulp(state.buckets.quarterStartDao)} PULP in the DAO reserve.`,
        `The cap is ${pulp(cap)} PULP. Already counted: ${pulp(state.buckets.quarterSpent)} PULP.`,
      ],
    };
  }
  const lines = [
    `Pays ${pulp(pulpAmount)} PULP and ${ada(lovelace)} ADA.`,
    `This quarter has moved ${pulp(spent)} PULP of the ${pulp(required)} PULP minimum (${protocol.daoMinBps / 100}%). The quarter cap is ${pulp(cap)} PULP, 40% of the reserve it opened with.`,
  ];
  if (spent < required) {
    const short = required - spent;
    lines.push(
      `If the quarter closed on this press, ${pulp(short)} PULP of unused minimum would still split in half. A new press sends that whole remainder to the purchasable pool.`,
    );
  } else {
    lines.push("This quarter's minimum would be covered.");
  }
  lines.push(
    state.buckets.seeded
      ? `The ${ada(SEED_CAP)} ADA seed is already paired in the pool.`
      : `Purchase ADA counted toward the seed: ${ada(state.buckets.purchaseLovelace)} of ${ada(SEED_CAP)}.`,
  );
  return { ok: true, title: "This payout fits the DAO balance.", lines };
}
