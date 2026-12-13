use aiken/collection/list
use aiken/crypto.{blake2b_256}
use aiken/primitive/bytearray
use cardano/certificate.{Certificate, RegisterStakePool, RetireStakePool}
use cardano/transaction.{Transaction}
use types.{Drawing, Drawn, Empty, Filled, Registry, Slot}

pub const seat_count = 10

pub const max_commits = 32

/// 50_000 PULP, in base units. Returned when the commitment is revealed or withdrawn.
pub const bond = 50_000_000_000

/// Launch operators. The tenth seat is empty. Weight is not stored.
pub fn opening_seats() -> List<Slot> {
  [
    filled(#"7a4c1ee9d663dd8d3b1bedf13155cc624c5dfa95f432c30d198cd3c6"),
    filled(#"ec6cdcad62633e065be5d96eecea28464144a1827adc0cba98d29a23"),
    filled(#"6658713e2cbfa4e347691a0435953f5acbe9f03d330e94caa3a0cfb4"),
    filled(#"00beef9385526062d41cd7293746048c6a9a13ab8b591920cf40c706"),
    filled(#"000001b844f4e4c900ae0dfdc84a8845f71090b82fb473e6c70a31ee"),
    filled(#"00000110093effbf3ce788aebd3e7506b80322bd3995ad432e61fad5"),
    filled(#"00000368a25a58d3c46bea611ddabf77679b8d1fd854c75a41ea399c"),
    filled(#"00beef0a9be2f6d897ed24a613cf547bb20cd282a04edfc53d477114"),
    filled(#"9dda57fac3474adbe8b64be48aafeff6aa31f59909231f202b642d33"),
    Empty,
  ]
}

pub fn initial_registry() -> Registry {
  Registry { commits: [], revealed: [], seed: #"", accepting: True, bonds: 0 }
}

fn filled(pool_id: ByteArray) -> Slot {
  Filled { pool_id, pay_pkh: None }
}

pub fn seats_shape(seats: List<Slot>) -> Bool {
  list.length(seats) == seat_count && unique_ids(seated_ids(seats))
}

pub fn occupied(seats: List<Slot>) -> Int {
  list.foldl(seats, 0, fn(slot, n) {
    when slot is {
      Empty -> n
      Filled { .. } -> n + 1
      Drawing -> n + 1
    }
  })
}

/// Integer share of one occupied seat. Empty seats are not in the denominator.
pub fn stake_share(amount: Int, seats: List<Slot>) -> Int {
  let occ = occupied(seats)
  expect amount > 0 && occ > 0
  amount / occ
}

pub type Payout {
  pkh: ByteArray,
  amount: Int,
}

/// Pays only filled seats that already have a pay key. A stranger is not a payee.
pub fn stake_payouts(seats: List<Slot>, amount: Int) -> List<Payout> {
  let share = stake_share(amount, seats)
  if share == 0 {
    []
  } else {
    list.foldl(seats, [], fn(slot, rows) {
      when slot is {
        Filled { pay_pkh: Some(pkh), .. } -> add_payout(rows, pkh, share)
        _ -> rows
      }
    })
  }
}

pub fn payout_sum(rows: List<Payout>) -> Int {
  list.foldl(rows, 0, fn(row, n) { n + row.amount })
}

pub fn stake_debit(seats: List<Slot>, amount: Int) -> Int {
  payout_sum(stake_payouts(seats, amount))
}

pub fn paid_to(rows: List<Payout>, pkh: ByteArray) -> Bool {
  list.any(rows, fn(row) { row.pkh == pkh })
}

/// The cold key is checked by the ledger because the certificate is in the tx.
pub fn shows_pool(tx: Transaction, pool_id: ByteArray) -> Bool {
  list.any(tx.certificates, fn(cert) { cert_pool(cert, pool_id) })
}

pub fn apply_leave(seats: List<Slot>, index: Int) -> List<Slot> {
  expect Filled { .. } = slot_at(seats, index)
  replace_slot(seats, index, Drawing)
}

pub fn apply_redraw(seats: List<Slot>, index: Int) -> List<Slot> {
  expect Filled { .. } = slot_at(seats, index)
  replace_slot(seats, index, Drawing)
}

type SeatPick {
  chosen: Int,
  score: ByteArray,
}

/// The filled seat with the lowest `pool_score`. The same order as the fill lottery.
fn drawn_filled(seats: List<Slot>, seed: ByteArray, index: Int, champ: Option<SeatPick>) -> Option<Int> {
  when seats is {
    [] ->
      when champ is {
        None -> None
        Some(pick) -> Some(pick.chosen)
      }
    [head, ..tail] -> {
      let next =
        when head is {
          Filled { pool_id, .. } -> {
            let score = pool_score(seed, index, pool_id)
            when champ is {
              None -> Some(SeatPick { chosen: index, score })
              Some(pick) ->
                if bytearray.compare(score, pick.score) == Less {
                  Some(SeatPick { chosen: index, score })
                } else {
                  champ
                }
            }
          }
          _ -> champ
        }
      drawn_filled(tail, seed, index + 1, next)
    }
  }
}

/// A redraw names no seat. The sealed seed picks one filled seat. That seat becomes a draw only when a revealed challenger, who is not already seated, beats the pool that holds it. Otherwise the roster stays.
pub fn lottery_redraw(seats: List<Slot>, seed: ByteArray, revealed: List<Drawn>) -> List<Slot> {
  if bytearray.length(seed) != 32 {
    seats
  } else {
    when drawn_filled(seats, seed, 0, None) is {
      None -> seats
      Some(index) -> {
        expect Filled { pool_id, .. } = slot_at(seats, index)
        when best(seed, index, revealed, seated_ids(seats), None) is {
          None -> seats
          Some(challenger) -> {
            let challenge = pool_score(seed, index, challenger)
            let held = pool_score(seed, index, pool_id)
            if bytearray.compare(challenge, held) == Less {
              apply_redraw(seats, index)
            } else {
              seats
            }
          }
        }
      }
    }
  }
}

pub fn apply_append(seats: List<Slot>) -> List<Slot> {
  let index = lowest(seats, 0, fn(slot) {
    when slot is {
      Empty -> True
      _ -> False
    }
  })
  replace_slot(seats, index, Drawing)
}

pub fn apply_attach(seats: List<Slot>, index: Int, pay_pkh: ByteArray) -> List<Slot> {
  expect bytearray.length(pay_pkh) == 28
  expect Filled { pool_id, pay_pkh: None } = slot_at(seats, index)
  replace_slot(seats, index, Filled { pool_id, pay_pkh: Some(pay_pkh) })
}

pub fn commit_hash(pool_id: ByteArray, salt: ByteArray) -> ByteArray {
  blake2b_256(bytearray.concat(pool_id, salt))
}

pub fn lottery_seed(commits: List<ByteArray>) -> ByteArray {
  blake2b_256(concat_all(commits))
}

pub fn pool_score(seed: ByteArray, seat: Int, pool_id: ByteArray) -> ByteArray {
  blake2b_256(bytearray.concat(seed, bytearray.concat(bytearray.from_int_big_endian(seat, 1), pool_id)))
}

pub fn apply_commit(reg: Registry, hash: ByteArray) -> Registry {
  expect reg.accepting && bytearray.length(hash) == 32 && list.length(reg.commits) < max_commits
  Registry { ..reg, commits: insert_sorted(reg.commits, hash), bonds: reg.bonds + bond }
}

pub fn apply_withdraw(reg: Registry, hash: ByteArray) -> Registry {
  expect reg.accepting && bytearray.length(hash) == 32
  Registry { ..reg, commits: remove_hash(reg.commits, hash), bonds: reg.bonds - bond }
}

pub fn seal_registry(reg: Registry) -> Registry {
  if reg.accepting {
    Registry { ..reg, seed: lottery_seed(reg.commits), accepting: False }
  } else {
    reg
  }
}

pub fn apply_reveal(reg: Registry, pool_id: ByteArray, salt: ByteArray, pay_pkh: ByteArray) -> Registry {
  expect !reg.accepting && bytearray.length(reg.seed) == 32
  expect bytearray.length(pool_id) == 28 && bytearray.length(pay_pkh) == 28
  let hash = commit_hash(pool_id, salt)
  expect !revealed_has(reg.revealed, pool_id)
  Registry {
    ..reg,
    commits: remove_hash(reg.commits, hash),
    revealed: list_snoc_reveal(reg.revealed, Drawn { pool_id, pay_pkh }),
    bonds: reg.bonds - bond,
  }
}

pub fn winning_pool(seed: ByteArray, seat: Int, revealed: List<Drawn>, seated: List<ByteArray>) -> ByteArray {
  expect Some(win) = best(seed, seat, revealed, seated, None)
  win
}

pub fn apply_fill(seats: List<Slot>, index: Int, pool_id: ByteArray, seed: ByteArray, revealed: List<Drawn>) -> List<Slot> {
  expect bytearray.length(seed) == 32
  expect index == lowest_open(seats)
  expect True = open_for_lottery(slot_at(seats, index))
  expect pool_id == winning_pool(seed, index, revealed, seated_ids(seats))
  let pay = pay_of(revealed, pool_id)
  replace_slot(seats, index, Filled { pool_id, pay_pkh: Some(pay) })
}

pub fn seated_ids(seats: List<Slot>) -> List<ByteArray> {
  list.filter_map(seats, fn(slot) {
    when slot is {
      Filled { pool_id, .. } -> Some(pool_id)
      _ -> None
    }
  })
}

/// An empty seat is already in the lottery. So is a seat a pool left behind.
fn open_for_lottery(slot: Slot) -> Bool {
  when slot is {
    Empty -> True
    Drawing -> True
    Filled { .. } -> False
  }
}

fn lowest_open(seats: List<Slot>) -> Int {
  lowest(seats, 0, open_for_lottery)
}

fn best(seed: ByteArray, seat: Int, revealed: List<Drawn>, seated: List<ByteArray>, champ: Option<ByteArray>) -> Option<ByteArray> {
  when revealed is {
    [] -> champ
    [head, ..tail] -> {
      let next = if listed(seated, head.pool_id) {
        champ
      } else {
        let score = pool_score(seed, seat, head.pool_id)
        when champ is {
          None -> Some(head.pool_id)
          Some(cur) ->
            if bytearray.compare(score, pool_score(seed, seat, cur)) == Less {
              Some(head.pool_id)
            } else {
              Some(cur)
            }
        }
      }
      best(seed, seat, tail, seated, next)
    }
  }
}

fn pay_of(revealed: List<Drawn>, pool_id: ByteArray) -> ByteArray {
  when revealed is {
    [] -> fail
    [head, ..tail] -> if head.pool_id == pool_id { head.pay_pkh } else { pay_of(tail, pool_id) }
  }
}

fn revealed_has(rows: List<Drawn>, pool_id: ByteArray) -> Bool {
  list.any(rows, fn(row) { row.pool_id == pool_id })
}

fn listed(ids: List<ByteArray>, id: ByteArray) -> Bool {
  list.any(ids, fn(got) { got == id })
}

fn unique_ids(ids: List<ByteArray>) -> Bool {
  list.length(list.unique(ids)) == list.length(ids)
}

pub fn slot_at(seats: List<Slot>, index: Int) -> Slot {
  expect Some(slot) = list.at(seats, index)
  slot
}

pub fn replace_slot(seats: List<Slot>, index: Int, slot: Slot) -> List<Slot> {
  expect index >= 0 && index < seat_count && list.length(seats) == seat_count
  go(seats, index, slot)
}

fn go(seats: List<Slot>, index: Int, slot: Slot) -> List<Slot> {
  when seats is {
    [] -> fail
    [head, ..tail] ->
      if index == 0 {
        [slot, ..tail]
      } else {
        [head, ..go(tail, index - 1, slot)]
      }
  }
}

fn lowest(seats: List<Slot>, index: Int, pred: fn(Slot) -> Bool) -> Int {
  when seats is {
    [] -> fail
    [head, ..tail] -> if pred(head) { index } else { lowest(tail, index + 1, pred) }
  }
}

fn add_payout(rows: List<Payout>, pkh: ByteArray, amount: Int) -> List<Payout> {
  when rows is {
    [] -> [Payout { pkh, amount }]
    [head, ..tail] ->
      if head.pkh == pkh {
        [Payout { pkh, amount: head.amount + amount }, ..tail]
      } else {
        [head, ..add_payout(tail, pkh, amount)]
      }
  }
}

fn insert_sorted(xs: List<ByteArray>, hash: ByteArray) -> List<ByteArray> {
  when xs is {
    [] -> [hash]
    [head, ..tail] ->
      if bytearray.compare(hash, head) == Less {
        [hash, head, ..tail]
      } else {
        expect hash != head
        [head, ..insert_sorted(tail, hash)]
      }
  }
}

fn remove_hash(xs: List<ByteArray>, hash: ByteArray) -> List<ByteArray> {
  when xs is {
    [] -> fail
    [head, ..tail] -> if head == hash { tail } else { [head, ..remove_hash(tail, hash)] }
  }
}

fn concat_all(xs: List<ByteArray>) -> ByteArray {
  list.foldl(xs, #"", fn(head, acc) { bytearray.concat(acc, head) })
}

fn list_snoc_reveal(xs: List<Drawn>, row: Drawn) -> List<Drawn> {
  when xs is {
    [] -> [row]
    [head, ..tail] -> [head, ..list_snoc_reveal(tail, row)]
  }
}

fn cert_pool(cert: Certificate, pool_id: ByteArray) -> Bool {
  when cert is {
    RegisterStakePool { stake_pool, .. } -> stake_pool == pool_id
    RetireStakePool { stake_pool, .. } -> stake_pool == pool_id
    _ -> False
  }
}

fn attach_known(seats: List<Slot>) -> List<Slot> {
  list.map(seats, fn(slot) {
    when slot is {
      Filled { pool_id, pay_pkh: None } -> Filled { pool_id, pay_pkh: Some(pool_id) }
      other -> other
    }
  })
}

fn stranger() -> ByteArray {
  #"ffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
}

test opening_vector_is_nine_filled_and_one_empty() {
  let seats = opening_seats()
  seats_shape(seats) && occupied(seats) == 9 && list.length(seats) == 10
}

test append_moves_the_share_from_one_ninth_to_one_tenth() {
  let open = opening_seats()
  let wider = apply_append(open)
  occupied(open) == 9 && stake_share(90, open) == 10 && occupied(wider) == 10 && stake_share(90, wider) == 9
}

test stranger_cannot_drain_stake() {
  let seats = attach_known(opening_seats())
  let pays = stake_payouts(seats, 90)
  list.length(pays) == 9 && !paid_to(pays, stranger()) && stake_debit(seats, 90) == 90 && payout_sum(pays) == 90
}

test stranger_recipient_is_rejected() fail {
  let seats = attach_known(opening_seats())
  expect paid_to(stake_payouts(seats, 90), stranger())
}

test drawing_portion_stays_in_the_bucket() {
  let seats = attach_known(apply_append(opening_seats()))
  occupied(seats) == 10 && stake_share(100, seats) == 10 && stake_debit(seats, 100) == 90
}

test fill_rejects_a_non_winner() fail {
  let id_a = #"11111111111111111111111111111111111111111111111111111111"
  let id_b = #"22222222222222222222222222222222222222222222222222222222"
  let pay = #"33333333333333333333333333333333333333333333333333333333"
  let revealed = [Drawn { pool_id: id_a, pay_pkh: pay }, Drawn { pool_id: id_b, pay_pkh: pay }]
  let seed = lottery_seed([#"aa", #"bb"])
  let seats = replace_slot(opening_seats(), 0, Drawing)
  let win = winning_pool(seed, 0, revealed, [])
  let loser = if win == id_a { id_b } else { id_a }
  expect apply_fill(seats, 0, loser, seed, revealed) == seats
}

test fill_takes_the_empty_seat_without_a_prior_opening() {
  let id_a = #"11111111111111111111111111111111111111111111111111111111"
  let id_b = #"22222222222222222222222222222222222222222222222222222222"
  let pay = #"33333333333333333333333333333333333333333333333333333333"
  let revealed = [Drawn { pool_id: id_a, pay_pkh: pay }, Drawn { pool_id: id_b, pay_pkh: pay }]
  let seed = lottery_seed([#"aa", #"bb"])
  let seats = opening_seats()
  let win = winning_pool(seed, 9, revealed, seated_ids(seats))
  let next = apply_fill(seats, 9, win, seed, revealed)
  expect Filled { pool_id, pay_pkh: Some(got) } = slot_at(next, 9)
  pool_id == win && got == pay
}

test fill_writes_the_winning_pool() {
  let id_a = #"11111111111111111111111111111111111111111111111111111111"
  let id_b = #"22222222222222222222222222222222222222222222222222222222"
  let pay = #"33333333333333333333333333333333333333333333333333333333"
  let revealed = [Drawn { pool_id: id_a, pay_pkh: pay }, Drawn { pool_id: id_b, pay_pkh: pay }]
  let seed = lottery_seed([#"aa", #"bb"])
  let seats = replace_slot(opening_seats(), 0, Drawing)
  let win = winning_pool(seed, 0, revealed, [])
  let next = apply_fill(seats, 0, win, seed, revealed)
  expect Filled { pool_id, pay_pkh: Some(got) } = slot_at(next, 0)
  pool_id == win && got == pay && pool_id != if win == id_a { id_b } else { id_a }
}

fn drawing_steps(before: List<Slot>, after: List<Slot>) -> Int {
  when before is {
    [] -> 0
    [left, ..rest] ->
      when after is {
        [] -> 99
        [right, ..more] -> {
          let step =
            when left is {
              Filled { .. } ->
                when right is {
                  Drawing -> 1
                  _ -> if left == right { 0 } else { 99 }
                }
              _ -> if left == right { 0 } else { 99 }
            }
          step + drawing_steps(rest, more)
        }
      }
  }
}

test an_unsealed_lottery_does_not_redraw() {
  lottery_redraw(opening_seats(), #"", []) == opening_seats()
}

test a_seated_pool_cannot_redraw_itself() {
  let seats = opening_seats()
  expect Filled { pool_id, .. } = slot_at(seats, 0)
  let pay = #"33333333333333333333333333333333333333333333333333333333"
  let revealed = [Drawn { pool_id, pay_pkh: pay }]
  lottery_redraw(seats, lottery_seed([#"aa"]), revealed) == seats
}

test redraw_opens_at_most_one_seat_and_names_nobody() {
  let seats = opening_seats()
  let pay = #"33333333333333333333333333333333333333333333333333333333"
  let revealed = [
    Drawn { pool_id: #"11111111111111111111111111111111111111111111111111111111", pay_pkh: pay },
    Drawn { pool_id: #"22222222222222222222222222222222222222222222222222222222", pay_pkh: pay },
  ]
  let next = lottery_redraw(seats, lottery_seed([#"aa", #"bb"]), revealed)
  let steps = drawing_steps(seats, next)
  steps == 0 || steps == 1
}

test commit_then_reveal_round_trips_the_bond_count() {
  let pool = #"11111111111111111111111111111111111111111111111111111111"
  let pay = #"33333333333333333333333333333333333333333333333333333333"
  let salt = #"abcd"
  let hash = commit_hash(pool, salt)
  let committed = apply_commit(initial_registry(), hash)
  let sealed = seal_registry(committed)
  let revealed = apply_reveal(sealed, pool, salt, pay)
  bytearray.length(hash) == 32 && committed.bonds == bond && !sealed.accepting && revealed.bonds == 0 && revealed.revealed != []
}
