import { loadChain } from "@/lib/state";

export const dynamic = "force-dynamic";

export async function GET() {
  const { press } = await loadChain();
  return Response.json(press);
}
