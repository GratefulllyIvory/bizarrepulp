import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { pulpDataFile } from "./data-dir";

const FILE = pulpDataFile("bizarrepulp-community.json");

export type Comment = { id: string; hash: string; sub: string; name: string; body: string; at: string };
export type Rating = { hash: string; sub: string; name: string; up: boolean; at: string };
export type KeyRequest = { id: string; hash: string; sub: string; name: string; at: string; open: boolean };
export type Note = { id: string; forSub: string; hash: string; title: string; body: string; at: string; read: boolean };
export type Shot = { src: string; caption: string };
export type PageCopy = { hash: string; headline: string; about: string; shots: Shot[]; video: string };

type Store = {
  comments: Comment[];
  ratings: Rating[];
  requests: KeyRequest[];
  notes: Note[];
  pages: PageCopy[];
};

function empty(): Store {
  return { comments: [], ratings: [], requests: [], notes: [], pages: [] };
}

function load(): Store {
  if (!existsSync(FILE)) return empty();
  try {
    const parsed = JSON.parse(readFileSync(FILE, "utf8")) as Partial<Store>;
    return {
      comments: Array.isArray(parsed.comments) ? parsed.comments : [],
      ratings: Array.isArray(parsed.ratings) ? parsed.ratings : [],
      requests: Array.isArray(parsed.requests) ? parsed.requests : [],
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
      pages: Array.isArray(parsed.pages) ? parsed.pages.map(normalizePage) : [],
    };
  } catch {
    return empty();
  }
}

function save(store: Store) {
  writeFileSync(FILE, `${JSON.stringify(store, null, 2)}\n`);
}

export function reviewLabel(up: number, down: number): string {
  const total = up + down;
  if (total === 0) return "No user reviews";
  const pct = up / total;
  if (total < 10) {
    if (pct >= 0.7) return "Positive";
    if (pct >= 0.4) return "Mixed";
    return "Negative";
  }
  if (pct >= 0.95) return "Overwhelmingly Positive";
  if (pct >= 0.8) return "Very Positive";
  if (pct >= 0.7) return "Mostly Positive";
  if (pct >= 0.4) return "Mixed";
  if (pct >= 0.2) return "Mostly Negative";
  return "Overwhelmingly Negative";
}

function normalizePage(page: PageCopy): PageCopy {
  return {
    hash: page.hash,
    headline: page.headline ?? "",
    about: page.about ?? "",
    shots: Array.isArray(page.shots) ? page.shots : [],
    video: page.video ?? "",
  };
}

export function ratingIndex(): Record<string, number> {
  const grouped = new Map<string, { up: number; down: number }>();
  for (const rating of load().ratings) {
    const row = grouped.get(rating.hash) ?? { up: 0, down: 0 };
    if (rating.up) row.up += 1;
    else row.down += 1;
    grouped.set(rating.hash, row);
  }
  const scores: Record<string, number> = {};
  for (const [hash, row] of grouped) {
    const total = row.up + row.down;
    scores[hash] = total === 0 ? -1 : row.up / total;
  }
  return scores;
}

export function pageFor(hash: string): PageCopy | null {
  return load().pages.find((page) => page.hash === hash) ?? null;
}

export function gameBoard(hash: string, viewer: string | null) {
  const store = load();
  const comments = store.comments.filter((item) => item.hash === hash).slice(-40).reverse();
  const ratings = store.ratings.filter((item) => item.hash === hash);
  const up = ratings.filter((item) => item.up).length;
  const down = ratings.length - up;
  const mine = viewer ? ratings.find((item) => item.sub === viewer) ?? null : null;
  const requests = store.requests.filter((item) => item.hash === hash && item.open);
  return {
    comments,
    up,
    down,
    label: reviewLabel(up, down),
    mine: mine ? mine.up : null,
    requests: requests.map((item) => ({ id: item.id, name: item.name, at: item.at })),
    asked: Boolean(viewer && requests.some((item) => item.sub === viewer)),
    page: store.pages.find((item) => item.hash === hash) ?? null,
  };
}

export function notesFor(sub: string): Note[] {
  return load()
    .notes.filter((note) => note.forSub === sub)
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 30);
}

export function unreadCount(sub: string): number {
  return load().notes.filter((note) => note.forSub === sub && !note.read).length;
}

export function addComment(input: { hash: string; sub: string; name: string; body: string }) {
  const body = input.body.replace(/\s+/g, " ").trim().slice(0, 500);
  if (body.length < 2) throw new Error("Write a comment first.");
  const store = load();
  store.comments.push({ id: randomUUID(), hash: input.hash, sub: input.sub, name: input.name, body, at: new Date().toISOString() });
  save(store);
}

export function rate(input: { hash: string; sub: string; name: string; up: boolean }) {
  const store = load();
  const next = store.ratings.filter((item) => !(item.hash === input.hash && item.sub === input.sub));
  next.push({ hash: input.hash, sub: input.sub, name: input.name, up: input.up, at: new Date().toISOString() });
  store.ratings = next;
  save(store);
}

export function requestKey(input: { hash: string; sub: string; name: string; creatorSub: string; title: string }) {
  const store = load();
  const existing = store.requests.find((item) => item.hash === input.hash && item.sub === input.sub && item.open);
  if (existing) return;
  store.requests.push({
    id: randomUUID(),
    hash: input.hash,
    sub: input.sub,
    name: input.name,
    at: new Date().toISOString(),
    open: true,
  });
  store.notes.push({
    id: randomUUID(),
    forSub: input.creatorSub,
    hash: input.hash,
    title: input.title,
    body: `${input.name} requested more keys.`,
    at: new Date().toISOString(),
    read: false,
  });
  save(store);
}

export function closeRequests(hash: string) {
  const store = load();
  for (const item of store.requests) {
    if (item.hash === hash && item.open) item.open = false;
  }
  save(store);
}

export function markNotesRead(sub: string) {
  const store = load();
  for (const note of store.notes) {
    if (note.forSub === sub) note.read = true;
  }
  save(store);
}

function isImageShot(src: string): boolean {
  return !src.split("?")[0].toLowerCase().endsWith(".mp4");
}

/** First gallery image for each hash. That image is the market, featured, and collection cover. */
export function galleryCovers(): Record<string, string> {
  const covers: Record<string, string> = {};
  for (const page of load().pages) {
    const shot = page.shots.find((item) => isImageShot(item.src));
    if (shot) covers[page.hash] = shot.src;
  }
  return covers;
}

function cleanShots(value: unknown): Shot[] {
  if (!Array.isArray(value)) return [];
  const shots: Shot[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const src = String((item as Shot).src ?? "").trim();
    const caption = String((item as Shot).caption ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    const local = src.startsWith("/games/") || src.startsWith("/api/gallery?");
    if (!local || src.length > 240) continue;
    shots.push({ src, caption });
    if (shots.length === 8) break;
  }
  return shots;
}

export function savePage(input: { hash: string; headline: string; about: string; shots?: unknown; video?: string }) {
  const store = load();
  const headline = input.headline.replace(/\s+/g, " ").trim().slice(0, 140);
  const about = input.about.replace(/\s+/g, " ").trim().slice(0, 1200);
  const videoRaw = (input.video ?? "").trim();
  const video = videoRaw.startsWith("/games/") || videoRaw.startsWith("/api/gallery?") ? videoRaw.slice(0, 240) : "";
  const next = store.pages.filter((page) => page.hash !== input.hash);
  next.push({ hash: input.hash, headline, about, shots: cleanShots(input.shots), video });
  store.pages = next;
  save(store);
}
