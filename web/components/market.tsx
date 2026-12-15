"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { EditionChips } from "@/components/edition-chips";
import { count, pulp, short } from "@/lib/format";
import { byMint, byOrigin, matchesTitle } from "@/lib/search";
import type { Press } from "@/lib/types";

import { FundsLine } from "./wallet";

export function MarketBrowser({
  games,
  listings,
  covers = {},
  initialQuery = "",
}: {
  games: Press["games"];
  listings: Press["listings"];
  covers?: Record<string, string>;
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [pay, setPay] = useState<"all" | "ada" | "pulp">("all");
  const [maxPrice, setMaxPrice] = useState("");
  const [minLeft, setMinLeft] = useState("");
  const [edition, setEdition] = useState("");
  const needle = query.trim().toLowerCase();
  const priceCap = /^\d+$/.test(maxPrice) ? BigInt(maxPrice) : null;
  const leftFloor = /^\d+$/.test(minLeft) ? BigInt(minLeft) : null;
  const editionNo = /^\d+$/.test(edition) ? BigInt(edition) : null;

  const titles = useMemo(() => new Map(games.map((game) => [game.hash, game.title])), [games]);
  const shown = games.filter((game) => {
    if (needle && !matchesTitle(game.title, game.hash, needle)) return false;
    if (priceCap !== null && BigInt(game.mintPrice) / 1_000_000n > priceCap) return false;
    if (leftFloor !== null && BigInt(game.maxCopies) - BigInt(game.minted) < leftFloor) return false;
    if (editionNo !== null && BigInt(game.minted) < editionNo) return false;
    return true;
  });
  const ordered = byOrigin(shown);
  const open = byMint(listings.filter((listing) => {
    if (editionNo !== null && BigInt(listing.edition) !== editionNo) return false;
    if (pay !== "all" && listing.currency !== pay) return false;
    if (needle) {
      const title = titles.get(listing.gameHash) ?? "";
      if (!matchesTitle(title, listing.gameHash, needle)) return false;
    }
    return true;
  }), byOrigin(games));

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="h-fit space-y-3 rounded-xl border border-white/10 bg-panel p-4 lg:sticky lg:top-20">
        <FundsLine />
        <p className="text-sm font-semibold text-white">Filters</p>
        <div className="flex gap-1" role="group" aria-label="Listing currency">
          {(["all", "pulp", "ada"] as const).map((choice) => (
            <button key={choice} type="button" onClick={() => setPay(choice)} className={`rounded-full px-2.5 py-1 text-xs ${pay === choice ? "bg-steam text-header" : "bg-black/30 text-muted"}`}>
              {choice === "all" ? "All asks" : choice.toUpperCase()}
            </button>
          ))}
        </div>
        <label className="block text-xs text-muted">
          Title or hash
          <input className="mt-1 w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Part of a word" />
        </label>
        <label className="block text-xs text-muted">
          Mint price at most
          <input className="mt-1 w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" inputMode="numeric" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} />
        </label>
        <label className="block text-xs text-muted">
          Copies still available
          <input className="mt-1 w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" inputMode="numeric" value={minLeft} onChange={(event) => setMinLeft(event.target.value)} />
        </label>
        <label className="block text-xs text-muted">
          Edition number minted
          <input className="mt-1 w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" inputMode="numeric" value={edition} onChange={(event) => setEdition(event.target.value)} />
        </label>
        <p className="text-xs leading-relaxed text-muted">Genre is not a field on the game record, so the market is not filtered by it. An earlier game record stays above a later print, and its editions stay above that print's editions.</p>
      </aside>

      <div className="space-y-8">
        {shown.length === 0 ? (
          <p className="rounded-xl border border-white/10 bg-panel px-4 py-10 text-center text-sm text-muted">No edition matches these filters.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 xl:grid-cols-3">
            {ordered.map((game) => {
              const art = covers[game.hash] ?? null;
              const left = BigInt(game.maxCopies) - BigInt(game.minted);
              return (
                <li key={game.tx}>
                  <Link href={`/market/${game.hash}`} className="block overflow-hidden rounded-xl border border-white/10 bg-[#11151c] transition hover:-translate-y-1 hover:border-steam hover:shadow-[0_16px_36px_rgba(102,192,244,0.2)]">
                    {art ? (
                      <img src={art} alt="" className="aspect-square w-full bg-black object-contain" />
                    ) : (
                      <div className="grid aspect-square place-items-center bg-panel-2 px-4 text-center text-sm text-muted">No image on this record</div>
                    )}
                    <div className="space-y-2 p-3">
                      <h3 className="truncate text-sm font-semibold text-white">{game.title}</h3>
                      <EditionChips game={game} listings={listings} />
                      <div className="flex items-end justify-between gap-2 text-xs">
                        <span className="text-muted">Mint price</span>
                        <span className="font-medium text-white">{pulp(game.mintPrice)} PULP</span>
                      </div>
                      <div className="flex items-end justify-between gap-2 text-xs">
                        <span className="text-muted">Supply</span>
                        <span className="text-body">
                          {count(game.minted)} / {count(game.maxCopies)}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted">
                        {count(left)} left · {game.royaltyBps / 100}% royalty · {short(game.hash, 6)}
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        <section className="overflow-hidden rounded-xl border border-white/10">
          <header className="flex items-center justify-between bg-panel px-4 py-3">
            <h2 className="text-sm font-semibold text-white">Listings</h2>
            <p className="text-xs text-muted">{open.length} open</p>
          </header>
          {open.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted">Nothing is listed at the market script. Completed sales are not on this indexer.</p>
          ) : (
            <ul>
              {open.map((listing) => (
                <li key={listing.tx} className="border-t border-white/5">
                  <Link href={`/market/${listing.gameHash}`} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-4 py-3 text-sm hover:bg-white/5">
                    <span className="truncate text-white">{titles.get(listing.gameHash) ?? short(listing.gameHash, 8)}</span>
                    <span className="text-muted">#{listing.edition}</span>
                    <span className="font-medium text-white">{listing.currency === "ada" ? `${Number(listing.price) / 1_000_000} ADA` : `${pulp(listing.price)} PULP`}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
