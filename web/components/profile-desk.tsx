"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { CreatedItem, CollectedItem, WalletTx } from "@/lib/profile";
import type { Press } from "@/lib/types";
import { pulpAmount, votingPower } from "@/lib/voting";

import { FreePulp } from "./forms";
import { btnPrimary, Result } from "./ui";
import { useWallet } from "./wallet";

type Quote = { ok: boolean; title: string; lines: string[] } | null;

export function ProfileDesk({
  name,
  email,
  guest,
  ada,
  pulp,
  pulpRaw,
  collected,
  created,
  activity,
  activityNote,
  tab,
  press,
}: {
  name: string;
  email: string;
  guest: boolean;
  ada: string;
  pulp: string;
  pulpRaw: string;
  collected: CollectedItem[];
  created: CreatedItem[];
  activity: WalletTx[];
  activityNote: string;
  tab: "collected" | "created";
  press: Press;
}) {
  const router = useRouter();
  const wallet = useWallet();
  const [price, setPrice] = useState("60");
  const [currency, setCurrency] = useState<"ada" | "pulp">("pulp");
  const [sign, setSign] = useState<CollectedItem | null>(null);
  const [result, setResult] = useState<Quote>(null);
  const [busy, setBusy] = useState(false);
  const art = collected.find((item) => item.art)?.art;

  function nativePrice(): string | null {
    if (currency === "pulp") {
      if (!/^\d+(\.\d{1,6})?$/.test(price)) return null;
      const [whole, frac = ""] = price.split(".");
      try {
        const base = BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, "0"));
        return base > 0n ? base.toString() : null;
      } catch {
        return null;
      }
    }
    if (!/^\d+(\.\d{1,6})?$/.test(price)) return null;
    const [whole, frac = ""] = price.split(".");
    try {
      const lovelace = BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, "0"));
      return lovelace > 0n ? lovelace.toString() : null;
    } catch {
      return null;
    }
  }

  async function finish(response: Response) {
    const payload = (await response.json()) as Quote;
    setResult(payload);
    if (payload?.ok) {
      await wallet.refresh();
      router.refresh();
    }
  }

  async function listKey() {
    if (!sign?.hash) return;
    const amount = nativePrice();
    if (!amount) {
      setResult({ ok: false, title: currency === "ada" ? "Enter an ADA price, up to 6 decimal places." : "Enter a PULP price, up to 6 decimal places.", lines: [] });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: "votea-sell", edition: sign.edition, price: amount, currency, hash: sign.hash }),
      });
      await finish(response);
    } catch (caught) {
      setResult({ ok: false, title: "The listing did not finish.", lines: [caught instanceof Error ? caught.message : "The request failed."] });
    } finally {
      setBusy(false);
      setSign(null);
    }
  }

  async function cancelKey(item: CollectedItem) {
    if (!item.hash) return;
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: "votea-cancel", edition: item.edition, hash: item.hash }),
      });
      await finish(response);
    } catch (caught) {
      setResult({ ok: false, title: "The cancel did not finish.", lines: [caught instanceof Error ? caught.message : "The request failed."] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-md bg-panel shadow-[0_0_0_1px_rgba(102,192,244,0.25)]">
        <div className="relative h-36 bg-[#0e1622]">
          {art ? <img src={art} alt="" className="h-full w-full object-cover opacity-40" /> : null}
          <div className="absolute inset-0 bg-gradient-to-t from-panel to-transparent" />
        </div>
        <div className="flex flex-wrap items-end gap-4 px-5 pb-5">
          <span className="relative z-10 -mt-10 grid h-20 w-20 place-items-center rounded-md bg-steam text-3xl font-semibold text-header shadow-[0_0_0_4px_#16202d]">
            {name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-3xl font-semibold text-white">{name}</h1>
            <p className="text-sm text-muted">{guest ? "No name or email is stored. This page reads the wallet." : email}</p>
          </div>
          <dl className="grid grid-cols-4 gap-4 text-center">
            <div>
              <dt className="text-[11px] tracking-wide text-muted uppercase">Games</dt>
              <dd className="text-xl font-semibold text-white">{collected.length}</dd>
            </div>
            <div>
              <dt className="text-[11px] tracking-wide text-muted uppercase">Created</dt>
              <dd className="text-xl font-semibold text-white">{created.length}</dd>
            </div>
            <div>
              <dt className="text-[11px] tracking-wide text-muted uppercase">PULP</dt>
              <dd className="text-xl font-semibold text-white">{pulp}</dd>
            </div>
            <div>
              <dt className="text-[11px] tracking-wide text-muted uppercase">Votes</dt>
              <dd className="text-xl font-semibold text-white">{votingPower(pulpAmount(pulpRaw)).toFixed(2)}</dd>
            </div>
          </dl>
        </div>
        <p className="px-5 pb-4 text-sm text-muted">{ada} ADA · {pulp} PULP on this wallet. The keys below are the editions it holds.</p>
      </section>

      <div className="flex gap-1" role="tablist">
        <Tab href="/dashboard" active={tab === "collected"} label="Games" />
        <Tab href="/dashboard?tab=created" active={tab === "created"} label="Created" />
      </div>

      <Result value={result} />

      {tab === "collected" ? (
        collected.length === 0 ? (
          <p className="rounded-md bg-panel px-4 py-6 text-sm text-muted">No edition keys are at the linked address.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {collected.map((item) => (
              <article key={item.id} className="relative overflow-hidden rounded-md bg-[#111922] shadow-[0_8px_24px_rgba(0,0,0,0.25)]">
                {item.listed ? <span className="absolute top-2 left-2 z-10 rounded-sm bg-[#beee11] px-2 py-1 text-[10px] font-semibold tracking-wide text-[#1b2838] uppercase">For sale</span> : null}
                {item.art ? <img src={item.art} alt="" className="aspect-video w-full object-cover" /> : <div className="grid aspect-video place-items-center bg-panel-2 text-sm text-muted">No art</div>}
                <div className="space-y-2 p-3">
                  <h2 className="text-lg font-semibold text-white">{item.hash ? <Link href={`/market/${item.hash}`}>{item.title}</Link> : item.title}</h2>
                  <p className="text-sm text-muted">{item.detail}</p>
                  <div className="flex flex-wrap gap-2">
                    {item.pinned && item.hash && !item.listed
                      ? item.files.map((name) => (
                          <a key={name} className="rounded-sm bg-steam px-3 py-1.5 text-xs font-semibold text-header" href={`/api/download?hash=${item.hash}&file=${encodeURIComponent(name)}`}>
                            {name.endsWith(".exe") ? "Exe" : name.endsWith(".pck") ? "Pck" : name}
                          </a>
                        ))
                      : null}
                    {item.listed ? (
                      <button type="button" disabled={busy} className="rounded-sm bg-white/10 px-3 py-1.5 text-xs text-white" onClick={() => void cancelKey(item)}>
                        Cancel listing
                      </button>
                    ) : item.edition ? (
                      <button type="button" className="rounded-sm bg-white/10 px-3 py-1.5 text-xs text-white" onClick={() => setSign(item)}>
                        Sell key
                      </button>
                    ) : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )
      ) : created.length === 0 ? (
        <p className="rounded-md bg-panel px-4 py-6 text-sm text-muted">None of the live games use this payment key as the maker. Publish a scanned build to put one here.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {created.map((item) => (
            <Link key={item.id} href={`/market/${item.hash}`} className="rounded-md bg-panel p-4 hover:outline hover:outline-1 hover:outline-steam/60">
              <p className="text-[11px] font-semibold tracking-wide text-steam uppercase">Published</p>
              <h2 className="mt-1 text-lg font-semibold text-white">{item.title}</h2>
              <p className="mt-1 text-sm text-muted">{item.detail}</p>
            </Link>
          ))}
        </div>
      )}

      <section id="wallet-activity" className="space-y-3 rounded-md bg-panel px-4 py-4">
        <h2 className="text-lg font-semibold text-white">Transactions</h2>
        <p className="text-sm text-muted">{activityNote}</p>
        {activity.length === 0 ? (
          <p className="text-sm text-muted">No transactions are visible at this address yet.</p>
        ) : (
          <ul className="space-y-2">
            {activity.map((item) => (
              <li key={item.hash} className="rounded-md bg-black/30 px-3 py-2">
                <p className="font-mono text-[11px] text-steam">{item.hash}</p>
                <p className="text-sm text-body">{item.summary}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <FreePulp press={press} />

      {sign ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4">
          <div className="w-full max-w-md space-y-3 rounded-md bg-header p-5 shadow-[0_0_0_1px_rgba(102,192,244,0.4)]">
            <h2 className="text-lg font-semibold text-white">Sign listing</h2>
            <p className="text-sm leading-relaxed text-body">
              Edition {sign.edition} of {sign.title} leaves this wallet and sits on the market at the price below. The maker's royalty applies once the key is no longer a primary sale.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={`rounded-md px-3 py-2 text-sm ${currency === "pulp" ? "bg-steam text-header" : "bg-white/10 text-white"}`} onClick={() => setCurrency("pulp")}>PULP</button>
              <button type="button" className={`rounded-md px-3 py-2 text-sm ${currency === "ada" ? "bg-steam text-header" : "bg-white/10 text-white"}`} onClick={() => setCurrency("ada")}>ADA</button>
            </div>
            <label className="block text-xs text-muted">
              Price in {currency === "ada" ? "ADA" : "PULP"}
              <input value={price} onChange={(event) => setPrice(event.target.value)} className="mt-1 w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" inputMode="decimal" />
            </label>
            <div className="flex gap-2">
              <button type="button" disabled={busy} className={btnPrimary()} onClick={() => void listKey()}>{busy ? "Signing…" : "Sign and list"}</button>
              <button type="button" className="rounded-md px-4 py-2 text-sm text-muted" onClick={() => setSign(null)}>Cancel</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Tab({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link href={href} role="tab" aria-selected={active} className={`rounded-sm px-4 py-2 text-sm ${active ? "bg-white/10 text-white shadow-[inset_0_-2px_0_#66c0f4]" : "text-muted hover:text-steam"}`}>
      {label}
    </Link>
  );
}
