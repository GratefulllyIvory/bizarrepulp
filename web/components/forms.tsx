"use client";

import { resolvePaymentKeyHash } from "@meshsdk/core";
import { useRouter } from "next/navigation";
import { keyName, MAINNET_PAYEE_ADDRESS } from "bizarrepulp-off-chain/desk";
import { useState } from "react";

import { submitChain } from "@/lib/chain-client";
import { DAEGON_PACKAGE } from "@/lib/daegon-package";
import { ada, pulp as formatPulp } from "@/lib/format";
import { mintPriceProblem } from "@/lib/mint";
import type { Press } from "@/lib/types";

import { Pipeline } from "./pipeline";
import { ask, btnGhost, btnPrimary, Card, Field, fieldClass, Result } from "./ui";
import { FundsLine, useWallet } from "./wallet";

type Quote = { ok: boolean; title: string; lines: string[] } | null;

export function FreePulp({ press }: { press: Press }) {
  const router = useRouter();
  const wallet = useWallet();
  const [claimQuote, setClaimQuote] = useState<Quote>(null);
  const [busy, setBusy] = useState(false);
  const protocol = press.protocol;

  async function claim() {
    setBusy(true);
    setClaimQuote(null);
    try {
      if (wallet.chain === "mainnet") {
        if (!wallet.connected || wallet.connected.networkId !== 1) {
          setClaimQuote({ ok: false, title: "Connect a mainnet wallet.", lines: ["The claim is signed in that wallet."] });
          return;
        }
        const payload = await submitChain(wallet, { action: "claim" });
        setClaimQuote(payload);
        if (payload.ok) {
          await wallet.refresh();
          router.refresh();
        }
        return;
      }
      const response = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: "claim" }),
      });
      const payload = (await response.json()) as Quote;
      setClaimQuote(payload);
      if (payload?.ok) {
        await wallet.refresh();
        router.refresh();
      }
    } catch (caught) {
      setClaimQuote({ ok: false, title: "The claim did not finish.", lines: [caught instanceof Error ? caught.message : "The request failed."] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card kicker="Profile · Free PULP" title="First claim, once">
      <p className="text-sm leading-relaxed text-body">
        {protocol
          ? `This account can claim ${formatPulp(protocol.freeClaimAmount)} PULP once. Claims are ${protocol.claimsEnabled ? "open" : "closed"}. ${protocol.claimedCount.toLocaleString("en-US")} keys have already claimed. The connected mainnet wallet signs the claim.`
          : "The press is not loaded yet."}
      </p>
      <p className="text-sm leading-relaxed text-body">
        That PULP comes from the 3,000,000 free-claim allocation. When that allocation runs out, nothing is added to it.
      </p>
      <button type="button" className={btnPrimary()} disabled={busy} onClick={() => void claim()}>
        {busy ? "Signing…" : "Claim free PULP"}
      </button>
      <Result value={claimQuote} />
    </Card>
  );
}

export function DeskForms({ press }: { press: Press }) {
  const router = useRouter();
  const wallet = useWallet();
  const [pulpAmount, setPulpAmount] = useState("100");
  const [buyQuote, setBuyQuote] = useState<Quote>(null);
  const [busy, setBusy] = useState(false);
  const protocol = press.protocol;

  async function buy() {
    setBusy(true);
    setBuyQuote(null);
    try {
      if (wallet.chain === "mainnet") {
        if (!wallet.connected || wallet.connected.networkId !== 1) {
          setBuyQuote({ ok: false, title: "Connect a mainnet wallet.", lines: ["The purchase is signed in that wallet."] });
          return;
        }
        const payload = await submitChain(wallet, { action: "buy-pulp", pulp: pulpAmount });
        setBuyQuote(payload);
        if (payload.ok) {
          await wallet.refresh();
          router.refresh();
        }
        return;
      }
      const response = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: "buy-pulp", pulp: pulpAmount }),
      });
      const payload = (await response.json()) as Quote;
      setBuyQuote(payload);
      if (payload?.ok) {
        await wallet.refresh();
        router.refresh();
      }
    } catch (caught) {
      setBuyQuote({ ok: false, title: "The purchase did not finish.", lines: [caught instanceof Error ? caught.message : "The request failed."] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6">
      <Card kicker="Floor" title="Buy PULP">
        <FundsLine />
        <p className="text-sm leading-relaxed text-body">
          The floor is 100 PULP for 1 ADA. Enter a whole number of PULP. The schedule pairs the first 100,000 ADA of purchases with 10,000,000 PULP set aside from stake and locks that pair in the pool. ADA after that is paid to the mainnet payee below, in the same transaction. The connected wallet signs the purchase.
        </p>
        <p className="font-mono text-[11px] break-all text-muted">Mainnet payee {MAINNET_PAYEE_ADDRESS}</p>
        {protocol ? (
          <p className="font-mono text-[11px] break-all text-muted">This press pays key {protocol.purchasablePkh}.</p>
        ) : null}
        <Field label="PULP to buy">
          <input className={fieldClass} inputMode="numeric" value={pulpAmount} onChange={(event) => setPulpAmount(event.target.value)} />
        </Field>
        <button type="button" className={btnPrimary()} disabled={busy} onClick={() => void buy()}>
          {busy ? "Signing…" : "Buy PULP"}
        </button>
        <Result value={buyQuote} />
      </Card>
    </div>
  );
}

function TokenPill({
  value,
  onChange,
}: {
  value: "ada" | "pulp";
  onChange: (next: "ada" | "pulp") => void;
}) {
  return (
    <select
      aria-label="Token"
      value={value}
      onChange={(event) => onChange(event.target.value === "pulp" ? "pulp" : "ada")}
      className="rounded-full bg-[#2c2f36] px-3 py-1.5 text-sm font-semibold text-white"
    >
      <option value="ada">ADA</option>
      <option value="pulp">PULP</option>
    </select>
  );
}

export function SwapDesk({ press }: { press: Press }) {
  const [tab, setTab] = useState<"swap" | "stake">("stake");
  const [side, setSide] = useState<"ada" | "pulp">("ada");
  const [amount, setAmount] = useState("1");
  const [slippage, setSlippage] = useState("1");
  const [mode, setMode] = useState<"add" | "remove">("add");
  const [adaLock, setAdaLock] = useState("");
  const [pulpLock, setPulpLock] = useState("");
  const [shareAmount, setShareAmount] = useState("");
  const [swapQuote, setSwapQuote] = useState<Quote>(null);
  const [liqQuote, setLiqQuote] = useState<Quote>(null);
  const pool = press.protocol?.buckets;
  const floor = press.protocol?.pulpPerAda ?? "100";
  const spot =
    pool && BigInt(pool.poolLovelace) > 0n
      ? ((BigInt(pool.poolPulp) * 1_000_000n) / BigInt(pool.poolLovelace)).toLocaleString("en-US")
      : "—";
  const shares = pool?.lpSupply;
  const receive = side === "ada" ? "PULP" : "ADA";
  const rewardSplit = press.protocol ? `${press.protocol.spentRewards} of ${press.protocol.spentDen}` : "1 of 6";
  const rewardWallet = formatPulp(pool?.rewardReserve ?? "0");

  return (
    <section className="rounded-3xl border border-white/10 bg-[#131313] p-2 text-white shadow-[0_12px_40px_rgba(0,0,0,0.35)]">
      <div className="px-3 pt-2">
        <FundsLine className="text-[#d6d6d6]" />
      </div>
      <header className="flex items-center justify-between px-3 py-2">
        <div className="flex gap-1">
          {(["stake", "swap"] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              onClick={() => setTab(choice)}
              className={`rounded-full px-3 py-1 text-sm font-medium capitalize ${tab === choice ? "bg-white/10 text-white" : "text-[#9b9b9b]"}`}
            >
              {choice}
            </button>
          ))}
        </div>
        {tab === "swap" ? (
          <label className="flex items-center gap-2 text-xs text-[#9b9b9b]">
            Slippage
            <input
              aria-label="Slippage percent"
              value={slippage}
              onChange={(event) => setSlippage(event.target.value)}
              className="w-12 rounded-md bg-[#1b1b1b] px-2 py-1 text-right text-white"
            />
            %
          </label>
        ) : null}
      </header>

      {tab === "swap" ? (
        <div className="space-y-1 px-1 pb-2">
          <div className="rounded-2xl bg-[#1b1b1b] px-4 py-4">
            <p className="text-sm text-[#9b9b9b]">You pay</p>
            <div className="mt-2 flex items-center gap-3">
              <input
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className="w-full bg-transparent text-4xl font-medium text-white outline-none"
                inputMode="decimal"
              />
              <TokenPill value={side} onChange={setSide} />
            </div>
          </div>
          <div className="relative z-10 -my-3 flex justify-center">
            <button
              type="button"
              aria-label="Switch pay token"
              onClick={() => setSide((current) => (current === "ada" ? "pulp" : "ada"))}
              className="grid h-9 w-9 place-items-center rounded-xl border-4 border-[#131313] bg-[#1b1b1b] text-lg text-[#9b9b9b]"
            >
              ↓
            </button>
          </div>
          <div className="rounded-2xl bg-[#1b1b1b] px-4 py-4">
            <p className="text-sm text-[#9b9b9b]">You receive</p>
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="text-4xl font-medium text-[#5e5e5e]">{receive}</p>
              <span className="rounded-full bg-[#2c2f36] px-3 py-1.5 text-sm font-semibold">{receive}</span>
            </div>
            <p className="mt-2 text-xs text-[#9b9b9b]">The amount is in the quote. This button does not submit a swap.</p>
          </div>
          <button
            type="button"
            className="mt-2 w-full rounded-2xl bg-pink py-4 text-lg font-semibold text-white"
            onClick={() => void ask({ action: "swap", side, amount, slippage }).then(setSwapQuote)}
          >
            Quote swap
          </button>
          <div className="space-y-1 px-2 pt-2 text-xs text-[#9b9b9b]">
            <p>Floor {floor} PULP per ADA · spot {spot} PULP per ADA</p>
            <p>
              {pool?.seeded
                ? `Reserves ${formatPulp(pool.poolPulp)} PULP and ${ada(pool.poolLovelace)} ADA · ${formatPulp(pool.lpSupply)} LP`
                : "The pool is not seeded yet. Purchases fill it before swaps open."}
            </p>
          </div>
          <Result value={swapQuote} />
        </div>
      ) : (
        <div className="space-y-3 px-2 pb-3">
          <p className="px-2 text-sm leading-relaxed text-[#9b9b9b]">
            Enter the ADA and the PULP to lock. That pair is your stake, and it has to match the pool. Each quarter vests 6.60% of the unvested rewards wallet to redeemable LP, split by the tokens held. The locked base is not paid. Spent PULP replenishes that wallet at {rewardSplit}. The wallet holds {rewardWallet} PULP. A copyright juror who votes is paid 100 PULP from the unvested balance when it can cover every juror who voted on that claim. Platform juror pay pauses when that wallet is at or below 100,000,000 PULP and returns only after it is above 200,000,000 PULP. While it is paused, a juror is paid only the PULP the accuser locked.
          </p>
          <div className="flex gap-2 px-2">
            {(["add", "remove"] as const).map((choice) => (
              <button
                key={choice}
                type="button"
                onClick={() => setMode(choice)}
                className={`rounded-full px-3 py-1 text-sm capitalize ${mode === choice ? "bg-white/10 text-white" : "text-[#9b9b9b]"}`}
              >
                {choice === "add" ? "Lock" : "Unlock"}
              </button>
            ))}
          </div>
          {mode === "add" ? (
            <div className="space-y-1">
              <div className="rounded-2xl bg-[#1b1b1b] px-4 py-4">
                <p className="text-sm text-[#9b9b9b]">ADA to lock</p>
                <input
                  aria-label="ADA to lock"
                  value={adaLock}
                  onChange={(event) => setAdaLock(event.target.value)}
                  placeholder="0"
                  inputMode="decimal"
                  className="mt-2 w-full bg-transparent text-4xl font-medium text-white outline-none"
                />
              </div>
              <div className="rounded-2xl bg-[#1b1b1b] px-4 py-4">
                <p className="text-sm text-[#9b9b9b]">PULP to lock</p>
                <input
                  aria-label="PULP to lock"
                  value={pulpLock}
                  onChange={(event) => setPulpLock(event.target.value)}
                  placeholder="0"
                  inputMode="numeric"
                  className="mt-2 w-full bg-transparent text-4xl font-medium text-white outline-none"
                />
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#1b1b1b] px-4 py-4">
              <p className="text-sm text-[#9b9b9b]">LP shares to unlock</p>
              <input
                aria-label="LP shares to unlock"
                value={shareAmount}
                onChange={(event) => setShareAmount(event.target.value)}
                placeholder="0"
                inputMode="numeric"
                className="mt-2 w-full bg-transparent text-4xl font-medium text-white outline-none"
              />
            </div>
          )}
          <p className="px-2 text-xs text-[#9b9b9b]">
            Shares recorded on the pool: {shares ? formatPulp(shares) : "0"}. The locked base stays in the pool. This quote does not move a position.
          </p>
          <button
            type="button"
            className="w-full rounded-2xl bg-pink py-4 text-lg font-semibold text-white"
            onClick={() =>
              void ask({
                action: "liquidity",
                mode,
                amount: mode === "add" ? adaLock : shareAmount,
                pulp: pulpLock,
              }).then(setLiqQuote)
            }
          >
            {mode === "add" ? "Quote stake" : "Quote unlock"}
          </button>
          <Result value={liqQuote} />
        </div>
      )}
    </section>
  );
}

