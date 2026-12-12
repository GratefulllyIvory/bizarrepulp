import { DaoDesk } from "@/components/dao-desk";
import { pulp } from "@/lib/format";
import { loadChain } from "@/lib/state";

export default async function DaoPage() {
  const { press } = await loadChain();
  const buckets = press.protocol?.buckets;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-white">DAO</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Voting locks PULP in a ballot until the proposal is finished. Only that escrowed PULP counts. Unclaimed stake, a year after it was issued, returns to the DAO.
        </p>
      </header>
      {buckets ? (
        <section className="grid gap-3 sm:grid-cols-3">
          {[
            [pulp(buckets.dao), "DAO PULP"],
            [pulp(buckets.quarterSpent), "PULP moved this quarter"],
            [pulp(buckets.votingEscrow), "PULP locked in ballots"],
          ].map(([value, label]) => (
            <div key={label} className="rounded-md bg-panel px-4 py-3">
              <p className="text-2xl font-semibold text-white">{value}</p>
              <p className="text-sm text-muted">{label}</p>
            </div>
          ))}
        </section>
      ) : null}
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-white">Proposals on the script</h2>
        {press.proposals.length === 0 ? (
          <p className="text-sm text-muted">No proposal outputs are live.</p>
        ) : (
          <ul className="grid gap-2">
            {press.proposals.map((proposal) => (
              <li key={proposal.tx} className="rounded-md bg-panel px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium text-white">Proposal {proposal.id}</p>
                  <p className="text-[11px] tracking-wide text-steam uppercase">
                    {proposal.executed ? "executed" : "open"} · {proposal.voters} voters
                  </p>
                </div>
                <p className="mt-1 text-sm text-body">{proposal.label}</p>
                <p className="mt-1 font-mono text-xs text-muted">
                  yes {pulp(proposal.yes)} · no {pulp(proposal.no)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      {press.vouchers.length > 0 ? (
        <section>
          <h2 className="text-lg font-semibold text-white">Stake vouchers</h2>
          <ul className="mt-3 grid gap-2">
            {press.vouchers.map((voucher) => (
              <li key={voucher.tx} className="font-mono text-xs text-body">
                {pulp(voucher.amount)} PULP · expires {voucher.expire}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <DaoDesk />
    </div>
  );
}
