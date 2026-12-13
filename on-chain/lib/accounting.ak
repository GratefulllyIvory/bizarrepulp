use aiken/collection/list
use aiken/primitive/bytearray
use jury.{bounty_each, jury_pay, reward_each, voters_of}
use seats.{apply_append, lottery_redraw, opening_seats, stake_debit}
use types.{
  Append, Buckets, Copyright, Drawn, Ids, IssueStake, Jury, JuryBallot, Kind, Migrate, Operate, Params, Pay, Proposal,
  Redraw, Replenish, SetClaims, SetOpsCap, SetSplits, State,
}

/// Supply and the genesis bucket split, in base units.
/// 1 PULP = `pulp_scale` base units. The figures in the comments are whole PULP.
/// The free claim opens at 3_000_000 PULP and is not refilled. The other 49_497_000_000 of the old allocation is split in half: 24_748_500_000 opens in purchasable and 24_748_500_000 opens in the reward pool.
/// Opening controlled funds are platform0 + dao0 = 181_500_000_000 PULP, 55% of supply.
pub const pulp_scale = 1_000_000

pub const supply = 330_000_000_000 * pulp_scale

pub const platform0 = 177_870_000_000 * pulp_scale

pub const dao0 = 3_630_000_000 * pulp_scale

pub const free0 = 3_000_000 * pulp_scale

/// 33_000_000_000 plus half of the 49_497_000_000 moved out of the free claim.
pub const purchasable0 = 57_748_500_000 * pulp_scale

/// Stake opening after 2% of supply moves to the reward pool and 10_000_000 PULP is set aside for the locked pool.
pub const stake0 = 49_490_000_000 * pulp_scale

/// Opening reward pool. The original 16_500_000_000, which was 3% from the free claim and 2% from stake, plus half of the 49_497_000_000 moved out of the free claim.
pub const reward0 = 41_248_500_000 * pulp_scale

/// Platform juror pay pauses at or below this unvested balance and stays off through the band above it.
pub const jury_pause = 100_000_000 * pulp_scale

/// Platform juror pay resumes only when the unvested balance is above this line.
pub const jury_resume = 200_000_000 * pulp_scale

/// A replenishment debate is required below this share of the opening reward pool.
pub const reward_low_bps = 3_000

/// Share of the unvested reward pool vested to redeemable LP each quarter.
/// 660 bps is about 25% APR when that stake is worth the locked pool at the 100:1 peg.
pub const reward_quarter_bps = 660

/// PULP reserved from the stake allocation and locked at the 100:1 floor.
pub const lp_lock = 10_000_000 * pulp_scale

/// The free-claim bucket is never increased. The old yearly 4_620_000_000 PULP slice is `annual_to_reserve`.
pub const annual_purchasable = 9_900_000_000 * pulp_scale

pub const annual_stake = 1_980_000_000 * pulp_scale

/// Public release for each of the first five years: purchasable plus stake.
pub const annual_public = 11_880_000_000 * pulp_scale

/// Yearly slice that used to grow the free claim. Added to the DAO draw for each of five years.
pub const annual_to_reserve = 4_620_000_000 * pulp_scale

pub const annual_dao = 1_815_000_000 * pulp_scale

/// At the fifth reserve year, 6.15% of supply leaves discretionary and joins the DAO reserve.
/// Discretionary then stays at 66_000_000_000 PULP, which is 20% of supply.
pub const year5_dao_boost = 20_295_000_000 * pulp_scale

/// 3_630_000_000 + 5 * 6_435_000_000 + year5_dao_boost, in PULP, then scaled.
pub const dao_cap = 56_100_000_000 * pulp_scale

/// A quarter may spend at most this share of the DAO reserve it opened with.
pub const dao_max_bps = 4_000

/// Copyright claims run for 7 days. Not a genesis parameter, so a birth cannot shorten it.
pub const copyright_ms = 7 * 24 * 60 * 60 * 1000

/// PULP the opener locks on a copyright claim, in base units.
/// 50_000 PULP is 500 ADA at the 100:1 floor. Released when the claim ends.
/// An unheard claim or a pass returns it to the opener. A heard loss pays the publisher.
/// Not the lottery bond.
pub const copyright_bond = 50_000 * pulp_scale

/// A passed SetOpsCap cannot raise the yearly operate draw above 36_300_000 PULP.
pub const ops_cap_max = 36_300_000 * pulp_scale

/// Only the council may open an operating draw, a change to its cap, or a migration.
pub fn council_opens(kind: Kind) -> Bool {
  when kind is {
    Operate { .. } -> True
    SetOpsCap { .. } -> True
    Migrate { .. } -> True
    _ -> False
  }
}

/// Opening weight of spent PULP that replenishes the purchasable pool.
/// A proposal can raise this weight. It cannot cut it.
pub const spent_purchasable0 = 3

/// First 100_000 ADA of PULP purchases, in lovelace. Paired 100:1 with `lp_lock`.
pub const seed_cap = 100_000_000_000

/// Ten 365-day years. Not `year_ms`, so a short preprod year cannot open the idle split.
pub const idle_ms = 10 * 365 * 24 * 60 * 60 * 1000

pub const precision = 1_000_000

pub const pulp_name = "PULP"

pub const auth_name = "AUTH"

pub const lp_name = "LP"

pub fn pulp_total(b: Buckets) -> Int {
  b.platform + b.dao + b.free_claim + b.purchasable + b.stake + b.reward_reserve + b.pool_pulp + b.voting_escrow + b.jury_pulp + b.reward_owed + b.jury_owed + b.bond_pulp + b.copyright_pulp
}

pub fn ada_accounted(b: Buckets) -> Int {
  b.pool_lovelace + b.purchase_lovelace + b.dao_lovelace
}

pub fn initial_buckets(genesis: Int) -> Buckets {
  Buckets {
    platform: platform0,
    dao: dao0,
    free_claim: free0,
    purchasable: purchasable0,
    stake: stake0,
    reward_reserve: reward0,
    pool_pulp: lp_lock,
    pool_lovelace: 0,
    lp_supply: 0,
    acc_reward: 0,
    purchase_lovelace: 0,
    dao_lovelace: 0,
    voting_escrow: 0,
    seeded: False,
    quarter: 0,
    quarter_start_dao: dao0,
    quarter_spent: 0,
    years_paid: 0,
    dao_years: 0,
    genesis,
    next_proposal: 0,
    ops_drawn: 0,
    ops_year: 0,
    ops_cap: 0,
    bond_pulp: 0,
    copyright_pulp: 0,
    jury_pulp: 0,
    reward_owed: 0,
    jury_suspended: False,
    replenish_end: 0,
    replenish_ids: [],
    jury_owed: 0,
    council_ms: genesis,
    discretionary_ms: genesis,
  }
}

