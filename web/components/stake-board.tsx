"use client";

import { useState, type ReactNode } from "react";

import type { SeatCard } from "@/lib/seat-view";

function openSlotCount(seats: SeatCard[]): number {
  return seats.filter((seat) => seat.tag === "empty" || seat.tag === "drawing").length;
}

export function StakeBoard({ seats, mode }: { seats: SeatCard[]; mode: "page" | "proposals" }) {
  const empty = seats.filter((seat) => seat.tag === "empty");
  const drawing = seats.filter((seat) => seat.tag === "drawing");
  const filled = seats.filter((seat) => seat.tag === "filled");
  const open = openSlotCount(seats);
  return (
    <div className="w-full space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <p className="rounded-md bg-panel px-4 py-3 text-sm text-body">
          {empty.length === 0 ? "No empty slot." : empty.length === 1 ? "1 empty slot." : `${empty.length} empty slots.`}
          {drawing.length === 0 ? " No seat is in a draw." : drawing.length === 1 ? " 1 seat is in a draw." : ` ${drawing.length} seats are in a draw.`}
        </p>
        <p className="rounded-md bg-panel px-4 py-3 text-sm text-body">
          {open === 0
            ? "No open seat. The lottery stays closed until a seat is empty or a pool leaves one."
            : "Empty seats, and seats a pool leaves, are already in the lottery. The winning pool fills the lowest of them."}
        </p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {seats.map((seat) => (
          <li
            key={seat.index}
            className={
              seat.tag === "empty"
                ? "rounded-md border border-dashed border-steam/60 bg-panel px-4 py-3"
                : "rounded-md bg-panel px-4 py-3"
            }
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-medium text-white">Seat {seat.index + 1}</p>
              <p className="text-[11px] tracking-wide text-steam uppercase">
                {seat.tag === "empty" ? "empty slot" : seat.tag === "drawing" ? "open draw" : "seated"}
              </p>
            </div>
            <p className="mt-1 text-sm text-body">{seat.label}</p>
            {seat.operator ? <p className="mt-1 text-xs text-muted">{seat.operator}{seat.note ? `. ${seat.note}` : ""}</p> : null}
            {seat.homepage ? (
              <a className="mt-1 inline-block text-sm text-steam" href={seat.homepage}>
                {seat.homepage.replace(/^https:\/\//, "")}
              </a>
            ) : null}
            {seat.bech32 ? <p className="mt-1 break-all font-mono text-[11px] text-muted">{seat.bech32}</p> : null}
            {seat.poolId ? <p className="mt-1 break-all font-mono text-[11px] text-muted">{seat.poolId}</p> : null}
          </li>
        ))}
      </ul>
      {mode === "page" ? <LeaveForm seats={filled} /> : <StakeProposals seats={seats} filled={filled} open={open} />}
    </div>
  );
}

function LeaveForm({ seats }: { seats: SeatCard[] }) {
  const [seat, setSeat] = useState(seats[0] ? String(seats[0].index) : "");
  return (
    <DeskForm
      title="Remove my pool"
      note="This is not a vote. The operator puts that pool's register or retire certificate in the transaction. The seat goes straight into the lottery, and its share stays in the stake bucket until that lottery fills it."
      kind="leave"
      fields={{ seat }}
      disabled={seats.length === 0}
      disabledReason="No seated pool can be removed."
      submitLabel="Remove this pool"
    >
      <SeatSelect seats={seats} value={seat} onChange={setSeat} empty="No seated pool" />
    </DeskForm>
  );
}

function StakeProposals({
  seats,
  filled,
  open,
}: {
  seats: SeatCard[];
  filled: SeatCard[];
  open: number;
}) {
  const [kind, setKind] = useState(open > 0 ? "lottery" : "issueStake");
  const [amount, setAmount] = useState("");
  const [seat, setSeat] = useState(filled[0] ? String(filled[0].index) : "");
  const [poolId, setPoolId] = useState("");
  const choices = [
    ["lottery", "Request the open-slot lottery"],
    ["leave", "Remove my pool"],
    ["issueStake", "Pay seated pools"],
    ["redraw", "Redraw by lottery"],
  ] as const;
  const lotteryBlocked = open === 0;
  const leaveBlocked = filled.length === 0;
  const redrawBlocked = filled.length === 0;
  const poolNeeded = kind === "lottery" || kind === "redraw";
  const poolOk = /^[0-9a-fA-F]{56}$/.test(poolId);
  const blocked =
    (kind === "lottery" && lotteryBlocked) ||
    (kind === "leave" && leaveBlocked) ||
    (kind === "redraw" && redrawBlocked);
  const blockedReason =
    kind === "lottery"
      ? "No open seat. The request stays closed until a seat is empty or a pool leaves one."
      : kind === "redraw"
        ? "No seated pool can be redrawn."
        : "No filled seat to name.";
  return (
    <form
      className="w-full space-y-3 rounded-md bg-panel p-4"
      onSubmit={(event) => {
        event.preventDefault();
      }}
    >
      <div className="flex flex-wrap gap-1">
        {choices.map(([id, label]) => (
          <button key={id} type="button" className={tabClass(kind === id)} onClick={() => setKind(id)}>
            {label}
          </button>
        ))}
      </div>
      {kind === "lottery" ? (
        <>
          <p className="text-sm text-body">
            The current pools are the seated rows above. An empty seat is already in the lottery, and so is a seat a pool leaves. A request names the pool that wants the next open seat. It locks 50,000 PULP as a bond when it is committed on chain. The lottery seals at the end of the quarter. The winning revealed pool fills the lowest empty or drawing seat. There is no separate vote to open that seat.
          </p>
          <PoolIdField value={poolId} onChange={setPoolId} />
        </>
      ) : null}
      {kind === "leave" ? (
        <>
          <p className="text-sm text-body">
            Removing a pool is not a vote. The operator's pool certificate has to be in the transaction. The seat becomes a draw.
          </p>
          <SeatSelect seats={filled} value={seat} onChange={setSeat} empty="No seated pool" />
        </>
      ) : null}
      {kind === "issueStake" ? (
        <>
          <p className="text-sm text-body">
            This pays the stake bucket to seated operators. It is separate from LP rewards, which vest by themselves each quarter to wallets that locked into the pool. A passed proposal pays this amount divided across the filled seats that already have a pay key. Empty seats are not in that count. Drawing seats keep their portion in the bucket.
          </p>
          <label className="block text-xs text-muted">
            PULP to issue
            <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="numeric" className="mt-1 w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" />
          </label>
        </>
      ) : null}
      {kind === "redraw" ? (
        <>
          <p className="text-sm text-body">
            A redraw does not name a seat. Enter the pool id that wants to be considered. That pool commits into the lottery with a 50,000 PULP bond when the commitment is made on chain. The lottery seals at the end of the quarter. The sealed seed then picks one seated pool by the same lowest-hash rule that fills an open seat. That pool leaves only when a revealed challenger beats it. If no challenger wins, the roster stays. The winning challenger fills the lowest open seat. The proposal names neither the seat nor the pool.
          </p>
          <PoolIdField value={poolId} onChange={setPoolId} />
        </>
      ) : null}
      <SubmitDraft
        kind={kind}
        fields={{ amount, seat, poolId }}
        disabled={blocked || (poolNeeded && !poolOk)}
        disabledReason={blocked ? blockedReason : "The pool id is 28 bytes of hex."}
        seats={seats}
      />
    </form>
  );
}

function SubmitDraft({
  kind,
  fields,
  disabled,
  disabledReason,
  seats,
}: {
  kind: string;
  fields: { amount: string; seat: string; poolId: string };
  disabled: boolean;
  disabledReason: string;
  seats: SeatCard[];
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      {disabled ? <p className="text-sm text-body">{disabledReason}</p> : null}
      <button
        type="button"
        disabled={busy || disabled}
        className="rounded-md bg-white/10 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        onClick={() => {
          const named = seats.find((item) => String(item.index) === fields.seat);
          setBusy(true);
          setMessage(null);
          void fetch("/api/dao/rules", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ lane: "stake", kind, ...fields, label: named?.label ?? "" }),
          })
            .then(async (response) => {
              const body = (await response.json()) as { title?: string };
              setMessage(body.title ?? "The proposal was not saved.");
            })
            .catch(() => setMessage("The proposal was not saved."))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? "Saving…" : "Save on this desk"}
      </button>
      {message ? <p className="text-sm text-body">{message}</p> : null}
    </>
  );
}