export function PublishForm({ press }: { press: Press }) {
  const wallet = useWallet();
  const mainnet = wallet.chain === "mainnet";
  const [acknowledged, setAcknowledged] = useState(false);
  const [title, setTitle] = useState(mainnet ? "" : DAEGON_PACKAGE.title);
  const [hash, setHash] = useState(mainnet ? "" : DAEGON_PACKAGE.packageHash);
  const [copies, setCopies] = useState("100");
  const [price, setPrice] = useState("6");
  const [royalty, setRoyalty] = useState("5");
  const [allowAda, setAllowAda] = useState(true);
  const [allowPulp, setAllowPulp] = useState(false);
  const [address, setAddress] = useState("");
  const [result, setResult] = useState<Quote>(null);
  const min = press.protocol ? press.protocol.royaltyMinBps / 100 : 0;
  const max = press.protocol ? press.protocol.royaltyMaxBps / 100 : 49;
  const den = press.protocol?.spentDen ?? "6";

  function rejectMint(): boolean {
    const problem = mintPriceProblem(price, den);
    if (!problem) return false;
    setResult({ ok: false, title: problem, lines: ["The check is the mint price modulo 6. A remainder other than 0 is refused."] });
    return true;
  }

  async function rejectUnscanned(): Promise<boolean> {
    const wanted = hash.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(wanted)) {
      setResult({
        ok: false,
        title: "Pin the zip first.",
        lines: ["The package hash is the SHA-256 the desk prints after a clean scan."],
      });
      return true;
    }
    try {
      const response = await fetch(`/api/pin?hash=${wanted}`);
      const body = (await response.json()) as { ok?: boolean; title?: string };
      if (body.ok) return false;
      setResult({
        ok: false,
        title: body.title || "This hash has no clean scan on the desk.",
        lines: ["Upload the zip on this page. The desk scans it before it keeps the pin."],
      });
      return true;
    } catch {
      setResult({ ok: false, title: "The desk could not confirm the scan.", lines: [] });
      return true;
    }
  }

  return (
    <div className="space-y-6">
      <Pipeline />
      <section className="rounded-xl border border-pink/40 bg-[#2a1220] px-5 py-5 text-body">
        <p className="text-[11px] font-semibold tracking-wide text-pink uppercase">Before you pin</p>
        <h2 className="mt-2 text-2xl font-semibold text-white">This package hash cannot be patched.</h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed">
          Once the package is pinned and the primary record is on-chain, that hash is the game. A bugfix, a balance change, or a missing file needs a new hash and a new set of keys. Players who hold the old key keep the old package.
        </p>
        <label className="mt-4 flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} />
          <span>I understand this package hash is permanent, and I have checked the build I am about to publish.</span>
        </label>
      </section>
      <Card kicker="05 · Primary record" title="Register an edition">
        {mainnet ? null : (
        <section className="rounded-lg border border-line bg-panel-2 px-4 py-3 text-sm">
          <p className="font-medium text-white">{DAEGON_PACKAGE.title}</p>
          <p className="mt-1 text-muted">
            {DAEGON_PACKAGE.editor} · {DAEGON_PACKAGE.preset} · {DAEGON_PACKAGE.architecture}. The hash below is SHA-256 of the sorted export manifest. It is not the pin, and this checker does not scan, pin, or mint.
          </p>
          {DAEGON_PACKAGE.files.length === 0 ? (
            <p className="mt-2 font-mono text-[11px] text-muted">Export files are not hashed yet.</p>
          ) : (
            <ul className="mt-2 space-y-1 font-mono text-[11px] text-muted">
              {DAEGON_PACKAGE.files.map((file) => (
                <li key={file.name}>
                  {file.name} · {file.bytes.toLocaleString("en-US")} bytes · {file.sha256}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 break-all font-mono text-[11px] text-steam">{DAEGON_PACKAGE.packageHash || DAEGON_PACKAGE.directory}</p>
        </section>
        )}
        <p className="text-sm leading-relaxed text-body">
          Upload the zip above before this form. The desk scans that zip, encrypts it, and pins the encrypted file on IPFS. The desk does not keep the encrypted file. The package hash is the SHA-256 of the plain zip. The developer pays the mint in PULP, so this field opens at 6, the minimum. Every mint price has to be a whole number of PULP that divides by 6 with no remainder. The protocol splits each mint into sixths — 3 purchasable, 1 to the DAO, 1 to stake, and 1 to rewards — so a price with a remainder cannot be recorded. Royalty is {min}% to {max}%, set here and kept. Register on mainnet asks the connected wallet to sign the game record.
        </p>
        <div className={`grid gap-4 ${acknowledged ? "" : "pointer-events-none opacity-40"}`}>
          <Field label="Title">
            <input className={fieldClass} value={title} onChange={(event) => setTitle(event.target.value)} />
          </Field>
          <Field label="Package hash">
            <input className={fieldClass} value={hash} onChange={(event) => setHash(event.target.value)} placeholder="even-length hex" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Max copies">
              <input className={fieldClass} value={copies} onChange={(event) => setCopies(event.target.value)} />
            </Field>
            <Field label="Mint price, PULP">
              <input className={fieldClass} value={price} onChange={(event) => setPrice(event.target.value)} />
            </Field>
            <Field label="Royalty percent">
              <input className={fieldClass} value={royalty} onChange={(event) => setRoyalty(event.target.value)} />
            </Field>
          </div>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={allowAda} onChange={(event) => setAllowAda(event.target.checked)} /> ADA
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={allowPulp} onChange={(event) => setAllowPulp(event.target.checked)} /> PULP
            </label>
          </div>
          <Field label="Royalty address">
            <input className={fieldClass} value={address} onChange={(event) => setAddress(event.target.value)} placeholder={mainnet ? "addr1…" : "addr_test1…"} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!acknowledged}
              className={btnGhost("disabled:opacity-40")}
              onClick={() => {
                if (rejectMint()) return;
                void rejectUnscanned().then((blocked) => {
                  if (blocked) return;
                  void ask({ action: "publish", acknowledged, title, hash, copies, price, royalty, allowAda, allowPulp, address }).then(setResult);
                });
              }}
            >
              Check this edition
            </button>
            <button
              type="button"
              disabled={!acknowledged}
              className={btnPrimary("disabled:opacity-40")}
              onClick={() => {
                if (rejectMint()) return;
                void rejectUnscanned().then((blocked) => {
                if (blocked) return;
                if (!wallet.connected || wallet.connected.networkId !== 1) {
                  setResult({ ok: false, title: "Connect a mainnet wallet.", lines: ["That wallet signs the game record."] });
                  return;
                }
                const bps = Number(royalty);
                if (!Number.isFinite(bps)) {
                  setResult({ ok: false, title: "Royalty percent is not a number.", lines: [] });
                  return;
                }
                void submitChain(wallet, {
                  action: "publish",
                  contentHash: hash,
                  title,
                  maxCopies: copies,
                  royaltyBps: String(Math.round(bps * 100)),
                  mintPrice: price,
                  allowAda,
                  allowPulp,
                  royaltyAddress: address || wallet.connected.address,
                }).then(setResult);
                });
              }}
            >
              Register on mainnet
            </button>
          </div>
        </div>
        <Result value={result} />
      </Card>
    </div>
  );
}

export function DaoForm({ press }: { press: Press }) {
  const [pulp, setPulp] = useState("0");
  const [ada, setAda] = useState("0");
  const [address, setAddress] = useState("");
  const [result, setResult] = useState<Quote>(null);
  return (
    <Card kicker="07 · Payout" title="Draft a quarter">
      <p className="text-sm leading-relaxed text-body">
        Every proposal names a PULP or ADA receiver. At least 20% of the quarter&apos;s opening DAO reserve has to move, and a payout cannot take the quarter past 40% of that opening reserve. On a new press, what is left of the 20% minimum goes entirely to the purchasable pool. This running press still splits that remainder evenly with the stake bucket. A proposal can raise the share of spent PULP that replenishes the purchasable pool, and it cannot cut that share below its opening 3 of 6. Cutting the liquidity-reward share has to be matched by at least the same rise in that purchasable share.
      </p>
      <Field label="PULP">
        <input className={fieldClass} value={pulp} onChange={(event) => setPulp(event.target.value)} />
      </Field>
      <Field label="ADA">
        <input className={fieldClass} value={ada} onChange={(event) => setAda(event.target.value)} />
      </Field>
      <Field label="Receiving address">
        <input className={fieldClass} value={address} onChange={(event) => setAddress(event.target.value)} placeholder="addr_test1…" />
      </Field>
      <button type="button" className={btnPrimary()} onClick={() => void ask({ action: "pay", pulp, ada, address }).then(setResult)}>
        Check this payout
      </button>
      <Result value={result} />
    </Card>
  );
}

function heldCopy(unit: string, policy: string, games: Press["games"]): { label: string; hash: string } | null {
  const name = unit.slice(policy.length);
  for (const game of games) {
    const minted = Number(game.minted);
    if (!Number.isSafeInteger(minted) || minted < 1 || minted > 400) continue;
    for (let edition = 1; edition <= minted; edition += 1) {
      if (keyName(game.hash, BigInt(edition)) === name) {
        return { label: `${game.title} · edition ${edition} of ${game.maxCopies} · royalty ${game.royaltyBps / 100}%`, hash: game.hash };
      }
    }
  }
  return null;
}

export function Holdings({ press }: { press: Press }) {
  const { connected, chain } = useWallet();
  const protocol = press.protocol;
  const pulpUnit = protocol ? `${protocol.pulpPolicy}50554c50` : "";
  const pulpAsset = connected?.balance.find((asset) => asset.unit === pulpUnit);
  const keys = connected && protocol ? connected.balance.filter((asset) => asset.unit.startsWith(protocol.keyPolicy) && asset.unit !== protocol.keyPolicy) : [];
  const lovelace = connected?.balance.find((asset) => asset.unit === "lovelace");
  let owner = "";
  if (connected) {
    try {
      owner = resolvePaymentKeyHash(connected.address);
    } catch {
      owner = "";
    }
  }
  const mine = owner ? press.games.filter((game) => game.owner === owner) : [];

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card kicker="02 · Wallet" title={connected ? connected.name : "No wallet"}>
        {connected ? (
          <div className="space-y-2 font-mono text-sm">
            <p className="break-all text-xs text-muted">{connected.address}</p>
            <p>{lovelace ? `${(Number(lovelace.quantity) / 1_000_000).toLocaleString("en-US")} ADA` : "0 ADA"}</p>
            <p>{pulpAsset ? `${formatPulp(pulpAsset.quantity)} PULP` : "0 PULP in this wallet"}</p>
            <p>
              {keys.length} key{keys.length === 1 ? "" : "s"} under the edition policy
            </p>
          </div>
        ) : (
          <p className="text-sm text-body">{chain === "mainnet" ? "Connect a mainnet wallet. This site does not hold a spend key." : "Connect the local test wallet from the header. It is a funded devnet key. Browser wallets do not see this Yano node. The free claim uses that payment key, once."}</p>
        )}
      </Card>
      <Card kicker="02 · Library" title="Keys in this wallet">
        {keys.length === 0 ? (
          <p className="text-sm text-body">No edition keys showed up in the connected balance.</p>
        ) : (
          <ul className="space-y-3">
            {keys.map((asset) => {
              const found = protocol ? heldCopy(asset.unit, protocol.keyPolicy, press.games) : null;
              return (
                <li key={asset.unit} className="border-t border-ink/10 pt-3 text-sm">
                  <p>{found?.label ?? "Key name does not match a live edition on this press."}</p>
                  {found ? (
                    <p className="mt-1"><a className="text-steam" href={`/market/${found.hash}`}>Open the game page to download this build.</a></p>
                  ) : (
                    <p className="mt-1 text-muted">This key has no game page on the press.</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card kicker="02 · Maker" title="Your editions">
        {mine.length === 0 ? (
          <p className="text-sm text-body">
            {connected
              ? "None of the live game records use this payment key as the maker."
              : "Connect a wallet to see editions it published."}
          </p>
        ) : (
          <ul className="space-y-3">
            {mine.map((game) => (
              <li key={game.tx} className="border-t border-ink/10 pt-3 text-sm">
                <p className="text-lg font-semibold text-white">{game.title}</p>
                <p>
                  Minted {game.minted} of {game.maxCopies}. Remaining {Number(game.maxCopies) - Number(game.minted)}. Royalty {game.royaltyBps / 100}%.
                </p>
                <p className="text-muted">Royalties earned are not a field on the game record.</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card kicker="02 · Liquidity" title="Positions on the press">
        {press.positions.length === 0 ? (
          <p className="text-sm text-body">No LP positions are locked at the position script.</p>
        ) : (
          <ul className="space-y-3">
            {press.positions.map((position) => (
              <li key={position.tx} className="border-t border-ink/10 pt-3 font-mono text-xs">
                <p>{formatPulp(position.shares)} shares</p>
                <p className="break-all text-muted">{position.owner}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