pub fn initial_params(birth_pkh: ByteArray, platform_pkh: ByteArray, quarter_ms: Int, year_ms: Int, stake_window_ms: Int, claim_sunset: Int) -> Params {
  Params {
    free_claim_amount: 300 * pulp_scale,
    // 100 PULP per ADA, in base units.
    pulp_per_ada: 100 * pulp_scale,
    spent_purchasable: spent_purchasable0,
    spent_dao: 1,
    spent_stake: 1,
    spent_rewards: 1,
    quarter_ms,
    year_ms,
    stake_window_ms,
    dao_min_bps: 1000,
    platform_fee_bps: 100,
    royalty_min_bps: 0,
    royalty_max_bps: 4900,
    purchasable_pkh: birth_pkh,
    platform_pkh,
    claims_enabled: True,
    claim_sunset,
    seats: opening_seats(),
  }
}

pub fn denom(p: Params) -> Int {
  p.spent_purchasable + p.spent_dao + p.spent_stake + p.spent_rewards
}

pub fn splits_ok(p: Params) -> Bool {
  denom(p) > 0 && p.spent_purchasable >= spent_purchasable0 && p.spent_dao >= 0 && p.spent_stake >= 0 && p.spent_rewards >= 0
}

/// A passed split can raise the purchasable weight and cannot cut it below
/// `spent_purchasable0`. A cut to the LP reward weight has to be matched by
/// an equal or larger rise in the purchasable weight. The four weights keep
/// the same total, and the other weights stay at least 0.
pub fn splits_change_ok(before: Params, purchasable: Int, dao: Int, stake: Int, rewards: Int) -> Bool {
  let old = denom(before)
  let reward_cut = before.spent_rewards - rewards
  let purchasable_gain = purchasable - before.spent_purchasable
  purchasable >= spent_purchasable0 && purchasable >= before.spent_purchasable && dao >= 0 && stake >= 0 && rewards >= 0 && purchasable + dao + stake + rewards == old && old > 0 && (reward_cut <= 0 || purchasable_gain >= reward_cut)
}

/// Price in lovelace of `pulp` tokens at the fixed purchasable floor.
pub fn buy_cost(p: Params, pulp: Int) -> Int {
  pulp * 1_000_000 / p.pulp_per_ada
}

pub type Buy {
  buckets: Buckets,
  to_payee: Int,
  to_seed: Int,
}

/// Retain ADA toward the 100k seed. ADA past that cap is paid to the purchasable address.
pub fn apply_buy(b: Buckets, p: Params, pulp: Int) -> Buy {
  expect pulp > 0 && pulp <= b.purchasable
  expect p.pulp_per_ada > 0
  expect pulp * 1_000_000 % p.pulp_per_ada == 0
  let paid = buy_cost(p, pulp)
  let room = if b.seeded { 0 } else { seed_cap - b.purchase_lovelace }
  expect room >= 0
  let to_seed = if paid < room { paid } else { room }
  Buy {
    buckets: Buckets { ..b, purchasable: b.purchasable - pulp, purchase_lovelace: b.purchase_lovelace + to_seed },
    to_payee: paid - to_seed,
    to_seed,
  }
}

pub type Spent {
  buckets: Buckets,
}

/// Redeemable LP. The locked base is inside `lp_supply` and earns no rewards.
pub fn redeemable_shares(b: Buckets) -> Int {
  if b.lp_supply > lp_lock { b.lp_supply - lp_lock } else { 0 }
}

/// Move spent PULP into the four buckets. The reward sixth stays unvested.
/// A later quarter vests a fraction of that pool. Nothing is assigned here.
pub fn apply_spent(b: Buckets, p: Params, pulp: Int) -> Spent {
  let d = denom(p)
  expect splits_ok(p) && pulp > 0 && pulp % d == 0
  let add_p = pulp * p.spent_purchasable / d
  let add_d = pulp * p.spent_dao / d
  let add_s = pulp * p.spent_stake / d
  let add_r = pulp * p.spent_rewards / d
  expect add_p + add_d + add_s + add_r == pulp
  Spent {
    buckets: sync_jury_pay(Buckets {
      ..b,
      purchasable: b.purchasable + add_p,
      dao: b.dao + add_d,
      stake: b.stake + add_s,
      reward_reserve: b.reward_reserve + add_r,
    }),
  }
}

/// Vest `reward_quarter_bps` of the unvested pool to redeemable LP.
/// The locked base is outside `redeemable_shares` and earns none of it.
/// With no redeemable LP the pool is unchanged.
pub fn vest_rewards(b: Buckets) -> Buckets {
  let free = redeemable_shares(b)
  if free <= 0 || b.reward_reserve <= 0 {
    sync_jury_pay(b)
  } else {
    let drip = b.reward_reserve * reward_quarter_bps / 10_000
    let step = drip * precision / free
    let assigned = step * free / precision
    if assigned <= 0 {
      sync_jury_pay(b)
    } else {
      sync_jury_pay(Buckets {
        ..b,
        reward_reserve: b.reward_reserve - assigned,
        reward_owed: b.reward_owed + assigned,
        acc_reward: b.acc_reward + step,
      })
    }
  }
}

pub fn apply_seed(b: Buckets, p: Params) -> Buckets {
  expect !b.seeded
  expect b.purchase_lovelace >= seed_cap
  let pulp_in = seed_cap / 1_000_000 * p.pulp_per_ada
  expect pulp_in == lp_lock && b.pool_pulp == lp_lock && b.lp_supply == 0 && b.pool_lovelace == 0
  Buckets {
    ..b,
    seeded: True,
    purchase_lovelace: b.purchase_lovelace - seed_cap,
    pool_lovelace: b.pool_lovelace + seed_cap,
    lp_supply: lp_lock,
  }
}

pub type Swap {
  buckets: Buckets,
  pulp_out: Int,
  lovelace_out: Int,
}

/// Round the reserve that stays up, so integer division cannot drop the product.
pub fn ceil_div(num: Int, den: Int) -> Int {
  expect den > 0 && num >= 0
  (num + den - 1) / den
}

pub fn apply_swap_ada(b: Buckets, lovelace: Int) -> Swap {
  expect b.seeded && b.pool_pulp > 0 && b.pool_lovelace > 0 && lovelace > 0
  let new_l = b.pool_lovelace + lovelace
  let new_p = ceil_div(b.pool_pulp * b.pool_lovelace, new_l)
  expect new_p > 0 && new_p < b.pool_pulp
  expect new_p * new_l >= b.pool_pulp * b.pool_lovelace
  Swap {
    buckets: Buckets { ..b, pool_lovelace: new_l, pool_pulp: new_p },
    pulp_out: b.pool_pulp - new_p,
    lovelace_out: 0,
  }
}

pub fn apply_swap_pulp(b: Buckets, pulp: Int) -> Swap {
  expect b.seeded && b.pool_pulp > 0 && b.pool_lovelace > 0 && pulp > 0
  let new_p = b.pool_pulp + pulp
  let new_l = ceil_div(b.pool_pulp * b.pool_lovelace, new_p)
  expect new_l > 0 && new_l < b.pool_lovelace
  expect new_p * new_l >= b.pool_pulp * b.pool_lovelace
  Swap {
    buckets: Buckets { ..b, pool_pulp: new_p, pool_lovelace: new_l },
    pulp_out: 0,
    lovelace_out: b.pool_lovelace - new_l,
  }
}

pub fn shares_for(b: Buckets, lovelace: Int) -> Int {
  b.lp_supply * lovelace / b.pool_lovelace
}

