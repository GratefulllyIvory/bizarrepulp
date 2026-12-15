import Link from "next/link";

import { MarketBrowser } from "@/components/market";
import { artMap } from "@/lib/desk-art";
import { count, pulp } from "@/lib/format";
import { loadChain } from "@/lib/state";

export const dynamic = "force-dynamic";

export default async function MarketPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const params = await searchParams;
  const { press } = await loadChain();
  const pulpAsks = press.listings.filter((listing) => listing.currency !== "ada").map((listing) => BigInt(listing.price));
  const adaAsks = press.listings.filter((listing) => listing.currency === "ada").map((listing) => Number(listing.price) / 1_000_000);
  const floorLabel = [
    pulpAsks.length > 0 ? `${pulp(pulpAsks.reduce((lowest, price) => (price < lowest ? price : lowest)))} PULP` : "",
    adaAsks.length > 0 ? `${Math.min(...adaAsks)} ADA` : "",
  ].filter(Boolean).join(" · ") || "No asks";
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.18em] text-steam uppercase">Collections</p>
          <h1 className="text-3xl font-semibold text-white">Market</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            A primary sale pays no royalty. One percent still goes to the platform. After the key leaves the maker, the royalty set at mint is paid, from 0% to 49%, then the one percent, and the seller receives the rest. The publish form opens at 5%.
          </p>
        </div>
        <Link href="/publish" className="rounded-sm bg-white/10 px-4 py-2 text-sm text-white">Publish a game</Link>
      </header>

      <dl className="grid gap-3 sm:grid-cols-3">
        <div className="stat-tile">
          <dt className="text-xs text-muted">Collections</dt>
          <dd className="text-2xl font-semibold text-white">{press.games.length}</dd>
        </div>
        <div className="stat-tile">
          <dt className="text-xs text-muted">Asks</dt>
          <dd className="text-2xl font-semibold text-white">{press.listings.length}</dd>
        </div>
        <div className="stat-tile">
          <dt className="text-xs text-muted">Lowest ask</dt>
          <dd className="text-2xl font-semibold text-white">{floorLabel}</dd>
        </div>
      </dl>

      <MarketBrowser games={press.games} listings={press.listings} covers={artMap(press.games)} initialQuery={params.q ?? ""} />

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-white">Still at the scripts</h2>
        <p className="max-w-2xl text-xs text-muted">Completed sales and transfers are not listed. This page shows the records still sitting at the scripts.</p>
        <ul className="grid gap-1 text-sm">
          {press.games.map((game) => (
            <li key={game.tx} className="text-body">
              {game.title} is registered. {count(game.minted)} of {count(game.maxCopies)} are minted.
            </li>
          ))}
          {press.listings.map((listing) => (
            <li key={listing.tx} className="text-body">
              Edition {listing.edition} is listed for {listing.currency === "ada" ? `${Number(listing.price) / 1_000_000} ADA` : `${pulp(listing.price)} PULP`}.
            </li>
          ))}
          {press.proposals.map((proposal) => (
            <li key={proposal.tx} className="text-body">
              Proposal {proposal.id}: {proposal.label}. {proposal.executed ? "Executed." : "Open."}
            </li>
          ))}
          {press.games.length + press.listings.length + press.proposals.length === 0 ? <li className="text-muted">No game, listing, or proposal output is live.</li> : null}
        </ul>
      </section>
    </div>
  );
}
