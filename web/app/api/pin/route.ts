import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { readSession } from "@/lib/account-server";
import { sealZip } from "@/lib/content-crypt";
import { isZip, scanZip, zipName } from "@/lib/malware-scan";
import { cleanPackage, savePinnedPackage } from "@/lib/packages";
import { pinDirectory, publishCiphertext } from "@/lib/pin-store";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const MAX_BYTES = 200_000_000;

export async function GET(request: Request) {
  const hash = new URL(request.url).searchParams.get("hash")?.trim().toLowerCase() ?? "";
  if (!/^[0-9a-f]{64}$/.test(hash)) {
    return Response.json({ ok: false, title: "The package hash is not 64 hex characters." }, { status: 400 });
  }
  const found = cleanPackage(hash);
  return Response.json({
    ok: Boolean(found),
    scanned: Boolean(found),
    sha256: found?.pin?.sha256 ?? "",
    title: found ? "This zip has a clean scan and an encrypted pin." : "This hash has no clean encrypted pin on the desk.",
  });
}

export async function POST(request: Request) {
  const session = await readSession();
  if (!session) {
    return Response.json({ ok: false, title: "Sign in before pinning a package." }, { status: 401 });
  }
  const length = Number(request.headers.get("content-length") ?? "0");
  if (!Number.isFinite(length) || length < 1 || length > MAX_BYTES) {
    return Response.json({ ok: false, title: "Send one zip, up to 200 MB." }, { status: 400 });
  }
  const named = zipName(request.headers.get("x-pulp-filename") ?? "package.zip");
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length < 1 || bytes.length > MAX_BYTES || !isZip(bytes)) {
    return Response.json({ ok: false, title: "Publish one .zip of the game. A loose exe or pck is refused." }, { status: 400 });
  }
  try {
    const scan = await scanZip(bytes);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const sealed = sealZip(bytes);
    const ipfs = await publishCiphertext(sealed.body);
    const folder = path.join(pinDirectory(), sha256);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "package.enc"), sealed.body);
    const title = named.replace(/\.zip$/i, "").slice(0, 80) || "Package";
    savePinnedPackage({
      title,
      directory: folder,
      files: [{ name: named, bytes: bytes.length, sha256 }],
      scan: { clean: true, at: new Date().toISOString(), detail: scan.detail },
      pin: { cid: ipfs, sha256, bytes: bytes.length },
      seal: { iv: sealed.iv, wrappedKey: sealed.wrappedKey, cipherName: "package.enc", cipherBytes: sealed.body.length, ipfs },
    });
    return Response.json({
      ok: true,
      title: "The zip is clean, encrypted, and pinned.",
      lines: [scan.detail, "Register this SHA-256 as the package hash.", "The public IPFS copy is encrypted."],
      sha256,
      ipfs,
      bytes: bytes.length,
      scanned: true,
    });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "The pin did not land.";
    return Response.json({ ok: false, title: message, lines: [] }, { status: 422 });
  }
}