pub fn pulp_for_shares(b: Buckets, shares: Int) -> Int {
  b.pool_pulp * shares / b.lp_supply
}

pub fn lovelace_for_shares(b: Buckets, shares: Int) -> Int {
  b.pool_lovelace * shares / b.lp_supply
}

pub fn apply_add(b: Buckets, lovelace: Int, pulp: Int) -> Buckets {
  expect b.seeded && b.pool_lovelace > 0 && b.lp_supply > 0 && lovelace > 0
  let shares = shares_for(b, lovelace)
  expect shares > 0
  let need = pulp_for_shares(b, shares)
  expect pulp == need && need > 0
  Buckets {
    ..b,
    pool_lovelace: b.pool_lovelace + lovelace,
    pool_pulp: b.pool_pulp + pulp,
    lp_supply: b.lp_supply + shares,
  }
}

pub type Remove {
  buckets: Buckets,
  pulp_out: Int,
  lovelace_out: Int,
}

pub fn apply_remove(b: Buckets, shares: Int) -> Remove {
  let free = redeemable_shares(b)
  expect free > 0 && shares > 0 && shares <= free
  let pulp_out = pulp_for_shares(b, shares)
  let lovelace_out = lovelace_for_shares(b, shares)
  expect pulp_out > 0 && lovelace_out > 0
  Remove {
    buckets: Buckets {
      ..b,
      pool_pulp: b.pool_pulp - pulp_out,
      pool_lovelace: b.pool_lovelace - lovelace_out,
      lp_supply: b.lp_supply - shares,
    },
    pulp_out,
    lovelace_out,
  }
}

pub fn reward_owed(b: Buckets, shares: Int, debt: Int) -> Int {
  let gross = shares * b.acc_reward / precision
  expect gross >= debt
  gross - debt
}

pub fn apply_claim(b: Buckets, shares: Int, debt: Int) -> Int {
  let owed = reward_owed(b, shares, debt)
  expect owed > 0 && b.reward_owed >= owed && shares > 0 && shares <= redeemable_shares(b)
  owed
}

pub fn apply_claim_buckets(b: Buckets, owed: Int) -> Buckets {
  Buckets { ..b, reward_owed: b.reward_owed - owed }
}

/// The bucket only shrinks. One claim per key is the ordered claim-node list, not this datum.
pub fn apply_free_claim(b: Buckets, p: Params, now: Int) -> Buckets {
  expect p.claims_enabled && p.free_claim_amount > 0
  expect now < p.claim_sunset
  expect b.free_claim >= p.free_claim_amount
  Buckets { ..b, free_claim: b.free_claim - p.free_claim_amount }
}

pub fn apply_operate(b: Buckets, p: Params, pulp: Int, now: Int) -> Buckets {
  expect pulp > 0 && p.year_ms > 0
  let year = if now < b.genesis { 0 } else { (now - b.genesis) / p.year_ms }
  let drawn = if year == b.ops_year { b.ops_drawn } else { 0 }
  expect b.ops_cap > 0 && drawn + pulp <= b.ops_cap && pulp <= b.platform
  Buckets { ..b, platform: b.platform - pulp, ops_drawn: drawn + pulp, ops_year: year }
}

pub fn apply_ops_cap(b: Buckets, amount: Int) -> Buckets {
  expect amount >= 0 && amount <= ops_cap_max
  Buckets { ..b, ops_cap: amount }
}

/// A council signature or a passed Operate. Both idle clocks move together.
/// The annual schedule does not call this.
pub fn note_council(b: Buckets, now: Int) -> Buckets {
  expect now >= b.council_ms && now >= b.discretionary_ms
  Buckets { ..b, council_ms: now, discretionary_ms: now }
}

/// Same clocks as `note_council`. Operate calls this after the spend.
pub fn note_discretionary(b: Buckets, now: Int) -> Buckets {
  note_council(b, now)
}

/// Half of what remains, rounded down, joins purchasable. The rest, including one odd base unit, joins the DAO.
pub fn apply_release_idle(b: Buckets, now: Int) -> Buckets {
  expect b.platform > 0
  expect now >= b.council_ms + idle_ms && now >= b.discretionary_ms + idle_ms
  let to_purchasable = b.platform / 2
  Buckets {
    ..b,
    platform: 0,
    purchasable: b.purchasable + to_purchasable,
    dao: b.dao + b.platform - to_purchasable,
  }
}

pub fn apply_close_quarter(b: Buckets, p: Params, now: Int) -> Buckets {
  expect now >= b.genesis + (b.quarter + 1) * p.quarter_ms
  let required = b.quarter_start_dao * p.dao_min_bps / 10_000
  let short = if b.quarter_spent < required {
    required - b.quarter_spent
  } else {
    0
  }
  expect short <= b.dao
  let dao = b.dao - short
  let vested = vest_rewards(b)
  Buckets {
    ..vested,
    dao,
    purchasable: vested.purchasable + short,
    quarter: b.quarter + 1,
    quarter_start_dao: dao,
    quarter_spent: 0,
  }
}

/// First five reserve years include the former free-claim slice. Later years do not.
pub fn reserve_draw(dao_years: Int) -> Int {
  if dao_years < 5 { annual_dao + annual_to_reserve } else { annual_dao }
}

pub fn apply_annual(b: Buckets, p: Params, now: Int) -> Buckets {
  let draw = reserve_draw(b.dao_years)
  let pay_year = b.years_paid < 5 && now >= b.genesis + (b.years_paid + 1) * p.year_ms
  let pay_dao = b.dao < dao_cap && b.platform >= draw && now >= b.genesis + (b.dao_years + 1) * p.year_ms
  expect pay_year || pay_dao
  let after_year = if pay_year {
    expect b.platform >= annual_public
    Buckets {
      ..b,
      platform: b.platform - annual_public,
      purchasable: b.purchasable + annual_purchasable,
      stake: b.stake + annual_stake,
      years_paid: b.years_paid + 1,
    }
  } else {
    b
  }
  if pay_dao {
    let boost = if after_year.dao_years == 4 { year5_dao_boost } else { 0 }
    let room = dao_cap - after_year.dao
    let scheduled = reserve_draw(after_year.dao_years) + boost
    let move = if scheduled < room { scheduled } else { room }
    expect move > 0 && after_year.platform >= move
    Buckets {
      ..after_year,
      platform: after_year.platform - move,
      dao: after_year.dao + move,
      dao_years: after_year.dao_years + 1,
    }
  } else {
    after_year
  }
}

pub fn apply_issue(b: Buckets, amount: Int) -> Buckets {
  expect amount > 0 && amount <= b.stake
  Buckets { ..b, stake: b.stake - amount }
}

pub fn apply_reclaim_stake(b: Buckets, amount: Int) -> Buckets {
  expect amount > 0
  Buckets { ..b, dao: b.dao + amount }
}

pub fn apply_fund_dao(b: Buckets, lovelace: Int) -> Buckets {
  expect lovelace > 0
  Buckets { ..b, dao_lovelace: b.dao_lovelace + lovelace }
}

pub fn apply_escrow(b: Buckets, pulp: Int) -> Buckets {
  expect pulp > 0
  Buckets { ..b, voting_escrow: b.voting_escrow + pulp }
}

