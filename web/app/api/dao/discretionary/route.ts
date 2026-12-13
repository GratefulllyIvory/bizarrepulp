import { readSession } from "@/lib/account-server";
import { councilSignerEmails } from "@/lib/council-notices";

export const dynamic = "force-dynamic";

/// Opening a discretionary proposal is limited to a council account.
/// The protocol also requires the council key on that transaction. This desk does not hold the key.
export async function POST(request: Request) {
  const session = await readSession();
  const email = session?.email?.trim().toLowerCase() ?? "";
  if (!email) {
    return Response.json({ error: "Sign in with a council account to open a discretionary proposal." }, { status: 401 });
  }
  if (!councilSignerEmails().includes(email)) {
    return Response.json({ error: "Only a council account can open a discretionary proposal." }, { status: 403 });
  }
  let kind = "";
  let amount = "";
  let hash = "";
  try {
    const body = (await request.json()) as { kind?: unknown; amount?: unknown; hash?: unknown };
    kind = body.kind === "operate" || body.kind === "setOpsCap" || body.kind === "migrate" ? body.kind : "";
    amount = typeof body.amount === "string" ? body.amount.trim() : "";
    hash = typeof body.hash === "string" ? body.hash.trim() : "";
  } catch {
    kind = "";
  }
  if (kind === "migrate") {
    if (!/^[0-9a-fA-F]{56}$/.test(hash)) {
      return Response.json({ error: "A migration names 28 bytes of hex." }, { status: 400 });
    }
  } else if (!kind || !/^\d+$/.test(amount) || BigInt(amount) <= 0n) {
    return Response.json({ error: "Name an operating draw or a cap, and an amount above zero." }, { status: 400 });
  }
  if (kind === "setOpsCap" && BigInt(amount) > 36_300_000n) {
    return Response.json({ error: "The yearly cap cannot pass 36,300,000 PULP." }, { status: 400 });
  }
  return Response.json(
    { error: "The council key has to sign this open on the protocol. This desk does not hold that key, so the proposal was not sent." },
    { status: 409 },
  );
}
