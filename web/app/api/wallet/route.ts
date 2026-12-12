import { readDeskBalance } from "@/lib/desk-balance";

export const dynamic = "force-dynamic";

function localHost(request: Request): boolean {
  const host = (request.headers.get("host") ?? "").split(":")[0];
  return host === "localhost" || host === "127.0.0.1";
}

export async function GET(request: Request) {
  if (!localHost(request)) {
    return Response.json({ error: "The local test wallet answers only on localhost." }, { status: 403 });
  }
  const balance = await readDeskBalance();
  if (!balance) {
    return Response.json({ error: "The local wallet could not be read." }, { status: 500 });
  }
  return Response.json({ name: "local", networkId: 0, ...balance });
}
