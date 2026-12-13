"use client";

import { useState } from "react";

import type { ClaimPacket, RuleDraft } from "@/lib/claim-desk";
import type { Weights } from "@/lib/dao-splits";
import type { SeatCard } from "@/lib/seat-view";
import type { Press } from "@/lib/types";
import { count, pulp, short } from "@/lib/format";

import { DaoDesk } from "./dao-desk";
import { ClaimDesk, RulesDesk } from "./dao-proposals";

type Channel = "funding" | "rules" | "copyright" | "discretionary";
type Proposal = Press["proposals"][number];

const TABS: Array<{ id: Channel; label: string }> = [
  { id: "funding", label: "DAO project funding" },
  { id: "discretionary", label: "Discretionary proposals" },
  { id: "rules", label: "Datum and stake pools" },
  { id: "copyright", label: "Copyright claims" },
];

export function DaoChannels({
  proposals,
  notice,
  canPropose,
  initialTab = "funding",
  drafts = [],
  packets = [],
  games = [],
  seats,
  splits,
  purchasablePkh = "",
}: {
  proposals: Proposal[];
  notice: { signers: number; waiting: number };
  canPropose: boolean;
  initialTab?: Channel;
  drafts?: RuleDraft[];
  packets?: ClaimPacket[];
  games?: Array<{ hash: string; title: string }>;
  seats: SeatCard[];
  splits: Weights;
  purchasablePkh?: string;
}) {
  const [tab, setTab] = useState<Channel>(initialTab);
  const [funding, setFunding] = useState<"open" | "propose">("open");
  const [rulesLane, setRulesLane] = useState<"datum" | "stake">("datum");
  const rows = proposals.filter((item) => item.channel === tab);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={tabClass(tab === item.id)}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "funding" ? (
        <div className="space-y-4">
          <div className="flex gap-1" role="tablist">
            <button type="button" role="tab" aria-selected={funding === "open"} className={tabClass(funding === "open")} onClick={() => setFunding("open")}>Open</button>
            <button type="button" role="tab" aria-selected={funding === "propose"} className={tabClass(funding === "propose")} onClick={() => setFunding("propose")}>Propose</button>
          </div>
          {funding === "open" ? (
            <div className="space-y-4">
              <ProposalList
                rows={rows}
                empty="No project-funding proposal on the script."
              />
              <p className="max-w-3xl text-sm leading-relaxed text-body">
                The list below is the local funding draft. Its yes and no buttons do not lock PULP. A vote on a proposal in the script list locks PULP until that proposal ends, and the same amount comes back either way.
              </p>
              <DaoDesk part="open" />
            </div>
          ) : (
            <DaoDesk part="propose" />
          )}
        </div>
      ) : null}

      {tab === "discretionary" ? (
        <div className="space-y-3">
          <p className="max-w-3xl text-sm leading-relaxed text-body">
            These are the operating draw, its yearly cap, and a migration of the protocol script. The draw and the cap spend the 20% treasury, which is reserved for a bucket that has fallen out of line and for bringing on a studio that can reasonably project at least 10,000 mint sales. Only a council account can open one. Anyone can vote. The vote locks PULP until the proposal ends, and that same amount comes back either way. It passes on a positive yes delta: locked yes PULP greater than locked no. A tie does not pass. There is no extra yes total to beat. Once it has ended with that delta, the desk notifies the council account to sign, and the PULP stays put until that one key signs. The cap starts at 0 and cannot pass 36,300,000 PULP in a year. There is no box for a council wallet. A passed operating draw pays the purchasable payee set at mint{purchasablePkh ? ` (${short(purchasablePkh)})` : ""}. A passed yearly cap pays nobody. A passed migration names the next protocol script and moves this datum onto it. The council key signs the open and the execution.
          </p>
          <DiscretionaryOpen canPropose={canPropose} />
          <ProposalList rows={rows} empty="No discretionary proposal is live." />
          {notice.waiting > 0 && notice.signers === 0 ? (
            <p className="max-w-3xl text-sm leading-relaxed text-body">
              {notice.waiting === 1 ? "One proposal is" : `${notice.waiting} proposals are`} ready for a signature. The council accounts are not linked yet, so the notice is waiting for those accounts.
            </p>
          ) : null}
          {notice.waiting > 0 && notice.signers > 0 ? (
            <p className="max-w-3xl text-sm leading-relaxed text-body">
              The council accounts have been notified to sign.
            </p>
          ) : null}
        </div>
      ) : null}

      {tab === "rules" ? (
        <div className="space-y-4">
          <p className="max-w-3xl text-sm leading-relaxed text-body">
            Claims, spent-token splits, and the stake seats. Migration, the operating draw, and its cap sit on the discretionary tab, and only a council account can open those. These run on the quarter clock. A vote locks PULP until the proposal ends, and that same amount comes back either way.
          </p>
          <div className="flex gap-1" role="tablist">
            <button type="button" role="tab" aria-selected={rulesLane === "datum"} className={tabClass(rulesLane === "datum")} onClick={() => setRulesLane("datum")}>Datum</button>
            <button type="button" role="tab" aria-selected={rulesLane === "stake"} className={tabClass(rulesLane === "stake")} onClick={() => setRulesLane("stake")}>Stake pools</button>
          </div>
          <ProposalList rows={rows.filter((item) => item.lane === rulesLane)} empty={rulesLane === "datum" ? "No datum proposal is live." : "No stake-pool proposal is live."} />
          <RulesDesk lane={rulesLane} drafts={drafts} seats={seats} splits={splits} />
        </div>
      ) : null}

      {tab === "copyright" ? (
        <div className="space-y-6">
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white">Reward pool replenishment</h2>
            <p className="max-w-3xl text-sm leading-relaxed text-body">
              When the unvested reward pool is under 30% of its opening 41,248,500,000 PULP, or while platform juror pay is paused, a new copyright claim waits until a replenishment debate is open and still running when that claim would end. Anyone can open a competing amount, taken from the DAO reserve. The bids share one seven-day deadline. PULP locked for yes and no decides them. The largest yes-minus-no margin the reserve can pay is moved. An equal margin keeps the earlier proposal. An amount the reserve cannot cover is skipped. A failed or empty debate moves nothing, and that move does not count against the quarterly project cap. Platform juror pay pauses at or below 100,000,000 PULP and returns only above 200,000,000 PULP. While it is paused, jurors are paid only the PULP the accuser locked, and the next weekly claim needs a new debate.
            </p>
            <ProposalList rows={rows.filter((item) => item.replenish)} empty="No replenishment proposal is live. One is required before a new claim while the reward pool is under 30% of 41,248,500,000 PULP, or while juror pay is paused." />
          </section>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white">Game claims</h2>
            <p className="max-w-3xl text-sm leading-relaxed text-body">
              A copyright claim is not a legal proceeding. It only facilitates removal of copyrighted material from the platform. The claim names one game. The person who opens it locks 50,000 PULP, and may add more of their own PULP for the jury. A wallet joins the jury pool by a game key it already holds, or a vote it already cast on something else. Seventy-five jurors are seated. A seal of a larger roll does not fit in a transaction, so the roll holds 75 and every revealed wallet is seated. The panel is odd, so it cannot tie when every selected juror votes. If fewer than 75 are viable, every viable juror is selected and the claim stays open until the panel reaches 75. Only those selected jurors can vote, and each vote counts as 1. It is not weighted by that juror's PULP. The game stays listed until 75 have been selected, at least eleven of them vote, and the yes votes are the majority. That majority delists that one record. Fewer than eleven votes, or a tie, leaves it listed. Keys already held stay in their wallets. A juror who votes collects 100 PULP from the unvested reward pool, in their own transaction, while that pool is above 100,000,000 PULP, plus an equal share of the PULP the accuser added. At or below 100,000,000 PULP the platform share pauses, and it stays paused until the pool is above 200,000,000 PULP. During the pause a juror who votes is paid only the accuser's PULP.
            </p>
            <ProposalList rows={rows.filter((item) => !item.replenish)} empty="No copyright claim is live." />
            <ClaimDesk packets={packets} games={games} />
          </section>
        </div>
      ) : null}
    </div>
  );
}

