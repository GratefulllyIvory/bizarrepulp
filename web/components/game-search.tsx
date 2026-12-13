"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { byOrigin, matchesTitle } from "@/lib/search";

type GameHit = { title: string; hash: string; tx?: string; slot?: number | null; outputIndex?: number | null };

export function GameSearch() {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [games, setGames] = useState<GameHit[] | null>(null);
  const [open, setOpen] = useState(false);
  const typed = query.trim();
  const matches = typed && games ? byOrigin(games.filter((game) => matchesTitle(game.title, game.hash, typed))).slice(0, 8) : [];

  useEffect(() => {
    function close(event: MouseEvent) {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  async function load() {
    if (games) return;
    try {
      const response = await fetch("/api/state", { cache: "no-store" });
      const body = (await response.json()) as { games?: GameHit[] };
      setGames((body.games ?? []).map((game) => ({ title: game.title, hash: game.hash, tx: game.tx, slot: game.slot, outputIndex: game.outputIndex })));
    } catch {
      setGames([]);
    }
  }

  return (
    <div ref={box} className="relative hidden shrink-0 md:block">
      <form
        action="/market"
        onSubmit={(event) => {
          event.preventDefault();
          setOpen(false);
          router.push(typed ? `/market?q=${encodeURIComponent(typed)}` : "/market");
        }}
      >
        <input
          name="q"
          value={query}
          placeholder="Search games"
          aria-label="Search games"
          aria-expanded={open && Boolean(typed)}
          aria-controls="game-search-hits"
          autoComplete="off"
          className="w-40 rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-sm text-white placeholder:text-muted focus:w-56 focus:outline-none lg:w-52"
          onFocus={() => {
            setOpen(true);
            void load();
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            void load();
          }}
        />
      </form>
      {open && typed ? (
        <div id="game-search-hits" role="listbox" className="absolute right-0 z-50 mt-2 w-72 overflow-hidden rounded-md border border-white/10 bg-header shadow-2xl">
          {games === null ? <p className="px-3 py-3 text-sm text-muted">Looking through the press…</p> : null}
          {games && matches.length === 0 ? <p className="px-3 py-3 text-sm text-muted">No game matches that yet.</p> : null}
          {matches.map((game) => (
            <Link
              key={game.hash}
              href={`/market/${game.hash}`}
              role="option"
              className="block px-3 py-2 text-sm text-white hover:bg-white/5"
              onClick={() => setOpen(false)}
            >
              {game.title}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