pub fn apply_release_escrow(b: Buckets, pulp: Int) -> Buckets {
  expect pulp > 0 && pulp <= b.voting_escrow
  Buckets { ..b, voting_escrow: b.voting_escrow - pulp }
}

/// Below 30% of the opening reward pool. The pause line is separate and much lower.
pub fn reward_is_low(reserve: Int) -> Bool {
  reserve < reward0 * reward_low_bps / 10_000
}

/// At or below 100,000,000 PULP, pause. Above 200,000,000, resume. Between them, keep the flag.
pub fn sync_jury_pay(b: Buckets) -> Buckets {
  let suspended = if b.reward_reserve <= jury_pause {
    True
  } else if b.reward_reserve > jury_resume {
    False
  } else {
    b.jury_suspended
  }
  Buckets { ..b, jury_suspended: suspended }
}

/// Platform PULP for one voting juror after the pause line is applied. 0 when paused or short.
pub fn platform_juror_pay(b: Buckets, voters: Int) -> Int {
  let ready = sync_jury_pay(b)
  reward_each(ready.reward_reserve, voters, ready.jury_suspended)
}

/// A low or paused pool can open a claim only inside a debate that is still running and outlasts the claim.
pub fn replenish_covers_claim(b: Buckets, claim_end: Int, now: Int) -> Bool {
  if reward_is_low(b.reward_reserve) || b.jury_suspended {
    b.replenish_end > now && claim_end <= b.replenish_end
  } else {
    True
  }
}

fn snoc(self: List<Int>, value: Int) -> List<Int> {
  when self is {
    [] -> [value]
    [head, ..tail] -> [head, ..snoc(tail, value)]
  }
}

/// Open bids settled in one transaction. Measured with both scripts in the same tx.
pub const replenish_bid_max = 8

/// Open the week's debate, or join the one already open. A finished debate has to be settled first.
pub fn replenish_open_buckets(b: Buckets, start: Int, end: Int, amount: Int, now: Int) -> Buckets {
  expect amount > 0
  expect reward_is_low(b.reward_reserve) || b.jury_suspended
  expect b.replenish_end == 0 || now < b.replenish_end
  expect list.length(b.replenish_ids) < replenish_bid_max
  let id = b.next_proposal
  if b.replenish_end > now {
    expect end == b.replenish_end
    Buckets { ..b, next_proposal: id + 1, replenish_ids: snoc(b.replenish_ids, id) }
  } else {
    expect end == start + copyright_ms && end > now
    Buckets { ..b, next_proposal: id + 1, replenish_end: end, replenish_ids: [id] }
  }
}

pub type ReplenishBid {
  id: Int,
  amount: Int,
  yes: Int,
  no: Int,
  start: Int,
  end: Int,
}

fn bid_fits(bid: ReplenishBid, dao: Int) -> Bool {
  bid.yes > bid.no && bid.amount > 0 && bid.amount <= dao
}

fn bid_beats(next: ReplenishBid, champ: ReplenishBid, dao: Int) -> Bool {
  if !bid_fits(next, dao) {
    False
  } else if !bid_fits(champ, dao) {
    True
  } else {
    let next_delta = next.yes - next.no
    let champ_delta = champ.yes - champ.no
    next_delta > champ_delta || (next_delta == champ_delta && next.id < champ.id)
  }
}

/// Highest yes-minus-no among bids the DAO reserve can pay. An equal margin keeps the smaller id.
pub fn pick_replenish(bids: List<ReplenishBid>, dao: Int) -> Option<ReplenishBid> {
  list.foldl(
    bids,
    None,
    fn(bid, best) {
      when best is {
        None -> if bid_fits(bid, dao) { Some(bid) } else { None }
        Some(champ) -> if bid_beats(bid, champ, dao) { Some(bid) } else { Some(champ) }
      }
    },
  )
}

fn bid_count(bids: List<ReplenishBid>, id: Int) -> Int {
  list.foldl(bids, 0, fn(bid, n) { n + if bid.id == id { 1 } else { 0 } })
}

/// Same length, and every stored id appears once. A settler cannot drop the leading bid.
pub fn replenish_ids_ok(bids: List<ReplenishBid>, ids: List<Int>) -> Bool {
  list.length(bids) == list.length(ids) && list.all(ids, fn(id) { bid_count(bids, id) == 1 })
}

pub fn bid_from_open(prop: Proposal, cycle: Int) -> ReplenishBid {
  expect !prop.executed && prop.end == cycle
  expect Replenish { amount } = prop.kind
  ReplenishBid { id: prop.id, amount, yes: prop.yes, no: prop.no, start: prop.start, end: prop.end }
}

pub fn replenish_output_ok(rows: List<Proposal>, bids: List<ReplenishBid>) -> Bool {
  list.length(rows) == list.length(bids) && list.all(
    bids,
    fn(bid) {
      list.any(
        rows,
        fn(row) {
          row.id == bid.id && row.executed && row.yes == bid.yes && row.no == bid.no && row.start == bid.start && row.end == bid.end && row.kind == Replenish { amount: bid.amount }
        },
      )
    },
  )
}

/// Platform pay and the juror's bounty share leave the protocol when that juror collects.
pub fn apply_jury_withdraw(b: Buckets, reward: Int, share: Int) -> Buckets {
  expect reward >= 0 && share >= 0 && (reward > 0 || share > 0)
  expect b.jury_owed >= reward && b.jury_pulp >= share
  Buckets { ..b, jury_owed: b.jury_owed - reward, jury_pulp: b.jury_pulp - share }
}

/// Move the winning amount, or nothing. Then close the debate and apply the pause line.
pub fn apply_replenish_settle(b: Buckets, winner: Option<ReplenishBid>, now: Int) -> Buckets {
  expect b.replenish_end > 0 && now >= b.replenish_end
  let moved = when winner is {
    None -> b
    Some(bid) -> {
      expect bid.yes > bid.no && bid.amount > 0 && bid.amount <= b.dao
      Buckets { ..b, dao: b.dao - bid.amount, reward_reserve: b.reward_reserve + bid.amount }
    }
  }
  sync_jury_pay(Buckets { ..moved, replenish_end: 0, replenish_ids: [] })
}