function DiscretionaryOpen({ canPropose }: { canPropose: boolean }) {
  const [kind, setKind] = useState<"operate" | "setOpsCap" | "migrate">("operate");
  const [amount, setAmount] = useState("");
  const [hash, setHash] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hashOk = /^[0-9a-fA-F]{56}$/.test(hash);
  if (!canPropose) {
    return <p className="max-w-3xl text-sm leading-relaxed text-body">Only a council account can open a discretionary proposal.</p>;
  }
  return (
    <form
      className="max-w-xl space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setMessage(null);
        void fetch("/api/dao/discretionary", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind, amount, hash }),
        })
          .then(async (response) => {
            const body = (await response.json()) as { error?: string };
            setMessage(body.error ?? "The proposal was not opened.");
          })
          .catch(() => setMessage("The proposal was not opened."))
          .finally(() => setBusy(false));
      }}
    >
      <p className="text-sm text-white">This council account can open a discretionary proposal. An amount is PULP. It is not a wallet address. A migration names the next script, 28 bytes of hex. The open still has to be signed by the council key. This desk does not hold that key.</p>
      <div className="flex flex-wrap gap-1">
        <button type="button" className={tabClass(kind === "operate")} onClick={() => setKind("operate")}>Operating draw</button>
        <button type="button" className={tabClass(kind === "setOpsCap")} onClick={() => setKind("setOpsCap")}>Yearly cap</button>
        <button type="button" className={tabClass(kind === "migrate")} onClick={() => setKind("migrate")}>Migrate the script</button>
      </div>
      {kind === "migrate" ? (
        <input
          value={hash}
          onChange={(event) => setHash(event.target.value.trim())}
          placeholder="Script hash"
          className="w-full rounded-md border border-line bg-panel-2 px-3 py-2 font-mono text-sm text-white"
        />
      ) : (
        <input
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          inputMode="numeric"
          placeholder="PULP"
          className="w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white"
        />
      )}
      <button type="submit" disabled={busy || (kind === "migrate" && !hashOk)} className="rounded-md bg-white/10 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
        {busy ? "Checking…" : "Open proposal"}
      </button>
      {message ? <p className="text-sm text-body">{message}</p> : null}
    </form>
  );
}

