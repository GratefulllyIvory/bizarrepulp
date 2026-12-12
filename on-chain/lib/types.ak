/// Shared datums for the BizzarePulp protocol.
///
/// Field order is the Plutus constructor order. The off-chain Mesh encoders
/// in `off-chain/src/data.ts` must follow this order exactly.
///
/// PULP amounts are whole tokens. Lovelace amounts are lovelace (1 ADA = 1_000_000).

/// One eligible stake pool. `pool_id` is the 28-byte operator id.
/// `weight` is the allocation share the DAO sets. It is not paid automatically.
pub type Seat {
  pool_id: ByteArray,
  weight: Int,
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
  /// once the 78_540_000 ADA liquidity seed has been retained.
  purchasable_pkh: ByteArray,
  /// Verification key hash that receives the 1% marketplace fee.
  platform_pkh: ByteArray,
  claims_enabled: Bool,
  /// Free claim is rejected once the tx validity lower bound reaches this POSIX ms.
  claim_sunset: Int,
  /// Eligible operators for stake-drop allocations. The DAO replaces the whole list.
  /// A voucher is still paid to a delegator key. This list is not read by IssueStake.
  pools: List<Seat>,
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
  claimed: List<ByteArray>,
  next_proposal: Int,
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
}

pub type State {
  ids: Ids,
  params: Params,
  buckets: Buckets,
}

pub type Game {
  owner: ByteArray,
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
}

pub type Kind {
  Pay { recipient: ByteArray, pulp: Int, lovelace: Int }
  SetClaims { enabled: Bool, sunset: Int, amount: Int }
  SetSplits { purchasable: Int, dao: Int, stake: Int, rewards: Int }
  SetPools { pools: List<Seat> }
}

pub type Proposal {
  id: Int,
  kind: Kind,
  yes: Int,
  no: Int,
  start: Int,
  end: Int,
  voters: List<ByteArray>,
  executed: Bool,
}

pub type Ballot {
  proposal_id: Int,
  voter: ByteArray,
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
  IssueStake { recipient: ByteArray, amount: Int }
  ReclaimStake
  FundDao { lovelace: Int }
}