pub fn apply_execute(state: State, kind: Kind, passed: Bool, now: Int) -> State {
  apply_execute_drawn(state, kind, passed, now, #"", [])
}

/// `seed` and `revealed` are the sealed seat lottery. Other kinds ignore them.
pub fn apply_execute_drawn(
  state: State,
  kind: Kind,
  passed: Bool,
  now: Int,
  seed: ByteArray,
  revealed: List<Drawn>,
) -> State {
  when kind is {
    Copyright { game_hash, opener, jury } -> {
      expect bytearray.length(game_hash) == 32 && bytearray.length(opener) == 28
      expect jury.bounty >= 0
      let ready = sync_jury_pay(state.buckets)
      expect ready.copyright_pulp >= copyright_bond
      expect ready.jury_pulp >= jury.bounty
      let voters = voters_of(jury)
      let each = reward_each(ready.reward_reserve, voters, ready.jury_suspended)
      let reward_total = each * voters
      let share = bounty_each(jury.bounty, voters)
      let back = jury.bounty - share * voters
      expect ready.reward_reserve >= reward_total
      let paid =
        Buckets {
          ..ready,
          copyright_pulp: ready.copyright_pulp - copyright_bond,
          reward_reserve: ready.reward_reserve - reward_total,
          jury_pulp: ready.jury_pulp - back,
          jury_owed: ready.jury_owed + reward_total,
        }
      State { ..state, buckets: sync_jury_pay(paid) }
    }
    Replenish { .. } -> fail
    _ ->
      if !passed {
        state
      } else {
        apply_passed(state, kind, now, seed, revealed)
      }
  }
}

fn apply_passed(state: State, kind: Kind, now: Int, seed: ByteArray, revealed: List<Drawn>) -> State {
  when kind is {
    Copyright { .. } -> fail
    Replenish { .. } -> fail
    Pay { recipient: _, pulp, lovelace } -> {
        expect pulp >= 0 && lovelace >= 0 && (pulp > 0 || lovelace > 0)
        let cap = state.buckets.quarter_start_dao * dao_max_bps / 10_000
        expect pulp <= state.buckets.dao && lovelace <= state.buckets.dao_lovelace
        expect state.buckets.quarter_spent + pulp <= cap
        State {
          ..state,
          buckets: Buckets {
            ..state.buckets,
            dao: state.buckets.dao - pulp,
            dao_lovelace: state.buckets.dao_lovelace - lovelace,
            quarter_spent: state.buckets.quarter_spent + pulp,
          },
        }
      }
      // A vote cannot change the claim or add PULP to its bucket.
      SetClaims { .. } -> state
      SetSplits { purchasable, dao, stake, rewards } -> {
        expect splits_change_ok(state.params, purchasable, dao, stake, rewards)
        State {
          ..state,
          params: Params {
            ..state.params,
            spent_purchasable: purchasable,
            spent_dao: dao,
            spent_stake: stake,
            spent_rewards: rewards,
          },
        }
      }
      Operate { pulp } -> {
        let moved = apply_operate(state.buckets, state.params, pulp, now)
        State { ..state, buckets: note_discretionary(note_council(moved, now), now) }
      }
      SetOpsCap { amount } -> State { ..state, buckets: note_council(apply_ops_cap(state.buckets, amount), now) }
      Migrate { script_hash } -> {
        expect bytearray.length(script_hash) == 28
        State { ..state, buckets: note_council(state.buckets, now) }
      }
      IssueStake { amount } -> {
        let debit = stake_debit(state.params.seats, amount)
        expect debit <= state.buckets.stake
        State { ..state, buckets: Buckets { ..state.buckets, stake: state.buckets.stake - debit } }
      }
      Redraw ->
        State {
          ..state,
          params: Params { ..state.params, seats: lottery_redraw(state.params.seats, seed, revealed) },
        }
      Append -> State { ..state, params: Params { ..state.params, seats: apply_append(state.params.seats) } }
  }
}

pub fn same_ids(a: Ids, b: Ids) -> Bool {
  a == b
}

test supply_adds_up() {
  pulp_total(initial_buckets(0)) == supply
}

test spent_six_splits_three_one_one_one() {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 2)
  let out = apply_spent(b, p, 6 * pulp_scale).buckets
  out.purchasable == b.purchasable + 3 * pulp_scale && out.dao == b.dao + 1 * pulp_scale && out.stake == b.stake + 1 * pulp_scale && out.reward_reserve == reward0 + 1 * pulp_scale && out.acc_reward == 0 && out.reward_owed == 0
}

/// 1 PULP is 1_000_000 base units, and 1_000_000 does not divide by the opening weight of 6.
test one_whole_pulp_does_not_split() fail {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 2)
  expect apply_spent(b, p, pulp_scale).buckets == b
}

/// The smallest mint price that splits is 6 base units, 0.000006 PULP.
test six_base_units_split() {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 2)
  let out = apply_spent(b, p, 6).buckets
  out.purchasable == b.purchasable + 3 && out.dao == b.dao + 1 && out.stake == b.stake + 1 && out.reward_reserve == reward0 + 1
}

/// 100 base units is 0.0001 PULP and costs 1 lovelace. 1 base unit does not land on a lovelace.
test smallest_buy_is_one_lovelace() {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let dust = apply_buy(b, p, 100)
  dust.to_payee == 0 && dust.to_seed == 1 && p.pulp_per_ada == 100 * pulp_scale
}

test one_base_unit_does_not_buy() fail {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  expect apply_buy(b, p, 1).to_seed == 0
}

test buy_keeps_the_seed_and_pays_the_rest() {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  // 100 PULP costs 1 ADA. Cap is 100_000 ADA, so a 1 ADA buy stays in the seed.
  let small = apply_buy(b, p, 100 * pulp_scale)
  small.to_payee == 0 && small.to_seed == 1_000_000 && small.buckets.purchase_lovelace == 1_000_000
}

test quarter_shortfall_sweeps_ten_percent_not_twenty() {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  // required = 10% of 3_630_000_000 PULP. Nothing was spent. 20% would be twice that.
  let out = apply_close_quarter(b, p, 1)
  out.dao == dao0 - 363_000_000 * pulp_scale && out.purchasable == purchasable0 + 363_000_000 * pulp_scale && out.stake == stake0 && out.quarter == 1 && p.dao_min_bps == 1000
}

test reward_cut_raises_purchasable() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  let matched = apply_execute(state, SetSplits { purchasable: 4, dao: 1, stake: 1, rewards: 0 }, True, 0)
  let wider = apply_execute(state, SetSplits { purchasable: 5, dao: 0, stake: 1, rewards: 0 }, True, 0)
  let from_stake = apply_execute(state, SetSplits { purchasable: 3, dao: 1, stake: 0, rewards: 2 }, True, 0)
  matched.params.spent_purchasable == 4 && matched.params.spent_rewards == 0 && wider.params.spent_purchasable == 5 && wider.params.spent_dao == 0 && from_stake.params.spent_rewards == 2 && from_stake.params.spent_purchasable == spent_purchasable0
}

