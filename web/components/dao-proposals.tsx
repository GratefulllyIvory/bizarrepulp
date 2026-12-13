"use client";

import { useState } from "react";

import type { ClaimPacket, RuleDraft } from "@/lib/claim-desk";

type Game = { hash: string; title: string };

export function RulesDesk({
  lane,
  drafts,
}: {
  lane: "datum" | "stake";
  drafts: RuleDraft[];
}) {
  const [view, setView] = useState<"open" | "propose">("open");
  const rows = drafts.filter((item) => item.lane === lane);
  return (
    <div className="space-y-4">
      <Pair view={view} setView={setView} />
      {view === "open" ? (
        rows.length === 0 ? (
          <p className="text-sm text-muted">No desk draft in this tab. A proposal on the script is listed above.</p>
        ) : (
          <ul className="grid gap-2">
            {rows.map((draft) => (
              <li key={draft.id} className="rounded-md bg-panel px-4 py-3">
                <p className="font-medium text-white">{draft.label}</p>
                <p className="mt-1 text-sm text-body">Saved on this desk. The running chain is the previous scripts, so this did not open a proposal there.</p>
              </li>
            ))}
          </ul>
        )
      ) : (
        <RuleForm lane={lane} />
      )}
    </div>
  );
}

export function ClaimDesk({
  packets,
  games,
}: {
  packets: ClaimPacket[];
  games: Game[];
}) {
  const [view, setView] = useState<"open" | "propose">("open");
  return (
    <div className="space-y-4">
      <Pair view={view} setView={setView} proposeLabel="File a claim" />
      {view === "open" ? <ClaimPackets packets={packets} /> : <ClaimForm games={games} />}
    </div>
  );
}

export function ClaimPackets({ packets }: { packets: ClaimPacket[] }) {
  if (packets.length === 0) return null;
  return (
    <ul className="grid gap-3">
      {packets.map((packet) => (
        <li key={packet.id} id={`packet-${packet.id}`} className="rounded-md bg-panel px-4 py-3">
          <p className="font-medium text-white">Desk filing</p>
          <p className="mt-1 text-sm text-body">{packet.justification}</p>
          <p className="mt-1 font-mono text-xs text-muted">
            Game {packet.gameHash.slice(0, 12)} · extra {packet.bounty} PULP for the jury · 50,000 PULP bond when the claim is opened on chain
          </p>
          <p className="mt-1 text-sm text-body">Saved on this desk. The running chain is the previous scripts, so this did not open a claim there.</p>
          <EvidenceGallery
            images={packet.images.map((file) => ({
              src: `/api/dao/claim?id=${packet.id}&file=${file}`,
              alt: "Evidence filed with the claim",
            }))}
          />
        </li>
      ))}
    </ul>
  );
}

export function EvidenceGallery({ images }: { images: Array<{ src: string; alt: string }> }) {
  const [open, setOpen] = useState<number | null>(null);
  if (images.length === 0) return null;
  const shot = open === null ? null : images[open];
  return (
    <div className="mt-3">
      <div className="grid grid-cols-5 gap-2">
        {images.map((image, index) => (
          <button key={image.src} type="button" className="overflow-hidden rounded-sm bg-black" onClick={() => setOpen(index)}>
            <img src={image.src} alt={image.alt} className="aspect-square w-full object-cover" />
          </button>
        ))}
      </div>
      {shot ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-black">
          <div className="flex justify-end p-3">
            <button type="button" className="rounded-md bg-white/10 px-4 py-2 text-sm font-semibold text-white" onClick={() => setOpen(null)}>
              Close
            </button>
          </div>
          <button type="button" className="grid min-h-0 flex-1 place-items-center" onClick={() => setOpen(null)}>
            <img src={shot.src} alt={shot.alt} className="max-h-full max-w-full object-contain" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Pair({
  view,
  setView,
  proposeLabel = "Propose",
}: {
  view: "open" | "propose";
  setView: (view: "open" | "propose") => void;
  proposeLabel?: string;
}) {
  return (
    <div className="flex gap-1" role="tablist">
      <button type="button" role="tab" aria-selected={view === "open"} className={tabClass(view === "open")} onClick={() => setView("open")}>
        Open
      </button>
      <button type="button" role="tab" aria-selected={view === "propose"} className={tabClass(view === "propose")} onClick={() => setView("propose")}>
        {proposeLabel}
      </button>
    </div>
  );
}

function RuleForm({ lane }: { lane: "datum" | "stake" }) {
  const [kind, setKind] = useState(lane === "datum" ? "setClaims" : "issueStake");
  const [detail, setDetail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const choices = lane === "datum"
    ? [
        ["setClaims", "Free claim"],
        ["setSplits", "Spent-token splits"],
        ["migrate", "Migrate the script"],
      ]
    : [
        ["issueStake", "Pay seated pools"],
        ["redraw", "Redraw one seat"],
        ["append", "Append an empty seat"],
      ];
  return (
    <form
      className="max-w-xl space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        const label = `${choices.find((item) => item[0] === kind)?.[1] ?? kind}: ${detail.trim()}`;
        setBusy(true);
        setMessage(null);
        void fetch("/api/dao/rules", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ lane, kind, label }),
        })
          .then(async (response) => {
            const body = (await response.json()) as { title?: string };
            setMessage(body.title ?? "The proposal was not saved.");
            if (response.ok) setDetail("");
          })
          .catch(() => setMessage("The proposal was not saved."))
          .finally(() => setBusy(false));
      }}
    >
      <div className="flex flex-wrap gap-1">
        {choices.map(([id, label]) => (
          <button key={id} type="button" className={tabClass(kind === id)} onClick={() => setKind(id)}>
            {label}
          </button>
        ))}
      </div>
      <textarea
        value={detail}
        onChange={(event) => setDetail(event.target.value)}
        rows={3}
        placeholder={lane === "datum" ? "The new claim setting, the four split weights, or the script hash" : "The PULP amount, or the seat index"}
        className="w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white"
      />
      <button type="submit" disabled={busy} className="rounded-md bg-white/10 px-4 py-2 text-sm font-semibold text-white">
        {busy ? "Saving…" : "Save proposal"}
      </button>
      {message ? <p className="text-sm text-body">{message}</p> : null}
    </form>
  );
}

