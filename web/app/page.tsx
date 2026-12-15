import Link from "next/link";

import { ratingIndex } from "@/lib/community";
import { DAEGON_PACKAGE } from "@/lib/daegon-package";
import { EditionChips } from "@/components/edition-chips";
import { artMap } from "@/lib/desk-art";
import { ada, count, pulp, short } from "@/lib/format";
import { packageByHash } from "@/lib/packages";
import { salesThisMonth } from "@/lib/sales";
import { cardanoNetwork } from "@/lib/provider";
import { loadChain } from "@/lib/state";
import { storefrontFor } from "@/lib/storefront";

export const dynamic = "force-dynamic";

const OPENING = [
  ["Platform", 177_870_000_000n * 1_000_000n],
  ["DAO", 3_630_000_000n * 1_000_000n],
  ["Free claim", 3_000_000n * 1_000_000n],
  ["Purchasable", 57_748_500_000n * 1_000_000n],
  ["Stake", 49_490_000_000n * 1_000_000n],
  ["Reward pool", 41_248_500_000n * 1_000_000n],
  ["Locked pool", 10_000_000n * 1_000_000n],
] as const;

const TONES = ["#66c0f4", "#1a9fff", "#4c6b22", "#beee11", "#67c1f5", "#2a475e", "#8f98a0", "#c6d4df"];

