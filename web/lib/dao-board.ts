import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { pulpDataFile } from "./data-dir";
import { BUCKETS, type Bucket, type Shares } from "./dao-share";

const FILE = pulpDataFile("bizarrepulp-dao.json");

export const PUBLISH = "2026-12-11T00:00:00.000Z";
export const SUNSET = "2031-12-11T00:00:00.000Z";
export const ALLOCATION_YES = 500;
export const SPEND_YES = 10;

export type { Bucket, Shares } from "./dao-share";
export { BUCKETS, BUCKET_LABELS } from "./dao-share";

export type Vote = { sub: string; name: string; yes: boolean; power: number; at: string };

export type AllocationProposal = {
  id: string;
  quarter: string;
  kind: "allocation";
  source: "default" | "member";
  description: string;
  shares: Shares;
  systemYes: number;
  votes: Vote[];
  sub: string;
  name: string;
  at: string;
};

export type SpendProposal = {
  id: string;
  quarter: string;
  kind: "spend";
  description: string;
  amount: string;
  votes: Vote[];
  sub: string;
  name: string;
  at: string;
};

type Store = {
  allocations: AllocationProposal[];
  spends: SpendProposal[];
  adopted: Record<string, Shares>;
};

export function defaultShares(_now = new Date()): Shares {
  return {
    platform: 5390,
    dao: 110,
    free: 0,
    purchasable: 1750,
    stake: 1500,
    reward: 1250,
  };
}

export function sharesTotal(shares: Shares): number {
  return BUCKETS.reduce((sum, key) => sum + shares[key], 0);
}

export function quarterKey(now = new Date()): string {
  const cursor = new Date(Date.UTC(2026, 11, 11));
  for (let index = 0; index < 40; index += 1) {
    const next = new Date(cursor);
    next.setUTCMonth(next.getUTCMonth() + 3);
    if (now < next) {
      const end = new Date(next.getTime() - 86_400_000);
      return `${cursor.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)}`;
    }
    cursor.setTime(next.getTime());
  }
  return cursor.toISOString().slice(0, 10);
}

function empty(): Store {
  return { allocations: [], spends: [], adopted: {} };
}

function cleanShares(value: unknown): Shares | null {
  if (!value || typeof value !== "object") return null;
  const shares = {} as Shares;
  for (const key of BUCKETS) {
    const amount = (value as Record<string, unknown>)[key];
    if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 0) return null;
    shares[key] = amount;
  }
  return sharesTotal(shares) === 10_000 ? shares : null;
}

function load(): Store {
  if (!existsSync(FILE)) return empty();
  try {
    const parsed = JSON.parse(readFileSync(FILE, "utf8")) as Partial<Store>;
    return {
      allocations: Array.isArray(parsed.allocations) ? parsed.allocations : [],
      spends: Array.isArray(parsed.spends) ? parsed.spends : [],
      adopted: parsed.adopted && typeof parsed.adopted === "object" ? parsed.adopted : {},
    };
  } catch {
    return empty();
  }
}

function save(store: Store) {
  writeFileSync(FILE, `${JSON.stringify(store, null, 2)}\n`);
}

export function yesPower(votes: Vote[], systemYes = 0): number {
  const cast = votes.filter((vote) => vote.yes).reduce((sum, vote) => sum + vote.power, 0);
  return Math.round((systemYes + cast) * 100) / 100;
}

export function noPower(votes: Vote[]): number {
  return Math.round(votes.filter((vote) => !vote.yes).reduce((sum, vote) => sum + vote.power, 0) * 100) / 100;
}

function previousShares(store: Store, quarter: string, now: Date): Shares {
  const keys = Object.keys(store.adopted).sort();
  const earlier = keys.filter((key) => key < quarter);
  const last = earlier.at(-1);
  return last ? store.adopted[last] : defaultShares(now);
}

export function ensureQuarter(now = new Date()): string {
  const store = load();
  const quarter = quarterKey(now);
  if (!store.allocations.some((item) => item.quarter === quarter && item.source === "default")) {
    store.allocations.push({
      id: randomUUID(),
      quarter,
      kind: "allocation",
      source: "default",
      description:
        "Standing quarterly allocation. The free-claim supply is 3,000,000 PULP and is not refilled, so it is not one of these shares. Half of the 49,497,000,000 cut from that old allocation opens in purchasable and half opens in the reward pool. These shares are the opening supply rounded to 0.01%, and the stake share includes the 10,000,000 locked pool. A different batch has to gather more than this yes total, and at least 500 voting power.",
      shares: previousShares(store, quarter, now),
      systemYes: ALLOCATION_YES,
      votes: [],
      sub: "press",
      name: "Standing default",
      at: now.toISOString(),
    });
  }
  const winner = pickAllocation(store.allocations.filter((item) => item.quarter === quarter));
  if (winner) store.adopted[quarter] = winner.shares;
  save(store);
  return quarter;
}

