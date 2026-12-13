import { saveRuleDraft } from "@/lib/claim-desk";

export const dynamic = "force-dynamic";

const SAVED =
  "Saved on this desk. The running chain is the previous scripts, so this did not open a proposal there.";

function onDesk(request: Request): boolean {
  const host = new URL(request.url).hostname;
  return host === "localhost" || host === "127.0.0.1";
}

const DATUM = new Set(["setClaims", "setSplits", "migrate"]);
const STAKE = new Set(["issueStake", "redraw", "append"]);

export async function POST(request: Request) {
  if (!onDesk(request)) return Response.json({ ok: false, title: "These drafts are saved only on this desk." }, { status: 403 });
  const body = (await request.json()) as { lane?: string; kind?: string; label?: string };
  const lane = body.lane === "stake" ? "stake" : body.lane === "datum" ? "datum" : "";
  const kind = body.kind ?? "";
  const label = (body.label ?? "").trim();
  if ((lane === "datum" && !DATUM.has(kind)) || (lane === "stake" && !STAKE.has(kind)) || lane === "") {
    return Response.json({ ok: false, title: "That proposal kind is not in this tab." }, { status: 400 });
  }
  if (label.length === 0 || label.length > 300) {
    return Response.json({ ok: false, title: "Describe the proposal in 300 characters or fewer." }, { status: 400 });
  }
  saveRuleDraft({ lane, kind, label });
  return Response.json({ ok: true, title: SAVED });
}
