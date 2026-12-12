import { cognitoConfigured, readSession, signOut } from "@/lib/account-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await readSession();
  return Response.json({ session, cognito: cognitoConfigured() });
}

export async function DELETE() {
  await signOut();
  return Response.json({ ok: true });
}
