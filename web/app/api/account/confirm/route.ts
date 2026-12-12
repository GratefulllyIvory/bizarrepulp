import { confirmAccount } from "@/lib/account-server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    name?: string;
    email?: string;
    password?: string;
    code?: string;
  } | null;
  try {
    await confirmAccount({
      name: body?.name ?? "",
      email: body?.email ?? "",
      password: body?.password ?? "",
      code: body?.code ?? "",
    });
    return Response.json({ ok: true });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "The code was not accepted.";
    return Response.json({ error: message }, { status: 400 });
  }
}
