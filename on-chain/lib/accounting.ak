use aiken/collection/list
use aiken/primitive/bytearray
use types.{Buckets, Ids, Kind, Params, Pay, Seat, SetClaims, SetPools, SetSplits, State}

/// Whole-token supply and the genesis bucket split.
/// The free claim keeps its opening 59_400_000_000. The yearly 1.4% goes to the DAO reserve.
/// Opening controlled funds are platform0 + dao0 = 181_500_000_000, 55% of supply.
pub const supply = 330_000_000_000

pub const platform0 = 177_870_000_000

pub const dao0 = 3_630_000_000

pub const free0 = 59_400_000_000

pub const purchasable0 = 33_000_000_000

/// Stake opening after 7_854_000_000 PULP is set aside for the locked pool.
pub const stake0 = 48_246_000_000

/// PULP reserved from the stake allocation and locked at the 100:1 floor.
pub const lp_lock = 7_854_000_000

/// The free-claim bucket does not grow. The old yearly 4_620_000_000 slice is `annual_to_reserve`.
pub const annual_free = 0

pub const annual_purchasable = 9_900_000_000

pub const annual_stake = 1_980_000_000

/// Public release for each of the first five years: purchasable plus stake.
pub const annual_public = 11_880_000_000

/// Yearly slice that used to grow the free claim. Added to the DAO draw for each of five years.
pub const annual_to_reserve = 4_620_000_000

pub const annual_dao = 1_815_000_000

/// 3_630_000_000 + 5 * 6_435_000_000 + 3 * 1_815_000_000.
pub const dao_cap = 41_250_000_000

/// A quarter may spend at most this share of the DAO reserve it opened with.
pub const dao_max_bps = 4_000

/// Opening weight of spent PULP that replenishes the purchasable pool.
/// A proposal can raise this weight. It cannot cut it.
pub const spent_purchasable0 = 3

/// First 78_540_000 ADA of PULP purchases, in lovelace. 2.38% of supply at 100 PULP per ADA.
pub const seed_cap = 78_540_000_000_000

pub const precision = 1_000_000

pub const pulp_name = "PULP"

pub const auth_name = "AUTH"

pub const lp_name = "LP"

pub fn pulp_total(b: Buckets) -> Int {
  b.platform + b.dao + b.free_claim + b.purchasable + b.stake + b.reward_reserve + b.pool_pulp + b.voting_escrow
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
    reward_reserve: 0,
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
    claimed: [],
    next_proposal: 0,
  }
}

fn seat_ok(seat: Seat) -> Bool {
  seat.weight > 0 && bytearray.length(seat.pool_id) == 28
}

/// 1 to 10 seats, each weight above 0, each id 28 bytes, no duplicate ids.
/// An empty list is rejected. It does not mean every pool is eligible.
pub fn seats_ok(seats: List<Seat>) -> Bool {
  let n = list.length(seats)
  let ids = list.map(seats, fn(seat) { seat.pool_id })
  n >= 1 && n <= 10 && list.all(seats, seat_ok) && list.length(list.unique(ids)) == n
}