test only_the_council_opens_a_discretionary_proposal() {
  council_opens(Operate { pulp: 1 }) && council_opens(SetOpsCap { amount: 1 }) && council_opens(Migrate { script_hash: #"aa" }) && !council_opens(Pay { recipient: #"aa", pulp: 1, lovelace: 0 }) && !council_opens(Redraw)
}

test spent_purchasable_cannot_fall() fail {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  expect apply_execute(state, SetSplits { purchasable: 2, dao: 1, stake: 1, rewards: 2 }, True, 0) == state
}

test reward_cut_must_replenish_purchasable() fail {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  expect apply_execute(state, SetSplits { purchasable: 3, dao: 2, stake: 1, rewards: 0 }, True, 0) == state
}

test annual_release_moves_the_scheduled_slices() {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let out = apply_annual(b, p, 1)
  out.years_paid == 1 && out.dao_years == 1 && out.free_claim == free0 && out.purchasable == purchasable0 + annual_purchasable && out.stake == stake0 + annual_stake && out.platform == platform0 - annual_public - annual_dao - annual_to_reserve && out.dao == dao0 + annual_dao + annual_to_reserve && out.council_ms == 0 && out.discretionary_ms == 0
}

test idle_split_waits_ten_years() fail {
  let b = initial_buckets(0)
  expect apply_release_idle(b, idle_ms - 1).platform == 0
}

test idle_split_halves_the_remainder() {
  let b = initial_buckets(0)
  let out = apply_release_idle(b, idle_ms)
  let half = platform0 / 2
  out.platform == 0 && out.purchasable == purchasable0 + half && out.dao == dao0 + platform0 - half && pulp_total(out) == supply
}

test idle_split_gives_the_odd_base_unit_to_the_dao() {
  let b = Buckets { ..initial_buckets(0), platform: 5 }
  let out = apply_release_idle(b, idle_ms)
  out.platform == 0 && out.purchasable == purchasable0 + 2 && out.dao == dao0 + 3
}

test council_signature_resets_both_clocks() {
  let b = note_council(initial_buckets(0), 5)
  b.council_ms == 5 && b.discretionary_ms == 5 && b.platform == platform0
}

test clocks_stay_together_after_operate() {
  let b = note_discretionary(note_council(initial_buckets(0), 5), 9)
  b.council_ms == 9 && b.discretionary_ms == 9
}

fn advance_years(b: Buckets, p: Params, n: Int) -> Buckets {
  if n <= 0 {
    b
  } else {
    advance_years(apply_annual(b, p, 100), p, n - 1)
  }
}

test reserve_reaches_its_cap_in_five_years() {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let five = advance_years(initial_buckets(0), p, 5)
  five.free_claim == free0 && five.dao == dao_cap && five.dao_years == 5 && five.years_paid == 5 && five.platform == 66_000_000_000 * pulp_scale
}

test sixth_reserve_year_is_closed() fail {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  expect advance_years(initial_buckets(0), p, 6) == initial_buckets(0)
}

test opening_claim_pays_300_from_the_standing_bucket() {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let claimed = apply_free_claim(initial_buckets(0), p, 0)
  claimed.free_claim == free0 - 300 * pulp_scale && p.free_claim_amount == 300 * pulp_scale && p.claims_enabled
}

test a_passed_vote_does_not_change_the_free_claim() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  let out = apply_execute(state, SetClaims { enabled: False, sunset: 9, amount: 0 }, True, 0)
  out.params.free_claim_amount == 300 * pulp_scale && out.params.claims_enabled && out.buckets.free_claim == free0
}

test pay_at_the_forty_percent_cap() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  let next = apply_execute(state, Pay { recipient: #"cc", pulp: 1_452_000_000 * pulp_scale, lovelace: 0 }, True, 0)
  next.buckets.dao == dao0 - 1_452_000_000 * pulp_scale && next.buckets.quarter_spent == 1_452_000_000 * pulp_scale
}

const sample_hash = #"0000000000000000000000000000000000000000000000000000000000000000"

const sample_opener = #"11111111111111111111111111111111111111111111111111111111"

fn empty_sample_jury(bounty: Int) -> Jury {
  Jury {
    commits: [],
    seed: #"",
    panel: [],
    accepting: True,
    drawn: False,
    trimming: False,
    bounty,
    reward_each: 0,
    pay_open: False,
  }
}

fn copyright_kind() -> Kind {
  Copyright { game_hash: sample_hash, opener: sample_opener, jury: empty_sample_jury(0) }
}

fn voted_copyright(yes_votes: Int, bounty: Int) -> Kind {
  Copyright {
    game_hash: sample_hash,
    opener: sample_opener,
    jury: Jury {
      ..empty_sample_jury(bounty),
      drawn: True,
      accepting: False,
      panel: yes_ballots(yes_votes),
    },
  }
}

fn yes_ballots(n: Int) -> List<JuryBallot> {
  if n <= 0 {
    []
  } else {
    [JuryBallot { pkh: bytearray.from_int_big_endian(n, 28), vote: Some(True), paid: False }, ..yes_ballots(n - 1)]
  }
}

test copyright_bond_is_released_on_a_pass_and_a_fail() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let buckets = Buckets { ..initial_buckets(0), copyright_pulp: copyright_bond }
  let state = State { ids: sample_ids(), params, buckets }
  let won = apply_execute(state, copyright_kind(), True, 0)
  let lost = apply_execute(state, copyright_kind(), False, 0)
  won.buckets.copyright_pulp == 0 && lost.buckets.copyright_pulp == 0 && won.buckets.dao == buckets.dao && lost.buckets.dao == buckets.dao && won.buckets.bond_pulp == 0 && lost.buckets.bond_pulp == 0 && won.buckets.reward_reserve == reward0 && won.buckets.jury_pulp == 0 && won.params == state.params
}

test jury_pay_comes_out_of_the_reward_reserve_and_the_accuser_bounty() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let buckets = Buckets {
    ..initial_buckets(0),
    copyright_pulp: copyright_bond,
    reward_reserve: 250 * pulp_scale,
    jury_pulp: 10,
  }
  let state = State { ids: sample_ids(), params, buckets }
  let next = apply_execute(state, voted_copyright(3, 10), True, 0)
  next.buckets.reward_reserve == 250 * pulp_scale && next.buckets.jury_suspended && next.buckets.jury_pulp == 9 && next.buckets.jury_owed == 0 && next.buckets.copyright_pulp == 0 && next.buckets.dao == buckets.dao
}

test a_covered_reserve_pays_100_pulp_per_voting_juror() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let buckets = Buckets {
    ..initial_buckets(0),
    copyright_pulp: copyright_bond,
    reward_reserve: jury_pause + 300 * pulp_scale,
    jury_pulp: 0,
  }
  let state = State { ids: sample_ids(), params, buckets }
  let next = apply_execute(state, voted_copyright(2, 0), False, 0)
  next.buckets.reward_reserve == jury_pause + 100 * pulp_scale && next.buckets.jury_owed == 200 * pulp_scale && !next.buckets.jury_suspended && next.buckets.jury_pulp == 0 && next.buckets.copyright_pulp == 0
}

test pause_at_100_million_pays_nothing_and_sets_the_flag() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let buckets = Buckets {
    ..initial_buckets(0),
    copyright_pulp: copyright_bond,
    reward_reserve: jury_pause,
    jury_suspended: False,
  }
  let next = apply_execute(State { ids: sample_ids(), params, buckets }, voted_copyright(2, 0), True, 0)
  next.buckets.reward_reserve == jury_pause && next.buckets.jury_suspended && next.buckets.dao == buckets.dao
}

test a_paused_pool_between_the_lines_stays_paused() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let mid = 150_000_000 * pulp_scale
  let buckets = Buckets { ..initial_buckets(0), copyright_pulp: copyright_bond, reward_reserve: mid, jury_suspended: True }
  let next = apply_execute(State { ids: sample_ids(), params, buckets }, voted_copyright(2, 0), False, 0)
  next.buckets.reward_reserve == mid && next.buckets.jury_suspended
}

test an_unpaused_pool_between_the_lines_still_pays() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let mid = 150_000_000 * pulp_scale
  let buckets = Buckets { ..initial_buckets(0), copyright_pulp: copyright_bond, reward_reserve: mid, jury_suspended: False }
  let next = apply_execute(State { ids: sample_ids(), params, buckets }, voted_copyright(2, 0), False, 0)
  next.buckets.reward_reserve == mid - 200 * pulp_scale && !next.buckets.jury_suspended
}

