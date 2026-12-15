"use client";

import { useState } from "react";

const GATEWAYS = ["https://ipfs.io/ipfs/", "https://dweb.link/ipfs/", "https://w3s.link/ipfs/"];

function bufferOf(value: string): ArrayBuffer {
  const bin = atob(value);
  const out = new ArrayBuffer(bin.length);
  const view = new Uint8Array(out);
  for (let i = 0; i < bin.length; i += 1) view[i] = bin.charCodeAt(i);
  return out;
}

function save(bytes: ArrayBuffer, name: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function KeyDownload({ hash, name, className = "" }: { hash: string; name: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function open() {
    setBusy(true);
    setError("");
    try {
      const opened = await fetch(`/api/download?hash=${encodeURIComponent(hash)}&file=${encodeURIComponent(name)}`, { method: "POST" });
      const type = opened.headers.get("content-type") ?? "";
      if (!type.includes("application/json")) {
        if (!opened.ok) throw new Error("The download was refused.");
        save(await opened.arrayBuffer(), name);
        return;
      }
      const meta = (await opened.json()) as { ok?: boolean; title?: string; cid?: string; iv?: string; key?: string; name?: string };
      if (!meta.ok || !meta.key || !meta.iv) throw new Error(meta.title || "The decryption key was refused.");
      let cipher: ArrayBuffer | null = null;
      if (meta.cid) {
        for (const gateway of GATEWAYS) {
          try {
            const response = await fetch(`${gateway}${meta.cid}`);
            if (response.ok) {
              cipher = await response.arrayBuffer();
              break;
            }
          } catch {
            cipher = null;
          }
        }
      }
      if (!cipher) {
        const fallback = await fetch(`/api/download?hash=${encodeURIComponent(hash)}&file=${encodeURIComponent(name)}&mode=cipher`, { method: "POST" });
        if (!fallback.ok) throw new Error("The encrypted file did not download.");
        cipher = await fallback.arrayBuffer();
      }
      const cryptoKey = await crypto.subtle.importKey("raw", bufferOf(meta.key), "AES-GCM", false, ["decrypt"]);
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bufferOf(meta.iv) }, cryptoKey, cipher);
      save(plain, meta.name || name);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The download failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" disabled={busy} onClick={() => void open()} className={className || "text-steam"}>
        {busy ? "Opening…" : "Download"}
      </button>
      {error ? <span className="text-xs text-pink">{error}</span> : null}
    </span>
  );
}