/// Launch operators. Equal weight. The DAO replaces this with SetPools.
pub fn opening_seats() -> List<Seat> {
  [
    Seat { pool_id: #"7a4c1ee9d663dd8d3b1bedf13155cc624c5dfa95f432c30d198cd3c6", weight: 1 },
    Seat { pool_id: #"ec6cdcad62633e065be5d96eecea28464144a1827adc0cba98d29a23", weight: 1 },
    Seat { pool_id: #"6658713e2cbfa4e347691a0435953f5acbe9f03d330e94caa3a0cfb4", weight: 1 },
    Seat { pool_id: #"00beef9385526062d41cd7293746048c6a9a13ab8b591920cf40c706", weight: 1 },
    Seat { pool_id: #"000001b844f4e4c900ae0dfdc84a8845f71090b82fb473e6c70a31ee", weight: 1 },
    Seat { pool_id: #"00000110093effbf3ce788aebd3e7506b80322bd3995ad432e61fad5", weight: 1 },
    Seat { pool_id: #"00000368a25a58d3c46bea611ddabf77679b8d1fd854c75a41ea399c", weight: 1 },
    Seat { pool_id: #"00beef0a9be2f6d897ed24a613cf547bb20cd282a04edfc53d477114", weight: 1 },
    Seat { pool_id: #"9dda57fac3474adbe8b64be48aafeff6aa31f59909231f202b642d33", weight: 1 },
  ]
}

pub fn replace_pools(p: Params, seats: List<Seat>) -> Params {
  expect seats_ok(seats)
  Params { ..p, pools: seats }
}

pub fn initial_params(birth_pkh: ByteArray, platform_pkh: ByteArray, quarter_ms: Int, year_ms: Int, stake_window_ms: Int, claim_sunset: Int) -> Params {
  Params {
    free_claim_amount: 300,
    pulp_per_ada: 100,
    spent_purchasable: spent_purchasable0,
    spent_dao: 1,
    spent_stake: 1,
    spent_rewards: 1,
    quarter_ms,
    year_ms,
    stake_window_ms,
    dao_min_bps: 2000,
    platform_fee_bps: 100,
    royalty_min_bps: 500,
    royalty_max_bps: 4900,
    purchasable_pkh: birth_pkh,
    platform_pkh,
    claims_enabled: True,
    claim_sunset,
    pools: opening_seats(),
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

/// Move spent PULP into the four buckets. While the only liquidity is the
/// locked base, the LP slice goes to the DAO instead of sitting unclaimable.
pub fn apply_spent(b: Buckets, p: Params, pulp: Int) -> Spent {
  let d = denom(p)
  expect splits_ok(p) && pulp > 0 && pulp % d == 0
  let add_p = pulp * p.spent_purchasable / d
  let add_d = pulp * p.spent_dao / d
  let add_s = pulp * p.spent_stake / d
  let add_r = pulp * p.spent_rewards / d
  expect add_p + add_d + add_s + add_r == pulp
  let free = redeemable_shares(b)
  let buckets = if free == 0 {
    Buckets {
      ..b,
      purchasable: b.purchasable + add_p,
      dao: b.dao + add_d + add_r,
      stake: b.stake + add_s,
    }
  } else {
    let assigned = add_r * precision / free * free / precision
    Buckets {
      ..b,
      purchasable: b.purchasable + add_p,
      dao: b.dao + add_d + add_r - assigned,
      stake: b.stake + add_s,
      reward_reserve: b.reward_reserve + assigned,
      acc_reward: b.acc_reward + add_r * precision / free,
    }
  }
  Spent { buckets }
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

pub fn apply_swap_ada(b: Buckets, lovelace: Int) -> Swap {
  expect b.seeded && b.pool_pulp > 0 && b.pool_lovelace > 0 && lovelace > 0
  let new_l = b.pool_lovelace + lovelace
  let new_p = b.pool_pulp * b.pool_lovelace / new_l
  expect new_p > 0 && new_p < b.pool_pulp
  Swap {
    buckets: Buckets { ..b, pool_lovelace: new_l, pool_pulp: new_p },
    pulp_out: b.pool_pulp - new_p,
    lovelace_out: 0,
  }
}

pub fn apply_swap_pulp(b: Buckets, pulp: Int) -> Swap {
  expect b.seeded && b.pool_pulp > 0 && b.pool_lovelace > 0 && pulp > 0
  let new_p = b.pool_pulp + pulp
  let new_l = b.pool_pulp * b.pool_lovelace / new_p
  expect new_l > 0 && new_l < b.pool_lovelace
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
  expect owed > 0 && b.reward_reserve >= owed && shares > 0 && shares <= redeemable_shares(b)
  owed
}

pub fn apply_claim_buckets(b: Buckets, owed: Int) -> Buckets {
  Buckets { ..b, reward_reserve: b.reward_reserve - owed }
}

pub fn apply_free_claim(b: Buckets, p: Params, claimant: ByteArray, now: Int) -> Buckets {
  expect p.claims_enabled && p.free_claim_amount > 0
  expect now < p.claim_sunset
  expect !list_has(b.claimed, claimant)
  expect b.free_claim >= p.free_claim_amount
  Buckets {
    ..b,
    free_claim: b.free_claim - p.free_claim_amount,
    claimed: list_snoc(b.claimed, claimant),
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
  Buckets {
    ..b,
    dao,
    purchasable: b.purchasable + short,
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
      free_claim: b.free_claim + annual_free,
      purchasable: b.purchasable + annual_purchasable,
      stake: b.stake + annual_stake,
      years_paid: b.years_paid + 1,
    }
  } else {
    b
  }
  if pay_dao {
    let room = dao_cap - after_year.dao
    let scheduled = reserve_draw(after_year.dao_years)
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

pub fn apply_execute(state: State, kind: Kind, passed: Bool) -> State {
  if !passed {
    state
  } else {
    when kind is {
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
      SetClaims { enabled, sunset, amount } -> {
        expect amount >= 0 && sunset > state.buckets.genesis
        State {
          ..state,
          params: Params {
            ..state.params,
            claims_enabled: enabled,
            claim_sunset: sunset,
            free_claim_amount: amount,
          },
        }
      }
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
      SetPools { pools } -> State { ..state, params: replace_pools(state.params, pools) }
    }
  }
}

pub fn same_ids(a: Ids, b: Ids) -> Bool {
  a == b
}

fn list_has(xs: List<ByteArray>, x: ByteArray) -> Bool {
  when xs is {
    [] -> False
    [head, ..tail] -> head == x || list_has(tail, x)
  }
}

fn list_snoc(xs: List<ByteArray>, x: ByteArray) -> List<ByteArray> {
  when xs is {
    [] -> [x]
    [head, ..tail] -> [head, ..list_snoc(tail, x)]
  }
}

test supply_adds_up() {
  pulp_total(initial_buckets(0)) == supply
}

test spent_six_splits_three_one_one_one() {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 2)
  let out = apply_spent(b, p, 6).buckets
  out.purchasable == b.purchasable + 3 && out.dao == b.dao + 2 && out.stake == b.stake + 1 && out.reward_reserve == 0
}

test buy_keeps_the_seed_and_pays_the_rest() {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  // 100 PULP costs 1 ADA. Cap is 78_540_000 ADA, so a 1 ADA buy stays in the seed.
  let small = apply_buy(b, p, 100)
  small.to_payee == 0 && small.to_seed == 1_000_000 && small.buckets.purchase_lovelace == 1_000_000
}

test quarter_shortfall_goes_to_purchasable() {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  // required = 20% of 3_630_000_000 = 726_000_000. Nothing was spent.
  let out = apply_close_quarter(b, p, 1)
  out.dao == dao0 - 726_000_000 && out.purchasable == purchasable0 + 726_000_000 && out.stake == stake0 && out.quarter == 1
}

test reward_cut_raises_purchasable() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  let matched = apply_execute(state, SetSplits { purchasable: 4, dao: 1, stake: 1, rewards: 0 }, True)
  let wider = apply_execute(state, SetSplits { purchasable: 5, dao: 0, stake: 1, rewards: 0 }, True)
  let from_stake = apply_execute(state, SetSplits { purchasable: 3, dao: 1, stake: 0, rewards: 2 }, True)
  matched.params.spent_purchasable == 4 && matched.params.spent_rewards == 0 && wider.params.spent_purchasable == 5 && wider.params.spent_dao == 0 && from_stake.params.spent_rewards == 2 && from_stake.params.spent_purchasable == spent_purchasable0
}

test spent_purchasable_cannot_fall() fail {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  expect apply_execute(state, SetSplits { purchasable: 2, dao: 1, stake: 1, rewards: 2 }, True) == state
}

test reward_cut_must_replenish_purchasable() fail {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  expect apply_execute(state, SetSplits { purchasable: 3, dao: 2, stake: 1, rewards: 0 }, True) == state
}

test annual_release_moves_the_scheduled_slices() {
  let b = initial_buckets(0)
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let out = apply_annual(b, p, 1)
  out.years_paid == 1 && out.dao_years == 1 && out.free_claim == free0 && out.purchasable == purchasable0 + annual_purchasable && out.stake == stake0 + annual_stake && out.platform == platform0 - annual_public - annual_dao - annual_to_reserve && out.dao == dao0 + annual_dao + annual_to_reserve
}

fn advance_years(b: Buckets, p: Params, n: Int) -> Buckets {
  if n <= 0 {
    b
  } else {
    advance_years(apply_annual(b, p, 100), p, n - 1)
  }
}

test reserve_reaches_its_cap_in_eight_years() {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let five = advance_years(initial_buckets(0), p, 5)
  let six = apply_annual(five, p, 100)
  let eight = advance_years(initial_buckets(0), p, 8)
  five.free_claim == free0 && five.dao == dao0 + 5 * (annual_dao + annual_to_reserve) && five.platform == platform0 - 5 * annual_public - 5 * (annual_dao + annual_to_reserve) && six.years_paid == 5 && six.dao == five.dao + annual_dao && six.platform == five.platform - annual_dao && eight.dao == dao_cap && eight.dao_years == 8 && eight.free_claim == free0 && eight.platform == 80_850_000_000
}

test ninth_reserve_year_is_closed() fail {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  expect advance_years(initial_buckets(0), p, 9) == initial_buckets(0)
}

test opening_claim_pays_300_from_the_standing_bucket() {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let claimed = apply_free_claim(initial_buckets(0), p, #"cc", 0)
  claimed.free_claim == free0 - 300 && p.free_claim_amount == 300 && p.claims_enabled
}

test pay_at_the_forty_percent_cap() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  let next = apply_execute(state, Pay { recipient: #"cc", pulp: 1_452_000_000, lovelace: 0 }, True)
  next.buckets.dao == dao0 - 1_452_000_000 && next.buckets.quarter_spent == 1_452_000_000
}

test pay_cannot_spend_more_than_forty_percent() fail {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  expect apply_execute(state, Pay { recipient: #"cc", pulp: 1_452_000_001, lovelace: 0 }, True) == state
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
  }
}

test opening_roster_is_nine_valid_seats() {
  let seats = opening_seats()
  seats_ok(seats) && list.length(seats) == 9
}

test replace_pools_keeps_a_valid_roster() {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  replace_pools(p, opening_seats()).pools == opening_seats()
}

test execute_set_pools_replaces_the_list() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  let one = [Seat { pool_id: #"11111111111111111111111111111111111111111111111111111111", weight: 2 }]
  let next = apply_execute(state, SetPools { pools: one }, True)
  next.params.pools == one && next.buckets == state.buckets
}

test a_failed_set_pools_keeps_the_opening_list() {
  let params = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let state = State { ids: sample_ids(), params, buckets: initial_buckets(0) }
  let one = [Seat { pool_id: #"11111111111111111111111111111111111111111111111111111111", weight: 2 }]
  apply_execute(state, SetPools { pools: one }, False).params.pools == opening_seats()
}

test replace_pools_rejects_an_empty_roster() fail {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  expect replace_pools(p, []) == p
}

test replace_pools_rejects_a_duplicate() fail {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  let id = #"11111111111111111111111111111111111111111111111111111111"
  expect replace_pools(p, [Seat { pool_id: id, weight: 1 }, Seat { pool_id: id, weight: 1 }]) == p
}

test replace_pools_rejects_a_zero_weight() fail {
  let p = initial_params(#"aa", #"bb", 1, 1, 1, 9)
  expect replace_pools(p, [Seat { pool_id: #"11111111111111111111111111111111111111111111111111111111", weight: 0 }]) == p
}

test swap_preserves_a_floor_under_the_product() {
  let seeded =
    Buckets { ..initial_buckets(0), seeded: True, pool_lovelace: seed_cap, lp_supply: lp_lock }
  let out = apply_swap_ada(seeded, 1_000_000)
  out.pulp_out > 0 && out.buckets.pool_pulp * out.buckets.pool_lovelace <= seeded.pool_pulp * seeded.pool_lovelace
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
  let out = apply_spent(seeded, p, 6).buckets
  out.reward_reserve == 0 && out.dao == seeded.dao + 2
}

test locked_base_cannot_be_removed() fail {
  let seeded = Buckets { ..initial_buckets(0), seeded: True, pool_lovelace: seed_cap, lp_supply: lp_lock }
  expect apply_remove(seeded, lp_lock).pulp_out == 0
}
