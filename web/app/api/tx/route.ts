import { buildUserAction, submitWitnessed, type ChainAction } from "bizarrepulp-off-chain/browser";
import type { UTxO } from "@meshsdk/core";
import { after } from "next/server";

import { chainSnapshot, watchSubmittedTx } from "@/lib/chain-cache";
import { mintPriceProblem } from "@/lib/mint";
import { cleanPackage } from "@/lib/packages";

export const dynamic = "force-dynamic";

const ACTIONS = new Set<ChainAction>(["claim", "buy-pulp", "publish", "mint-edition", "mint-and-list", "cancel-listing", "list-key", "buy-listing"]);

function fail(title: string, detail?: string, status = 400) {
  return Response.json({ ok: false, title, lines: detail ? [detail] : [] }, { status });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return fail("The request was empty.");
  if ("words" in body || "mnemonic" in body || "seed" in body) return fail("This desk does not accept a wallet seed.");
  try {
    if (body.action === "submit") {
      const partialTx = typeof body.partialTx === "string" ? body.partialTx : "";
      const witness = typeof body.witness === "string" ? body.witness : "";
      const txHash = await submitWitnessed(partialTx, witness);
      watchSubmittedTx(txHash);
      after(async () => {
        const wanted = txHash.toLowerCase();
        for (let attempt = 0; attempt < 6; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 20000));
          try {
            const hit = await chainSnapshot();
            if (!hit.snapshot.watch || hit.snapshot.watch.txHash !== wanted) return;
          } catch {
            return;
          }
        }
      });
      return Response.json({
        ok: true,
        title: "Submitted to mainnet.",
        lines: [`Transaction ${txHash}`, `https://cardanoscan.io/transaction/${txHash}`, "The market shows it once this block is in."],
      });
    }
    const action = body.action;
    if (typeof action !== "string" || !ACTIONS.has(action as ChainAction)) return fail("Unknown mainnet action.");
    if (action === "publish") {
      const problem = mintPriceProblem(typeof body.mintPrice === "string" ? body.mintPrice : "");
      if (problem) return fail(problem);
      const contentHash = typeof body.contentHash === "string" ? body.contentHash.trim().toLowerCase() : "";
      if (!cleanPackage(contentHash)) {
        return fail("Pin the zip on this desk before registering.", "The desk scans it and keeps it only when the scan is clean.");
      }
    }
    const changeAddress = typeof body.changeAddress === "string" ? body.changeAddress : "";
    const utxos = Array.isArray(body.utxos) ? (body.utxos as UTxO[]) : [];
    const built = await buildUserAction({
      action: action as ChainAction,
      changeAddress,
      utxos,
      pulp: typeof body.pulp === "string" ? body.pulp : undefined,
      contentHash: typeof body.contentHash === "string" ? body.contentHash : undefined,
      title: typeof body.title === "string" ? body.title : undefined,
      maxCopies: typeof body.maxCopies === "string" ? body.maxCopies : undefined,
      royaltyBps: typeof body.royaltyBps === "string" ? body.royaltyBps : undefined,
      mintPrice: typeof body.mintPrice === "string" ? body.mintPrice : undefined,
      allowAda: body.allowAda !== false,
      allowPulp: body.allowPulp === true,
      royaltyAddress: typeof body.royaltyAddress === "string" ? body.royaltyAddress : undefined,
      price: typeof body.price === "string" ? body.price : undefined,
      edition: typeof body.edition === "string" ? body.edition : undefined,
      currency: body.currency === "ada" ? "ada" : body.currency === "pulp" ? "pulp" : undefined,
    });
    return Response.json({
      ok: true,
      title: "Sign this transaction in your wallet.",
      lines: [`${built.bytes.toLocaleString("en-US")} bytes`],
      partialTx: built.partialTx,
    });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "The transaction was not built.";
    return fail(message.split("\n")[0]?.slice(0, 280) || "The transaction was not built.", undefined, 400);
  }
}
