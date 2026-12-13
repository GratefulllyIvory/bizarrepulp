import { cognitoConfigured, readSession, signOut } from "@/lib/account-server";
import { noticesFor } from "@/lib/council-notices";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await readSession();
  const notices = session?.email ? noticesFor(session.email).map(({ proposalId, label, at }) => ({ proposalId, label, at })) : [];
  return Response.json({ session, cognito: cognitoConfigured(), notices });
}

export async function DELETE() {
  await signOut();
  return Response.json({ ok: true });
}
