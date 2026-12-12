import { existsSync, readFileSync } from "node:fs";

const RESERVE_FILE = "C:\\Users\\djbb1\\djbb\\bizarrepulp-dao-reserve.json";

const BUCKETS = [
  ["Platform treasury", "55% → 37%", "181,500,000,000", "The controlled pile. Opening discretionary is 177,870,000,000. The 3,630,000,000 DAO reserve below is the rest of this row. Each year for five years, 3.6% of supply leaves to the public: 3% purchasable and 0.6% stake. The yearly 1.4% goes to the DAO reserve."],
  ["DAO reserve", "1.1% → 10.85%, then to 12.5%", "3,630,000,000", "Held in the platform-controlled wallet. Opens at 3,630,000,000. For each of the first five years, 6,435,000,000 is drawn from discretionary: the standing 1,815,000,000 plus 4,620,000,000, the 1.4% that no longer funds the free claim. The next three years add 1,815,000,000 until the reserve is 41,250,000,000. Each quarter spends at least 20% and at most 40% of the reserve it opened with. On the opening reserve that is 726,000,000 to 1,452,000,000. Any unused part of the 20% minimum moves entirely to the purchasable pool."],
  ["Free claim", "18%", "59,400,000,000", "Onboarding. This bucket stays at 59,400,000,000. It does not receive the yearly 1.4%. 300 PULP for a first wallet remains an option. The DAO can set the claim to zero."],
  ["Purchasable", "10% → 25%", "33,000,000,000", "Floor of 100 PULP for 1 ADA. Opens at 3/6 of spent PULP. That share can rise and cannot fall below 3/6. The first 78,540,000 ADA of these sales is paired into the locked pool."],
  ["Stake pools", "14.62% → 17.62%", "48,246,000,000", "Annual release plus 1/6 of spent PULP. Opening stake is the previous 17% after 7,854,000,000 PULP is set aside, and the final stake is the previous 20% after that same set-aside. Unclaimed a year after issuance returns to the DAO."],
  ["Locked pool", "2.38%", "7,854,000,000", "Set aside from the stake allocation. Paired 100:1 with the first 78,540,000 ADA from purchasable sales, then locked. That pair is the permanent swap on-ramp and off-ramp, about $18.1 million of base liquidity. Later deposits are a separate LP token and can be redeemed."],
];

const DRAWS = [
  ["Public release, each year for 5 years", "3.6% of supply", "11,880,000,000", "3% purchasable and 0.6% stake. The free claim is not in this release."],
  ["DAO reserve at opening", "2% of the treasury", "3,630,000,000", "Platform-controlled wallet"],
  ["DAO reserve, each of the first 5 years", "1.95% of supply", "6,435,000,000", "1,815,000,000 standing draw plus the 4,620,000,000 that used to go to the free claim."],
  ["DAO reserve, each of the next 3 years", "0.55% of supply", "1,815,000,000", "Standing draw only, until the reserve is 41,250,000,000."],
];

const CONTROLLED = [
  ["Still under platform control after 5 years", "37%", "122,100,000,000"],
  ["DAO reserve in the platform wallet", "10.85%", "35,805,000,000"],
  ["Discretionary treasury", "26.15%", "86,295,000,000"],
];

function reserveAddress(): string | null {
  if (!existsSync(RESERVE_FILE)) return null;
  try {
    const body = JSON.parse(readFileSync(RESERVE_FILE, "utf8")) as { address?: string };
    return body.address ?? null;
  } catch {
    return null;
  }
}

