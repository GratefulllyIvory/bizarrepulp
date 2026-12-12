import { linkWallet } from "@/lib/account-server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { address?: string } | null;
  try {
    const session = await linkWallet(body?.address ?? "");
    return Response.json({ session });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "The wallet was not linked.";
    const status = message.includes("Create an account") ? 401 : 400;
    return Response.json({ error: message }, { status });
  }
}
