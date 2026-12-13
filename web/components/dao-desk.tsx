"use client";

import { useEffect, useState } from "react";

import { BUCKETS, BUCKET_LABELS, type Bucket, type Shares } from "@/lib/dao-share";

import { btnPrimary } from "./ui";

type Vote = { sub: string; yes: boolean; power: number };
type Allocation = {
  id: string;
  source: "default" | "member";
  description: string;
  shares: Shares;
  yes: number;
  no: number;
  leading: boolean;
  name: string;
  votes: Vote[];
};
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
  allocations: Allocation[];
  spends: Spend[];
};

function percent(bps: number): string {
  return (bps / 100).toFixed(2);
}

export function DaoDesk({ part = "all" }: { part?: "all" | "open" | "propose" }) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [why, setWhy] = useState("");
  const [purpose, setPurpose] = useState("");
  const [amount, setAmount] = useState("");
  const [shares, setShares] = useState<Record<Bucket, string>>({
    platform: "53.90",
    dao: "1.10",
    free: "18.00",
    purchasable: "10.00",
    stake: "17.00",
  });
  const [busy, setBusy] = useState(false);

  async function reload() {
    const response = await fetch("/api/dao", { cache: "no-store" });
    const body = (await response.json()) as Payload;
    setData(body);
    if (body.adopted) {
      setShares((current) => {
        const next = { ...current };
        for (const key of BUCKETS) next[key] = percent(body.adopted[key]);
        return next;
      });
    }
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
        setWhy("");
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
          The project publish date is {data?.publish ?? "2026-12-11"}. On {data?.sunset ?? "2031-12-11"} the free-claim default becomes 0 and that share moves to purchasable. The standing allocation each quarter starts with 500 yes votes. A replacement has to beat that total. Personal proposals are separate: they need 10 yes voting power and have to fit inside the quarter&apos;s minimum payout of {data ? Number(data.minimum).toLocaleString("en-US") : "…"} PULP, which is 20% of the DAO bucket. A quarter also cannot spend more than 40% of the DAO reserve it opened with.
        </p>
        {adopted ? (
          <ul className="mt-3 grid gap-2 sm:grid-cols-5">
            {BUCKETS.map((key) => (
              <li key={key} className="rounded-md bg-black/30 px-3 py-2">
                <p className="text-lg font-semibold text-white">{percent(adopted[key])}%</p>
                <p className="text-xs text-muted">{BUCKET_LABELS[key]}</p>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {showForms ? <section className="grid gap-4 lg:grid-cols-2">
        <form
          className="space-y-3 rounded-md bg-panel p-4"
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
        <form
          className="space-y-3 rounded-md bg-panel p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void send({ action: "allocation", description: why, shares });
          }}
        >
          <h3 className="text-lg font-semibold text-white">Allocation proposal</h3>
          <p className="text-sm text-muted">One batch, because the shares depend on each other. No request amount. They have to add up to 100.</p>
          <textarea value={why} onChange={(event) => setWhy(event.target.value)} rows={3} placeholder="Why this allocation should change" className="w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" />
          <div className="grid grid-cols-2 gap-2">
            {BUCKETS.map((key) => (
              <label key={key} className="text-xs text-muted">
                {BUCKET_LABELS[key]} %
                <input value={shares[key]} onChange={(event) => setShares((current) => ({ ...current, [key]: event.target.value }))} className="mt-1 w-full rounded-md border border-line bg-panel-2 px-2 py-1.5 text-sm text-white" />
              </label>
            ))}
          </div>
          <button type="submit" disabled={busy} className="rounded-md bg-white/10 px-4 py-2 text-sm font-semibold text-white">Propose an allocation</button>
        </form>
      </section> : null}
      {error ? <p className="text-sm text-pink">{error}</p> : null}

      {showVotes ? <>
      <section className="space-y-2">
        <h3 className="text-lg font-semibold text-white">Allocation votes</h3>
        {(data?.allocations ?? []).map((item) => (
          <article key={item.id} className="rounded-md bg-panel px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-medium text-white">{item.source === "default" ? "Standing default" : item.name}</p>
              <p className="text-[11px] tracking-wide text-steam uppercase">{item.leading ? "leading" : "open"} · yes {item.yes.toFixed(2)} · no {item.no.toFixed(2)}</p>
            </div>
            <p className="mt-1 text-sm text-body">{item.description}</p>
            <p className="mt-2 text-xs text-muted">{BUCKETS.map((key) => `${BUCKET_LABELS[key]} ${percent(item.shares[key])}%`).join(" · ")}</p>
            <VoteButtons signedIn={Boolean(data?.signedIn)} busy={busy} onVote={(yes) => void send({ action: "vote", id: item.id, yes })} />
          </article>
        ))}
      </section>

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