export default async function HomePage() {
  const { press } = await loadChain();
  const live = press.protocol?.buckets;
  const parts = live
    ? [
        ["Platform", live.platform],
        ["DAO", live.dao],
        ["Free claim", live.freeClaim],
        ["Purchasable", live.purchasable],
        ["Stake", live.stake],
        ["Pool", live.poolPulp],
        ["Rewards", (BigInt(live.rewardReserve) + BigInt(live.rewardOwed)).toString()],
        ["Escrow", live.votingEscrow],
      ]
    : OPENING.map(([label, amount]) => [label, amount.toString()] as const);
  const total = parts.reduce((sum, [, amount]) => sum + BigInt(amount), 0n);
  const hash = DAEGON_PACKAGE.packageHash;
  const registered = press.games.some((game) => game.hash === DAEGON_PACKAGE.contentHash);
  const sales = salesThisMonth();
  const ratings = ratingIndex();
  const ranked = [...press.games].sort((left, right) => {
    const sold = (sales[right.hash] ?? 0) - (sales[left.hash] ?? 0);
    if (sold !== 0) return sold;
    return (ratings[right.hash] ?? -1) - (ratings[left.hash] ?? -1);
  }).slice(0, 9);
  const featured = ranked[0] ?? null;
  const covers = artMap(press.games);
  const featuredArt = featured ? (covers[featured.hash] ?? null) : DAEGON_PACKAGE.splash;
  const featuredPage = featured ? storefrontFor(featured.title) : null;
  const featuredPack = featured ? packageByHash(featured.hash) : null;
  const featuredPin = featuredPack?.pin ?? null;
  const mainnet = cardanoNetwork() === "mainnet";
  const demo = !mainnet && !featured;

  return (
    <div className="space-y-8">
      {mainnet && !featured ? (
        <section className="rounded-md bg-panel px-6 py-10">
          <p className="text-[11px] font-semibold tracking-[0.18em] text-steam uppercase">Store</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight text-white">No game on this press</h1>
          <p className="mt-3 max-w-lg text-sm leading-relaxed text-body">
            Nothing is published on mainnet yet, and this desk is not holding a pinned build.
          </p>
          <div className="mt-4">
            <Link href="/publish" className="rounded-sm bg-gradient-to-b from-[#7cbf24] to-[#4c6b22] px-5 py-2.5 text-sm font-semibold text-[#e8ffb0]">
              Publish
            </Link>
          </div>
        </section>
      ) : null}
      {!mainnet || featured ? (
      <section className="hero-stage">
        {featuredArt ? (
          <img src={featuredArt} alt={featured?.title ?? DAEGON_PACKAGE.title} className="hero-art" />
        ) : (
          <div className="hero-art grid place-items-center bg-panel-2 text-sm text-muted">No image on this record</div>
        )}
        <div className="hero-shade" />
        <div className="hero-copy">
          <p className="text-[11px] font-semibold tracking-[0.18em] text-steam uppercase">Featured Games · Windows · NFT key</p>
          <h1 className="mt-2 text-5xl font-semibold tracking-tight text-white md:text-6xl">{featured?.title ?? DAEGON_PACKAGE.title}</h1>
          <p className="mt-3 max-w-lg text-sm leading-relaxed text-body">
            {featuredPage?.about ?? `Godot ${DAEGON_PACKAGE.editor} ${DAEGON_PACKAGE.preset} export. ${registered ? "This build is registered on the local press. A key names this package." : "This build is the package a key would name. It is not registered on this press."}`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-semibold tracking-wide uppercase">
            <span className="rounded-sm bg-black/50 px-2 py-1 text-steam">{featuredPack?.seal ? "Encrypted on IPFS" : featuredPin ? "Pinned locally" : demo && DAEGON_PACKAGE.cid ? "Pinned locally" : "Not pinned"}</span>
            {featured ? (
              <EditionChips game={featured} listings={press.listings} />
            ) : (
              <span className="rounded-sm bg-black/50 px-2 py-1 text-pink">{DAEGON_PACKAGE.scanned ? "Scanned" : "Not scanned"}</span>
            )}
            {featured ? <span className="rounded-sm bg-[#4c6b22] px-2 py-1 text-[#e8ffb0]">{pulp(featured.mintPrice)} PULP</span> : null}
          </div>
          <p className="mt-3 max-w-lg font-mono text-[11px] break-all text-white/70">{featured ? featured.hash : hash}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href={featured ? `/market/${featured.hash}` : "/publish"} className="rounded-sm bg-gradient-to-b from-[#7cbf24] to-[#4c6b22] px-5 py-2.5 text-sm font-semibold text-[#e8ffb0] shadow-[0_0_18px_rgba(190,238,17,0.25)]">
              {featured ? "Open the page" : "Use this package"}
            </Link>
            <Link href="/market" className="rounded-sm bg-black/45 px-5 py-2.5 text-sm text-white ring-1 ring-white/20">
              Market
            </Link>
          </div>
        </div>
      </section>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-3">
        {[
          ["330,000,000,000", "PULP, fixed supply"],
          ["100 : 1", "PULP per ADA at the floor"],
          ["0–49%", "perpetual royalty, set at mint by and to the publisher. The publish form opens at 5%."],
        ].map(([value, label]) => (
          <div key={label} className="stat-tile">
            <p className="text-2xl font-semibold text-white">{value}</p>
            <p className="text-sm text-muted">{label}</p>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold text-white">{ranked.length > 0 ? "Featured Games" : "No editions on this press"}</h2>
          <Link href="/market" className="text-sm text-steam">
            Browse market
          </Link>
        </div>
        {ranked.length === 0 ? (
          <p className="rounded-md bg-panel px-4 py-6 text-sm text-muted">
            The market script has no live game record.{mainnet ? "" : ` ${DAEGON_PACKAGE.title} above is a local Windows export, not a listing.`}
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {ranked.map((game) => (
              <li key={game.tx}>
                <Link href={`/market/${game.hash}`} className="capsule block overflow-hidden bg-panel">
                  {covers[game.hash] ? (
                    <img src={covers[game.hash]} alt="" className="aspect-[2/1] w-full object-cover" />
                  ) : (
                    <div className="grid aspect-[2/1] place-items-center bg-panel-2 px-3 text-center text-sm text-muted">No store art on this record</div>
                  )}
                  <div className="flex items-end justify-between gap-3 px-3 py-3">
                    <div className="min-w-0">
                      <EditionChips game={game} listings={press.listings} className="mb-2" />
                      <p className="truncate font-medium text-white">{game.title}</p>
                      <p className="text-xs text-muted">
                        {sales[game.hash] ?? 0} sold this month · {count(game.minted)} / {count(game.maxCopies)} minted
                      </p>
                    </div>
                    <span className="price-chip shrink-0">{pulp(game.mintPrice)} PULP</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3 rounded-md bg-panel px-4 py-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-lg font-semibold text-white">{live ? (cardanoNetwork() === "mainnet" ? "PULP on mainnet" : "PULP on this devnet") : "Opening schedule"}</h2>
          <p className="font-mono text-xs text-steam">{pulp(total)} PULP</p>
        </div>
        <div className="flex h-2 overflow-hidden rounded-full bg-panel-2">
          {parts.map(([label, amount], index) => {
            const width = total === 0n ? 0 : Number((BigInt(amount) * 10_000n) / total) / 100;
            if (width <= 0) return null;
            return <div key={label} title={`${label} ${pulp(amount)}`} style={{ width: `${width}%`, background: TONES[index % TONES.length] }} />;
          })}
        </div>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {parts.map(([label, amount], index) => (
            <li key={label} className="flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2 text-body">
                <span className="inline-block h-2 w-2 rounded-sm" style={{ background: TONES[index % TONES.length] }} />
                {label}
              </span>
              <span className="font-mono text-xs text-white">{pulp(amount)}</span>
            </li>
          ))}
        </ul>
        {live ? (
          <p className="text-sm text-muted">
            Pool reserves {pulp(live.poolPulp)} PULP and {ada(live.poolLovelace)} ADA.
            {live.seeded ? " The seed on this press is in." : " The pool is still taking purchase ADA toward the seed."}
            {press.protocol ? ` Payee key ${short(press.protocol.purchasablePkh)}.` : ""}
          </p>
        ) : (
          <p className="text-sm text-muted">{press.note}</p>
        )}
      </section>
    </div>
  );
}
