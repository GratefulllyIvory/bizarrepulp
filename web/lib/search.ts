/** Each typed token can be any unfinished piece of a title word or of the package hash. */
export function matchesTitle(title: string, hash: string, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const words = title.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const hashLower = hash.toLowerCase();
  return tokens.every((token) => words.some((word) => word.includes(token)) || hashLower.includes(token));
}

export type Origin = { slot?: number | null; tx?: string; outputIndex?: number | null };

/**
 * Earlier game outputs come first. A missing slot sorts after every known slot.
 * When the indexer gave no slots, the list stays in the order it arrived.
 */
export function byOrigin<T extends Origin>(items: T[]): T[] {
  if (!items.some((item) => item.slot != null)) return [...items];
  return [...items].sort((left, right) => {
    const slot = (left.slot ?? Number.MAX_SAFE_INTEGER) - (right.slot ?? Number.MAX_SAFE_INTEGER);
    if (slot !== 0) return slot;
    const index = (left.outputIndex ?? Number.MAX_SAFE_INTEGER) - (right.outputIndex ?? Number.MAX_SAFE_INTEGER);
    if (index !== 0) return index;
    const txLeft = left.tx ?? "";
    const txRight = right.tx ?? "";
    if (txLeft === txRight) return 0;
    return txLeft < txRight ? -1 : 1;
  });
}

/** One row per content hash. The earlier record stays. */
export function oneEach<T extends Origin & { hash: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const rows: T[] = [];
  for (const item of byOrigin(items)) {
    const hash = item.hash.toLowerCase();
    if (seen.has(hash)) continue;
    seen.add(hash);
    rows.push(item);
  }
  return rows;
}

/** Editions of the earlier game record, then the lower edition number. */
export function byMint<T extends { gameHash: string; edition: string }>(
  listings: T[],
  games: Array<Origin & { hash: string }>,
): T[] {
  const place = new Map<string, number>();
  byOrigin(games).forEach((game, index) => {
    if (!place.has(game.hash)) place.set(game.hash, index);
  });
  return [...listings].sort((left, right) => {
    const rank = (place.get(left.gameHash) ?? Number.MAX_SAFE_INTEGER) - (place.get(right.gameHash) ?? Number.MAX_SAFE_INTEGER);
    if (rank !== 0) return rank;
    return Number(left.edition) - Number(right.edition);
  });
}
