import { signIn } from "@/lib/account-server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { email?: string; password?: string; name?: string } | null;
  try {
    await signIn({ email: body?.email ?? "", password: body?.password ?? "", name: body?.name });
    return Response.json({ ok: true });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "Sign-in failed.";
    return Response.json({ error: message }, { status: 400 });
  }
}
