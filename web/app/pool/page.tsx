import { MAINNET_PAYEE_ADDRESS } from "bizarrepulp-off-chain/desk";

import { SwapDesk } from "@/components/forms";
import { ada, pulp } from "@/lib/format";
import { loadChain } from "@/lib/state";

export default async function PoolPage() {
  const { press } = await loadChain();
  const buckets = press.protocol?.buckets;
  const filled = buckets ? BigInt(buckets.purchaseLovelace) : 0n;
  const cap = 100_000_000_000n;
  const pct = Number((filled * 10_000n) / cap) / 100;

  return (
    <div className="swap-stage mx-auto flex max-w-[440px] flex-col gap-4 pt-8">
      <SwapDesk press={press} />
      <section className="rounded-2xl border border-white/10 bg-panel-2 px-4 py-4 text-sm">
        <div className="flex items-baseline justify-between gap-4">
          <p className="text-xs text-muted">Purchase seed</p>
          <p className="font-medium text-white">{buckets?.seeded ? "Seeded" : `${pct.toFixed(2)}%`}</p>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full bg-pink" style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Buying PULP from the desk is always 100 for 1 ADA. The schedule pairs the first 78,540,000 ADA with 7,854,000,000 PULP set aside from the stake allocation. That pair locks into the pool and stays there as the swap base, about $18.1 million of on-ramp and off-ramp liquidity. Later purchase ADA is paid to the purchasable payee. On mainnet that payee is the address below. This local press still pays its own key, and its seed is still 100,000 ADA.
        </p>
        <p className="mt-2 text-xs text-body">
          {ada(filled)} ADA of {ada(cap)} counted.
          {buckets ? ` Reserves ${pulp(buckets.poolPulp)} PULP and ${ada(buckets.poolLovelace)} ADA. ${pulp(buckets.lpSupply)} LP shares.` : ""}
        </p>
        <p className="mt-2 font-mono text-[11px] break-all text-muted">Mainnet payee {MAINNET_PAYEE_ADDRESS}</p>
      </section>
    </div>
  );
}
