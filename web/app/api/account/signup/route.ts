import { signUp } from "@/lib/account-server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { name?: string; email?: string; password?: string } | null;
  try {
    const result = await signUp({
      name: body?.name ?? "",
      email: body?.email ?? "",
      password: body?.password ?? "",
    });
    return Response.json(result);
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "The account was not created.";
    return Response.json({ error: message }, { status: 400 });
  }
}
