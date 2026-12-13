import { DaoChannels } from "@/components/dao-channels";
import { readSession } from "@/lib/account-server";
import { listClaimPackets, listRuleDrafts } from "@/lib/claim-desk";
import { councilSignerEmails, recordCouncilNotices } from "@/lib/council-notices";
import { weightsFromParts } from "@/lib/dao-splits";
import { pulp } from "@/lib/format";
import { seatCards } from "@/lib/seat-view";
import { loadChain } from "@/lib/state";

export default async function DaoPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const params = await searchParams;
  const { press } = await loadChain();
  const notice = recordCouncilNotices(press.proposals);
  const session = await readSession().catch(() => null);
  const email = session?.email?.trim().toLowerCase() ?? "";
  const canPropose = email.length > 0 && councilSignerEmails().includes(email);
  const initialTab =
    params.tab === "discretionary" || params.tab === "rules" || params.tab === "copyright" ? params.tab : "funding";
  const buckets = press.protocol?.buckets;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-white">DAO</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Project funding opens first. Discretionary proposals, datum and stake changes, and copyright claims have their own tabs. A funding, discretionary, datum, or stake vote locks PULP until that proposal ends. The same amount comes back whether the vote won or lost. A passed discretionary proposal does not move the PULP until the council signs. A copyright claim is a jury. Unclaimed stake, a year after it was issued, returns to the DAO.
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
      <DaoChannels
        proposals={press.proposals}
        notice={notice}
        canPropose={canPropose}
        initialTab={initialTab}
        drafts={listRuleDrafts()}
        packets={listClaimPackets()}
        games={press.games.map((game) => ({ hash: game.hash, title: game.title }))}
        seats={seatCards(press.protocol)}
        splits={weightsFromParts(press.protocol)}
        purchasablePkh={press.protocol?.purchasablePkh ?? ""}
      />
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
    </div>
  );
}
