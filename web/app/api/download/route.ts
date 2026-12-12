import { createReadStream } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";

import { readSession } from "@/lib/account-server";
import { editionsHeld } from "@/lib/keys";
import { packageByHash } from "@/lib/packages";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const hash = url.searchParams.get("hash") ?? "";
  const file = url.searchParams.get("file");
  const packaged = packageByHash(hash);
  if (!packaged?.pin) {
    return Response.json({ ok: false, title: "This hash has no local pin." }, { status: 404 });
  }
  const info = {
    ok: packaged.pin.sha256 === hash,
    title: packaged.title,
    hash: packaged.pin.sha256,
    cid: packaged.pin.cid,
    bytes: packaged.pin.bytes,
    match: packaged.pin.sha256 === hash,
    scanned: Boolean(packaged.scan?.clean),
    files: packaged.files,
  };
  if (!file) return Response.json(info);
  const named = packaged.files.find((item) => item.name === file);
  if (!named) return Response.json({ ok: false, title: "That file is not in the pin." }, { status: 404 });
  const session = await readSession();
  if (!session?.address) return Response.json({ ok: false, title: "Sign in to download." }, { status: 401 });
  const held = await editionsHeld(session.address, hash);
  if (held.length === 0) {
    return Response.json({ ok: false, title: "A key for this package has to be on the linked wallet." }, { status: 403 });
  }
  const full = path.join(packaged.directory, named.name);
  if (path.basename(full) !== named.name) return Response.json({ ok: false, title: "That file is not in the pin." }, { status: 400 });
  const stream = Readable.toWeb(createReadStream(full)) as ReadableStream;
  return new Response(stream, {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="${named.name}"`,
      "content-length": String(named.bytes),
    },
  });
}
