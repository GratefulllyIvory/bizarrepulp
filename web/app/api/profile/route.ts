import { loadProfile } from "@/lib/profile";

export const dynamic = "force-dynamic";

function paymentAddress(value: string): boolean {
  return /^addr1[0-9a-z]{20,200}$/.test(value) || /^addr_test1[0-9a-z]{20,200}$/.test(value);
}

export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get("address")?.trim() ?? "";
  if (!paymentAddress(address)) {
    return Response.json({ title: "That address is not a Cardano payment address." }, { status: 400 });
  }
  try {
    const profile = await loadProfile(address);
    return Response.json(profile, { headers: { "cache-control": "no-store" } });
  } catch (caught) {
    const title = caught instanceof Error ? caught.message : "The wallet could not be read.";
    return Response.json({ title }, { status: 502 });
  }
}
