import { PublishForm } from "@/components/forms";
import { PinUpload } from "@/components/pin-upload";
import { PublishPanel } from "@/components/publish-panel";
import { cardanoNetwork } from "@/lib/provider";
import { loadChain } from "@/lib/state";

export default async function PublishPage() {
  const { press } = await loadChain();
  const mainnet = cardanoNetwork() === "mainnet";
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-white">Publish</h1>
        <p className="mt-1 text-sm text-muted">
          {mainnet
            ? "Connect a mainnet wallet, then register the edition. That wallet signs the game record. The local scan pipeline does not sign on mainnet."
            : "Scan, pin, and register a Windows build. The steps below submit on this devnet. The form under them still quotes."}
        </p>
      </header>
      <PinUpload />
      {mainnet ? null : <PublishPanel />}
      <PublishForm press={press} />
    </div>
  );
}
