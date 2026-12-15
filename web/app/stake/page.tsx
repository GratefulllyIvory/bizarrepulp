import { StakeBoard } from "@/components/stake-board";
import { seatCards } from "@/lib/seat-view";
import { loadChain } from "@/lib/state";

export const dynamic = "force-dynamic";

export default async function StakePage() {
  const { press } = await loadChain();
  const seats = seatCards(press.protocol);
  const onChain = (press.protocol?.seats.length ?? 0) > 0;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-white">Stake pools</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          {onChain
            ? "These ten seats are stored on the press. A filled seat leaves when that pool's register or retire certificate is in the transaction. A vote cannot replace the list."
            : "The ten boxes are the launch list a new genesis writes, and the last seat is empty. A seated pool leaves by its own certificate. A vote cannot replace the list."}
        </p>
      </header>
      <section className="space-y-3 rounded-md bg-panel px-4 py-4 text-sm leading-relaxed text-body">
        <p>A filled seat is one pool. Issued PULP is split equally across the filled seats that already have a pay key. Empty seats are not in that count until the lottery fills one. A seat a pool leaves is already in that lottery, and its share stays in the stake bucket until the lottery fills it.</p>
        <p>An empty seat is a dashed box. Removing a pool is not a vote, and this desk does not submit the certificate. The operators named for launch have not been told they are on the opening roster. Tell them before a public launch.</p>
      </section>
      <StakeBoard seats={seats} mode="page" />
    </div>
  );
}
