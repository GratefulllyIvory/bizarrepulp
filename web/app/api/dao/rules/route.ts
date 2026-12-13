import { saveRuleDraft } from "@/lib/claim-desk";
import { splitsAllowed, weightsFromParts, type Weights } from "@/lib/dao-splits";
import { seatCards } from "@/lib/seat-view";
import { loadChain } from "@/lib/state";

export const dynamic = "force-dynamic";

const SAVED =
  "Saved on this desk. The running chain is the previous scripts, so this did not open a proposal there.";
const LEAVE_SAVED =
  "Saved on this desk. Removing a pool is not a vote. The operator certificate has to be in the transaction. This desk did not submit it.";
const LOTTERY_SAVED =
  "Saved on this desk. A lottery commit locks 50,000 PULP on chain. This desk did not submit that.";
const REDRAW_SAVED =
  "Saved on this desk. That pool commits during the quarter, and the lottery seals at quarter close. This desk did not submit that.";

function onDesk(request: Request): boolean {
  const host = new URL(request.url).hostname;
  return host === "localhost" || host === "127.0.0.1";
}

function fail(title: string, status = 400) {
  return Response.json({ ok: false, title }, { status });
}

function whole(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && Number.isSafeInteger(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const n = Number(value);
    if (Number.isSafeInteger(n)) return n;
  }
  return null;
}

function asWeights(value: unknown): Weights | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const purchasable = whole(row.purchasable);
  const dao = whole(row.dao);
  const stake = whole(row.stake);
  const rewards = whole(row.rewards);
  if (purchasable === null || dao === null || stake === null || rewards === null) return null;
  return { purchasable, dao, stake, rewards };
}

export async function POST(request: Request) {
  if (!onDesk(request)) return fail("These drafts are saved only on this desk.", 403);
  const body = (await request.json()) as Record<string, unknown>;
  const lane = body.lane === "stake" ? "stake" : body.lane === "datum" ? "datum" : "";
  const kind = typeof body.kind === "string" ? body.kind : "";
  if (lane === "") return fail("That proposal kind is not in this tab.");

  const { press } = await loadChain();
  const seats = seatCards(press.protocol);
  const live = weightsFromParts(press.protocol);

  if (lane === "datum") {
    if (kind === "setSplits") {
      const next = asWeights(body.splits);
      if (!next || !splitsAllowed(live, next)) {
        return fail("That split is not allowable. The total stays put, purchasable can only rise, and a reward cut has to be matched.");
      }
      saveRuleDraft({
        lane,
        kind,
        label: `Spent-token splits ${next.purchasable}/${next.dao}/${next.stake}/${next.rewards}`,
      });
      return Response.json({ ok: true, title: SAVED });
    }
    if (kind === "setClaims") {
      return fail("Free claim stays on the account. A datum proposal cannot change it.");
    }
    if (kind === "migrate") {
      return fail("Migration is a council proposal. Open it from the discretionary tab.");
    }
    return fail("That proposal kind is not in this tab.");
  }

  if (kind === "lottery") {
    const open = seats.filter((seat) => seat.tag === "empty" || seat.tag === "drawing").length;
    if (open === 0) return fail("No open slot. The request stays closed until a seat is empty or in a draw.");
    const poolId = typeof body.poolId === "string" ? body.poolId.trim() : "";
    if (!/^[0-9a-fA-F]{56}$/.test(poolId)) return fail("The pool id is 28 bytes of hex.");
    saveRuleDraft({ lane, kind, label: `Lottery request for ${poolId.toLowerCase()}` });
    return Response.json({ ok: true, title: LOTTERY_SAVED });
  }
  if (kind === "redraw") {
    if (!seats.some((seat) => seat.tag === "filled")) return fail("No seated pool can be redrawn.");
    const poolId = typeof body.poolId === "string" ? body.poolId.trim() : "";
    if (!/^[0-9a-fA-F]{56}$/.test(poolId)) return fail("The pool id is 28 bytes of hex.");
    const seated = seats.some((seat) => seat.tag === "filled" && seat.poolId.toLowerCase() === poolId.toLowerCase());
    if (seated) return fail("A seated pool cannot enter the redraw against itself.");
    saveRuleDraft({ lane, kind, label: `Redraw challenger ${poolId.toLowerCase()}` });
    return Response.json({ ok: true, title: REDRAW_SAVED });
  }
  if (kind === "leave") {
    const index = whole(body.seat);
    const seat = index === null ? undefined : seats.find((item) => item.index === index && item.tag === "filled");
    if (!seat) return fail("Name a filled seat.");
    saveRuleDraft({
      lane,
      kind,
      label: `Remove ${seat.label} from seat ${seat.index + 1}`,
    });
    return Response.json({ ok: true, title: LEAVE_SAVED });
  }
  if (kind === "append") {
    return fail("An empty seat is already in the lottery. There is no separate opening vote.");
  }
  if (kind === "issueStake") {
    const amount = whole(body.amount);
    if (amount === null || amount <= 0) return fail("Name a whole number of PULP above 0.");
    saveRuleDraft({ lane, kind, label: `Issue ${amount} PULP to seated pools` });
    return Response.json({ ok: true, title: SAVED });
  }
  return fail("That proposal kind is not in this tab.");
}
