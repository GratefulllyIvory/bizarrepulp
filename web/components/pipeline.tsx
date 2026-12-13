"use client";

import { useState } from "react";

import { submitChain } from "@/lib/chain-client";
import { DAEGON_PACKAGE } from "@/lib/daegon-package";

import { btnPrimary, Card, Result } from "./ui";
import { FundsLine, useWallet } from "./wallet";

type Quote = { ok: boolean; title: string; lines: string[] } | null;

const STEPS = [
  ["scan", "1 · Scan with Defender"],
  ["pin", "2 · Pin the export"],
  ["refs", "3 · Attach scripts"],
  ["pulp", "4 · Buy 600 PULP"],
  ["register", "5 · Register the game NFT"],
  ["mint", "6 · Mint edition 1"],
  ["list", "7 · List for 60 PULP"],
  ["buy", "8 · Buy with local wallet"],
] as const;

export function Pipeline() {
  const wallet = useWallet();
  const [running, setRunning] = useState<string | null>(null);
  const [result, setResult] = useState<Quote>(null);
  if (wallet.chain === "mainnet") return null;

  async function run(step: string) {
    setRunning(step);
    setResult(null);
    try {
      const response = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step }),
      });
      const body = (await response.json()) as Quote;
      setResult(body);
      await wallet.connectLocal();
    } catch (caught) {
      setResult({
        ok: false,
        title: "The pipeline request did not finish.",
        lines: [caught instanceof Error ? caught.message : "The request failed."],
      });
    } finally {
      setRunning(null);
    }
  }

  return (
    <Card kicker="05 · On this devnet" title="Scan, pin, mint, buy">
      <FundsLine />
      <p className="text-sm leading-relaxed text-body">
        These buttons submit. Defender scans {DAEGON_PACKAGE.directory}. A clean scan is required before the pin. The pin is a local CIDv1 of the exe and the pck, written on this machine. It is not a public IPFS gateway. The on-chain package hash is the SHA-256 of that blob, which is not the manifest hash in the checker below.
      </p>
      <p className="text-sm leading-relaxed text-body">
        The game NFT is owned by a seller wallet. Edition 1 is listed for 60 PULP. The local wallet buys 600 PULP from the floor, then buys that edition. The header balance updates after each step that lands.
      </p>
      <div className="flex flex-wrap gap-2">
        {STEPS.map(([step, label]) => (
          <button key={step} type="button" className={btnPrimary()} disabled={running !== null} onClick={() => void run(step)}>
            {running === step ? "Working…" : label}
          </button>
        ))}
      </div>
      <Result value={result} />
    </Card>
  );
}

export function BuyEdition({ hash }: { hash: string }) {
  const wallet = useWallet();
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Quote>(null);
  const pinned = DAEGON_PACKAGE.contentHash !== "" && hash === DAEGON_PACKAGE.contentHash;

  async function buy() {
    setRunning(true);
    setResult(null);
    try {
      if (wallet.chain === "mainnet") {
        if (!wallet.connected || wallet.connected.networkId !== 1) {
          setResult({ ok: false, title: "Connect a mainnet wallet.", lines: ["That wallet signs the purchase."] });
          return;
        }
        setResult(await submitChain(wallet, { action: "mint-edition", contentHash: hash }));
        await wallet.refresh();
        return;
      }
      const response = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: "buy" }),
      });
      setResult((await response.json()) as Quote);
      await wallet.connectLocal();
    } catch (caught) {
      setResult({
        ok: false,
        title: "The buy did not finish.",
        lines: [caught instanceof Error ? caught.message : "The request failed."],
      });
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-white/10 bg-panel p-4">
      <FundsLine />
      {pinned ? (
        <button type="button" className={btnPrimary()} disabled={running} onClick={() => void buy()}>
          {running ? "Working…" : wallet.chain === "mainnet" ? "Buy the next edition" : "Buy edition 1 with the local wallet"}
        </button>
      ) : (
        <p className="text-sm text-body">This record is not the pinned Daegon package. Minting and buying that package is on Publish.</p>
      )}
      <Result value={result} />
    </section>
  );
}
