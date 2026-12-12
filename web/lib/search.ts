/** Each typed token can be any unfinished piece of a title word or of the package hash. */
export function matchesTitle(title: string, hash: string, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const words = title.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const hashLower = hash.toLowerCase();
  return tokens.every((token) => words.some((word) => word.includes(token)) || hashLower.includes(token));
}
