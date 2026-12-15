/** Whole PULP the developer pays when a key is minted. The protocol splits that price into sixths. */
export const MINT_UNIT = 6n;

const WHY =
  "The mint price has to be at least 6 PULP, and it has to divide by 6 with no remainder. Each mint is split into sixths: 3 purchasable, 1 to the DAO, 1 to stake, and 1 to rewards.";

/** Returns a sentence when the price cannot be published. A passing price is a whole number, at least 6, and `price % 6 === 0`. */
export function mintPriceProblem(price: string, den = "6"): string | null {
  if (!/^\d+$/.test(price)) return "The mint price has to be a whole number of PULP.";
  const amount = BigInt(price);
  const split = /^\d+$/.test(den) ? BigInt(den) : MINT_UNIT;
  if (amount < MINT_UNIT || amount % MINT_UNIT !== 0n || split <= 0n || amount % split !== 0n) return WHY;
  return null;
}
