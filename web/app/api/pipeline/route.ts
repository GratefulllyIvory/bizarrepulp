import { spawn } from "node:child_process";

import { readSession } from "@/lib/account-server";
import { cardanoNetwork } from "@/lib/provider";

export const dynamic = "force-dynamic";

const OPEN = new Set(["scan", "pin", "refs", "pulp", "register", "mint", "list", "buy", "status"]);
const GUARDED = new Set([
  "votea-scan",
  "votea-pin",
  "votea-register",
  "votea-mint",
  "votea-sell",
  "votea-cancel",
  "votea-buy",
  "votea-fulfill",
  "claim",
  "buy-pulp",
]);
const OFF_CHAIN = "C:\\Users\\djbb1\\bizarrepulp\\off-chain";

type StepResult = { ok: boolean; title: string; lines: string[] };

let busy = false;

function localHost(request: Request): boolean {
  const host = (request.headers.get("host") ?? "").split(":")[0];
  return host === "localhost" || host === "127.0.0.1";
}

function run(step: string, args: string[], actor: string | null): Promise<StepResult> {
  return new Promise((resolve) => {
    const child = spawn("npx", ["tsx", "src/pipeline-cli.ts", step, ...args], {
      cwd: OFF_CHAIN,
      shell: true,
      windowsHide: true,
      env: { ...process.env, ...(actor ? { PULP_ACTOR: actor } : {}) },
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
    }, 480_000);
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      err += chunk.toString();
    });
    child.on("close", () => {
      clearTimeout(timer);
      const lines = out
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      for (let index = lines.length - 1; index >= 0; index -= 1) {
        try {
          const parsed = JSON.parse(lines[index]) as StepResult;
          if (parsed && typeof parsed.ok === "boolean" && typeof parsed.title === "string" && Array.isArray(parsed.lines)) {
            resolve({
              ok: parsed.ok,
              title: parsed.title,
              lines: parsed.lines.filter((line) => typeof line === "string").slice(0, 12),
            });
            return;
          }
        } catch {
          // Mesh noise before the result line.
        }
      }
      const detail = err.replace(/\s+/g, " ").trim().slice(0, 400);
      resolve({
        ok: false,
        title: "The step did not report a result.",
        lines: detail ? [detail] : [],
      });
    });
  });
}

export async function POST(request: Request) {
  if (cardanoNetwork() === "mainnet") {
    return Response.json(
      {
        ok: false,
        title: "Mainnet actions are signed in your wallet.",
        lines: ["This desk does not sign mainnet with a local key."],
      },
      { status: 403 },
    );
  }
  if (!localHost(request)) {
    return Response.json({ ok: false, title: "The pipeline runs only on localhost.", lines: [] }, { status: 403 });
  }
  let step = "";
  let edition = "";
  let price = "";
  let pulp = "";
  let role = "";
  let currency: "ada" | "pulp" = "pulp";
  let hash = "";
  try {
    const body = (await request.json()) as { step?: unknown; edition?: unknown; price?: unknown; pulp?: unknown; role?: unknown; currency?: unknown; hash?: unknown };
    step = typeof body.step === "string" ? body.step : "";
    edition = typeof body.edition === "string" ? body.edition : "";
    price = typeof body.price === "string" ? body.price : "";
    pulp = typeof body.pulp === "string" ? body.pulp : "";
    role = body.role === "desk" ? "desk" : "seller";
    currency = body.currency === "ada" ? "ada" : "pulp";
    hash = typeof body.hash === "string" && /^[0-9a-f]{64}$/.test(body.hash) ? body.hash : "";
  } catch {
    step = "";
  }
  if (!OPEN.has(step) && !GUARDED.has(step)) {
    return Response.json({ ok: false, title: "Unknown pipeline step.", lines: [] });
  }
  const args: string[] = [];
  let actor: string | null = null;
  if (GUARDED.has(step)) {
    const session = await readSession();
    if (!session?.address) {
      return Response.json({ ok: false, title: "Sign in and link the devnet wallet before this step.", lines: [] }, { status: 401 });
    }
    actor = session.address;
  }
  if (step === "votea-sell") {
    if (!/^\d+$/.test(edition) || !/^\d+$/.test(price) || !hash) {
      return Response.json({ ok: false, title: "A listing needs an edition, a price, and the game.", lines: [] });
    }
    args.push(edition, price, currency, hash);
  }
  if (step === "votea-cancel") {
    if (!/^\d+$/.test(edition) || !hash) {
      return Response.json({ ok: false, title: "Name the edition to take back.", lines: [] });
    }
    args.push(edition, hash);
  }
  if (step === "votea-mint") args.push(role);
  if (step === "votea-buy" && /^\d+$/.test(edition)) args.push(edition, currency, hash);
  if (step === "buy-pulp") {
    if (!/^\d+$/.test(pulp)) return Response.json({ ok: false, title: "Enter how much PULP to buy.", lines: [] });
    args.push(pulp);
  }
  if (busy) {
    return Response.json({ ok: false, title: "A pipeline step is already running.", lines: [] });
  }
  busy = true;
  try {
    return Response.json(await run(step, args, actor));
  } finally {
    busy = false;
  }
}
