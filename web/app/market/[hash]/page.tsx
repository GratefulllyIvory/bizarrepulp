import Link from "next/link";

import { GameDesk } from "@/components/game-desk";
import { accountByPaymentKey, readSession } from "@/lib/account-server";
import { gameBoard } from "@/lib/community";
import { deskArt } from "@/lib/desk-art";
import { editionsHeld, paymentKey } from "@/lib/keys";
import { packageByHash } from "@/lib/packages";
import { short } from "@/lib/format";
import { loadChain } from "@/lib/state";
import { storefrontFor } from "@/lib/storefront";

export const dynamic = "force-dynamic";

export default async function GamePage({ params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params;
  const { press } = await loadChain();
  const game = press.games.find((item) => item.hash === hash);
  if (!game) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold text-white">This hash is not on the press</h1>
        <p className="text-sm text-muted">No live game record uses {short(hash, 12)}.</p>
        <Link href="/market" className="inline-block rounded-md bg-steam px-4 py-2 text-sm font-semibold text-header">Back to market</Link>
      </div>
    );
  }
  const session = await readSession().catch(() => null);
  const viewer = paymentKey(session?.address);
  const creatorAccount = accountByPaymentKey(game.owner);
  const held = session?.address ? await editionsHeld(session.address, hash) : [];
  const pin = packageByHash(hash);
  const board = gameBoard(hash, session?.sub ?? null);
  return (
    <GameDesk
      game={game}
      listings={press.listings.filter((item) => item.gameHash === hash)}
      store={storefrontFor(game.title)}
      cover={deskArt(game.title, game.hash)}
      board={board}
      developer={creatorAccount?.name ?? "Developer"}
      creator={viewer !== "" && viewer === game.owner}
      held={held}
      signedIn={Boolean(session)}
      canComment={Boolean(session && session.provider !== "guest")}
      viewer={viewer}
      pin={
        pin?.pin
          ? {
              bytes: pin.pin.bytes,
              match: pin.pin.sha256 === hash,
              scanned: Boolean(pin.scan?.clean),
              encrypted: Boolean(pin.seal?.ipfs),
              files: pin.files,
            }
          : null
      }
      claims={press.proposals
        .filter((item) => item.channel === "copyright" && item.gameHash.toLowerCase() === hash.toLowerCase() && !item.executed)
        .map((item) => ({ id: item.id, end: item.end }))}
    />
  );
}
