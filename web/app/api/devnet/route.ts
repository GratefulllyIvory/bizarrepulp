import { indexerUrl } from "@/lib/state";

export const dynamic = "force-dynamic";

export async function GET() {
  const indexer = indexerUrl();
  try {
    const response = await fetch(`${indexer}blocks/latest`, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error(String(response.status));
    const block = (await response.json()) as { slot?: number; height?: number; epoch?: number; hash?: string };
    return Response.json({
      online: true,
      indexer,
      slot: block.slot ?? null,
      height: block.height ?? null,
      epoch: block.epoch ?? null,
      hash: block.hash ?? null,
    });
  } catch {
    return Response.json({ online: false, indexer, slot: null, height: null, epoch: null, hash: null });
  }
}
