import { loadChain } from "@/lib/state";
import { CLAIM_IMAGE_BYTES, CLAIM_IMAGE_LIMIT, claimImageType, readClaimImage, saveClaimPacket } from "@/lib/claim-desk";

export const dynamic = "force-dynamic";

const SAVED =
  "Saved on this desk. The running chain is the previous scripts, so this did not open a claim there.";

function onDesk(request: Request): boolean {
  const host = new URL(request.url).hostname;
  return host === "localhost" || host === "127.0.0.1";
}

export async function GET(request: Request) {
  if (!onDesk(request)) return new Response("Not found.", { status: 404 });
  const url = new URL(request.url);
  const image = readClaimImage(url.searchParams.get("id") ?? "", url.searchParams.get("file") ?? "");
  if (!image) return new Response("Not found.", { status: 404 });
  return new Response(new Uint8Array(image.bytes), { headers: { "content-type": image.type, "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  if (!onDesk(request)) return Response.json({ ok: false, title: "Claim evidence is saved only on this desk." }, { status: 403 });
  const form = await request.formData();
  const gameHash = String(form.get("gameHash") ?? "").toLowerCase();
  const justification = String(form.get("justification") ?? "").trim();
  const bounty = String(form.get("bounty") ?? "").trim();
  const files = form.getAll("images").filter((item): item is File => item instanceof File && item.size > 0);
  if (!/^[0-9a-f]{64}$/.test(gameHash)) return Response.json({ ok: false, title: "Name the game by its 32-byte hash." }, { status: 400 });
  if (justification.length === 0 || justification.length > 4000) {
    return Response.json({ ok: false, title: "Write the justification in 4000 characters or fewer." }, { status: 400 });
  }
  if (!/^\d+$/.test(bounty)) return Response.json({ ok: false, title: "The extra PULP is a whole number, or 0." }, { status: 400 });
  if (files.length > CLAIM_IMAGE_LIMIT) return Response.json({ ok: false, title: "A claim can include 5 images." }, { status: 400 });
  const { press } = await loadChain();
  if (!press.games.some((game) => game.hash.toLowerCase() === gameHash)) {
    return Response.json({ ok: false, title: "That game is not on this press." }, { status: 404 });
  }
  const stored: Array<{ name: string; bytes: Buffer }> = [];
  for (const file of files) {
    const type = claimImageType(file.name);
    if (!type) return Response.json({ ok: false, title: "Use a jpg, png, or webp." }, { status: 400 });
    if (file.size > CLAIM_IMAGE_BYTES) return Response.json({ ok: false, title: "Each image has to be 4 MB or smaller." }, { status: 400 });
    stored.push({ name: file.name, bytes: Buffer.from(await file.arrayBuffer()) });
  }
  const packet = saveClaimPacket({ gameHash, justification, bounty, files: stored });
  return Response.json({ ok: true, id: packet.id, title: SAVED });
}
