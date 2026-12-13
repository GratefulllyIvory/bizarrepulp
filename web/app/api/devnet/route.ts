import { chainTip, providerLabel } from "@/lib/provider";

export const dynamic = "force-dynamic";

export async function GET() {
  const indexer = providerLabel();
  try {
    const block = await chainTip();
    return Response.json({
      online: true,
      indexer,
      slot: block.slot,
      height: block.height,
      epoch: block.epoch,
      hash: null,
    });
  } catch {
    return Response.json({ online: false, indexer, slot: null, height: null, epoch: null, hash: null });
  }
}