function ProposalList({ rows, empty }: { rows: Proposal[]; empty: string }) {
  const open = rows.filter((item) => !item.executed);
  const done = rows.filter((item) => item.executed);
  if (rows.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <div className="space-y-4">
      <Group title="Open" rows={open} empty="Nothing in this channel is open." />
      {done.length > 0 ? <Group title="Finished" rows={done} empty="" /> : null}
    </div>
  );
}

function Group({ title, rows, empty }: { title: string; rows: Proposal[]; empty: string }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-muted">{empty}</p> : null}
      <ul className="grid gap-2">
        {rows.map((proposal) => (
          <li key={proposal.tx} id={`claim-${proposal.id}`} className="rounded-md bg-panel px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-medium text-white">Proposal {proposal.id}</p>
              <p className="text-[11px] tracking-wide text-steam uppercase">
                {proposal.executed ? "executed" : "open"} · {proposal.voters} voters
              </p>
            </div>
            <p className="mt-1 text-sm text-body">{proposal.label}</p>
            {proposal.channel === "copyright" && !proposal.replenish ? (
              <p className="mt-1 text-sm text-body">
                Game {short(proposal.gameHash, 12)}. {proposal.executed ? "Finished." : `Would take effect ${clock(proposal.end)}.`}
              </p>
            ) : (
              <p className="mt-1 text-xs text-muted">Ends {clock(proposal.end)}</p>
            )}
            <p className="mt-1 font-mono text-xs text-muted">
              {proposal.channel === "copyright" && !proposal.replenish
                ? `yes ${count(proposal.yes)} · no ${count(proposal.no)}`
                : `yes ${pulp(proposal.yes)} · no ${pulp(proposal.no)}`}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function tabClass(active: boolean): string {
  return `rounded-sm px-4 py-2 text-sm ${active ? "bg-white/10 text-white shadow-[inset_0_-2px_0_#66c0f4]" : "text-muted hover:text-steam"}`;
}

function clock(ms: string): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "at the recorded end";
  return new Date(n).toISOString().replace(".000Z", " UTC").replace("T", " ");
}
