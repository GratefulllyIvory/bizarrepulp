"use client";

import { useEffect, useState } from "react";

import { BUCKETS, BUCKET_LABELS, type Shares } from "@/lib/dao-share";
import { pulp } from "@/lib/format";

import { btnPrimary } from "./ui";

type Vote = { sub: string; yes: boolean; power: number };
type Spend = {
  id: string;
  description: string;
  amount: string;
  yes: number;
  no: number;
  included: boolean;
  name: string;
  votes: Vote[];
};
type Payload = {
  quarter: string;
  publish: string;
  sunset: string;
  pulp: number;
  power: number;
  signedIn: boolean;
  minimum: string;
  adopted: Shares;
  spends: Spend[];
};

function percent(bps: number): string {
  return (bps / 100).toFixed(2);
}

export function DaoDesk({ part = "all" }: { part?: "all" | "open" | "propose" }) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [purpose, setPurpose] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);

  async function reload() {
    const response = await fetch("/api/dao", { cache: "no-store" });
    const body = (await response.json()) as Payload;
    setData(body);
  }

  useEffect(() => {
    void reload().catch(() => setError("The DAO board could not be read."));
  }, []);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/dao", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as { ok?: boolean; title?: string };
      if (payload.ok === false) setError(payload.title ?? "That did not save.");
      else {
        setPurpose("");
        setAmount("");
        await reload();
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not save.");
    } finally {
      setBusy(false);
    }
  }

  const adopted = data?.adopted;
  const showForms = part === "all" || part === "propose";
  const showVotes = part === "all" || part === "open";
  return (
    <div className="space-y-6">
      <section className="rounded-md bg-panel px-4 py-4">
        <p className="text-[11px] tracking-wide text-steam uppercase">Quarter {data?.quarter ?? "…"}</p>
        <h2 className="mt-1 text-xl font-semibold text-white">100% allocation pool</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-body">
          Voting power is a log curve of the PULP on the linked wallet. 1 PULP is the bottom. 1,000,000 PULP, about $1,000 at the current floor and a $0.10 ADA price, is the cap of 5. Catalyst&apos;s live fund uses a cube root of stake. This desk uses the log cap instead. Your power is {data ? data.power.toFixed(2) : "…"} from {data ? data.pulp.toLocaleString("en-US") : "…"} PULP.
        </p>
        <p className="mt-2 text-sm text-muted">
          The project publish date is {data?.publish ?? "2026-12-11"}. The free-claim bucket is 3,000,000 PULP. It is not refilled, and a vote cannot add to it, so it is not one of these shares. Half of the 49,497,000,000 cut from that old allocation opens in purchasable and half opens in the reward pool. These shares are the opening supply rounded to 0.01%, and the stake share includes the 10,000,000 locked pool. They are fixed at mint. A proposal cannot retarget them. Personal proposals are separate: they need 10 yes voting power and have to fit inside the quarter&apos;s minimum payout of {data ? pulp(data.minimum) : "…"} PULP, which is 20% of the DAO bucket. A quarter also cannot spend more than 40% of the DAO reserve it opened with.
        </p>
        {adopted ? (
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {BUCKETS.map((key) => (
              <li key={key} className="rounded-md bg-black/30 px-3 py-2">
                <p className="text-lg font-semibold text-white">{percent(adopted[key])}%</p>
                <p className="text-xs text-muted">{BUCKET_LABELS[key]}</p>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {showForms ? (
        <form
          className="w-full space-y-3 rounded-md bg-panel p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void send({ action: "spend", description: purpose, amount });
          }}
        >
          <h3 className="text-lg font-semibold text-white">Personal proposal</h3>
          <p className="text-sm text-muted">What the PULP is for, and how much. This does not change the allocation.</p>
          <textarea value={purpose} onChange={(event) => setPurpose(event.target.value)} rows={4} placeholder="What this spend is for" className="w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" />
          <label className="block text-xs text-muted">
            Requested PULP
            <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="numeric" className="mt-1 w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" />
          </label>
          <button type="submit" disabled={busy} className={btnPrimary()}>Submit a proposal</button>
        </form>
      ) : null}
      {error ? <p className="text-sm text-pink">{error}</p> : null}

      {showVotes ? <>
      <section className="space-y-2">
        <h3 className="text-lg font-semibold text-white">Spend proposals</h3>
        {(data?.spends ?? []).length === 0 ? <p className="text-sm text-muted">No personal proposal this quarter.</p> : null}
        {(data?.spends ?? []).map((item) => (
          <article key={item.id} className="rounded-md bg-panel px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-medium text-white">{item.name}</p>
              <p className="text-[11px] tracking-wide text-steam uppercase">{item.included ? "inside the minimum payout" : "not in the payout"} · yes {item.yes.toFixed(2)} · no {item.no.toFixed(2)}</p>
            </div>
            <p className="mt-1 text-sm text-body">{item.description}</p>
            <p className="mt-1 font-mono text-xs text-muted">{Number(item.amount).toLocaleString("en-US")} PULP</p>
            <VoteButtons signedIn={Boolean(data?.signedIn)} busy={busy} onVote={(yes) => void send({ action: "vote", id: item.id, yes })} />
          </article>
        ))}
      </section>
      </> : null}
    </div>
  );
}

function VoteButtons({ signedIn, busy, onVote }: { signedIn: boolean; busy: boolean; onVote: (yes: boolean) => void }) {
  if (!signedIn) return <p className="mt-2 text-xs text-muted">Sign in to cast yes or no.</p>;
  return (
    <div className="mt-3 flex gap-2">
      <button type="button" disabled={busy} className={btnPrimary()} onClick={() => onVote(true)}>Vote yes</button>
      <button type="button" disabled={busy} className="rounded-md bg-white/10 px-3 py-2 text-sm text-white" onClick={() => onVote(false)}>Vote no</button>
    </div>
  );
}
