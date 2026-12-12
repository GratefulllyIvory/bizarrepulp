/**
 * Script hashes from the Yano devnet that passed the critical-flow suite.
 * A new bootstrap mints new hashes. When these outputs are gone, the desk
 * stays up and says the press was not found.
 */
export const LOCAL_SCRIPTS = {
  protocol: "afa1f66911cd492bdb82b6413f1fd02136318cd1a932270a2f488693",
  game: "21b1fb78fa70491b6b4bf40932997a62c14f506ef775a7ea1b3e1732",
  market: "a07396c1a71550b5d8e5134ffc186c7f8b46a7cad66f81ab4f0b1a5a",
  position: "68fdc45a6d78be2636b3bd2704baed8a287457ad8fc443cd81da379c",
  proposal: "a8d8fbcb926d33c9d51aac834f90d4115c4f4224f86121501b32fa49",
  voucher: "82d93f52135fc1d9cea5a4c23d749caf1b7d519ee7ece709567c83b6",
} as const;

export const WALLETS = [
  { id: "yoroi", label: "Yoroi" },
  { id: "eternl", label: "Eternl" },
  { id: "lace", label: "Lace" },
  { id: "nami", label: "Nami" },
  { id: "flint", label: "Flint" },
  { id: "gerowallet", label: "GeroWallet" },
] as const;
