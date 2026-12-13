type Quote = { ok: boolean; title: string; lines: string[]; partialTx?: string };

export type ChainSigner = {
  connected: { address: string; networkId: number } | null;
  utxos: () => Promise<unknown[]>;
  signTx: (tx: string) => Promise<string>;
};

export async function submitChain(signer: ChainSigner, action: Record<string, unknown>): Promise<Quote> {
  if (!signer.connected || signer.connected.networkId !== 1) {
    return { ok: false, title: "Connect a mainnet wallet.", lines: ["This desk does not sign with the local test key."] };
  }
  const utxos = await signer.utxos();
  const built = await fetch("/api/tx", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...action, changeAddress: signer.connected.address, utxos }, (_key, value) =>
      typeof value === "bigint" ? value.toString() : value,
    ),
  });
  const payload = (await built.json()) as Quote;
  if (!built.ok || !payload.partialTx) return payload;
  const witness = await signer.signTx(payload.partialTx);
  const submitted = await fetch("/api/tx", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "submit", partialTx: payload.partialTx, witness }),
  });
  return (await submitted.json()) as Quote;
}
