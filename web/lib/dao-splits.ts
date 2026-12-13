/** Spent-token weights. The four numbers are parts of one fixed total. */
export type Weights = { purchasable: number; dao: number; stake: number; rewards: number };

export const SPENT_PURCHASABLE_FLOOR = 3;

export function weightTotal(weights: Weights): number {
  return weights.purchasable + weights.dao + weights.stake + weights.rewards;
}

const OPENING: Weights = { purchasable: 3, dao: 1, stake: 1, rewards: 1 };

function whole(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

/** Live spent-token weights. A press that has not loaded falls back to the genesis 3/1/1/1. */
export function weightsFromParts(
  protocol: { spentPurchasable: string; spentDao: string; spentStake: string; spentRewards: string } | null,
): Weights {
  if (!protocol) return OPENING;
  const next = {
    purchasable: whole(protocol.spentPurchasable),
    dao: whole(protocol.spentDao),
    stake: whole(protocol.spentStake),
    rewards: whole(protocol.spentRewards),
  };
  if (next.purchasable === null || next.dao === null || next.stake === null || next.rewards === null) return OPENING;
  const weights = { purchasable: next.purchasable, dao: next.dao, stake: next.stake, rewards: next.rewards };
  return weightTotal(weights) > 0 ? weights : OPENING;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Purchasable can only rise, and it cannot sit under the opening 3. */
export function purchasableMin(live: Weights): number {
  return Math.max(SPENT_PURCHASABLE_FLOOR, live.purchasable);
}

/**
 * Move one weight and keep the result the contract would accept.
 * The total stays put. A cut in the reward weight is matched by a rise in purchasable.
 */
export function moveWeight(live: Weights, current: Weights, key: keyof Weights, raw: number): Weights {
  const total = weightTotal(live);
  const pMin = purchasableMin(live);
  if (total <= 0 || !Number.isInteger(total)) return current;
  if (key === "purchasable") return withPurchasable(live, current, clamp(Math.round(raw), pMin, total));
  if (key === "rewards") return withRewards(live, current, Math.round(raw));
  return withDaoOrStake(live, current, key, Math.round(raw));
}

function withPurchasable(live: Weights, current: Weights, purchasable: number): Weights {
  const bounds = rewardBounds(live, purchasable);
  const rewards = clamp(current.rewards, bounds.min, bounds.max);
  const rest = bounds.rem - rewards;
  const dao = clamp(current.dao, 0, rest);
  return finish(purchasable, rewards, dao, rest - dao);
}

function withRewards(live: Weights, current: Weights, rewards: number): Weights {
  const bounds = rewardBounds(live, current.purchasable);
  const next = clamp(rewards, bounds.min, bounds.max);
  const rest = bounds.rem - next;
  const dao = clamp(current.dao, 0, rest);
  return finish(current.purchasable, next, dao, rest - dao);
}

function withDaoOrStake(live: Weights, current: Weights, key: "dao" | "stake", raw: number): Weights {
  const bounds = rewardBounds(live, current.purchasable);
  const rewards = clamp(current.rewards, bounds.min, bounds.max);
  const rest = bounds.rem - rewards;
  const chosen = clamp(raw, 0, rest);
  const dao = key === "dao" ? chosen : rest - chosen;
  return finish(current.purchasable, rewards, dao, rest - dao);
}

function rewardBounds(live: Weights, purchasable: number): { min: number; max: number; rem: number } {
  const total = weightTotal(live);
  const gain = purchasable - live.purchasable;
  const rem = total - purchasable;
  return { min: Math.max(0, live.rewards - gain), max: rem, rem };
}

function finish(purchasable: number, rewards: number, dao: number, stake: number): Weights {
  return { purchasable, dao, stake, rewards };
}

/** Rules that are still broken. An empty list is a mix the contract can accept. */
export function splitWarnings(live: Weights, next: Weights): string[] {
  const total = weightTotal(live);
  const warnings: string[] = [];
  if (total <= 0) {
    warnings.push("The live split could not be read.");
    return warnings;
  }
  const sum = weightTotal(next);
  if (sum !== total) {
    warnings.push(`These four weights add up to ${sum}. A proposal has to add up to ${total}.`);
  }
  const floor = purchasableMin(live);
  if (next.purchasable < floor) {
    warnings.push(`Purchasable is ${next.purchasable}. It cannot be proposed below ${floor}.`);
  }
  if (next.dao < 0 || next.stake < 0 || next.rewards < 0) {
    warnings.push("DAO, stake, and rewards have to be 0 or more.");
  }
  const rewardCut = live.rewards - next.rewards;
  const gain = next.purchasable - live.purchasable;
  if (rewardCut > 0 && gain < rewardCut) {
    warnings.push(
      `Rewards fell by ${rewardCut}. Purchasable has to rise by at least that much. It has risen by ${Math.max(0, gain)}.`,
    );
  }
  return warnings;
}

export function splitsAllowed(live: Weights, next: Weights): boolean {
  return splitWarnings(live, next).length === 0;
}