function pickAllocation(rows: AllocationProposal[]): AllocationProposal | null {
  const eligible = rows.filter((item) => yesPower(item.votes, item.systemYes) >= ALLOCATION_YES);
  eligible.sort((left, right) => {
    const diff = yesPower(right.votes, right.systemYes) - yesPower(left.votes, left.systemYes);
    if (Math.abs(diff) > 0.001) return diff;
    if (left.source === "default") return -1;
    if (right.source === "default") return 1;
    return 0;
  });
  return eligible[0] ?? null;
}

export function board(now = new Date()) {
  const quarter = ensureQuarter(now);
  const store = load();
  const allocations = store.allocations
    .filter((item) => item.quarter === quarter)
    .map((item) => ({
      ...item,
      yes: yesPower(item.votes, item.systemYes),
      no: noPower(item.votes),
      leading: false,
    }))
    .sort((left, right) => right.yes - left.yes);
  const leader = pickAllocation(store.allocations.filter((item) => item.quarter === quarter));
  for (const item of allocations) item.leading = item.id === leader?.id;
  return {
    quarter,
    publish: PUBLISH.slice(0, 10),
    sunset: SUNSET.slice(0, 10),
    adopted: leader?.shares ?? defaultShares(now),
    allocations,
    spends: store.spends.filter((item) => item.quarter === quarter),
  };
}

export function addAllocation(input: { description: string; shares: unknown; sub: string; name: string }) {
  const shares = cleanShares(input.shares);
  if (!shares) throw new Error("The five shares have to be percentages that add up to 100.");
  const description = input.description.replace(/\s+/g, " ").trim().slice(0, 800);
  if (description.length < 12) throw new Error("Say why this allocation should change.");
  const store = load();
  const quarter = ensureQuarter();
  store.allocations.push({
    id: randomUUID(),
    quarter,
    kind: "allocation",
    source: "member",
    description,
    shares,
    systemYes: 0,
    votes: [],
    sub: input.sub,
    name: input.name,
    at: new Date().toISOString(),
  });
  save(store);
}

export function addSpend(input: { description: string; amount: string; sub: string; name: string }) {
  if (!/^\d+$/.test(input.amount) || BigInt(input.amount) < 1n) throw new Error("Enter the PULP this proposal asks for.");
  const description = input.description.replace(/\s+/g, " ").trim().slice(0, 800);
  if (description.length < 12) throw new Error("Say what this PULP is for.");
  const store = load();
  const quarter = ensureQuarter();
  store.spends.push({
    id: randomUUID(),
    quarter,
    kind: "spend",
    description,
    amount: input.amount,
    votes: [],
    sub: input.sub,
    name: input.name,
    at: new Date().toISOString(),
  });
  save(store);
}

export function castVote(input: { id: string; sub: string; name: string; yes: boolean; power: number }) {
  const store = load();
  const vote: Vote = {
    sub: input.sub,
    name: input.name,
    yes: input.yes,
    power: input.power,
    at: new Date().toISOString(),
  };
  const allocation = store.allocations.find((item) => item.id === input.id);
  const spend = store.spends.find((item) => item.id === input.id);
  const target = allocation ?? spend;
  if (!target) throw new Error("That proposal is not in this quarter.");
  target.votes = target.votes.filter((item) => item.sub !== input.sub);
  target.votes.push(vote);
  if (allocation) {
    const winner = pickAllocation(store.allocations.filter((item) => item.quarter === allocation.quarter));
    if (winner) store.adopted[allocation.quarter] = winner.shares;
  }
  save(store);
}

export function spendStatus(spends: SpendProposal[], minimum: bigint) {
  const ranked = spends
    .map((item) => ({ ...item, yes: yesPower(item.votes), no: noPower(item.votes) }))
    .sort((left, right) => right.yes - left.yes);
  let left = minimum;
  return ranked.map((item) => {
    const amount = /^\d+$/.test(item.amount) ? BigInt(item.amount) : 0n;
    const included = item.yes >= SPEND_YES && amount > 0n && amount <= left;
    if (included) left -= amount;
    return { ...item, included };
  });
}
