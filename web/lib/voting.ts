/** Voting power from a logarithmic curve, capped at 5.
 * Catalyst's current fund compresses stake with a cube root. This desk uses the
 * log the product asked for: 1 PULP is the bottom of the curve and 1,000,000 PULP is 5.
 * 1,000,000 PULP is 10,000 ADA at the 100:1 floor, about $1,000 at a $0.10 ADA price.
 */
export function votingPower(pulp: number): number {
  if (!Number.isFinite(pulp) || pulp < 1) return 0;
  const capped = Math.min(pulp, 1_000_000);
  const power = (5 * Math.log(capped)) / Math.log(1_000_000);
  return Math.round(power * 100) / 100;
}

export function pulpAmount(value: string): number {
  const amount = Number(value.replace(/,/g, ""));
  return Number.isFinite(amount) ? amount : 0;
}

/** `raw` is base units. 1 PULP = 1,000,000 base units. The curve takes whole PULP. */
export function votingPowerBase(raw: string): number {
  const base = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(base)) return 0;
  return votingPower(base / 1_000_000);
}