test crossing_back_above_200_million_clears_the_pause_and_pays() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let reserve = jury_resume + 1
  let buckets = Buckets { ..initial_buckets(0), copyright_pulp: copyright_bond, reward_reserve: reserve, jury_suspended: True }
  let next = apply_execute(State { ids: sample_ids(), params, buckets }, voted_copyright(2, 0), True, 0)
  next.buckets.reward_reserve == reserve - 200 * pulp_scale && !next.buckets.jury_suspended
}

test a_payment_that_lands_on_the_pause_line_still_pays_this_claim() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let reserve = jury_pause + 100 * pulp_scale
  let buckets = Buckets { ..initial_buckets(0), copyright_pulp: copyright_bond, reward_reserve: reserve, jury_suspended: False }
  let next = apply_execute(State { ids: sample_ids(), params, buckets }, voted_copyright(1, 0), False, 0)
  next.buckets.reward_reserve == jury_pause && next.buckets.jury_suspended
}

test an_empty_debate_at_the_pause_line_moves_nothing() {
  let b = Buckets { ..initial_buckets(0), reward_reserve: jury_pause, jury_suspended: True, replenish_end: 1000, replenish_ids: [0] }
  let out = apply_replenish_settle(b, None, 1000)
  out.reward_reserve == jury_pause && out.dao == b.dao && out.jury_suspended && out.replenish_end == 0 && out.replenish_ids == [] && out.quarter_spent == 0
}

test a_winning_refill_above_200_million_clears_the_pause() {
  let b = Buckets { ..initial_buckets(0), reward_reserve: jury_pause, jury_suspended: True, replenish_end: 1000, replenish_ids: [1] }
  let bid = ReplenishBid { id: 1, amount: jury_resume, yes: 2, no: 1, start: 0, end: 1000 }
  let out = apply_replenish_settle(b, Some(bid), 1000)
  out.reward_reserve == jury_pause + jury_resume && out.dao == dao0 - jury_resume && !out.jury_suspended && out.replenish_end == 0 && out.quarter_spent == 0
}

test the_highest_fitting_delta_wins_and_a_tie_keeps_the_smaller_id() {
  let over = ReplenishBid { id: 3, amount: 100, yes: 100, no: 10, start: 0, end: 1 }
  let later = ReplenishBid { id: 2, amount: 10, yes: 50, no: 10, start: 0, end: 1 }
  let earlier = ReplenishBid { id: 1, amount: 4, yes: 40, no: 0, start: 0, end: 1 }
  expect Some(won) = pick_replenish([later, earlier, over], 20)
  let wider = ReplenishBid { id: 5, amount: 8, yes: 40, no: 10, start: 0, end: 1 }
  let narrow = ReplenishBid { id: 4, amount: 5, yes: 20, no: 10, start: 0, end: 1 }
  expect Some(lead) = pick_replenish([narrow, wider, over], 20)
  won.id == 1 && lead.id == 5 && pick_replenish([], 20) == None
}

test a_low_pool_opens_one_weekly_debate_and_later_bids_share_it() {
  let low = reward0 * 2999 / 10_000
  let b = Buckets { ..initial_buckets(0), reward_reserve: low }
  let start = 1000
  let end = start + copyright_ms
  let opened = replenish_open_buckets(b, start, end, 10 * pulp_scale, start)
  let again = replenish_open_buckets(opened, start + 10, end, 20 * pulp_scale, start + 10)
  reward_is_low(low) && !reward_is_low(reward0 * reward_low_bps / 10_000) && opened.replenish_end == end && opened.replenish_ids == [0] && opened.next_proposal == 1 && again.replenish_end == end && again.replenish_ids == [0, 1] && again.next_proposal == 2 && replenish_covers_claim(again, end, start + 10) && !replenish_covers_claim(again, end + 1, start + 10) && replenish_covers_claim(initial_buckets(0), end, start)
}

test replenish_cannot_open_while_the_pool_is_healthy() fail {
  expect replenish_open_buckets(initial_buckets(0), 0, copyright_ms, 1, 0) == initial_buckets(0)
}

fn open_n(b: Buckets, n: Int, i: Int, start: Int, end: Int) -> Buckets {
  if i >= n {
    b
  } else {
    open_n(replenish_open_buckets(b, start, end, 1, start), n, i + 1, start, end)
  }
}

fn bid_at(i: Int) -> ReplenishBid {
  ReplenishBid { id: i, amount: 1, yes: 2, no: 1, start: 0, end: 1 }
}

fn prop_at(i: Int) -> Proposal {
  Proposal { id: i, kind: Replenish { amount: 1 }, yes: 2, no: 1, start: 0, end: 1, executed: True }
}

fn bids_from(i: Int) -> List<ReplenishBid> {
  if i >= replenish_bid_max { [] } else { [bid_at(i), ..bids_from(i + 1)] }
}

fn props_from(i: Int) -> List<Proposal> {
  if i >= replenish_bid_max { [] } else { [prop_at(i), ..props_from(i + 1)] }
}

fn ids_from(i: Int) -> List<Int> {
  if i >= replenish_bid_max { [] } else { [i, ..ids_from(i + 1)] }
}

test settling_the_bid_cap() {
  let bids = bids_from(0)
  let rows = props_from(0)
  expect Some(won) = pick_replenish(bids, 10)
  replenish_ids_ok(bids, ids_from(0)) && replenish_output_ok(rows, bids) && won.id == 0
}

test eight_replenish_bids_open() {
  let low = reward0 * 2999 / 10_000
  let start = 1000
  let end = start + copyright_ms
  let full = open_n(Buckets { ..initial_buckets(0), reward_reserve: low }, replenish_bid_max, 0, start, end)
  list.length(full.replenish_ids) == replenish_bid_max
}

test a_ninth_replenish_bid_fails() fail {
  let low = reward0 * 2999 / 10_000
  let start = 1000
  let end = start + copyright_ms
  let full = open_n(Buckets { ..initial_buckets(0), reward_reserve: low }, replenish_bid_max, 0, start, end)
  expect replenish_open_buckets(full, start, end, 1, start) == full
}

test a_juror_collection_pays_the_snapshotted_share() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let buckets = Buckets {
    ..initial_buckets(0),
    copyright_pulp: copyright_bond,
    reward_reserve: jury_pause + 300 * pulp_scale,
    jury_pulp: 10,
  }
  let state = State { ids: sample_ids(), params, buckets }
  let held = apply_execute(state, voted_copyright(2, 10), True, 0)
  let one = apply_jury_withdraw(held.buckets, jury_pay, 5)
  held.buckets.jury_owed == 200 * pulp_scale && held.buckets.jury_pulp == 10 && one.jury_owed == 100 * pulp_scale && one.jury_pulp == 5
}

test a_finished_replenish_cycle_must_be_settled_before_another_opens() fail {
  let b = Buckets { ..initial_buckets(0), reward_reserve: reward0 * 2999 / 10_000, replenish_end: 1, replenish_ids: [0], next_proposal: 1 }
  expect replenish_open_buckets(b, 1, 1 + copyright_ms, 1, 1) == b
}

