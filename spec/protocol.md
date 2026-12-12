# Bizzare Pulp

Numbered game-key marketplace on Cardano. PULP is the platform token. Game files stay off-chain. The chain stores the package hash, the edition counter, and the sale rules.

## Supply

Fixed supply: 330,000,000,000 PULP.

Opening buckets, which sum to the supply:

| Bucket | PULP |
| --- | ---: |
| Platform (discretionary, unlocked) | 177,870,000,000 |
| DAO | 3,630,000,000 |
| Free claim | 59,400,000,000 |
| Purchasable | 33,000,000,000 |
| Stake | 48,246,000,000 |
| Locked pool | 7,854,000,000 |

The free claim keeps its opening 59,400,000,000 (18% of supply) and does not grow. Controlled funds open at 55% (181,500,000,000): 177,870,000,000 discretionary and 3,630,000,000 already in the DAO reserve.

Two draws leave the discretionary treasury. Each of five years moves 3.6% of supply (11,880,000,000) to the public buckets: 9,900,000,000 purchasable and 1,980,000,000 stake. The free claim is not in that release. The 1.4% (4,620,000,000) that used to join the free claim each year is added to the DAO reserve instead. For those five years the reserve draw is 6,435,000,000 (the standing 1,815,000,000 plus that 4,620,000,000). The next three years add only 1,815,000,000, until the reserve is 41,250,000,000 (12.5% of supply). The reserve is held in the platform-controlled wallet. After five public releases, 37% of supply (122,100,000,000) remains under platform control: 35,805,000,000 in the reserve wallet (10.85%) and 86,295,000,000 discretionary (26.15%). Three later draws leave the reserve at 41,250,000,000 and the discretionary treasury at 80,850,000,000. The local reserve address is recorded in `C:\Users\djbb1\djbb\bizarrepulp-dao-reserve.json`.

## Floor, seed, and pool

Purchases from the purchasable bucket are 100 PULP per 1 ADA. That peg keeps the price of PULP predictable, so a developer can factor distribution cost with more accuracy, and it is there to keep the platform robust over a long life. The first 78,540,000 ADA of those purchases is paired, at that floor, with 7,854,000,000 PULP set aside from the stake allocation. That pair is locked in the pool once the cap is reached. It is the permanent swap base, about $18.1 million of on-ramp and off-ramp liquidity at the same ADA price that priced the old 100,000 ADA side at $23,000, and it cannot be withdrawn. Further purchase ADA is paid, in the same transaction, to the purchasable payee. The buyer must not be that payee.

Stake therefore opens at 48,246,000,000 (14.62% of supply) and finishes at 58,146,000,000 (17.62%) after the annual releases. The set-aside is 7,854,000,000, which is 2.38% of supply. The previous stake path was 17% to 20%.

On mainnet that payee is `addr1q8dplfxyuetl600pqd8vpxgjxf9df8csrp4q6q8qrzuryv3jzaphe2488680cx2vt0fp4vka0vlngk6j8gc9l9fkj0tqnms5c7`. The contract stores payment key `da1fa4c4e657fd3de1034ec09912324ad49f10186a0d00e018b83232`. The payee receives purchase ADA after the seed cap. The payee does not hold the locked base. The local devnet pays a generated testnet key instead, because this address is mainnet and the suite does not hold its key.

Swaps use the pool reserves, including the locked base. LP tokens are minted only for liquidity added after the lock. Those tokens sit in position outputs and can be redeemed for their share of the pool. Reward accounting is accumulated PULP per redeemable share, scaled by 1,000,000. The locked base earns none of that. Rewards that arrive before any redeemable LP exists go to the DAO.

## Spent PULP

PULP paid to mint a key is not burned. It is split in sixths: 3 purchasable, 1 DAO, 1 stake, 1 LP rewards. A passed proposal can raise the purchasable weight. It cannot cut that weight below the opening 3. The LP reward weight can be lowered only when the purchasable weight rises by at least the same amount. The other weights stay at least 0 and the four weights keep the same total. The mint price must divide evenly by that total. These limits keep spent PULP flowing back to the purchasable inventory, so a proposal cannot steer that replenishment away from the ADA floor.

## Keys

A game record stores the maker, the package hash, public metadata, the max copies, how many are minted, the royalty (500 to 4900 basis points), whether ADA and/or PULP are accepted, the royalty key, and the mint price. Edition numbers start at 1. The maker can raise the max and cannot lower it. The pinned package behind a hash is immutable. A new build is a new hash and new keys.

On a primary sale the seller is the maker, so the royalty is 0. One percent still goes to the platform and the rest to the seller. On a secondary sale the royalty is paid, then the one percent, and the seller receives what remains.

## DAO and stake

Voting is quarterly and token-weighted. A vote locks PULP in a ballot. Those tokens are the ones that count. A proposal names a PULP or ADA receiver, including proposals that only change the claim or the split. Each quarter must move at least 20% of the DAO reserve it opened with, and a payout cannot take that quarter past 40% of the same opening reserve. On the opening reserve that range is 726,000,000 to 1,452,000,000 PULP. The unused part of the 20% minimum moves entirely to the purchasable bucket. The 40% cap is a constant in the accounting library. It is not a datum field. The purchasable floor on the spent-token split is also a constant, not a datum field.

Stake is issued as a voucher. The holder takes it only while the whole validity range is before expiry. After expiry the unclaimed voucher returns to the DAO.

The press parameters carry the eligible stake-pool roster: one to ten seats, each a 28-byte pool id and a weight above zero, with no duplicate ids. Genesis writes nine operators at equal weight: GRANA, LEAD, ADAOZ, BCSH1, FROG2, FROG, WOLF, BCSH, and TOPO. A passed `SetPools` proposal replaces the whole list. An empty list is rejected. The weights are the allocation record. `IssueStake` still pays a delegator key, because a Plutus script cannot see which pool that key delegates to, and it does not check the roster. Before a public launch, tell those operators they are on the opening list. That notice is not sent by the software.

The free claim pays the configured amount, opening at 300 PULP, once per payment key, from the standing 59,400,000,000 bucket. That bucket does not grow. The DAO can set the claim amount, including 0. The claim closes at its sunset unless the DAO moves the sunset. The off-chain quarterly board still labels 18% of spent PULP as a free-claim share until 2031-12-11, then moves that label to purchasable. That label is not this supply bucket.

## Pause and time

Every value-moving action reads the contracts-library Settings output and fails while `pause_protocol` is true. The Settings validator is not in this blueprint.

Quarter length, year length, the stake window, and the claim sunset are parameters measured from genesis. Devnet tests use short windows. A vote is in time when the ledger clock is before the quarter end plus one second. Execution requires the clock to be at or after the end.

## Local desk

`web/` is the local interface. It reads the devnet and quotes buys, claims, swaps, editions, and DAO payouts with the same integer rules as the validators. It does not submit those transactions. Wallet connection is CIP-30: Yoroi, Eternl, Lace, Nami, Flint, and GeroWallet.