function ClaimForm({ games }: { games: Game[] }) {
  const [gameHash, setGameHash] = useState(games[0]?.hash ?? "");
  const [justification, setJustification] = useState("");
  const [bounty, setBounty] = useState("0");
  const [files, setFiles] = useState<File[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="max-w-xl space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (files.length > 5) {
          setMessage("A claim can include 5 images.");
          return;
        }
        const body = new FormData();
        body.set("gameHash", gameHash);
        body.set("justification", justification);
        body.set("bounty", bounty);
        for (const file of files) body.append("images", file);
        setBusy(true);
        setMessage(null);
        void fetch("/api/dao/claim", { method: "POST", body })
          .then(async (response) => {
            const payload = (await response.json()) as { title?: string };
            setMessage(payload.title ?? "The claim was not saved.");
            if (response.ok) {
              setJustification("");
              setFiles([]);
            }
          })
          .catch(() => setMessage("The claim was not saved."))
          .finally(() => setBusy(false));
      }}
    >
      <label className="block text-xs text-muted">
        Game
        <select value={gameHash} onChange={(event) => setGameHash(event.target.value)} className="mt-1 w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white">
          {games.length === 0 ? <option value="">No game on this press</option> : null}
          {games.map((game) => (
            <option key={game.hash} value={game.hash}>
              {game.title}
            </option>
          ))}
        </select>
      </label>
      <textarea
        value={justification}
        onChange={(event) => setJustification(event.target.value)}
        rows={5}
        placeholder="Why this is a copyright problem on the platform"
        className="w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white"
      />
      <label className="block text-xs text-muted">
        Extra PULP for jurors who vote
        <input value={bounty} onChange={(event) => setBounty(event.target.value)} inputMode="numeric" className="mt-1 w-full rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-white" />
      </label>
      <label className="block text-xs text-muted">
        Images, up to 5, jpg png or webp, 4 MB each
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="mt-1 block w-full text-sm text-body"
          onChange={(event) => {
            const picked = Array.from(event.target.files ?? []);
            if (picked.length > 5) {
              setFiles([]);
              setMessage("A claim can include 5 images.");
              event.target.value = "";
              return;
            }
            setMessage(null);
            setFiles(picked);
          }}
        />
      </label>
      <p className="text-sm text-body">The 50,000 PULP bond is locked when the claim is opened on chain. These images and this note stay off the datum.</p>
      <button type="submit" disabled={busy} className="rounded-md bg-white/10 px-4 py-2 text-sm font-semibold text-white">
        {busy ? "Saving…" : "Save claim"}
      </button>
      {message ? <p className="text-sm text-body">{message}</p> : null}
    </form>
  );
}

function tabClass(active: boolean): string {
  return `rounded-sm px-4 py-2 text-sm ${active ? "bg-white/10 text-white shadow-[inset_0_-2px_0_#66c0f4]" : "text-muted hover:text-steam"}`;
}
