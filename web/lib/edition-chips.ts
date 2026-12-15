export type EditionChip = "Published" | "Keys listed" | "Sold Out";

/** Published once the game record is on the press. Keys listed while a copy is for sale. Sold Out when every allowed copy is minted and none of those copies is listed. */
export function editionChips(
  game: { hash: string; minted: string; maxCopies: string },
  listings: Array<{ gameHash: string }>,
): EditionChip[] {
  const listed = listings.some((item) => item.gameHash === game.hash);
  let soldOut = false;
  try {
    const cap = BigInt(game.maxCopies);
    soldOut = cap > 0n && BigInt(game.minted) >= cap && !listed;
  } catch {
    soldOut = false;
  }
  const chips: EditionChip[] = ["Published"];
  if (soldOut) chips.push("Sold Out");
  else if (listed) chips.push("Keys listed");
  return chips;
}
