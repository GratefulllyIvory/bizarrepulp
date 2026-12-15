import { readSession } from "@/lib/account-server";
import { addAllocation, addSpend, board, BUCKETS, castVote, type Bucket, spendStatus } from "@/lib/dao-board";
import { loadProfile } from "@/lib/profile";
import { loadChain } from "@/lib/state";
import { votingPower } from "@/lib/voting";

export const dynamic = "force-dynamic";

async function viewer() {
  const session = await readSession();
  let pulp = 0;
  if (session?.address) {
    try {
      const profile = await loadProfile(session.address);
      const whole = BigInt(profile.pulpRaw || "0") / 1_000_000n;
      pulp = whole > 1_000_000n ? 1_000_000 : Number(whole);
    } catch {
      pulp = 0;
    }
  }
  return { session, pulp, power: votingPower(pulp) };
}

export async function GET() {
  const { session, pulp, power } = await viewer();
  const { press } = await loadChain();
  const dao = BigInt(press.protocol?.buckets.dao ?? "0");
  const minimum = (dao * 20n) / 100n;
  const current = board();
  return Response.json({
    ...current,
    pulp,
    power,
    signedIn: Boolean(session),
    minimum: minimum.toString(),
    spends: spendStatus(current.spends, minimum),
  });
}

export async function POST(request: Request) {
  const { session, power } = await viewer();
  if (!session) return Response.json({ ok: false, title: "Sign in to take part." }, { status: 401 });
  if (session.provider === "guest") {
    return Response.json({ ok: false, title: "A guest wallet is not saved as a member. Create an account to vote." }, { status: 403 });
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const action = typeof body.action === "string" ? body.action : "";
  try {
    if (action === "allocation") {
      const shares = {} as Record<Bucket, number>;
      const raw = body.shares && typeof body.shares === "object" ? (body.shares as Record<string, unknown>) : {};
      for (const key of BUCKETS) {
        const text = String(raw[key] ?? "");
        if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error("Each share is a percentage with up to two decimals.");
        const [whole, frac = ""] = text.split(".");
        shares[key] = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
      }
      addAllocation({ description: String(body.description ?? ""), shares, sub: session.sub, name: session.name });
    } else if (action === "spend") {
      addSpend({ description: String(body.description ?? ""), amount: String(body.amount ?? ""), sub: session.sub, name: session.name });
    } else if (action === "vote") {
      if (power <= 0) return Response.json({ ok: false, title: "This wallet has no voting power yet. Power starts above 1 PULP and reaches 5 at 1,000,000 PULP." });
      castVote({
        id: String(body.id ?? ""),
        sub: session.sub,
        name: session.name,
        yes: body.yes === true,
        power,
      });
    } else {
      return Response.json({ ok: false, title: "Unknown DAO action." });
    }
  } catch (caught) {
    return Response.json({ ok: false, title: caught instanceof Error ? caught.message : "That proposal was not saved." });
  }
  return Response.json({ ok: true });
}
