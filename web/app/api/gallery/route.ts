import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { readSession } from "@/lib/account-server";
import { pulpDataDir } from "@/lib/data-dir";
import { paymentKey } from "@/lib/keys";
import { loadChain } from "@/lib/state";

export const dynamic = "force-dynamic";

const ROOT = path.join(pulpDataDir(), "bizarrepulp-gallery");
const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
};

function safeName(file: string): string | null {
  if (!/^[\w.-]+$/.test(file) || file.includes("..")) return null;
  return TYPES[path.extname(file).toLowerCase()] ? file : null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const hash = url.searchParams.get("hash") ?? "";
  const file = safeName(url.searchParams.get("file") ?? "");
  if (!/^[0-9a-f]{64}$/.test(hash) || !file) return new Response("Missing file.", { status: 400 });
  const full = path.join(ROOT, hash, file);
  if (!existsSync(full)) return new Response("Not found.", { status: 404 });
  const type = TYPES[path.extname(file).toLowerCase()];
  return new Response(readFileSync(full), { headers: { "content-type": type, "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  const session = await readSession();
  if (!session?.address) return Response.json({ ok: false, title: "Sign in as the maker first." }, { status: 401 });
  if (session.provider === "guest") {
    return Response.json({ ok: false, title: "A guest wallet is not saved. Create an account to edit a page." }, { status: 403 });
  }
  const form = await request.formData();
  const hash = String(form.get("hash") ?? "");
  const file = form.get("file");
  if (!/^[0-9a-f]{64}$/.test(hash) || !(file instanceof File)) {
    return Response.json({ ok: false, title: "Choose an image or an mp4." });
  }
  const ext = path.extname(file.name).toLowerCase();
  if (!TYPES[ext]) return Response.json({ ok: false, title: "Use a jpg, png, webp, or mp4." });
  const { press } = await loadChain();
  const game = press.games.find((item) => item.hash === hash);
  if (!game) return Response.json({ ok: false, title: "That game is not on the press." }, { status: 404 });
  if (paymentKey(session.address) !== game.owner) {
    return Response.json({ ok: false, title: "Only the maker can change this gallery." }, { status: 403 });
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const limit = ext === ".mp4" ? 40_000_000 : 8_000_000;
  if (bytes.length > limit) return Response.json({ ok: false, title: "That file is too large for this desk." });
  const name = `${randomUUID()}${ext}`;
  const dir = path.join(ROOT, hash);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, name), bytes);
  return Response.json({ ok: true, src: `/api/gallery?hash=${hash}&file=${name}` });
}
