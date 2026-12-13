/// Shared datums for the BizarrePulp protocol.
///
/// Field order is the Plutus constructor order. The off-chain Mesh encoders
/// in `off-chain/src/data.ts` must follow this order exactly.
///
/// PULP amounts are base units. 1 PULP = 1_000_000 base units (6 decimal places).
/// Lovelace amounts are lovelace (1 ADA = 1_000_000).

/// One seat in the fixed vector of 10. Empty seats are not in the stake denominator.
/// `Drawing` is a vacated or newly opened seat waiting for the lottery.
/// `pay_pkh` is the payment key that receives that seat's stake share.
pub type Slot {
  Empty
  Filled { pool_id: ByteArray, pay_pkh: Option<ByteArray> }
  Drawing
}

pub type Params {
  free_claim_amount: Int,
  pulp_per_ada: Int,
  spent_purchasable: Int,
  spent_dao: Int,
  spent_stake: Int,
  spent_rewards: Int,
  quarter_ms: Int,
  year_ms: Int,
  stake_window_ms: Int,
  dao_min_bps: Int,
  platform_fee_bps: Int,
  royalty_min_bps: Int,
  royalty_max_bps: Int,
  /// Verification key hash that receives purchasable-pool ADA
  /// once the 100_000 ADA liquidity seed has been retained.
  purchasable_pkh: ByteArray,
  /// Verification key hash that receives the 1% marketplace fee.
  platform_pkh: ByteArray,
  claims_enabled: Bool,
  /// Free claim is rejected once the tx validity lower bound reaches this POSIX ms.
  claim_sunset: Int,
  /// Fixed 10 seats. Not a growing roster and not a weight list.
  seats: List<Slot>,
}

pub type Buckets {
  platform: Int,
  dao: Int,
  free_claim: Int,
  purchasable: Int,
  stake: Int,
  reward_reserve: Int,
  pool_pulp: Int,
  pool_lovelace: Int,
  lp_supply: Int,
  /// Accumulated PULP per LP share, scaled by `precision` (1_000_000).
  acc_reward: Int,
  /// ADA retained toward the liquidity seed. Never exceeds the seed cap.
  purchase_lovelace: Int,
  dao_lovelace: Int,
  voting_escrow: Int,
  seeded: Bool,
  quarter: Int,
  quarter_start_dao: Int,
  quarter_spent: Int,
  years_paid: Int,
  dao_years: Int,
  genesis: Int,
  next_proposal: Int,
  /// PULP drawn by Operate in `ops_year`. Reset when the year index advances.
  ops_drawn: Int,
  ops_year: Int,
  /// Live yearly operate cap. Genesis is 0, so Operate pays nothing until a vote raises it.
  ops_cap: Int,
  /// PULP bonds held for open lottery commitments. Counted, never dropped.
  bond_pulp: Int,
  /// PULP locked by open copyright claims. Not the lottery bond.
  copyright_pulp: Int,
  /// Accuser PULP locked for juror pay. Not the LP reward reserve and not a vote lock.
  jury_pulp: Int,
  /// LP rewards already vested and not yet claimed. Not available for the next drip or for jurors.
  reward_owed: Int,
  /// Platform juror pay is off. Set at or below 100,000,000 PULP. Cleared only above 200,000,000.
  jury_suspended: Bool,
  /// Shared deadline of the open replenishment debate. 0 means no debate is open.
  replenish_end: Int,
  /// Proposal ids in that debate. Settlement has to spend every one of them.
  replenish_ids: List<Int>,
  /// Platform juror pay fixed at execute and not yet collected. Not LP `reward_owed`.
  jury_owed: Int,
  /// Last protocol time a council signature landed on this UTxO. Genesis until the first one.
  council_ms: Int,
  /// Last protocol time a passed Operate spent the discretionary treasury. Genesis until the first one.
  discretionary_ms: Int,
}

