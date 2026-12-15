"use client";

import { resolvePaymentKeyHash } from "@meshsdk/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { Press } from "@/lib/types";
import { count, pulp, short } from "@/lib/format";
import type { StorePage } from "@/lib/storefront";

import { submitChain } from "@/lib/chain-client";

import { EditionChips } from "./edition-chips";
import { KeyDownload } from "./key-download";
import { btnPrimary, Result } from "./ui";
import { useWallet } from "./wallet";

type Quote = { ok: boolean; title: string; lines: string[] } | null;
type Board = {
  comments: Array<{ id: string; name: string; body: string; at: string }>;
  up: number;
  down: number;
  label: string;
  mine: boolean | null;
  requests: Array<{ id: string; name: string; at: string }>;
  asked: boolean;
  page: { headline: string; about: string; shots?: Array<{ src: string; caption: string }>; video?: string } | null;
};
function paymentOf(address: string | null | undefined): string {
  if (!address) return "";
  try {
    return resolvePaymentKeyHash(address).toLowerCase();
  } catch {
    return "";
  }
}

type Pin = {
  bytes: number;
  match: boolean;
  scanned: boolean;
  encrypted: boolean;
  files: Array<{ name: string; bytes: number; sha256: string }>;
} | null;

export function GameDesk({
  game,
  listings,
  store,
  cover,
  board,
  developer,
  creator,
  held,
  signedIn,
  canComment,
  viewer,
  pin,
  claims = [],
}: {
  game: Press["games"][number];
  listings: Press["listings"];
  store: StorePage | null;
  cover: string | null;
  board: Board;
  developer: string;
  creator: boolean;
  held: number[];
  signedIn: boolean;
  canComment: boolean;
  viewer: string;
  pin: Pin;
  claims?: Array<{ id: string; end: string }>;
}) {
  const router = useRouter();
  const wallet = useWallet();
  const actor = wallet.connected?.address ? paymentOf(wallet.connected.address) : viewer.toLowerCase();
  const mine = (seller: string) => actor !== "" && seller.toLowerCase() === actor;
  const actingCreator = actor !== "" && actor === game.owner.toLowerCase();
  const showHeld = !wallet.connected?.address || paymentOf(wallet.connected.address) === viewer.toLowerCase();
  const pageShots = board.page?.shots ?? [];
  const shots = pageShots.length > 0 ? pageShots : (store?.shots ?? []);
  const video = board.page?.video || store?.video || "";
  const [shot, setShot] = useState(0);
  const [showVideo, setShowVideo] = useState(Boolean(video));
  const [comment, setComment] = useState("");
  const [headline, setHeadline] = useState(board.page?.headline || store?.headline || "");
  const [about, setAbout] = useState(board.page?.about || store?.about || "");
  const [shotRows, setShotRows] = useState(shots);
  const [videoUrl, setVideoUrl] = useState(video);
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState<Quote>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sign, setSign] = useState<{ title: string; lines: string[]; body: Record<string, string> } | null>(null);
  const buyable = listings.filter((listing) => !mine(listing.seller));
  const pulpOffers = buyable.filter((listing) => listing.currency === "pulp").sort((a, b) => Number(a.price) - Number(b.price));
  const adaOffers = buyable.filter((listing) => listing.currency === "ada").sort((a, b) => Number(a.price) - Number(b.price));
  const offer = pulpOffers[0] ?? adaOffers[0];
  const left = BigInt(game.maxCopies) - BigInt(game.minted);
  const total = board.up + board.down;
  const pct = total === 0 ? 0 : Math.round((board.up / total) * 100);
  const tone = board.label.includes("Negative") ? "text-pink" : board.label === "Mixed" || board.label === "No user reviews" ? "text-muted" : "text-steam";

  function clock(ms: string): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "at the recorded end";
  return new Date(n).toISOString().replace(".000Z", " UTC").replace("T", " ");
}

