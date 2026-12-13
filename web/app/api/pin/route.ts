import { readSession } from "@/lib/account-server";
import { storePin } from "@/lib/pin-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BYTES = 200_000_000;

export async function POST(request: Request) {
  const session = await readSession();
  if (!session) {
    return Response.json({ ok: false, title: "Sign in before pinning a package." }, { status: 401 });
  }
  const length = Number(request.headers.get("content-length") ?? "0");
  if (!Number.isFinite(length) || length < 1 || length > MAX_BYTES) {
    return Response.json({ ok: false, title: "Send one package, up to 200 MB." }, { status: 400 });
  }
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length < 1 || bytes.length > MAX_BYTES) {
    return Response.json({ ok: false, title: "Send one package, up to 200 MB." }, { status: 400 });
  }
  try {
    const stored = await storePin(bytes);
    return Response.json({
      ok: true,
      title: stored.ipfs
        ? "The package is pinned on the public IPFS node."
        : stored.bucket
          ? "The package is pinned in the platform bucket."
          : "The package is pinned on this desk.",
      ...stored,
    });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "The pin did not land.";
    return Response.json({ ok: false, title: "The pin did not land.", lines: [message] }, { status: 502 });
  }
}