export default function WhitePaperPage() {
  const reserve = reserveAddress();
  return (
    <article className="paper mx-auto max-w-3xl space-y-8 rounded-md px-6 py-8 shadow-[0_0_0_1px_rgba(102,192,244,0.2)] md:px-10">
      <header className="space-y-3 border-b border-white/10 pb-6">
        <p className="text-[11px] font-semibold tracking-[0.18em] text-steam uppercase">Project overview</p>
        <h1 className="text-4xl font-semibold tracking-tight text-white">BizzarePulp</h1>
        <p className="text-lg text-body">A better way to sell a video game. True ownership for players. Continued support for developers.</p>
        <p className="text-sm text-muted">An NFT-key distribution protocol on Cardano. Token PULP. Domain bizarrepulp.com. Prepared for the Cardano DevX Hackathon, December 2026.</p>
      </header>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">What it is</h2>
        <p className="text-sm leading-7 text-body">
          BizzarePulp is a game distribution protocol. A developer publishes a game once. The protocol creates a limited collection of NFT keys. Each key is ownership of one numbered edition and the right to download that package. The game files live on content-addressed storage. Only the content hash and the public page live where a buyer can check them. On this desk the pin is local. The rule is the same: the hash on the press is what a download is checked against.
        </p>
        <p className="text-sm leading-7 text-body">
          Players get a key they can sell. Developers keep a royalty on secondary sales. The site is the interface. The contracts are the rules.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">What it answers</h2>
        <div className="space-y-3">
          <h3 className="text-lg font-semibold text-steam">Used games, then live service</h3>
          <p className="text-sm leading-7 text-body">
            Used copies used to pay the next player and not the studio. Publishers answered with battle passes and stores that never close. BizzarePulp keeps a finished game ownable and still routes a royalty back to the maker on every later sale.
          </p>
          <h3 className="text-lg font-semibold text-steam">Unlimited copies</h3>
          <p className="text-sm leading-7 text-body">
            A flat listing fee and an infinite supply erase the collector copy. Here every key has a number. The current maximum is on the game record, and it changes in the open when the maker mints more. Scarcity is the maker's choice, not a hidden platform curve.
          </p>
          <h3 className="text-lg font-semibold text-steam">A flood of cheap games</h3>
          <p className="text-sm leading-7 text-body">
            Minting costs PULP, so a pile of copies has a cost. Games people want can carry a price and a secondary market. Games nobody wants do not.
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">How a key works</h2>
        <ol className="list-decimal space-y-3 pl-5 text-sm leading-7 text-body">
          <li>The maker submits a package. After a malware scan it is pinned. The chain records the content hash, the title, the maximum copies, the royalty, and the mint price.</li>
          <li>Each copy is a numbered key. Holding one is the right to download. Early numbers can matter to collectors even if the maker later raises the maximum.</li>
          <li>The maker can raise the maximum. The total updates on the same record.</li>
          <li>A primary sale pays the seller and a 1% platform fee. After the key leaves the maker, a secondary sale also pays the royalty set at mint, from 5% to 49%.</li>
        </ol>
        <p className="text-sm leading-7 text-body">
          Binaries do not fit in a transaction. IPFS and Arweave name a file by its hash. Pinning is a promise to keep those bytes. Anyone can hash a download and compare it to the chain. This desk pins on the machine that runs the press and checks the same way.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">PULP</h2>
        <p className="text-sm leading-7 text-body">
          Supply is fixed at 330,000,000,000. PULP spent to mint copies is split again: 3/6 purchasable, 1/6 DAO, 1/6 stake pools, 1/6 rewards for PULP/ADA liquidity providers. A passed proposal can raise the purchasable share. It cannot cut that share below the opening 3/6. The liquidity-provider reward share can be lowered only when the purchasable share rises by at least the same amount. The other shares stay at least 0 and the four shares keep the same total. Those limits keep spent PULP returning to the purchasable inventory, so a proposal cannot steer that replenishment away from the ADA floor. Voting is quarterly, token-weighted on unlocked PULP, and a proposal names the address that receives the funds. If the DAO leaves part of its required 20% unspent, that whole remainder goes to the purchasable pool. A payout cannot take the quarter past 40% of the DAO reserve that quarter opened with. Stake opens at 14.62% and finishes at 17.62% because 7,854,000,000 PULP, 2.38% of supply, is set aside from the stake allocation before the first voucher. The first 78,540,000 ADA collected from purchasable sales is paired with that 7,854,000,000 PULP at 100 PULP per ADA and locked in the liquidity pool. Pegging that floor at 100 PULP per 1 ADA makes the price of PULP predictable, so a developer can factor distribution cost with more accuracy. That predictability is there to keep the platform robust over a long life. The locked pair is the permanent swap on-ramp and off-ramp, about $18.1 million of base liquidity. It cannot be withdrawn. Liquidity added later is a separate token and can be redeemed for its share of the pool.
        </p>
        <div className="overflow-x-auto rounded-md bg-black/30">
          <table className="w-full text-left text-sm">
            <thead className="text-xs tracking-wide text-muted uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">Bucket</th>
                <th className="px-3 py-2 font-medium">Path</th>
                <th className="px-3 py-2 font-medium">Opening</th>
                <th className="px-3 py-2 font-medium">Role</th>
              </tr>
            </thead>
            <tbody>
              {BUCKETS.map(([name, path, amount, role]) => (
                <tr key={name} className="border-t border-white/10 align-top">
                  <td className="px-3 py-3 font-medium text-white">{name}</td>
                  <td className="px-3 py-3 text-steam">{path}</td>
                  <td className="px-3 py-3 font-mono text-xs text-body">{amount}</td>
                  <td className="px-3 py-3 text-body">{role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3 className="text-lg font-semibold text-white">What leaves the platform treasury</h3>
        <p className="text-sm leading-7 text-body">
          The controlled pile opens at 181,500,000,000, which is 55% of supply: 177,870,000,000 discretionary and 3,630,000,000 already in the DAO reserve. The free claim is a separate 59,400,000,000, and it stays at that size. The public release is 3.6% of supply (11,880,000,000) each year for five years: 3% purchasable and 0.6% stake. The 1.4% (4,620,000,000) that used to join the free claim each year is added to the DAO reserve instead, so those five years draw 6,435,000,000 into the platform-controlled reserve wallet. After that, the reserve still receives 1,815,000,000 a year until it reaches 41,250,000,000, which is 12.5% of supply.
        </p>
        <div className="overflow-x-auto rounded-md bg-black/30">
          <table className="w-full text-left text-sm">
            <thead className="text-xs tracking-wide text-muted uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">Draw</th>
                <th className="px-3 py-2 font-medium">Share</th>
                <th className="px-3 py-2 font-medium">PULP</th>
                <th className="px-3 py-2 font-medium">Where it sits</th>
              </tr>
            </thead>
            <tbody>
              {DRAWS.map(([name, share, amount, where]) => (
                <tr key={name} className="border-t border-white/10 align-top">
                  <td className="px-3 py-3 font-medium text-white">{name}</td>
                  <td className="px-3 py-3 text-steam">{share}</td>
                  <td className="px-3 py-3 font-mono text-xs text-body">{amount}</td>
                  <td className="px-3 py-3 text-body">{where}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm leading-7 text-body">
          After those five public releases, 18% of supply has left the controlled pile and 37% (122,100,000,000) remains under platform control. That 37% is 35,805,000,000 in the DAO reserve (10.85%) and 86,295,000,000 discretionary (26.15%). The free claim is still 59,400,000,000. Three later draws of 1,815,000,000 raise the reserve to 41,250,000,000 and leave 80,850,000,000 discretionary. A quarter must move at least 20% of the DAO reserve it opened with, and a payout cannot take that quarter past 40%. On the opening reserve the range is 726,000,000 to 1,452,000,000 PULP. Any unused part of that 20% minimum moves entirely to the purchasable pool. The chain running on this desk was minted at 420,000,000 with the previous schedule, which still added the yearly 1.4% to the free claim. It keeps that datum until a new press. The scripts on this desk still let a proposal cut the spent-token shares freely, and they still split an unused quarterly minimum in half. These limits apply on a new press.
        </p>
        <div className="overflow-x-auto rounded-md bg-black/30">
          <table className="w-full text-left text-sm">
            <thead className="text-xs tracking-wide text-muted uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">After 5 years</th>
                <th className="px-3 py-2 font-medium">Share of supply</th>
                <th className="px-3 py-2 font-medium">PULP</th>
              </tr>
            </thead>
            <tbody>
              {CONTROLLED.map(([name, share, amount]) => (
                <tr key={name} className="border-t border-white/10 align-top">
                  <td className="px-3 py-3 font-medium text-white">{name}</td>
                  <td className="px-3 py-3 text-steam">{share}</td>
                  <td className="px-3 py-3 font-mono text-xs text-body">{amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {reserve ? (
          <p className="text-sm leading-7 text-body">
            On this desk the platform-controlled wallet for the DAO reserve is <span className="font-mono text-xs text-steam">{reserve}</span>.
          </p>
        ) : null}
        <p className="text-sm leading-7 text-body">
          Rewards that liquidity providers do not claim within a year return to the DAO.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">Using the site</h2>
        <p className="text-sm leading-7 text-body">
          The site is where someone browses a page, watches the preview, claims a first PULP, buys more at the floor, and keeps keys. A page can carry several images, one video, comments, and a rating. The rating is limited to wallets that hold a key, and it summarizes the way a store does: Mostly Positive, Mixed, Mostly Negative, and the stronger labels when enough owners have weighed in. A maker sees requests for more keys and can mint the next edition. A holder can sign a listing, and that listing shows under the game.
        </p>
        <p className="text-sm leading-7 text-body">
          Critical numbers stay in the contracts: how many copies exist, the royalty, the fee, and the mint price. The website does not get to invent a different rule at checkout.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">Roadmap</h2>
        <ul className="space-y-2 text-sm leading-7 text-body">
          <li><span className="text-white">Hackathon.</span> Contracts, scan, pin, marketplace, and a documented local press.</li>
          <li><span className="text-white">After.</span> Review, preprod tests, and the replenishment logic.</li>
          <li><span className="text-white">v1.</span> Mainnet, live claim and purchasable flows, royalty enforcement.</li>
          <li><span className="text-white">Later.</span> PULP liquidity, studio tools, and governance the DAO actually votes on.</li>
        </ul>
        <p className="text-sm leading-7 text-white">Scarcity is intentional. Royalties are automatic. The site should feel familiar. The contracts stay the law.</p>
      </section>
    </article>
  );
}