/// Script hashes and policy ids fixed at genesis. Never updated.
pub type Ids {
  pulp_policy: ByteArray,
  lp_policy: ByteArray,
  position_hash: ByteArray,
  proposal_hash: ByteArray,
  game_hash: ByteArray,
  key_policy: ByteArray,
  game_policy: ByteArray,
  market_hash: ByteArray,
  voucher_hash: ByteArray,
  vote_hash: ByteArray,
  claim_hash: ByteArray,
  claim_policy: ByteArray,
  board_hash: ByteArray,
  vote_policy: ByteArray,
  /// Stake script that must withdraw zero on a pool action.
  pool_stake: ByteArray,
  /// Stake script that must withdraw zero on a governance action.
  govern_stake: ByteArray,
  /// Stake script that must withdraw zero on a jury action.
  jury_stake: ByteArray,
  /// Stake script that must withdraw zero on a seat action.
  seat_stake: ByteArray,
  /// Stake script that must withdraw zero on an execute.
  execute_stake: ByteArray,
  /// Stake script for the quarter, the annual draw, replenish, and the council desk.
  cycle_stake: ByteArray,
  /// Stake script that must withdraw zero when a proposal pays out.
  pay_stake: ByteArray,
  /// Stake script that must withdraw zero when a proposal opens.
  open_stake: ByteArray,
}

pub type State {
  ids: Ids,
  params: Params,
  buckets: Buckets,
}

pub type Game {
  owner: ByteArray,
  /// Payload identity of the game files. The origin packet is not part of this hash.
  /// The script cannot read the files. Publish refuses a second collection of the same payload.
  content_hash: ByteArray,
  meta: ByteArray,
  max_copies: Int,
  minted: Int,
  royalty_bps: Int,
  allow_ada: Bool,
  allow_pulp: Bool,
  royalty_pkh: ByteArray,
  /// PULP burned into the spent-token split. Must divide evenly by the split.
  mint_price: Int,
  /// Publisher bitset. The script stores it. It does not interpret the bits.
  tags: Int,
  adult: Bool,
  /// Set only when a copyright jury for this content hash passes.
  /// The council cannot set or clear it. Mint and market buy fail while it is set.
  /// Keys already held stay where they are. A later package is its own game.
  delisted: Bool,
}

/// One wallet in the jury pool. `joined_before` is the protocol's `next_proposal` at join.
/// The wallet can sit on a claim whose id is greater than or equal to that number.
pub type Juror {
  pkh: ByteArray,
  joined_before: Int,
}

pub type JuryCommit {
  pkh: ByteArray,
  hash: ByteArray,
}

pub type JuryBallot {
  pkh: ByteArray,
  /// None until this seat votes. Some(True) is a yes.
  vote: Option<Bool>,
  /// Set when this juror collects pay. Silence stays unpaid.
  paid: Bool,
}

/// Per-claim jury. Commitments are capped. The panel locks at 75 when it is drawn.
pub type Jury {
  commits: List<JuryCommit>,
  seed: ByteArray,
  panel: List<JuryBallot>,
  accepting: Bool,
  drawn: Bool,
  /// True while a draw is discarding the highest scores down to the panel.
  /// The v1 roll cap equals the panel, so a normal draw does not set this.
  /// Reveals and a new seal wait until that finishes.
  trimming: Bool,
  /// Accuser PULP locked at open. Split across jurors who vote. Not the ADA bond.
  bounty: Int,
  /// Platform PULP for one voting juror, fixed at execute. 0 before that.
  reward_each: Int,
  /// True after execute. A voting juror collects pay in a later transaction.
  pay_open: Bool,
}

pub type Kind {
  Pay { recipient: ByteArray, pulp: Int, lovelace: Int }
  SetClaims { enabled: Bool, sunset: Int, amount: Int }
  SetSplits { purchasable: Int, dao: Int, stake: Int, rewards: Int }
  Operate { pulp: Int }
  SetOpsCap { amount: Int }
  Migrate { script_hash: ByteArray }
  /// Pay `amount / occupied` to each filled seat that has a pay key.
  /// Drawing seats keep their portion in the stake bucket. No recipient field.
  IssueStake { amount: Int }
  /// Run the seat lottery. It picks one filled seat and opens it only when a revealed challenger beats that pool. The proposal names neither.
  Redraw
  /// Turn the lowest empty seat into a draw. The denominator grows.
  Append
  /// One content hash. The opener locks the copyright bond. A jury, not a PULP vote, decides it.
  Copyright { game_hash: ByteArray, opener: ByteArray, jury: Jury }
  /// Move `amount` from the DAO reserve into the unvested reward pool if this bid wins the debate.
  Replenish { amount: Int }
}

