const BUCKETS = [
  ["Discretionary treasury", "53.9% → 20%", "177,870,000,000", "Opens at 177,870,000,000. Each year for five years, 3.6% of supply leaves to the public: 3% purchasable and 0.6% stake, and 1.95% moves into the DAO reserve. At the fifth year, 6.15% (20,295,000,000) also moves into the DAO reserve. Discretionary stays at 66,000,000,000 unless it sits idle. That 20% is held in the protocol. It backs a bucket that falls out of line in the early years, and it can bring on a larger studio that can reasonably project at least 10,000 mint sales. Those buyers are customers for every game on the press. It is not an unlocked team wallet. If the council signs nothing for ten years and this treasury is not spent for those same ten years, what remains splits evenly into the purchasable bucket and the DAO reserve."],
  ["DAO reserve", "1.1% → 17%", "3,630,000,000", "Voted by the community. Opens at 3,630,000,000. For each of the first five years, 6,435,000,000 is drawn from discretionary: the standing 1,815,000,000 plus 4,620,000,000. At the fifth year, 20,295,000,000 (6.15%) is added as well, so the reserve is 56,100,000,000. The standing part of that is 35,805,000,000 (10.85%). The primary use is project funding. A payout cannot pass 40% of the reserve the quarter opened with. On the opening reserve that cap is 1,452,000,000. The unspent part of a 10% floor, 363,000,000 on the opening reserve, moves to the purchasable pool. Pays are ordered by positive vote delta. The other use is replenishing the reward pool when a passed debate says so: when juror pay has paused at or below 100,000,000 PULP, and when the unvested pool is under 30% of its opening 41,248,500,000."],
  ["Free claim", "0.000909%", "3,000,000", "Onboarding only. Opens at 3,000,000 and is not refilled by a year, a vote, or spent PULP. 300 PULP for a first wallet, so 10,000 wallets can claim."],
  ["Purchasable", "17.4995% → 32.4995%", "57,748,500,000", "Floor of 100 PULP for 1 ADA. Opens at 57,748,500,000, which includes 24,748,500,000 moved from the free claim. The share is this bucket's part of the predetermined 330,000,000,000 allocation. It does not draw from purchased PULP. The first 100,000 ADA of these sales is paired into the locked pool. Five annual releases add 49,500,000,000, so it finishes at 107,248,500,000."],
  ["Stake pools", "14.997% → 17.997%", "49,490,000,000", "Annual release plus 1/6 of spent PULP. Paid in equal shares to the seated pools. 2% of supply was moved from this allocation into the reward pool. 10,000,000 PULP is set aside for the locked pool. Opening stake is 49,490,000,000. After five annual releases it is 59,390,000,000. A vacated seat keeps its share reserved until the draw fills it."],
  ["Reward pool", "12.4995%", "41,248,500,000", "Liquidity-provider rewards and copyright juror pay. Opens at 41,248,500,000, which is the original 16,500,000,000 plus 24,748,500,000 moved from the free claim. Spent PULP replenishes it at 1/6. Each quarter vests 6.60% of the unvested balance to redeemable LP tokens, in proportion to the tokens held. The locked base is not paid. A juror who votes collects 100 PULP from the unvested balance, in their own transaction, while that balance is above 100,000,000 PULP. Platform juror pay stops at or below 100,000,000 PULP and stays off until the unvested balance is above 200,000,000 PULP. Below 30% of the opening balance, or while that pay is paused, a replenishment debate has to be open before a new claim."],
  ["Locked pool", "0.003%", "10,000,000", "Set aside from the stake allocation. Paired 100:1 with the first 100,000 ADA from purchasable sales, then locked. That pair is the permanent swap on-ramp and off-ramp. Later deposits are a separate LP token and can be redeemed."],
];

const DRAWS = [
  ["Public release, each year for 5 years", "3.6% of supply", "11,880,000,000", "3% purchasable and 0.6% stake. The free claim is not in this release."],
  ["DAO reserve at opening", "2% of the treasury", "3,630,000,000", "Inside the protocol, spent only by a passed pay"],
  ["DAO reserve, each of the first 5 years", "1.95% of supply", "6,435,000,000", "1,815,000,000 standing draw plus the 4,620,000,000 that used to go to the free claim."],
  ["DAO reserve boost, at year 5", "6.15% of supply", "20,295,000,000", "Leaves discretionary and joins the DAO reserve. Discretionary remains 66,000,000,000, which is 20%."],
];

