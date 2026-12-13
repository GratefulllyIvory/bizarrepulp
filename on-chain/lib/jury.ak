use aiken/collection/list
use aiken/crypto.{blake2b_256}
use aiken/primitive/bytearray
use cardano/transaction.{Input, Output}
use txutil.{at_script, inline, paid, qty}
use types.{
  Board, Copyright, Game, Juror, Jury, JuryBallot, JuryCommit, Kind, Operate, Proposal, SetOpsCap,
}

/// Seats that have to be selected before a claim can conclude.
/// v1 seats 75. The number is odd, so a full vote cannot tie.
/// A seal of a larger roll does not fit a mainnet transaction.
/// Fewer revealed keys are all selected, and the claim stays open.
pub const jury_size = 75

/// Votes cast, not seats drawn. Each ballot is 1. Silence is neither yes nor no.
pub const jury_quorum = 11

/// First day of the seven: opted-in wallets commit a salt.
pub const jury_commit_ms = 24 * 60 * 60 * 1000

/// Second day: those wallets reveal. The draw can be submitted once this ends.
pub const jury_reveal_ms = 24 * 60 * 60 * 1000

/// Vote time added when the 75th juror is selected after the original end.
/// It is the five days that follow the reveal day inside the seven-day claim.
pub const jury_vote_ms = 5 * 24 * 60 * 60 * 1000

/// One participating juror, in base units. 100 PULP.
pub const jury_pay = 100 * 1_000_000

pub const jury_roll_max = 75

/// The whole roll can commit. The cap matches the panel, so a seal stays
/// inside the transaction size limit.
pub const jury_commit_max = 75

/// Highest scores removed by one draw. The protocol script and the proposal
/// script each run the step inside the same transaction.
pub const draw_batch = 1