function DeskForm({
  title,
  note,
  kind,
  fields,
  disabled,
  disabledReason,
  submitLabel,
  children,
}: {
  title: string;
  note: string;
  kind: string;
  fields: { seat: string };
  disabled: boolean;
  disabledReason: string;
  submitLabel: string;
  children: ReactNode;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="w-full space-y-3 rounded-md bg-panel p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setMessage(null);
        void fetch("/api/dao/rules", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ lane: "stake", kind, seat: fields.seat }),
        })
          .then(async (response) => {
            const body = (await response.json()) as { title?: string };
            setMessage(body.title ?? "That was not saved.");
          })
          .catch(() => setMessage("That was not saved."))
          .finally(() => setBusy(false));
      }}
    >
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      <p className="text-sm text-body">{note}</p>
      {children}
      {disabled ? <p className="text-sm text-body">{disabledReason}</p> : null}
      <button type="submit" disabled={busy || disabled} className="rounded-md bg-white/10 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
        {busy ? "Saving…" : submitLabel}
      </button>
      {message ? <p className="text-sm text-body">{message}</p> : null}
    </form>
  );
}

function PoolIdField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className="block text-xs text-muted">
      Pool id, 28 bytes of hex
      <input value={value} onChange={(event) => onChange(event.target.value.trim())} className="mt-1 w-full rounded-md border border-line bg-panel-2 px-3 py-2 font-mono text-sm text-white" />
    </label>
  );
}

function SeatSelect({
  seats,
  value,
  onChange,
  empty,
}: {
  seats: SeatCard[];
  value: string;
  onChange: (value: string) => void;
  empty: string;
}) {
  return (
    <label className="block text-xs text-muted">
      Seat
      <select value={value} onChange={(event) => onChange(event.target.value)} className="mt-1 w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white">
        {seats.length === 0 ? <option value="">{empty}</option> : null}
        {seats.map((seat) => (
          <option key={seat.index} value={String(seat.index)}>
            Seat {seat.index + 1} · {seat.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function tabClass(active: boolean): string {
  return `rounded-sm px-4 py-2 text-sm ${active ? "bg-white/10 text-white shadow-[inset_0_-2px_0_#66c0f4]" : "text-muted hover:text-steam"}`;
}
