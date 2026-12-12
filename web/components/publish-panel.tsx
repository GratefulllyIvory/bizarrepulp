"use client";

import { useState } from "react";

import { btnPrimary, Result } from "./ui";

type Quote = { ok: boolean; title: string; lines: string[] } | null;

const STEPS = [
  ["votea-scan", "1 · Scan with Defender"],
  ["votea-pin", "2 · Pin the export"],
  ["votea-register", "3 · Register on the press"],
] as const;

export function PublishPanel() {
  const [running, setRunning] = useState<string | null>(null);
  const [result, setResult] = useState<Quote>(null);

  async function run(step: string) {
    setRunning(step);
    setResult(null);
    try {
      const response = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step }),
      });
      setResult((await response.json()) as Quote);
    } catch (caught) {
      setResult({ ok: false, title: "The step did not finish.", lines: [caught instanceof Error ? caught.message : "The request failed."] });
    } finally {
      setRunning(null);
    }
  }

  return (
    <section className="space-y-4 rounded-md bg-panel p-4 shadow-[0_0_0_1px_rgba(102,192,244,0.3)]">
      <img src="/games/votea/capsule.jpg" alt="" className="h-40 w-full rounded-sm object-cover" />
      <div>
        <p className="text-[11px] font-semibold tracking-wide text-steam uppercase">Windows Desktop · Godot 4.6</p>
        <h2 className="mt-1 text-xl font-semibold text-white">Vengeance of the Evermore Assassins</h2>
        <p className="mt-2 text-sm leading-relaxed text-body">
          These steps submit. A new project has to be one zip. Defender scans every file inside that zip, then the zip is what gets pinned. Zipping does not skip the scan. This registered Vengeance build stays the scanned exe and pck, because that hash is already on the press. Registration names the linked account as the maker. The key then shows under Created.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {STEPS.map(([step, label]) => (
          <button key={step} type="button" className={btnPrimary()} disabled={running !== null} onClick={() => void run(step)}>
            {running === step ? "Working…" : label}
          </button>
        ))}
      </div>
      <Result value={result} />
    </section>
  );
}