pub type Proposal {
  id: Int,
  kind: Kind,
  yes: Int,
  no: Int,
  start: Int,
  end: Int,
  executed: Bool,
}

/// Ordered vote node. `next_pkh` is empty on the tail. The head sentinel uses an empty `pkh`.
pub type VoteNode {
  proposal_id: Int,
  pkh: ByteArray,
  next_pkh: ByteArray,
  pulp: Int,
  yes: Bool,
}

pub type Position {
  owner: ByteArray,
  shares: Int,
  debt: Int,
}

pub type Currency {
  Ada
  Pulp
}

pub type Listing {
  seller: ByteArray,
  game_hash: ByteArray,
  edition: Int,
  price: Int,
  currency: Currency,
}

pub type Voucher {
  recipient: ByteArray,
  amount: Int,
  expire: Int,
}

/// One claim-list node. `next_pkh` is empty bytes on the tail.
pub type ClaimNode {
  pkh: ByteArray,
  next_pkh: ByteArray,
}

pub type PayRow {
  id: Int,
  recipient: ByteArray,
  pulp: Int,
  lovelace: Int,
  yes: Int,
  no: Int,
  paid: Bool,
  blocked: Bool,
}

pub type Drawn {
  pool_id: ByteArray,
  pay_pkh: ByteArray,
}

pub type Registry {
  /// Sorted commitment hashes, at most 32.
  commits: List<ByteArray>,
  revealed: List<Drawn>,
  /// Empty until the quarter seals the commitments.
  seed: ByteArray,
  accepting: Bool,
  bonds: Int,
}

pub type Board {
  rows: List<PayRow>,
  registry: Registry,
  /// Wallets that opted into the jury before a claim. One payment key each.
  roll: List<Juror>,
}

/// Redeemer for the one-shot genesis mint. Amounts and splits are not here:
/// the mint policy hard-codes them.
pub type Birth {
  purchasable_pkh: ByteArray,
  platform_pkh: ByteArray,
  quarter_ms: Int,
  year_ms: Int,
  stake_window_ms: Int,
  claim_sunset: Int,
  genesis: Int,
}

pub type Action {
  FreeClaim { claimant: ByteArray }
  Buy { pulp: Int, buyer: ByteArray }
  ReceiveSpent { pulp: Int }
  Seed
  SwapAda { lovelace: Int, trader: ByteArray }
  SwapPulp { pulp: Int, trader: ByteArray }
  AddLiquidity { lovelace: Int, pulp: Int, provider: ByteArray }
  RemoveLiquidity { shares: Int, provider: ByteArray }
  ClaimRewards { shares: Int }
  OpenProposal { kind: Kind }
  CastVote { proposal_id: Int, voter: ByteArray, pulp: Int, yes: Bool }
  ReclaimVote { proposal_id: Int, voter: ByteArray }
  Execute
  CloseQuarter
  Annual
  ReclaimStake
  FundDao { lovelace: Int }
  Leave { seat: Int }
  AttachPay { seat: Int, pay_pkh: ByteArray }
  Commit { hash: ByteArray }
  Reveal { pool_id: ByteArray, salt: ByteArray, pay_pkh: ByteArray }
  Withdraw { pool_id: ByteArray, salt: ByteArray, pay_pkh: ByteArray }
  Fill { seat: Int, pool_id: ByteArray }
  Block { id: Int, blocked: Bool }
  JoinJury { juror: ByteArray }
  LeaveJury { juror: ByteArray }
  CommitJury { proposal_id: Int, juror: ByteArray, commitment: ByteArray }
  SealJury { proposal_id: Int }
  RevealJury { proposal_id: Int, juror: ByteArray, salt: ByteArray }
  DrawJury { proposal_id: Int }
  CastJury { proposal_id: Int, juror: ByteArray, yes: Bool }
  /// Compare every open replenishment bid and move at most one amount.
  SettleReplenish
  /// One voting juror collects the pay fixed at execute.
  WithdrawJury { proposal_id: Int, juror: ByteArray }
  /// Council signature only. Refreshes both idle clocks and moves no PULP.
  Attest
  /// After ten years with no council signature and no Operate, split the remaining treasury.
  ReleaseIdle
}

pub type ClaimMint {
  Genesis
  Insert
}

pub type VoteMint {
  Open
  Cast
  Reclaim
}
