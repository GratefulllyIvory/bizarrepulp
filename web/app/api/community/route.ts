import { accountByPaymentKey, readSession } from "@/lib/account-server";
import { addComment, closeRequests, gameBoard, markNotesRead, notesFor, rate, requestKey, savePage, unreadCount } from "@/lib/community";
import { editionsHeld, paymentKey } from "@/lib/keys";
import { loadChain } from "@/lib/state";

export const dynamic = "force-dynamic";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export async function GET() {
  const session = await readSession();
  if (!session) return Response.json({ notes: [], unread: 0 });
  return Response.json({ notes: notesFor(session.sub), unread: unreadCount(session.sub) });
}

export async function POST(request: Request) {
  const session = await readSession();
  if (!session) return Response.json({ ok: false, title: "Sign in first." }, { status: 401 });
  if (session.provider === "guest") {
    return Response.json({ ok: false, title: "A guest wallet is not saved. Create an account to post." }, { status: 403 });
  }
  let action = "";
  let hash = "";
  let body = "";
  let up = false;
  let headline = "";
  let about = "";
  let video = "";
  let shots: unknown = [];
  try {
    const parsed = (await request.json()) as Record<string, unknown>;
    action = text(parsed.action);
    hash = text(parsed.hash);
    body = text(parsed.body);
    headline = text(parsed.headline);
    about = text(parsed.about);
    video = text(parsed.video);
    shots = parsed.shots;
    up = parsed.up === true;
  } catch {
    action = "";
  }
  if (action === "read") {
    markNotesRead(session.sub);
    return Response.json({ ok: true });
  }
  const { press } = await loadChain();
  const game = press.games.find((item) => item.hash === hash);
  if (!game) return Response.json({ ok: false, title: "That game is not on the press." }, { status: 404 });
  const creator = accountByPaymentKey(game.owner);
  const mine = paymentKey(session.address) === game.owner;
  if (action === "comment") {
    try {
      addComment({ hash, sub: session.sub, name: session.name, body });
    } catch (caught) {
      return Response.json({ ok: false, title: caught instanceof Error ? caught.message : "The comment was not saved." });
    }
    return Response.json({ ok: true, board: gameBoard(hash, session.sub) });
  }
  if (action === "rate") {
    if (!session.address) return Response.json({ ok: false, title: "Link a wallet before rating." });
    const held = await editionsHeld(session.address, hash);
    if (held.length === 0) return Response.json({ ok: false, title: "Only a wallet that holds a key can rate this game." });
    rate({ hash, sub: session.sub, name: session.name, up });
    return Response.json({ ok: true, board: gameBoard(hash, session.sub) });
  }
  if (action === "request") {
    if (mine) return Response.json({ ok: false, title: "The maker mints keys. Players are the ones who ask." });
    if (!creator) return Response.json({ ok: false, title: "No account on this desk owns that game." });
    requestKey({ hash, sub: session.sub, name: session.name, creatorSub: creator.sub, title: game.title });
    return Response.json({ ok: true, board: gameBoard(hash, session.sub) });
  }
  if (action === "page") {
    if (!mine) return Response.json({ ok: false, title: "Only the maker can edit this page." }, { status: 403 });
    savePage({ hash, headline, about, shots, video });
    return Response.json({ ok: true, board: gameBoard(hash, session.sub) });
  }
  if (action === "clear") {
    if (!mine) return Response.json({ ok: false, title: "Only the maker can close key requests." }, { status: 403 });
    closeRequests(hash);
    return Response.json({ ok: true, board: gameBoard(hash, session.sub) });
  }
  return Response.json({ ok: false, title: "Unknown community action." });
}