pub fn empty_jury(bounty: Int) -> Jury {
  expect bounty >= 0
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

pub fn join_roll(roll: List<Juror>, juror: ByteArray, joined_before: Int) -> List<Juror> {
  expect bytearray.length(juror) == 28 && joined_before >= 0
  expect list.length(roll) < jury_roll_max
  expect !list.any(roll, fn(row) { row.pkh == juror })
  snoc_juror(roll, Juror { pkh: juror, joined_before })
}

pub fn leave_roll(roll: List<Juror>, juror: ByteArray) -> List<Juror> {
  expect list.any(roll, fn(row) { row.pkh == juror })
  list.filter(roll, fn(row) { row.pkh != juror })
}

/// Eligible when they joined at a `next_proposal` less than or equal to this claim's id.
pub fn seated(roll: List<Juror>, juror: ByteArray, proposal_id: Int) -> Bool {
  list.any(roll, fn(row) { row.pkh == juror && row.joined_before <= proposal_id })
}

/// On the roll at all. A short panel can be filled by a later join.
pub fn on_roll(roll: List<Juror>, juror: ByteArray) -> Bool {
  list.any(roll, fn(row) { row.pkh == juror })
}

pub fn apply_commit(jury: Jury, juror: ByteArray, hash: ByteArray) -> Jury {
  expect bytearray.length(juror) == 28 && bytearray.length(hash) == 32
  expect jury.accepting && !jury.drawn && !jury.trimming
  expect list.length(jury.commits) < jury_commit_max
  expect !list.any(jury.commits, fn(row) { row.pkh == juror || row.hash == hash })
  Jury { ..jury, commits: insert_commit(jury.commits, JuryCommit { pkh: juror, hash }) }
}

pub fn apply_seal(jury: Jury) -> Jury {
  expect jury.accepting && !jury.drawn && !jury.trimming
  Jury { ..jury, accepting: False, seed: jury_seed(jury.commits) }
}

pub fn apply_reveal(jury: Jury, juror: ByteArray, salt: ByteArray) -> Jury {
  expect !jury.accepting && !jury.drawn && !jury.trimming && bytearray.length(jury.seed) == 32
  expect bytearray.length(juror) == 28 && bytearray.length(salt) == 32
  expect list.length(jury.panel) < jury_roll_max
  let hash = blake2b_256(bytearray.concat(juror, salt))
  expect !on_panel(jury.panel, juror)
  Jury {
    ..jury,
    commits: drop_commit(jury.commits, juror, hash),
    panel: snoc_ballot(jury.panel, JuryBallot { pkh: juror, vote: None, paid: False }),
  }
}

/// Seventy-five or fewer revealed keys are kept whole. The roll cannot be
/// larger than that, so this step does not rank scores. A longer panel fails
/// closed rather than trimming inside the transaction.
pub fn apply_draw(jury: Jury) -> Jury {
  expect !jury.accepting && !jury.drawn && bytearray.length(jury.seed) == 32
  let n = list.length(jury.panel)
  if n <= jury_size {
    let full = n == jury_size
    Jury { ..jury, drawn: full, accepting: !full, trimming: False }
  } else {
    expect n <= jury_roll_max
    let extra = n - jury_size
    let drops = if extra < draw_batch { extra } else { draw_batch }
    let panel = unscore(drop_worst(score_all(jury.panel, jury.seed), drops))
    let full = list.length(panel) == jury_size
    Jury { ..jury, panel, drawn: full, accepting: False, trimming: !full }
  }
}

pub fn apply_cast(jury: Jury, juror: ByteArray, yes: Bool) -> Jury {
  expect jury.drawn
  Jury { ..jury, panel: cast_in(jury.panel, juror, yes) }
}

pub fn after_commit(
  prop: Proposal,
  juror: ByteArray,
  hash: ByteArray,
  roll: List<Juror>,
  owner: ByteArray,
  now: Int,
) -> Proposal {
  expect !prop.executed && now >= prop.start
  expect Copyright { game_hash, opener, jury } = prop.kind
  expect bytearray.length(owner) == 28 && juror != opener && juror != owner
  let filling = bytearray.length(jury.seed) == 32 && !jury.drawn && jury.accepting
  let eligible = if filling { on_roll(roll, juror) } else { seated(roll, juror, prop.id) }
  expect now < prop.start + jury_commit_ms || filling
  expect eligible
  Proposal {
    ..prop,
    kind: Copyright { game_hash, opener, jury: apply_commit(jury, juror, hash) },
  }
}

pub fn after_seal(prop: Proposal, now: Int) -> Proposal {
  expect !prop.executed && now >= prop.start + jury_commit_ms
  expect Copyright { game_hash, opener, jury } = prop.kind
  Proposal { ..prop, kind: Copyright { game_hash, opener, jury: apply_seal(jury) } }
}

pub fn after_reveal(prop: Proposal, juror: ByteArray, salt: ByteArray, now: Int) -> Proposal {
  expect !prop.executed
  expect Copyright { game_hash, opener, jury } = prop.kind
  let in_window = now >= prop.start + jury_commit_ms && now < prop.start + jury_commit_ms + jury_reveal_ms
  let filling = bytearray.length(jury.seed) == 32 && !jury.accepting && !jury.drawn
  expect in_window || filling
  Proposal { ..prop, kind: Copyright { game_hash, opener, jury: apply_reveal(jury, juror, salt) } }
}

pub fn after_draw(prop: Proposal, now: Int) -> Proposal {
  expect !prop.executed && now >= prop.start + jury_commit_ms + jury_reveal_ms
  expect Copyright { game_hash, opener, jury } = prop.kind
  let next = apply_draw(jury)
  let end = if next.drawn && now >= prop.end { now + jury_vote_ms } else { prop.end }
  Proposal { ..prop, end, kind: Copyright { game_hash, opener, jury: next } }
}

/// Fix the platform share. The juror collects it later. Votes stay as cast.
pub fn open_pay(jury: Jury, reward: Int) -> Jury {
  expect !jury.pay_open && reward >= 0
  expect list.all(jury.panel, fn(row) { !row.paid })
  Jury { ..jury, reward_each: reward, pay_open: True }
}

/// One voting juror, once. Silence and a second collection fail.
pub fn after_withdraw(prop: Proposal, juror: ByteArray) -> Proposal {
  expect prop.executed && bytearray.length(juror) == 28
  expect Copyright { game_hash, opener, jury } = prop.kind
  expect jury.pay_open
  let share = bounty_each(jury.bounty, voters_of(jury))
  expect jury.reward_each > 0 || share > 0
  Proposal {
    ..prop,
    kind: Copyright { game_hash, opener, jury: Jury { ..jury, panel: mark_juror_paid(jury.panel, juror) } },
  }
}

/// One ballot adds 1. The juror's PULP is not the weight.
pub fn after_cast(prop: Proposal, juror: ByteArray, yes: Bool, now: Int) -> Proposal {
  expect !prop.executed && now >= prop.start + jury_commit_ms + jury_reveal_ms && now < prop.end
  expect Copyright { game_hash, opener, jury } = prop.kind
  Proposal {
    ..prop,
    kind: Copyright { game_hash, opener, jury: apply_cast(jury, juror, yes) },
    yes: if yes { prop.yes + 1 } else { prop.yes },
    no: if yes { prop.no } else { prop.no + 1 },
  }
}

pub fn tally(jury: Jury) -> Pair<Int, Int> {
  list.foldl(jury.panel, Pair(0, 0), fn(row, acc) {
    let Pair(yes, no) = acc
    when row.vote is {
      None -> Pair(yes, no)
      Some(True) -> Pair(yes + 1, no)
      Some(False) -> Pair(yes, no + 1)
    }
  })
}

pub fn tally_ok(jury: Jury, yes: Int, no: Int) -> Bool {
  let Pair(y, n) = tally(jury)
  y == yes && n == no
}

pub fn voters_of(jury: Jury) -> Int {
  let Pair(yes, no) = tally(jury)
  yes + no
}

/// The draw locked 75 seats. A shorter selection is not a finished panel.
pub fn panel_full(jury: Jury) -> Bool {
  jury.drawn && list.length(jury.panel) == jury_size
}

/// Quorum met and the ballots match the counters. Silence is not in either counter.
/// The claim is not heard until 75 jurors have been selected.
pub fn heard(jury: Jury, yes: Int, no: Int) -> Bool {
  panel_full(jury) && tally_ok(jury, yes, no) && yes + no >= jury_quorum
}

/// Majority of the ballots cast. A tie does not delist.
pub fn delists(jury: Jury, yes: Int, no: Int) -> Bool {
  heard(jury, yes, no) && yes > no
}

/// Yes minus no is greater than zero. A tie does not pass.
pub fn positive_delta(yes: Int, no: Int) -> Bool {
  yes > no
}

pub fn decision_passed(kind: Kind, yes: Int, no: Int) -> Bool {
  when kind is {
    Copyright { jury, .. } -> {
      expect tally_ok(jury, yes, no)
      delists(jury, yes, no)
    }
    Operate { .. } -> positive_delta(yes, no)
    SetOpsCap { .. } -> positive_delta(yes, no)
    _ -> positive_delta(yes, no)
  }
}

/// Unheard claims return the bond to the opener. A heard loss pays the publisher.
pub fn bond_to_opener(kind: Kind, yes: Int, no: Int) -> Bool {
  when kind is {
    Copyright { jury, .. } -> {
      expect tally_ok(jury, yes, no)
      !heard(jury, yes, no) || delists(jury, yes, no)
    }
    _ -> False
  }
}

/// 100 PULP when pay is on and the reserve covers every voter. A short or paused reserve pays 0.
pub fn reward_each(reserve: Int, voters: Int, suspended: Bool) -> Int {
  if suspended || voters <= 0 {
    0
  } else {
    let want = voters * jury_pay
    if reserve >= want { jury_pay } else { 0 }
  }
}

pub fn bounty_each(bounty: Int, voters: Int) -> Int {
  if voters <= 0 { 0 } else { bounty / voters }
}

pub fn pays_jurors(outputs: List<Output>, panel: List<JuryBallot>, policy: ByteArray, amount: Int) -> Bool {
  list.all(panel, fn(row) {
    when row.vote is {
      None -> True
      Some(_) -> paid(outputs, row.pkh, policy, "PULP") == amount
    }
  })
}

pub fn referenced_owner(inputs: List<Input>, script: ByteArray, policy: ByteArray, content: ByteArray) -> ByteArray {
  when inputs is {
    [] -> fail
    [head, ..tail] ->
      if at_script(head.output, script) && qty(head.output.value, policy, content) == 1 {
        expect game: Game = inline(head.output)
        expect game.content_hash == content
        game.owner
      } else {
        referenced_owner(tail, script, policy, content)
      }
  }
}

pub fn board_roll(output: Output) -> List<Juror> {
  expect Board { roll, .. } = inline(output)
  roll
}

/// Commitments are inserted in hash order, so the seal does not sort.
fn jury_seed(commits: List<JuryCommit>) -> ByteArray {
  blake2b_256(concat_all(commit_hashes(commits)))
}

fn commit_hashes(rows: List<JuryCommit>) -> List<ByteArray> {
  list.map(rows, fn(row) { row.hash })
}

fn concat_all(xs: List<ByteArray>) -> ByteArray {
  list.foldl(xs, #"", fn(head, acc) { bytearray.concat(acc, head) })
}

type Scored {
  score: ByteArray,
  row: JuryBallot,
}

fn juror_score(seed: ByteArray, pkh: ByteArray) -> ByteArray {
  blake2b_256(bytearray.concat(seed, pkh))
}

fn score_row(seed: ByteArray, row: JuryBallot) -> Scored {
  Scored { score: juror_score(seed, row.pkh), row }
}

fn beats(left: Scored, right: Scored) -> Bool {
  when bytearray.compare(left.score, right.score) is {
    Less -> True
    Greater -> False
    Equal -> bytearray.compare(left.row.pkh, right.row.pkh) == Less
  }
}

fn score_all(panel: List<JuryBallot>, seed: ByteArray) -> List<Scored> {
  list.foldl(panel, [], fn(row, acc) { [score_row(seed, row), ..acc] })
}

fn drop_worst(rows: List<Scored>, n: Int) -> List<Scored> {
  if n <= 0 {
    rows
  } else {
    drop_worst(remove_scored(rows, worst_scored(rows)), n - 1)
  }
}

fn worst_scored(rows: List<Scored>) -> Scored {
  expect [head, ..tail] = rows
  list.foldl(tail, head, fn(row, champ) { if beats(row, champ) { champ } else { row } })
}

fn remove_scored(rows: List<Scored>, gone: Scored) -> List<Scored> {
  when rows is {
    [] -> fail
    [head, ..tail] ->
      if head.row.pkh == gone.row.pkh {
        tail
      } else {
        [head, ..remove_scored(tail, gone)]
      }
  }
}

fn unscore(rows: List<Scored>) -> List<JuryBallot> {
  list.foldl(rows, [], fn(scored, acc) { [scored.row, ..acc] })
}

fn mark_juror_paid(panel: List<JuryBallot>, juror: ByteArray) -> List<JuryBallot> {
  when panel is {
    [] -> fail
    [head, ..tail] ->
      if head.pkh == juror {
        expect !head.paid
        when head.vote is {
          None -> fail
          Some(_) -> [JuryBallot { ..head, paid: True }, ..tail]
        }
      } else {
        [head, ..mark_juror_paid(tail, juror)]
      }
  }
}

fn cast_in(panel: List<JuryBallot>, juror: ByteArray, yes: Bool) -> List<JuryBallot> {
  when panel is {
    [] -> fail
    [head, ..tail] ->
      if head.pkh == juror {
        expect head.vote == None && !head.paid
        [JuryBallot { ..head, vote: Some(yes) }, ..tail]
      } else {
        [head, ..cast_in(tail, juror, yes)]
      }
  }
}

fn on_panel(rows: List<JuryBallot>, juror: ByteArray) -> Bool {
  list.any(rows, fn(row) { row.pkh == juror })
}

fn drop_commit(rows: List<JuryCommit>, juror: ByteArray, hash: ByteArray) -> List<JuryCommit> {
  when rows is {
    [] -> fail
    [head, ..tail] ->
      if head.pkh == juror {
        expect head.hash == hash
        tail
      } else {
        [head, ..drop_commit(tail, juror, hash)]
      }
  }
}

fn snoc_juror(rows: List<Juror>, row: Juror) -> List<Juror> {
  when rows is {
    [] -> [row]
    [head, ..tail] -> [head, ..snoc_juror(tail, row)]
  }
}

fn insert_commit(xs: List<JuryCommit>, row: JuryCommit) -> List<JuryCommit> {
  when xs is {
    [] -> [row]
    [head, ..tail] ->
      if bytearray.compare(row.hash, head.hash) == Less {
        [row, head, ..tail]
      } else {
        expect row.hash != head.hash
        [head, ..insert_commit(tail, row)]
      }
  }
}

fn snoc_ballot(rows: List<JuryBallot>, row: JuryBallot) -> List<JuryBallot> {
  when rows is {
    [] -> [row]
    [head, ..tail] -> [head, ..snoc_ballot(tail, row)]
  }
}

fn key_at(i: Int) -> ByteArray {
  bytearray.from_int_big_endian(i, 28)
}

fn quiet(i: Int) -> JuryBallot {
  JuryBallot { pkh: key_at(i), vote: None, paid: False }
}

fn ballots_from(i: Int, n: Int) -> List<JuryBallot> {
  if i > n {
    []
  } else {
    [quiet(i), ..ballots_from(i + 1, n)]
  }
}

fn join_ballots(left: List<JuryBallot>, right: List<JuryBallot>) -> List<JuryBallot> {
  when left is {
    [] -> right
    [head, ..tail] -> [head, ..join_ballots(tail, right)]
  }
}

fn sample_panel(yes_votes: Int, no_votes: Int) -> List<JuryBallot> {
  let yes_rows = list.foldl(range_to(yes_votes), [], fn(i, acc) {
    snoc_ballot(acc, JuryBallot { pkh: key_at(i), vote: Some(True), paid: False })
  })
  let voted = list.foldl(range_to(no_votes), yes_rows, fn(i, acc) {
    snoc_ballot(acc, JuryBallot { pkh: key_at(1000 + i), vote: Some(False), paid: False })
  })
  pad_panel(voted, yes_votes + no_votes)
}

fn pad_panel(rows: List<JuryBallot>, n: Int) -> List<JuryBallot> {
  if n >= jury_size {
    rows
  } else {
    pad_panel(snoc_ballot(rows, quiet(2000 + n)), n + 1)
  }
}

fn range_to(n: Int) -> List<Int> {
  range_from(0, n)
}

fn range_from(i: Int, n: Int) -> List<Int> {
  if i >= n { [] } else { [i, ..range_from(i + 1, n)] }
}

test join_is_eligible_for_the_next_claim_and_not_an_earlier_one() {
  let roll = join_roll([], key_at(1), 5)
  seated(roll, key_at(1), 5) && !seated(roll, key_at(1), 4) && list.length(roll) == 1
}

test a_second_join_of_the_same_key_fails() fail {
  let roll = join_roll([], key_at(1), 1)
  expect join_roll(roll, key_at(1), 2) == []
}

test a_later_commitment_is_stored_in_hash_order() {
  let low = bytearray.from_int_big_endian(1, 32)
  let high = bytearray.from_int_big_endian(2, 32)
  let jury = apply_commit(apply_commit(empty_jury(0), key_at(1), high), key_at(2), low)
  expect [first, second] = jury.commits
  first.hash == low && second.hash == high
}

test a_voting_juror_collects_once() {
  let panel = [JuryBallot { pkh: key_at(1), vote: Some(True), paid: False }]
  let jury = Jury {
    commits: [],
    seed: #"",
    panel,
    accepting: False,
    drawn: True,
    trimming: False,
    bounty: 5,
    reward_each: 0,
    pay_open: False,
  }
  let opened = open_pay(jury, jury_pay)
  let prop = Proposal {
    id: 1,
    kind: Copyright { game_hash: #"", opener: key_at(9), jury: opened },
    yes: 1,
    no: 0,
    start: 0,
    end: 1,
    executed: True,
  }
  expect [seat, ..] = panel
  let collected = after_withdraw(prop, seat.pkh)
  expect Copyright { jury: settled, .. } = collected.kind
  expect [row, ..] = settled.panel
  row.paid && row.pkh == seat.pkh
}

test collect_on_a_full_panel() {
  let panel = ballots_from(1, jury_size)
  let drawn = apply_draw(Jury {
    commits: [],
    seed: bytearray.from_int_big_endian(1, 32),
    panel,
    accepting: False,
    drawn: False,
    trimming: False,
    bounty: jury_size,
    reward_each: 0,
    pay_open: False,
  })
  let voted = apply_cast(drawn, key_at(jury_size), True)
  let opened = open_pay(voted, jury_pay)
  let prop = Proposal {
    id: 1,
    kind: Copyright { game_hash: #"", opener: key_at(9), jury: opened },
    yes: 1,
    no: 0,
    start: 0,
    end: 1,
    executed: True,
  }
  let collected = after_withdraw(prop, key_at(jury_size))
  expect Copyright { jury: settled, .. } = collected.kind
  list.length(settled.panel) == jury_size
}

test a_silent_seat_cannot_collect() fail {
  let jury = open_pay(Jury { ..sample_quiet(), panel: [quiet(1)], drawn: True, accepting: False }, jury_pay)
  let prop = Proposal {
    id: 1,
    kind: Copyright { game_hash: #"", opener: key_at(9), jury },
    yes: 0,
    no: 0,
    start: 0,
    end: 1,
    executed: True,
  }
  expect after_withdraw(prop, key_at(1)) == prop
}

fn sample_quiet() -> Jury {
  Jury {
    commits: [],
    seed: #"",
    panel: [],
    accepting: False,
    drawn: False,
    trimming: False,
    bounty: 0,
    reward_each: 0,
    pay_open: False,
  }
}

test seal_then_reveal_then_a_short_panel_stays_open() {
  let juror = key_at(3)
  let salt = bytearray.from_int_big_endian(9, 32)
  let hash = blake2b_256(bytearray.concat(juror, salt))
  let committed = apply_commit(empty_jury(0), juror, hash)
  let sealed = apply_seal(committed)
  let revealed = apply_reveal(sealed, juror, salt)
  let drawn = apply_draw(revealed)
  bytearray.length(sealed.seed) == 32 && !sealed.accepting && !drawn.drawn && drawn.accepting && list.length(drawn.panel) == 1 && drawn.panel == [JuryBallot { pkh: juror, vote: None, paid: False }] && !heard(drawn, 0, 0)
}

test a_panel_past_the_cap_cannot_draw() fail {
  let panel = ballots_from(1, jury_size + 1)
  expect apply_draw(Jury { commits: [], seed: bytearray.from_int_big_endian(1, 32), panel, accepting: False, drawn: False, trimming: False, bounty: 0, reward_each: 0, pay_open: False }) == empty_jury(0)
}

/// One live transaction runs this step twice. Mainnet allows 16,500,000 memory
/// units and 10,000,000,000 CPU steps for the whole transaction.
test a_full_roll_is_seated_without_a_drop() {
  let jury = Jury {
    commits: [],
    seed: bytearray.from_int_big_endian(1, 32),
    panel: ballots_from(1, jury_roll_max),
    accepting: False,
    drawn: False,
    trimming: False,
    bounty: 0,
    reward_each: 0,
    pay_open: False,
  }
  let next = apply_draw(jury)
  list.length(next.panel) == jury_roll_max && next.drawn && !next.trimming && !next.accepting
}

test a_full_roll_is_kept_whole() {
  let panel = ballots_from(1, jury_roll_max)
  let seed = bytearray.from_int_big_endian(1, 32)
  let start = Jury { commits: [], seed, panel, accepting: False, drawn: False, trimming: False, bounty: 0, reward_each: 0, pay_open: False }
  let drawn = draw_down(start, jury_roll_max)
  drawn.drawn && !drawn.trimming && !drawn.accepting && selection_holds(panel, drawn.panel, seed)
}

test a_reveal_during_a_trim_fails() fail {
  let jury = Jury {
    commits: [],
    seed: bytearray.from_int_big_endian(1, 32),
    panel: [quiet(1)],
    accepting: False,
    drawn: False,
    trimming: True,
    bounty: 0,
    reward_each: 0,
    pay_open: False,
  }
  expect apply_reveal(jury, key_at(2), bytearray.from_int_big_endian(3, 32)) == jury
}

test a_reveal_past_the_roll_cap_fails() fail {
  let panel = ballots_from(1, jury_roll_max)
  let jury = Jury { commits: [], seed: bytearray.from_int_big_endian(1, 32), panel, accepting: False, drawn: False, trimming: False, bounty: 0, reward_each: 0, pay_open: False }
  expect apply_reveal(jury, key_at(999), bytearray.from_int_big_endian(3, 32)) == jury
}

test a_short_selection_is_kept_and_does_not_conclude() {
  let panel = ballots_from(1, 40)
  let drawn = apply_draw(Jury { commits: [], seed: bytearray.from_int_big_endian(1, 32), panel, accepting: False, drawn: False, trimming: False, bounty: 0, reward_each: 0, pay_open: False })
  let more = join_ballots(drawn.panel, ballots_from(41, jury_size))
  let full = apply_draw(Jury { ..drawn, panel: more, accepting: False })
  !drawn.drawn && drawn.accepting && list.length(drawn.panel) == 40 && !delists(drawn, 0, 0) && full.drawn && !full.accepting && list.length(full.panel) == jury_size
}

test only_a_selected_juror_can_vote() {
  let panel = ballots_from(1, jury_size)
  let drawn = apply_draw(Jury { commits: [], seed: bytearray.from_int_big_endian(1, 32), panel, accepting: False, drawn: False, trimming: False, bounty: 0, reward_each: 0, pay_open: False })
  expect [head, .._rest] = drawn.panel
  let voted = apply_cast(drawn, head.pkh, True)
  drawn.drawn && voters_of(voted) == 1 && !delists(voted, 1, 0)
}

test an_unselected_key_cannot_vote() fail {
  let panel = ballots_from(1, jury_size)
  let drawn = apply_draw(Jury { commits: [], seed: bytearray.from_int_big_endian(1, 32), panel, accepting: False, drawn: False, trimming: False, bounty: 0, reward_each: 0, pay_open: False })
  expect apply_cast(drawn, key_at(250), True) == drawn
}

test a_later_join_can_fill_a_short_panel() {
  let juror = key_at(50)
  let hash = blake2b_256(bytearray.concat(juror, bytearray.from_int_big_endian(3, 32)))
  let partial = apply_draw(Jury { commits: [], seed: bytearray.from_int_big_endian(1, 32), panel: [quiet(1)], accepting: False, drawn: False, trimming: False, bounty: 0, reward_each: 0, pay_open: False })
  let prop = Proposal { id: 1, kind: Copyright { game_hash: #"", opener: key_at(9), jury: partial }, yes: 0, no: 0, start: 0, end: 1000, executed: False }
  let roll = join_roll([], juror, 5)
  let next = after_commit(prop, juror, hash, roll, key_at(8), 1000)
  expect Copyright { jury, .. } = next.kind
  partial.accepting && !partial.drawn && list.length(jury.commits) == 1
}

test a_full_panel_drawn_after_the_week_opens_a_vote_window() {
  let end = 7 * 24 * 60 * 60 * 1000
  let panel = ballots_from(1, jury_size)
  let jury = Jury { commits: [], seed: bytearray.from_int_big_endian(1, 32), panel, accepting: False, drawn: False, trimming: False, bounty: 0, reward_each: 0, pay_open: False }
  let prop = Proposal { id: 1, kind: Copyright { game_hash: bytearray.from_int_big_endian(1, 32), opener: key_at(9), jury }, yes: 0, no: 0, start: 0, end, executed: False }
  let early = after_draw(prop, jury_commit_ms + jury_reveal_ms)
  let late = after_draw(prop, end)
  expect Copyright { jury: early_jury, .. } = early.kind
  expect Copyright { jury: late_jury, .. } = late.kind
  early.end == end && early_jury.drawn && late.end == end + jury_vote_ms && late_jury.drawn && list.length(late_jury.panel) == jury_size
}

test a_majority_of_eleven_delists_and_a_tie_does_not() {
  let won = Jury { commits: [], seed: #"", panel: sample_panel(6, 5), accepting: False, drawn: True, trimming: False, bounty: 0, reward_each: 0, pay_open: False }
  let tied = Jury { ..won, panel: sample_panel(6, 6) }
  let short = Jury { ..won, panel: sample_panel(10, 0) }
  let undrawn = Jury { ..won, drawn: False }
  delists(won, 6, 5) && !delists(tied, 6, 6) && !heard(short, 10, 0) && !delists(undrawn, 6, 5) && bond_to_opener(Copyright { game_hash: #"", opener: #"", jury: short }, 10, 0)
}

test discretionary_passes_on_a_positive_yes_delta() {
  decision_passed(Operate { pulp: 1 }, 2, 1) && !decision_passed(Operate { pulp: 1 }, 1, 1) && !decision_passed(Operate { pulp: 1 }, 1, 2) && decision_passed(SetOpsCap { amount: 1 }, 1, 0) && !decision_passed(SetOpsCap { amount: 1 }, 0, 0)
}

test reward_is_100_when_covered_and_zero_when_short_or_paused() {
  reward_each(200 * 1_000_000, 2, False) == 100 * 1_000_000 && reward_each(50 * 1_000_000, 2, False) == 0 && reward_each(0, 0, False) == 0 && reward_each(1_000_000_000, 2, True) == 0 && bounty_each(10, 3) == 3
}

fn draw_down(jury: Jury, guard: Int) -> Jury {
  if jury.drawn || guard <= 0 {
    jury
  } else {
    draw_down(apply_draw(jury), guard - 1)
  }
}

fn selection_holds(all: List<JuryBallot>, kept: List<JuryBallot>, seed: ByteArray) -> Bool {
  let scored = score_all(all, seed)
  let worst = worst_kept(scored, kept)
  list.length(kept) == jury_size && list.all(scored, fn(scored_row) {
    if on_panel(kept, scored_row.row.pkh) { True } else { beats(worst, scored_row) }
  })
}

fn worst_kept(scored: List<Scored>, kept: List<JuryBallot>) -> Scored {
  expect [head, ..tail] = list.filter(scored, fn(scored_row) { on_panel(kept, scored_row.row.pkh) })
  list.foldl(tail, head, fn(scored_row, champ) { if beats(scored_row, champ) { champ } else { scored_row } })
}


