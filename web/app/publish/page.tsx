import { PublishForm } from "@/components/forms";
import { PinUpload } from "@/components/pin-upload";
import { PublishPanel } from "@/components/publish-panel";
import { loadChain } from "@/lib/state";

export default async function PublishPage() {
  const { press } = await loadChain();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-white">Publish</h1>
        <p className="mt-1 text-sm text-muted">Scan, pin, and register a Windows build. The steps below submit on this devnet. The form under them still quotes.</p>
      </header>
      <PinUpload />
      <PublishPanel />
      <PublishForm press={press} />
    </div>
  );
}
