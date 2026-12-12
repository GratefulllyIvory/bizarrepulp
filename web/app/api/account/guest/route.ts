import { continueAsGuest } from "@/lib/account-server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { address?: string } | null;
  try {
    const session = await continueAsGuest(body?.address ?? "");
    return Response.json({ session });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "The guest wallet was not opened.";
    return Response.json({ error: message }, { status: 400 });
  }
}
