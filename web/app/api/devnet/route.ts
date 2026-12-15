import { unstable_noStore as noStore } from "next/cache";

import { chainSnapshot } from "@/lib/chain-cache";
import { chainMode, chainTip, providerLabel } from "@/lib/provider";

export const dynamic = "force-dynamic";

export async function GET() {
  noStore();
  const indexer = providerLabel();
  try {
    const hit = chainMode() === "yano" ? null : await chainSnapshot();
    const block = hit ? hit.snapshot.tip : await chainTip();
    const catchingUp = Boolean(hit?.snapshot.watch && hit.snapshot.watch.until > Date.now());
    return Response.json({
      online: true,
      indexer,
      slot: block.slot,
      height: block.height,
      epoch: block.epoch,
      hash: null,
      catchingUp,
    });
  } catch {
    return Response.json({ online: false, indexer, slot: null, height: null, epoch: null, hash: null });
  }
}
