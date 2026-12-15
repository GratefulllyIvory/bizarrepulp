import { DeskForms } from "@/components/forms";
import { loadChain } from "@/lib/state";

export const dynamic = "force-dynamic";

export default async function DeskPage() {
  const { press } = await loadChain();
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-white">Buy PULP</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">This signs a floor purchase with the wallet linked to the signed-in account. Free PULP is on the profile. Swap quotes still do not submit.</p>
      </header>
      {press.note ? <p className="rounded-md border border-steam/30 bg-panel px-4 py-3 text-sm text-steam">{press.note}</p> : null}
      <DeskForms press={press} />
    </div>
  );
}