function money(listing: { price: string; currency: string }) {
    return listing.currency === "ada" ? `${(Number(listing.price) / 1_000_000).toLocaleString("en-US")} ADA` : `${pulp(listing.price)} PULP`;
  }

  async function uploadMedia(file: File, asVideo: boolean) {
    const body = new FormData();
    body.set("hash", game.hash);
    body.set("file", file);
    const response = await fetch("/api/gallery", { method: "POST", body });
    const payload = (await response.json()) as { ok?: boolean; src?: string; title?: string };
    if (!response.ok || !payload.src) {
      setResult({ ok: false, title: payload.title ?? "The file was not saved.", lines: [] });
      return;
    }
    if (asVideo) {
      setVideoUrl(payload.src);
      return;
    }
    if (shotRows.length >= 8) {
      setResult({ ok: false, title: "The gallery already has eight images.", lines: [] });
      return;
    }
    const next = [...shotRows, { src: payload.src, caption: file.name.replace(/\.[^.]+$/, "") }];
    setShotRows(next);
    await community({ action: "page", headline, about, shots: next, video: videoUrl });
  }

  async function placeShot(index: number, to: number) {
    if (to < 0 || to >= shotRows.length || to === index) return;
    const next = shotRows.slice();
    const [item] = next.splice(index, 1);
    next.splice(to, 0, item);
    setShotRows(next);
    await community({ action: "page", headline, about, shots: next, video: videoUrl });
  }

  async function removeShot(index: number) {
    const next = shotRows.filter((_, itemIndex) => itemIndex !== index);
    setShotRows(next);
    await community({ action: "page", headline, about, shots: next, video: videoUrl });
  }

  async function community(body: Record<string, unknown>) {
    const response = await fetch("/api/community", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hash: game.hash, ...body }),
    });
    const payload = (await response.json()) as { ok?: boolean; title?: string };
    if (payload.ok === false) setResult({ ok: false, title: payload.title ?? "That did not save.", lines: [] });
    else setResult(null);
    router.refresh();
  }

  async function submitSign() {
    if (!sign) return;
    setBusy("sign");
    setResult(null);
    try {
      let payload: Quote;
      if (wallet.chain === "mainnet" && sign.body.step === "votea-fulfill") {
        payload = await submitChain(wallet, { action: "mint-and-list", contentHash: game.hash, price: "60" });
      } else if (wallet.chain === "mainnet" && sign.body.step === "votea-cancel") {
        payload = await submitChain(wallet, { action: "cancel-listing", contentHash: game.hash, edition: sign.body.edition });
      } else if (wallet.chain === "mainnet" && sign.body.step === "votea-buy") {
        payload = await submitChain(wallet, { action: "buy-listing", contentHash: sign.body.hash || game.hash, edition: sign.body.edition });
      } else {
        const response = await fetch("/api/pipeline", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(sign.body),
        });
        payload = (await response.json()) as Quote;
      }
      setResult(payload);
      if (payload?.ok && sign.body.step === "votea-fulfill") await community({ action: "clear" });
      if (payload?.ok) {
        await wallet.refresh();
        router.refresh();
      }
    } catch (caught) {
      setResult({ ok: false, title: "The signature did not finish.", lines: [caught instanceof Error ? caught.message : "The request failed."] });
    } finally {
      setBusy(null);
      setSign(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-md bg-black shadow-[0_0_0_1px_rgba(102,192,244,0.35),0_24px_50px_rgba(0,0,0,0.45)]">
        {cover ? <img src={cover} alt="" className="h-72 w-full object-cover opacity-50 md:h-80" /> : <div className="h-48 bg-panel-2" />}
        <div className="absolute inset-0 bg-gradient-to-r from-[#0b1219] via-[#0b1219]/80 to-transparent" />
        <div className="absolute inset-0 flex flex-col justify-end p-6">
          <p className={`text-sm font-semibold ${tone}`}>{board.label}{total > 0 ? ` · ${pct}% of ${total}` : ""}</p>
          <h1 className="mt-1 text-4xl font-semibold text-white">{game.title}</h1>
          <p className="mt-2 text-sm text-body">{board.page?.headline || store?.headline || "A numbered key on this press."}</p>
          <p className="mt-2 text-sm text-steam">By {developer}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {(store?.tags ?? ["Cardano", "Key"]).map((tag) => (
              <span key={tag} className="rounded-sm bg-white/10 px-2 py-1 text-[11px] tracking-wide text-steam uppercase">{tag}</span>
            ))}
            <EditionChips game={game} listings={listings} />
          </div>
        </div>
      </section>

      {claims.length > 0 && !game.delisted ? (
        <div className="rounded-md border border-pink/40 bg-pink/10 px-4 py-3 text-sm leading-6 text-body">
          <p>A copyright jury is open on this game. This is not a legal proceeding. It only facilitates removal of copyrighted material from the platform. Mint and sale stay open unless a majority of the jurors who vote choose to delist it.</p>
          <ul className="mt-2 space-y-1">
            {claims.map((claim) => (
              <li key={claim.id}>
                Proposal {claim.id} would take effect {clock(claim.end)}.{" "}
                <a className="text-steam" href={`/dao?tab=copyright#claim-${claim.id}`}>Read the claim</a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {game.delisted ? (
        <p className="rounded-md border border-pink/40 bg-pink/10 px-4 py-3 text-sm leading-6 text-body">
          This record is delisted. That delist is not a legal proceeding. It only removes the record from new mints and sales on the platform. Keys already held stay in their wallets.
          {claims.length > 0 ? ` Another claim is still open and would finish ${claims.map((claim) => clock(claim.end)).join(", ")}.` : ""}
        </p>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <div className="overflow-hidden rounded-sm bg-black shadow-[0_0_0_1px_rgba(255,255,255,0.08)]">
            {showVideo && video ? (
              <video src={video} className="aspect-video w-full bg-black" controls poster={cover ?? undefined} />
            ) : shots[shot] ? (
              <img src={shots[shot].src} alt={shots[shot].caption} className="aspect-video w-full object-cover" />
            ) : (
              <div className="grid aspect-video place-items-center text-sm text-muted">No gallery on this record.</div>
            )}
          </div>
          {shots.length > 0 ? (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {video ? (
                <button type="button" onClick={() => setShowVideo(true)} className={`h-16 w-28 shrink-0 rounded-sm bg-panel text-xs text-white ${showVideo ? "outline outline-2 outline-white" : ""}`}>
                  Preview
                </button>
              ) : null}
              {shots.map((item, index) => (
                <button key={item.src} type="button" onClick={() => { setShowVideo(false); setShot(index); }} className={`h-16 w-28 shrink-0 overflow-hidden rounded-sm ${!showVideo && shot === index ? "outline outline-2 outline-white" : ""}`}>
                  <img src={item.src} alt={item.caption} className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          ) : null}
          <section className="space-y-3 rounded-md bg-panel px-4 py-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-white">About</h2>
              {creator ? (
                <button type="button" className="text-sm text-steam" onClick={() => setEditing((value) => !value)}>
                  {editing ? "Close editor" : "Edit page and gallery"}
                </button>
              ) : null}
            </div>
            <p className="text-sm leading-relaxed text-body">{board.page?.about || store?.about || "The on-chain record stores the title and the package hash. The gallery is this desk's page for that hash."}</p>
            {editing ? (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void community({ action: "page", headline, about, shots: shotRows, video: videoUrl });
                  setEditing(false);
                }}
              >
                <input value={headline} onChange={(event) => setHeadline(event.target.value)} className="w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" aria-label="Headline" />
                <textarea value={about} onChange={(event) => setAbout(event.target.value)} rows={5} className="w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" aria-label="About this game" />
                <div className="space-y-2 rounded-md bg-black/30 p-3">
                  <p className="text-sm font-semibold text-white">Gallery</p>
                  <p className="text-xs leading-relaxed text-muted">The first image is the one shown on the market, the featured hero, and the collection card. A new image is added at the end, so the first image you add stays that cover until you move another one there. Moving or removing an image saves that choice. Up to eight images and one preview video.</p>
                  {shotRows.map((row, index) => (
                    <div key={`${row.src}-${index}`} className="grid grid-cols-[72px_minmax(0,1fr)] items-start gap-2">
                      <img src={row.src} alt="" className="h-12 w-[72px] rounded-sm object-cover" />
                      <div className="min-w-0 space-y-1">
                        <input value={row.caption} onChange={(event) => setShotRows((rows) => rows.map((item, itemIndex) => itemIndex === index ? { ...item, caption: event.target.value } : item))} className="w-full rounded-md border border-line bg-panel-2 px-2 py-1 text-sm text-white" aria-label="Caption" />
                        <div className="flex flex-wrap gap-2">
                          {index === 0 ? (
                            <span className="text-xs text-steam">Shown on the market</span>
                          ) : (
                            <button type="button" className="text-xs text-steam" onClick={() => void placeShot(index, 0)}>Show on the market</button>
                          )}
                          <button type="button" className="text-xs text-body disabled:opacity-40" disabled={index === 0} onClick={() => void placeShot(index, index - 1)}>Up</button>
                          <button type="button" className="text-xs text-body disabled:opacity-40" disabled={index === shotRows.length - 1} onClick={() => void placeShot(index, index + 1)}>Down</button>
                          <button type="button" className="text-xs text-pink" onClick={() => void removeShot(index)}>Remove</button>
                        </div>
                      </div>
                    </div>
                  ))}
                  <label className="block text-xs text-muted">
                    Add image
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="mt-1 block w-full text-xs text-body"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (file) void uploadMedia(file, false);
                      }}
                    />
                  </label>
                  <label className="block text-xs text-muted">
                    Preview video
                    <input value={videoUrl} onChange={(event) => setVideoUrl(event.target.value)} className="mt-1 w-full rounded-md border border-line bg-panel-2 px-2 py-1 text-xs text-white" aria-label="Preview video" />
                    <input
                      type="file"
                      accept="video/mp4"
                      className="mt-1 block w-full text-xs text-body"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (file) void uploadMedia(file, true);
                      }}
                    />
                  </label>
                </div>
                <button type="submit" className={btnPrimary()}>Save page</button>
              </form>
            ) : null}
          </section>
        </div>

        <aside className="buy-box space-y-3 p-4 lg:sticky lg:top-24">
          {game.delisted ? (
            <p className="text-sm text-body">Sales on this record are closed. A key you already hold is still yours.</p>
          ) : (
          <>
          <p className="text-xs tracking-wide text-muted uppercase">Buy a key</p>
          <p className="text-3xl font-semibold text-white">{offer ? money(offer) : `${pulp(game.mintPrice)} PULP`}</p>
          <p className="text-sm text-body">{offer ? `Edition ${offer.edition} is the next copy you can buy. Every other copy is in the list below.` : "No other wallet is listing a copy right now."}</p>
          <p className="text-sm text-muted">{count(game.minted)} of {count(game.maxCopies)} minted · {count(left)} still allowed · royalty {game.royaltyBps / 100}%</p>
          {showHeld && held.length > 0 ? <p className="text-sm text-steam">You hold edition {held.join(", ")}. Another copy can still be bought.</p> : null}
          {offer && signedIn ? (
            <button
              type="button"
              className="w-full rounded-sm bg-gradient-to-b from-[#a4d007] to-[#4c6b22] px-4 py-3 text-sm font-semibold text-[#e8ffb0]"
              onClick={() =>
                setSign({
                  title: `Buy edition ${offer.edition}`,
                  lines: [`Sign a ${wallet.chain === "mainnet" ? "mainnet" : "devnet"} purchase of edition ${offer.edition} for ${money(offer)}.`, "The connected wallet pays. The key lands on that address. Owning one copy does not block the next."],
                  body: { step: "votea-buy", edition: offer.edition, currency: offer.currency, hash: game.hash },
                })
              }
            >
              Buy with {offer.currency === "ada" ? "ADA" : "PULP"}
            </button>
          ) : (
            <p className="text-sm text-muted">{signedIn ? "Copies you listed yourself use Cancel in the list below." : "Sign in to buy a listed key."}</p>
          )}
          {actingCreator ? (
            <button
              type="button"
              className="w-full rounded-sm bg-[#3d4450] px-4 py-2.5 text-sm font-semibold text-white"
              onClick={() =>
                setSign({
                  title: "Request key",
                  lines: board.requests.length > 0
                    ? [`${board.requests.length} player${board.requests.length === 1 ? "" : "s"} asked for more keys.`, "The connected wallet pays the mint price in PULP. The network fee is ADA. The new edition is listed for 60 PULP."]
                    : ["The connected wallet pays the mint price in PULP. The network fee is ADA. The new edition is listed for 60 PULP."],
                  body: { step: "votea-fulfill" },
                })
              }
            >
              Request key{board.requests.length > 0 ? ` · ${board.requests.length}` : ""}
            </button>
          ) : signedIn ? (
            <button type="button" disabled={board.asked} className="w-full rounded-sm bg-white/10 px-4 py-2 text-sm text-white disabled:opacity-50" onClick={() => void community({ action: "request" })}>
              {board.asked ? "Request sent to the maker" : "Ask the maker for a key"}
            </button>
          ) : null}
          {actingCreator && board.requests.length > 0 ? (
            <ul className="space-y-1 text-xs text-muted">
              {board.requests.map((item) => (
                <li key={item.id}>{item.name} asked for another key.</li>
              ))}
            </ul>
          ) : null}
          </>
          )}
        </aside>
      </div>

      <section className="overflow-hidden rounded-md bg-panel">
        <h2 className="border-b border-white/5 px-4 py-3 text-sm font-semibold text-white">Keys on the market</h2>
        {listings.length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted">No key for this game is listed.</p>
        ) : (
          <ul>
            {listings.map((listing) => (
              <li key={listing.tx} className="flex flex-wrap items-center justify-between gap-3 border-t border-white/5 px-4 py-3 text-sm">
                <div>
                  <p className="font-medium text-white">Edition {listing.edition}</p>
                  <p className="text-xs text-muted">Seller {short(listing.seller)}{mine(listing.seller) ? " · your listing" : ""}</p>
                </div>
                <div className="flex items-center gap-3">
                  <p className="font-semibold text-white">{money(listing)}</p>
                  {mine(listing.seller) ? (
                    <button
                      type="button"
                      className="rounded-sm bg-white/10 px-3 py-1.5 text-xs text-white"
                      onClick={() =>
                        setSign({
                          title: `Cancel edition ${listing.edition}`,
                          lines: ["Signing returns this key to the connected wallet and takes it off the market."],
                          body: { step: "votea-cancel", edition: listing.edition, hash: game.hash },
                        })
                      }
                    >
                      Cancel listing
                    </button>
                  ) : game.delisted ? (
                    <span className="text-xs text-muted">Sales are closed</span>
                  ) : signedIn ? (
                    <button
                      type="button"
                      className="rounded-sm bg-gradient-to-b from-[#a4d007] to-[#4c6b22] px-3 py-1.5 text-xs font-semibold text-[#e8ffb0]"
                      onClick={() =>
                        setSign({
                          title: `Buy edition ${listing.edition}`,
                          lines: [`Sign a purchase of edition ${listing.edition} for ${money(listing)}.`, "You can buy as many editions as are listed by other wallets."],
                          body: { step: "votea-buy", edition: listing.edition, currency: listing.currency, hash: game.hash },
                        })
                      }
                    >
                      Buy with {listing.currency === "ada" ? "ADA" : "PULP"}
                    </button>
                  ) : (
                    <span className="text-xs text-muted">Sign in to buy</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-4 rounded-md bg-[#1b2838] p-4 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.04)] md:grid-cols-[220px_minmax(0,1fr)]">
        <div>
          <p className={`text-2xl font-semibold ${tone}`}>{board.label}</p>
          <p className="mt-1 text-sm text-muted">{total === 0 ? "Owners have not rated this yet." : `${board.up} positive · ${board.down} negative`}</p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/40">
            <div className="h-full bg-steam" style={{ width: `${pct}%` }} />
          </div>
          {held.length > 0 ? (
            <div className="mt-4 flex gap-2">
              <button type="button" className={btnPrimary()} onClick={() => void community({ action: "rate", up: true })}>Recommend</button>
              <button type="button" className="rounded-md bg-white/10 px-3 py-2 text-sm text-white" onClick={() => void community({ action: "rate", up: false })}>Not for me</button>
            </div>
          ) : (
            <p className="mt-3 text-xs text-muted">A rating is saved only for a wallet that holds a key.</p>
          )}
          {board.mine !== null ? <p className="mt-2 text-xs text-steam">Your rating is {board.mine ? "positive" : "negative"}.</p> : null}
        </div>
        <div className="space-y-3">
          {board.comments.length === 0 ? <p className="text-sm text-muted">No comments yet.</p> : null}
          {board.comments.map((item) => (
            <article key={item.id} className="rounded-md bg-black/25 px-3 py-3">
              <p className="text-sm font-semibold text-white">{item.name}</p>
              <p className="mt-1 text-sm leading-relaxed text-body">{item.body}</p>
            </article>
          ))}
          {canComment ? (
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void community({ action: "comment", body: comment });
                setComment("");
              }}
            >
              <input value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Write a comment" className="min-w-0 flex-1 rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" />
              <button type="submit" className={btnPrimary()}>Post</button>
            </form>
          ) : (
            <p className="text-sm text-muted">{signedIn ? "Create an account to comment." : "Sign in to comment."}</p>
          )}
        </div>
      </section>

      <section id="download" className="space-y-2 rounded-md bg-panel px-4 py-4 text-sm">
        <h2 className="text-sm font-semibold text-white">Download check</h2>
        <p className="break-all font-mono text-xs text-muted">On-chain {game.hash}</p>
        {pin ? (
          <>
            <p className="text-body">{pin.match ? "The scanned zip hash matches this record." : "The pin does not match this record."}</p>
            <p className="text-xs text-muted">{pin.bytes.toLocaleString("en-US")} bytes · {pin.scanned ? "Scanned clean" : "Scan not recorded"}{pin.encrypted ? " · Encrypted on IPFS" : ""}</p>
            <ul className="space-y-1">
              {pin.files.map((file) => (
                <li key={file.name} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-white">{file.name}</span>
                  {held.length > 0 ? (
                    <KeyDownload hash={game.hash} name={file.name} className="text-steam" />
                  ) : (
                    <span className="font-mono text-[11px] text-muted">{file.sha256.slice(0, 16)}…</span>
                  )}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-muted">This record has no pin yet. Publish scans the zip, encrypts it, and pins it before a key can open it.</p>
        )}
      </section>

      {sign ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4">
          <div className="w-full max-w-md space-y-3 rounded-md bg-header p-5 shadow-[0_0_0_1px_rgba(102,192,244,0.4)]">
            <h2 className="text-lg font-semibold text-white">{sign.title}</h2>
            {sign.lines.map((line) => (
              <p key={line} className="text-sm leading-relaxed text-body">{line}</p>
            ))}
            <div className="flex gap-2">
              <button type="button" disabled={busy !== null} className={btnPrimary()} onClick={() => void submitSign()}>{busy ? "Signing…" : "Sign"}</button>
              <button type="button" className="rounded-md px-4 py-2 text-sm text-muted" onClick={() => setSign(null)}>Cancel</button>
            </div>
          </div>
        </div>
      ) : null}
      <Result value={result} />
      <Link href="/market" className="inline-block text-sm text-steam">Back to market</Link>
    </div>
  );
}
