import { createReadStream } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";

import { readSession } from "@/lib/account-server";
import { openContentKey } from "@/lib/content-crypt";
import { editionsHeld } from "@/lib/keys";
import { packageByHash } from "@/lib/packages";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "private, no-store" };

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: NO_STORE });
}

async function holder(hash: string) {
  const session = await readSession();
  if (!session?.address) return { error: json({ ok: false, title: "Sign in to download." }, 401) };
  const held = await editionsHeld(session.address, hash);
  if (held.length === 0) return { error: json({ ok: false, title: "A key for this package has to be on the linked wallet." }, 403) };
  return { error: null };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const hash = url.searchParams.get("hash") ?? "";
  const packaged = packageByHash(hash);
  if (!packaged?.pin) return json({ ok: false, title: "This hash has no pin." }, 404);
  if (url.searchParams.get("file")) {
    return json({ ok: false, title: "Use the download button. It asks for the key, then opens the file." }, 400);
  }
  return json({
    ok: packaged.pin.sha256 === hash,
    title: packaged.title,
    hash: packaged.pin.sha256,
    bytes: packaged.pin.bytes,
    match: packaged.pin.sha256 === hash,
    scanned: Boolean(packaged.scan?.clean),
    encrypted: Boolean(packaged.seal?.ipfs),
    ipfs: packaged.seal?.ipfs ?? "",
    files: packaged.files.map((item) => ({ name: item.name, bytes: item.bytes })),
  });
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const hash = url.searchParams.get("hash") ?? "";
  const file = url.searchParams.get("file") ?? "";
  const mode = url.searchParams.get("mode") === "cipher" ? "cipher" : "open";
  const packaged = packageByHash(hash);
  if (!packaged?.pin) return json({ ok: false, title: "This hash has no pin." }, 404);
  const named = packaged.files.find((item) => item.name === file);
  if (!named) return json({ ok: false, title: "That file is not in the pin." }, 404);
  const gate = await holder(hash);
  if (gate.error) return gate.error;
  if (packaged.seal?.ipfs) {
    if (mode === "cipher") {
      const full = path.join(packaged.directory, packaged.seal.cipherName);
      if (path.basename(full) !== packaged.seal.cipherName) return json({ ok: false, title: "The encrypted file is missing." }, 400);
      const stream = Readable.toWeb(createReadStream(full)) as ReadableStream;
      return new Response(stream, {
        headers: {
          ...NO_STORE,
          "content-type": "application/octet-stream",
          "content-length": String(packaged.seal.cipherBytes),
        },
      });
    }
    return json({
      ok: true,
      title: packaged.title,
      name: named.name,
      cid: packaged.seal.ipfs,
      iv: packaged.seal.iv,
      key: openContentKey(packaged.seal.wrappedKey),
    });
  }
  const full = path.join(packaged.directory, named.name);
  if (path.basename(full) !== named.name) return json({ ok: false, title: "That file is not in the pin." }, 400);
  const stream = Readable.toWeb(createReadStream(full)) as ReadableStream;
  return new Response(stream, {
    headers: {
      ...NO_STORE,
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="${named.name}"`,
      "content-length": String(named.bytes),
    },
  });
}
