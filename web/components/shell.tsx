"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { AccountView } from "@/lib/account-types";
import type { DeskBalance } from "@/lib/desk-balance";

import { AccountButton, AccountProvider } from "./account";
import { GameSearch } from "./game-search";
import { Notes } from "./notes";
import { WalletProvider } from "./wallet";

const NAV = [
  { href: "/", label: "Store" },
  { href: "/dashboard", label: "Library" },
  { href: "/market", label: "Market" },
  { href: "/pool", label: "Swap" },
  { href: "/publish", label: "Publish" },
  { href: "/stake", label: "Stake" },
  { href: "/dao", label: "DAO" },
  { href: "/desk", label: "Buy PULP" },
  { href: "/whitepaper", label: "White Paper" },
];

function Banner({ chain }: { chain: string }) {
  const mainnet = chain === "mainnet";
  const router = useRouter();
  const catchingUp = useRef(false);
  const [line, setLine] = useState(mainnet ? "Mainnet · reading Koios" : "Local devnet · reading Yano");

  useEffect(() => {
    let gone = false;
    async function tick() {
      try {
        const response = await fetch("/api/devnet", { cache: "no-store" });
        const body = (await response.json()) as {
          online?: boolean;
          indexer?: string;
          slot?: number | null;
          height?: number | null;
          epoch?: number | null;
          catchingUp?: boolean;
        };
        if (gone) return;
        const indexer = body.indexer || "provider";
        setLine(
          body.online
            ? `${indexer} · slot ${body.slot ?? "—"} · block ${body.height ?? "—"} · epoch ${body.epoch ?? "—"}`
            : `${indexer} is not answering`,
        );
        if (body.catchingUp) catchingUp.current = true;
        else if (catchingUp.current) {
          catchingUp.current = false;
          router.refresh();
        }
      } catch {
        if (!gone) setLine(mainnet ? "Koios is not answering" : "Yano is not answering on port 7070");
      }
    }
    void tick();
    const timer = setInterval(() => void tick(), 15000);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [mainnet, router]);

  return <p className="truncate bg-panel-2 px-4 py-1 text-[12px] text-muted">{line}</p>;
}

function NavLink({ href, label }: { href: string; label: string }) {
  const pathname = usePathname();
  const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
  return (
    <Link
      href={href}
      className={`px-3 py-1.5 text-sm ${active ? "text-white shadow-[inset_0_-2px_0_#66c0f4]" : "text-muted hover:text-steam"}`}
      aria-current={active ? "page" : undefined}
    >
      {label}
    </Link>
  );
}

export function Shell({
  children,
  initial,
  account,
  chain = "preview",
}: {
  children: React.ReactNode;
  initial?: DeskBalance | null;
  account?: AccountView;
  chain?: string;
}) {
  return (
    <WalletProvider initial={initial} chain={chain}>
      <AccountProvider initial={account}>
        <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-steam focus:px-3 focus:py-2 focus:text-header">
          Skip to content
        </a>
        <header className="sticky top-0 z-40 border-b border-black/50 bg-header">
          <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-3">
            <Link href="/" className="shrink-0 px-2 text-sm font-semibold tracking-wide text-white">
              <span className="mr-2 inline-block h-2 w-2 rounded-sm bg-ok shadow-[0_0_10px_#beee11]" />
              BIZARREPULP
            </Link>
            <nav className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto" aria-label="Catalog">
              {NAV.map((item) => (
                <NavLink key={item.href} {...item} />
              ))}
            </nav>
            <GameSearch />
            <Notes />
            <AccountButton />
          </div>
          <Banner chain={chain} />
        </header>
        <main id="content" className="mx-auto max-w-[1440px] px-4 py-6 md:px-6">
          {children}
        </main>
      </AccountProvider>
    </WalletProvider>
  );
}
