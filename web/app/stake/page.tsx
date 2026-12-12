import { LAUNCH_POOLS } from "bizarrepulp-off-chain/desk";

import { RosterForm } from "@/components/forms";
import { short } from "@/lib/format";
import { loadChain } from "@/lib/state";

export default async function StakePage() {
  const { press } = await loadChain();
  const seats = press.protocol?.pools ?? LAUNCH_POOLS.map((pool) => ({ poolId: pool.poolId, weight: pool.weight.toString() }));
  const draft = seats.map((seat) => `${seat.poolId} ${seat.weight}`).join("\n");
  const onChain = press.protocol?.rosterOnChain === true;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-white">Stake pools</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          {onChain
            ? "These seats are stored on the press. A passed SetPools proposal replaces every one of them."
            : "This devnet press was bootstrapped before the roster field. The names below are the launch list a new genesis writes. A passed SetPools proposal replaces that list."}
        </p>
      </header>
      <section className="space-y-3 rounded-md bg-panel px-4 py-4 text-sm leading-relaxed text-body">
        <p>Each seat is a 28-byte pool id and a weight above zero. The list holds 1 to 10 pools, with no duplicate ids. An empty list is rejected. It does not mean every pool is eligible.</p>
        <p>The weight is the allocation record the DAO sets. A stake voucher is still paid to a delegator key, because the chain cannot see which pool that key delegates to. Issuing a voucher does not check this list.</p>
        <p>The operators below have not been told they are on the opening roster. Tell them before a public launch. This desk does not send that notice.</p>
      </section>
      <ul className="grid gap-3">
        {seats.map((seat) => {
          const known = LAUNCH_POOLS.find((pool) => pool.poolId === seat.poolId);
          return (
            <li key={seat.poolId} className="rounded-md border border-white/10 bg-panel px-4 py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold text-white">{known ? `${known.ticker} · ${known.name}` : "Unlisted pool"}</h2>
                <p className="font-mono text-sm text-steam">weight {seat.weight}</p>
              </div>
              <p className="mt-2 text-sm text-muted">{known ? `${known.operator}. ${known.note}` : "This id is on the press and is not in the launch catalog."}</p>
              {known?.homepage ? (
                <a className="mt-2 inline-block text-sm text-steam" href={known.homepage}>
                  {known.homepage.replace(/^https:\/\//, "")}
                </a>
              ) : null}
              <p className="mt-2 break-all font-mono text-[11px] text-muted">{known?.bech32 ?? short(seat.poolId, 12)}</p>
              <p className="break-all font-mono text-[11px] text-muted/70">{seat.poolId}</p>
            </li>
          );
        })}
      </ul>
      <RosterForm draft={draft} />
    </div>
  );
}