test execute_does_not_settle_one_replenish_proposal() fail {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  expect apply_execute(state, Replenish { amount: 1 }, True, 0) == state
}

test copyright_execute_needs_the_locked_bond() fail {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  expect apply_execute(state, copyright_kind(), False, 0) == state
}

test failed_pay_keeps_the_copyright_bond() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let buckets = Buckets { ..initial_buckets(0), copyright_pulp: copyright_bond }
  let state = State { ids: sample_ids(), params, buckets }
  let next = apply_execute(state, Pay { recipient: #"cc", pulp: 1, lovelace: 0 }, False, 0)
  next.buckets.copyright_pulp == copyright_bond && next.buckets.dao == buckets.dao
}

test pay_cannot_spend_more_than_forty_percent() fail {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  expect apply_execute(state, Pay { recipient: #"cc", pulp: 1_452_000_000 * pulp_scale + 1, lovelace: 0 }, True, 0) == state
}

fn sample_ids() -> Ids {
  Ids {
    pulp_policy: #"aa",
    lp_policy: #"aa",
    position_hash: #"aa",
    proposal_hash: #"aa",
    game_hash: #"aa",
    key_policy: #"aa",
    game_policy: #"aa",
    market_hash: #"aa",
    voucher_hash: #"aa",
    vote_hash: #"aa",
    claim_hash: #"aa",
    claim_policy: #"aa",
    board_hash: #"aa",
    vote_policy: #"aa",
    pool_stake: #"aa",
    govern_stake: #"aa",
    jury_stake: #"aa",
    seat_stake: #"aa",
    execute_stake: #"aa",
    cycle_stake: #"aa",
    pay_stake: #"aa",
    open_stake: #"aa",
  }
}

test swap_does_not_decrease_k() {
  let seeded =
    Buckets { ..initial_buckets(0), seeded: True, pool_pulp: 100, pool_lovelace: 100, lp_supply: lp_lock }
  let out = apply_swap_ada(seeded, 10)
  // Floor division would leave 90 and drop the product to 9_900.
  let floored = seeded.pool_pulp * seeded.pool_lovelace / (seeded.pool_lovelace + 10)
  out.buckets.pool_pulp == 91 && out.pulp_out == 9 && floored == 90 && out.buckets.pool_pulp * out.buckets.pool_lovelace >= seeded.pool_pulp * seeded.pool_lovelace
}

test operate_fails_while_the_cap_is_zero() fail {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  expect apply_operate(b, p, 1, 0) == b
}

test the_cap_cannot_pass_the_yearly_maximum() fail {
  expect apply_ops_cap(initial_buckets(0), ops_cap_max + 1) == initial_buckets(0)
}

/// Five maximum draws, one per year, stay far above the 20% floor.
test chained_operate_draws_cannot_empty_the_platform() {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let open = apply_ops_cap(initial_buckets(0), ops_cap_max)
  let y0 = apply_operate(open, p, ops_cap_max, 0)
  let y1 = apply_operate(y0, p, ops_cap_max, 1)
  let y2 = apply_operate(y1, p, ops_cap_max, 2)
  let y3 = apply_operate(y2, p, ops_cap_max, 3)
  let y4 = apply_operate(y3, p, ops_cap_max, 4)
  y4.platform == platform0 - 5 * ops_cap_max && y4.platform > 66_000_000_000 * pulp_scale && y4.ops_drawn == ops_cap_max && pulp_total(y4) == supply - 5 * ops_cap_max
}

test a_second_draw_in_the_same_year_fails() fail {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let drawn = apply_operate(apply_ops_cap(initial_buckets(0), ops_cap_max), p, ops_cap_max, 0)
  expect apply_operate(drawn, p, 1, 0) == drawn
}

test escrow_round_trip_keeps_the_supply() {
  let locked = apply_escrow(initial_buckets(0), 5)
  let back = apply_release_escrow(locked, 5)
  pulp_total(locked) == supply + 5 && locked.voting_escrow == 5 && pulp_total(back) == supply && back.voting_escrow == 0
}

test escrow_cannot_release_more_than_it_holds() fail {
  expect apply_release_escrow(initial_buckets(0), 1) == initial_buckets(0)
}

test replenish_settle_rejects_more_than_the_reserve() fail {
  let b = Buckets { ..initial_buckets(0), replenish_end: 1 }
  let bid = ReplenishBid { id: 0, amount: b.dao + 1, yes: 2, no: 1, start: 0, end: 1 }
  expect apply_replenish_settle(b, Some(bid), 1) == b
}

test migrate_does_not_move_a_bucket() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  let next = apply_execute(state, Migrate { script_hash: bytearray.from_int_big_endian(1, 28) }, True, 0)
  next.buckets == state.buckets && pulp_total(next.buckets) == supply
}

test a_failed_pay_does_not_change_the_supply() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  let next = apply_execute(state, Pay { recipient: #"cc", pulp: 1_000_000, lovelace: 0 }, False, 0)
  next.buckets == state.buckets && pulp_total(next.buckets) == supply
}

test a_buy_cannot_exceed_the_purchasable_bucket() fail {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  expect apply_buy(initial_buckets(0), p, purchasable0 + 100 * pulp_scale).to_payee == 0
}

test a_free_claim_larger_than_the_bucket_fails() fail {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let raised = Params { ..p, free_claim_amount: free0 + 1 }
  expect apply_free_claim(initial_buckets(0), raised, 0) == initial_buckets(0)
}

test seed_locks_the_stake_set_aside() {
  let ready = Buckets { ..initial_buckets(0), purchase_lovelace: seed_cap }
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let out = apply_seed(ready, p)
  out.seeded && out.purchasable == purchasable0 && out.stake == stake0 && out.pool_pulp == lp_lock && out.pool_lovelace == seed_cap && out.lp_supply == lp_lock && out.purchase_lovelace == 0
}

test rewards_skip_the_locked_base() {
  let seeded = Buckets { ..initial_buckets(0), seeded: True, pool_lovelace: seed_cap, lp_supply: lp_lock }
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let out = apply_spent(seeded, p, 6 * pulp_scale).buckets
  out.reward_reserve == reward0 + pulp_scale && out.dao == seeded.dao + pulp_scale && out.acc_reward == 0 && out.reward_owed == 0
}

test quarter_vests_660_bps_of_the_unvested_pool() {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let open = Buckets {
    ..initial_buckets(0),
    seeded: True,
    pool_lovelace: seed_cap,
    lp_supply: lp_lock + 1000,
    reward_reserve: 10_000 * pulp_scale,
    quarter_spent: dao0,
  }
  let out = apply_close_quarter(open, p, 1)
  let drip = 660 * pulp_scale
  out.reward_reserve == open.reward_reserve - drip && out.reward_owed == drip && out.acc_reward == drip * precision / 1000 && out.dao == open.dao && out.jury_suspended
}

test locked_base_cannot_be_removed() fail {
  let seeded = Buckets { ..initial_buckets(0), seeded: True, pool_lovelace: seed_cap, lp_supply: lp_lock }
  expect apply_remove(seeded, lp_lock).pulp_out == 0
}
