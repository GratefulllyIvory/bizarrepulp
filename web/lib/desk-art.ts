import { galleryCovers } from "./community";
import { DAEGON_PACKAGE, packageArt } from "./daegon-package";
import { artFor } from "./storefront";

function storedArt(title: string, hash: string): string | null {
  return artFor(title, packageArt(hash)) ?? (title.toLowerCase().includes("daegon") ? DAEGON_PACKAGE.splash : null);
}

/** The image the market, the featured hero, and the collection card share. A saved gallery image wins. The first image in that gallery is the cover. */
export function deskArt(title: string, hash: string, covers?: Record<string, string>): string | null {
  const saved = (covers ?? galleryCovers())[hash];
  return saved ?? storedArt(title, hash);
}

export function artMap(games: Array<{ hash: string; title: string }>): Record<string, string> {
  const covers = galleryCovers();
  const map: Record<string, string> = {};
  for (const game of games) {
    const art = deskArt(game.title, game.hash, covers);
    if (art) map[game.hash] = art;
  }
  return map;
}