const CONTROLLED = [
  ["Discretionary treasury", "20%", "66,000,000,000", "Held in the protocol. It backs a bucket that falls out of line in the early years, and it can bring on a larger studio that can reasonably project at least 10,000 mint sales. Those buyers are customers for every game on the press. It is not an unlocked team wallet. Only a council account can open a proposal against it. The proposal passes on a positive yes delta. A passed proposal does not move the PULP until the council signs. The operating cap starts at 0 and cannot pass 36,300,000 PULP in a year. If the council signs nothing for ten years and the treasury is not spent for those same ten years, what remains splits evenly into the purchasable bucket and the DAO reserve."],
  ["DAO reserve", "17%", "56,100,000,000", "Voted by the community. 35,805,000,000 (10.85%) is the standing five-year reserve, and the fifth year adds 20,295,000,000 (6.15%) from discretionary. The primary use is project funding. A passed replenishment debate can also move it into the reward pool when juror pay has paused at or below 100,000,000 PULP, and when the unvested pool is under 30% of its opening 41,248,500,000."],
];

export default function WhitePaperPage() {
  return (
    <article className="paper mx-auto max-w-3xl space-y-8 rounded-md px-6 py-8 shadow-[0_0_0_1px_rgba(102,192,244,0.2)] md:px-10">
      <header className="space-y-3 border-b border-white/10 pb-6">
        <p className="text-[11px] font-semibold tracking-[0.18em] text-steam uppercase">Project overview</p>
        <h1 className="text-4xl font-semibold tracking-tight text-white">BizarrePulp</h1>
        <p className="text-lg text-body">A Better Way to Sell a Video Game</p>
        <p className="text-lg text-body">True Ownership for Games. Continued Support for Developers.</p>
        <p className="text-sm text-muted">An NFT-key distribution protocol on Cardano. Domain bizarrepulp.com. Token PULP. This release is Mainnet v1 for the hackathon, a proof of concept.</p>
      </header>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">What is BizarrePulp?</h2>
        <p className="text-sm leading-7 text-body">
          BizarrePulp is a game distribution protocol built on Cardano. Developers publish a game once. The protocol creates a limited-supply collection of NFT keys. Each key grants ownership and download access to that specific edition of the game. The published zip is encrypted and pinned on IPFS as ciphertext. The BizarrePulp server holds the decryption key and grants it only after it checks that the wallet holds a minted NFT for that game. The browser decrypts the download on that machine. Only the content hash and public metadata live on-chain.
        </p>
        <p className="text-sm leading-7 text-body">
          Gamers receive real, transferable ownership. Developers retain control over how many copies exist and continue to earn royalties on every secondary sale. The website (bizarrepulp.com) is the friendly interface; Cardano and the smart contracts are the permanent rules.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Problems It Addresses</h2>
        <div className="space-y-3">
          <h3 className="text-lg font-semibold text-steam">The Used-Game Market and the Rise of Live Service</h3>
          <p className="text-sm leading-7 text-body">
            Before digital storefronts, used games created a secondary market that returned no revenue to the original studio. Publishers responded by shifting toward live-service models, battle passes, and continuous monetization to recapture value. Players lost the ability to truly own a finished game. BizarrePulp restores ownership while still routing ongoing value back to the creator through enforceable on-chain royalties.
          </p>
          <h3 className="text-lg font-semibold text-steam">Infinite Supply and the Erosion of Prestige</h3>
          <p className="text-sm leading-7 text-body">
            Platforms such as Steam and Epic allow unlimited copies for a flat listing fee. Scarcity disappears. Legendary titles lose collector value, and the market becomes diluted—especially as AI-assisted game production increases volume. BizarrePulp makes every copy a numbered edition. The total number of copies is always visible on-chain and updates transparently if the developer mints more. Collector value and dilution risk sit with the developer and the owners; the platform provides the transparency and the tools, not a forced pricing curve.
          </p>
          <h3 className="text-lg font-semibold text-steam">AI-Generated Games and Market Flooding</h3>
          <p className="text-sm leading-7 text-body">
            Low-cost AI game production risks flooding storefronts with interchangeable titles. A distribution cost that scales with copies minted creates a natural filter. Games that players actually want will support higher copy prices and secondary-market activity; low-effort titles will not. Prestige and long-term value are preserved for titles that earn them.
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">How a key works</h2>
        <ol className="list-decimal space-y-3 pl-5 text-sm leading-7 text-body">
          <li>The maker submits a zip. After a malware scan the desk encrypts it and pins only the ciphertext on IPFS. The server holds the decryption key and does not give it out until the requesting wallet holds a minted NFT for this game. The chain records the content hash of the plain zip, the title, the maximum copies, the royalty, and the mint price.</li>
          <li>Each copy is a numbered key. Holding one is the right to download. Early numbers can matter to collectors even if the maker later raises the maximum.</li>
          <li>The maker can raise the maximum. The total updates on the same record.</li>
          <li>A primary sale pays the seller and a 1% platform fee. After the key leaves the maker, a secondary sale also pays the royalty set at mint. The maker chooses that rate from 0% to 49%, and the publish form opens at 5%.</li>
        </ol>
        <p className="text-sm leading-7 text-body">
          The developer pays the mint in PULP, so the publish form opens at 6, the minimum. Every mint price has to be a whole number of PULP that divides by 6 with no remainder. The protocol splits each mint into sixths: 3 to the purchasable pool, 1 to the DAO, 1 to stake, and 1 to rewards. Six is the smallest price that gives each of those shares a whole number of PULP. A higher price is allowed when it is a multiple of 6. A price with a remainder is refused before publish. The mint is what the developer pays to create the key. It is not the list price a buyer pays.
        </p>
        <p className="text-sm leading-7 text-body">
          A key holder downloads through the desk. The desk checks that the signed-in wallet holds an edition NFT for that game hash, then grants the decryption key. The browser fetches the ciphertext from IPFS and decrypts it locally into the original zip. The desk does not keep the encrypted file, and it does not send the plain zip for a sealed package. Anyone who only knows the IPFS address gets ciphertext they cannot open. This proof of concept still stores the wrapped key on the BizarrePulp server. A copy of that store, with the wrap secret, can open the pinned files without an NFT. A Cardano datum is public, so the live NFT cannot hold the secret.
        </p>
        <p className="text-sm leading-7 text-body">
          Binaries do not fit in a transaction. The identity is the SHA-256 of the sorted file hashes, with filenames ignored, the shared Godot engine binary left out, and the origin packet left out. Renaming a file is not a new game. Replacing only the origin packet is not a new game. The pinned object is ciphertext. The IPFS CID is metadata. It is not the token name.
        </p>
        <p className="text-sm leading-7 text-body">
          Publishing here is the developer planting that identity, with an origin packet that names their key. A key holder owns that numbered edition and can keep it or sell it. Each later sale on this market still pays the royalty set at mint. Someone else cannot register the same game files under a new name and take that royalty. A straight copy, a deleted packet, or a replacement packet all point back at the body already on the press, and that second collection is refused.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">PULP</h2>
        <p className="text-sm leading-7 text-body">
          Supply is fixed at 330,000,000,000 PULP. PULP has 6 decimal places. The amounts on this page are whole PULP. The chain stores millionths, so 1 PULP is 1,000,000 base units. 100 PULP costs 1 ADA. PULP spent to mint copies is split: 3/6 to the purchasable pool, 1/6 to the DAO, 1/6 to stake pools, and 1/6 to rewards for PULP/ADA liquidity providers. That split is why the mint price is at least 6 PULP and why any higher mint has to be a multiple of 6. The developer pays it. A passed proposal can raise the purchasable share. It cannot cut that share below the opening 3/6. The liquidity-provider reward share can be lowered only when the purchasable share rises by at least the same amount. Those limits keep spent PULP returning to the purchasable inventory so the ADA floor cannot be steered away.
        </p>
        <p className="text-sm leading-7 text-body">
          Pegging the floor at 100 PULP per 1 ADA makes the price of PULP predictable, so a developer can factor distribution cost with more accuracy. The first 100,000 ADA collected from purchasable sales is paired with 10,000,000 PULP at 100:1 and locked. That locked pair is the permanent swap on-ramp and off-ramp. Later deposits are a separate LP token and can be redeemed.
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
        <h3 className="text-lg font-semibold text-white">What leaves discretionary</h3>
        <p className="text-sm leading-7 text-body">
          The discretionary treasury opens at 177,870,000,000 (53.9% of supply). The DAO reserve opens at 3,630,000,000 (1.1%). The free claim opens at 3,000,000 and nothing adds to it. The 49,497,000,000 cut from the old free-claim allocation is split in half, so 24,748,500,000 opens in the purchasable pool and 24,748,500,000 opens in the reward pool. Purchasable opens at 57,748,500,000 and the reward pool opens at 41,248,500,000. Each year for five years, 3.6% of supply (11,880,000,000) is released to the public: 3% purchasable and 0.6% stake. The 1.4% that used to join the free claim is added to the DAO reserve instead, and it does not go back to the free claim. At the fifth year an additional 6.15% leaves discretionary and joins the reserve. Discretionary then stays at 66,000,000,000 (20%). The reserve reaches 56,100,000,000 (17%).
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
          Discretionary is not an unlocked team wallet. It stays in the protocol. Only a council account can open a proposal against it. The proposal passes on a positive yes delta. A passed proposal does not move the PULP until the council signs. The operating cap starts at 0 and cannot pass 36,300,000 PULP in a year. The DAO reserve is voted by the community. A payout cannot pass 40% of the reserve the quarter opened with. The unspent part of the 10% floor moves entirely to the purchasable pool.
        </p>
        <p className="text-sm leading-7 text-body">
          If the council signs nothing for ten years, and the discretionary treasury is not spent for those same ten years, whatever remains of it splits in half. One half joins the purchasable bucket. The other half joins the DAO reserve. One odd base unit joins the DAO. Anyone can submit that transaction, and it does not need a council signature. The five-year public schedule does not reset either wait. The council clock and the treasury clock always move together. A council signature resets both, including the timestamp-only signature, which moves no PULP. Spending the treasury through a passed operate resets both. The ten years are 365-day years on the protocol clock. They are not a setting, and a short preprod year does not open the split. After it runs, that treasury is empty. PULP that moved into the purchasable bucket is sold at 100 PULP per ADA. PULP that moved into the DAO reserve leaves only by a passed community vote.
        </p>
        <div className="overflow-x-auto rounded-md bg-black/30">
          <table className="w-full text-left text-sm">
            <thead className="text-xs tracking-wide text-muted uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">After 5 years</th>
                <th className="px-3 py-2 font-medium">Share of supply</th>
                <th className="px-3 py-2 font-medium">PULP</th>
                <th className="px-3 py-2 font-medium">What it is for</th>
              </tr>
            </thead>
            <tbody>
              {CONTROLLED.map(([name, share, amount, use]) => (
                <tr key={name} className="border-t border-white/10 align-top">
                  <td className="px-3 py-3 font-medium text-white">{name}</td>
                  <td className="px-3 py-3 text-steam">{share}</td>
                  <td className="px-3 py-3 font-mono text-xs text-body">{amount}</td>
                  <td className="px-3 py-3 text-body">{use}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm leading-7 text-body">
          The reward pool opens at 41,248,500,000 PULP, including 24,748,500,000 from the free-claim cut, and is replenished by one sixth of PULP spent to mint keys. Each quarter vests 6.60% of the unvested balance to redeemable LP tokens. A juror who votes collects 100 PULP from the unvested balance while that balance is above 100,000,000 PULP. Platform juror pay stops at or below 100,000,000 PULP and stays off until the pool is above 200,000,000 PULP. When the unvested pool is under 30% of its opening balance, or while pay is paused, a replenishment debate is required before a new claim.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">Quarterly funding</h2>
        <p className="text-sm leading-7 text-body">
          A proposal passes when the PULP locked for yes is greater than the PULP locked for no. A tie fails. The locked PULP returns when the proposal ends. Pay proposals share one budget capped at 40% of the DAO reserve the quarter opened with. They are paid in order of positive delta. The council can block a pay before it is paid. That block is not a veto of a project the council merely dislikes.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">What purchase ADA pays for</h2>
        <p className="text-sm leading-7 text-body">
          Buying PULP from the purchasable bucket costs 100 PULP per ADA. The first 100,000 ADA of those sales is locked into the pool. Further purchase ADA is paid to the purchasable payee. On mainnet that payee is the wallet set up for this purpose. That payee funds the people who keep the primary site up: the website, the servers, frontend work, and the account check that keeps 18+ games behind a birthday. It is not a copyright takedown desk. Game-developer royalties, mint prices, and DAO project grants are not this pot.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">Stake seats</h2>
        <p className="text-sm leading-7 text-body">
          Nine pools open the roster: GRANA, LEAD, ADAOZ, BCSH1, FROG2, FROG, WOLF, BCSH, and TOPO. A tenth seat is empty. The list stays ten. Every filled seat takes an equal share. A named pool is paid only after its operator attaches a payment key. Delegators are not paid by the protocol. An empty seat is already in the lottery. So is a seat an operator leaves. There is no separate vote to open a seat, and a redraw cannot name which seat to open. An operator can leave without a vote. Pools commit their pool id as a hash, with a 50,000 PULP bond, during the quarter. The lottery seals at quarter close. The same lottery answers two questions: which seated pool is drawn, and whether a revealed challenger beats that pool. The seated pool with the lowest hash is the one drawn. It leaves the seat only when the challenger's hash is lower. If the challenger does not win, the roster stays. The winning challenger fills the lowest open seat. The proposal names neither the seat nor the next pool. Once all ten seats are filled, a new pool joins when an operator leaves or when that lottery opens one seat.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">Prints, search, and age tags</h2>
        <p className="text-sm leading-7 text-body">
          Every publish carries an origin packet named bizarrepulp.origin. A simple copy keeps the packet and is refused. Deleting the packet or writing a new one under a new key leaves the body hash the same, so the second collection is refused and the royalty stays on the original record. Changing the game files is a new game. Search keeps the earlier record first. A maker can mark Adult. Adult pages require an account with a birthday that is 18 or older. The birthday stays on the account and is not written on-chain.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">Copyright claims</h2>
        <p className="text-sm leading-7 text-body">
          The origin packet stops a straight copy of a game published here. Uploading a game the uploader does not hold is a copyright claim. It is not a legal proceeding. It only facilitates removal from the platform. The claim is open for seven days. The opener locks 50,000 PULP and may add a further PULP bounty. The jury is 75 seats. At least 11 ballots must be cast. The claim delists the game when yes ballots exceed no ballots. A juror who votes collects 100 PULP from the unvested reward pool while that balance is above 100,000,000 PULP. Platform juror pay stops at or below that level until the pool recovers above 200,000,000 PULP.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">Using the site</h2>
        <p className="text-sm leading-7 text-body">
          The site is where someone browses, claims a first PULP, buys more at the floor, and keeps keys. Critical numbers stay in the contracts: how many copies exist, the royalty, the fee, and the mint price. The website does not invent a different rule at checkout.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-white">Roadmap</h2>
        <ul className="space-y-2 text-sm leading-7 text-body">
          <li><span className="text-white">Mainnet v1, hackathon.</span> This release is a proof of concept. The marketplace, the encrypted IPFS pin, and this page sit on the PULP NFT-key contracts. The desk checks the NFT and releases the decryption key. Royalties, pools, jury, and DAO rules ship with the mint.</li>
          <li><span className="text-white">Midnight redeployment.</span> The next step. A Compact contract on Midnight keeps each decryption key in the holder&apos;s private state and carries it to the next holder, encrypted to that holder&apos;s key. The shielded NFT is the proof of ownership. The public ledger stores a commitment, not the raw key. That redeployment removes the BizarrePulp server as the only place the key can be taken. The live Cardano contracts stay the proof of concept. This is a new deployment, not a change to those contracts.</li>
          <li><span className="text-white">The site.</span> Continued front-end work and tighter security before a larger audience.</li>
          <li><span className="text-white">Adoption.</span> Store redesign, optional stricter age check, near-copy hold, reports, and opening stake pools. Each is a site or operator step in front of rules already deployed.</li>
          <li><span className="text-white">Template games.</span> Godot web fork with origin-royalties contract system so developers can allow other to build on their projects and profit from their origin work. More on this later.</li>
          <li><span className="text-white">Game Jams.</span> Jams will allow players to compete for prizes pending proposal approval as well as host their own jams.</li>
          <li><span className="text-white">Upkeep.</span> Website continues to match the contracts. It does not grow a second set of rules.</li>
        </ul>
        <p className="text-sm leading-7 text-white">Scarcity is intentional. Royalties are automatic. The site should feel familiar. The contracts stay the law.</p>
      </section>
    </article>
  );
}
