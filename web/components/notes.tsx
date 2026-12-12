"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Note = { id: string; hash: string; title: string; body: string; at: string; read: boolean };

export function Notes() {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let gone = false;
    async function tick() {
      try {
        const response = await fetch("/api/community", { cache: "no-store" });
        const body = (await response.json()) as { notes?: Note[]; unread?: number };
        if (gone) return;
        setNotes(body.notes ?? []);
        setUnread(body.unread ?? 0);
      } catch {
        if (!gone) setUnread(0);
      }
    }
    void tick();
    const timer = setInterval(() => void tick(), 20000);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, []);

  async function show() {
    setOpen((value) => !value);
    if (unread > 0) {
      await fetch("/api/community", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "read" }),
      });
      setUnread(0);
      setNotes((current) => current.map((note) => ({ ...note, read: true })));
    }
  }

  return (
    <div className="relative">
      <button type="button" onClick={() => void show()} className="relative grid h-9 w-9 place-items-center rounded-full text-steam hover:bg-white/5" aria-label="Notifications">
        <span aria-hidden className="text-lg leading-none">🔔</span>
        {unread > 0 ? <span className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-pink px-1 text-[10px] font-semibold text-white">{unread}</span> : null}
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border border-white/10 bg-header shadow-2xl">
          <p className="border-b border-white/10 px-3 py-2 text-xs tracking-wide text-muted uppercase">Notifications</p>
          {notes.length === 0 ? <p className="px-3 py-4 text-sm text-muted">No key requests yet.</p> : null}
          <ul>
            {notes.map((note) => (
              <li key={note.id} className="border-t border-white/5 px-3 py-3">
                <Link href={`/market/${note.hash}`} className="block" onClick={() => setOpen(false)}>
                  <p className="text-sm font-semibold text-white">{note.body}</p>
                  <p className="mt-1 text-xs text-steam">{note.title}</p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
