"use client";

import { useState } from "react";

type PinResult = {
  ok: boolean;
  title: string;
  cid?: string;
  sha256?: string;
  bytes?: number;
  bucket?: string | null;
  ipfs?: string | null;
  lines?: string[];
};

export function PinUpload() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PinResult | null>(null);

  async function submit() {
    if (!file) return;
    setBusy(true);
    setResult(null);
    try {
      if (!file.name.toLowerCase().endsWith(".zip")) {
        setResult({ ok: false, title: "Publish one .zip of the game. A loose exe or pck is refused." });
        setBusy(false);
        return;
      }
      const response = await fetch("/api/pin", {
        method: "POST",
        headers: { "content-type": "application/octet-stream", "x-pulp-filename": file.name },
        body: file,
      });
      setResult((await response.json()) as PinResult);
    } catch (caught) {
      setResult({ ok: false, title: caught instanceof Error ? caught.message : "The pin did not land." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-md bg-panel px-4 py-4 shadow-[0_0_0_1px_rgba(102,192,244,0.25)]">
      <p className="text-[11px] font-semibold tracking-wide text-steam uppercase">Real pin</p>
      <h2 className="text-lg font-semibold text-white">Pin a package</h2>
      <p className="text-sm leading-relaxed text-body">
        Upload one zip, up to 200 MB. This server scans it, encrypts it, and pins the encrypted file on IPFS. The desk does not keep the encrypted file. A threat, a bad zip, or a missing scanner is refused and nothing is stored. The SHA-256 of the plain zip is the package hash to register. Anyone who finds the IPFS address downloads ciphertext. A wallet that holds a key for that hash receives the decryption key. Sign in first.
      </p>
      <input
        type="file"
        accept=".zip,application/zip"
        className="block w-full text-sm text-body file:mr-3 file:rounded-sm file:border-0 file:bg-steam file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-header"
        onChange={(event) => setFile(event.target.files?.[0] ?? null)}
      />
      <button type="button" disabled={!file || busy} onClick={() => void submit()} className="rounded-sm bg-gradient-to-b from-[#7cbf24] to-[#4c6b22] px-4 py-2 text-sm font-semibold text-[#e8ffb0] disabled:opacity-40">
        {busy ? "Scanning…" : "Pin this zip"}
      </button>
      {result ? (
        <div className="space-y-1 text-sm">
          <p className={result.ok ? "text-white" : "text-pink"}>{result.title}</p>
          {result.sha256 ? <p className="font-mono text-[11px] break-all text-muted">Package hash {result.sha256}</p> : null}
          {result.ipfs ? <p className="font-mono text-[11px] break-all text-steam">Encrypted IPFS address {result.ipfs}</p> : null}
          {result.bucket ? <p className="text-xs text-muted">Bucket {result.bucket}</p> : null}
          {result.lines?.map((line) => (
            <p key={line} className={result.ok ? "text-xs text-muted" : "text-xs text-pink"}>{line}</p>
          ))}
        </div>
      ) : null}
    </section>
  );
}
