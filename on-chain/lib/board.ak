use aiken/collection/list
use seats.{initial_registry}
use types.{Board, PayRow}

pub const max_pay_rows = 16

pub fn initial_board() -> Board {
  Board { rows: [], registry: initial_registry(), roll: [] }
}

pub fn append_pay(rows: List<PayRow>, row: PayRow) -> List<PayRow> {
  expect list.length(rows) < max_pay_rows
  expect row.yes == 0 && row.no == 0 && !row.paid && !row.blocked
  expect !list.any(rows, fn(got) { got.id == row.id })
  snoc(rows, row)
}

pub fn add_vote(rows: List<PayRow>, id: Int, pulp: Int, yes: Bool) -> List<PayRow> {
  expect pulp > 0
  expect list.any(rows, fn(row) { row.id == id && !row.paid })
  list.map(rows, fn(row) {
    if row.id == id {
      if yes {
        PayRow { ..row, yes: row.yes + pulp }
      } else {
        PayRow { ..row, no: row.no + pulp }
      }
    } else {
      row
    }
  })
}

pub fn mark_paid(rows: List<PayRow>, id: Int) -> List<PayRow> {
  expect list.any(rows, fn(row) { row.id == id && !row.paid && !row.blocked && row.yes > row.no })
  list.map(rows, fn(row) { if row.id == id { PayRow { ..row, paid: True } } else { row } })
}

pub fn set_blocked(rows: List<PayRow>, id: Int, blocked: Bool) -> List<PayRow> {
  expect list.any(rows, fn(row) { row.id == id && !row.paid })
  list.map(rows, fn(row) { if row.id == id { PayRow { ..row, blocked } } else { row } })
}

/// Highest positive delta that still fits in the unused cap.
/// Tie-break: larger yes, then smaller id. A row bigger than the cap is skipped.
pub fn pay_is_next(rows: List<PayRow>, id: Int, remaining: Int) -> Bool {
  when find_row(rows, id) is {
    None -> False
    Some(row) -> fits(row, remaining) && list.all(rows, fn(other) {
      other.id == id || !fits(other, remaining) || !beats(other, row)
    })
  }
}

pub fn row_by(rows: List<PayRow>, id: Int) -> PayRow {
  expect Some(row) = find_row(rows, id)
  row
}

fn fits(row: PayRow, remaining: Int) -> Bool {
  !row.paid && !row.blocked && row.yes > row.no && row.pulp >= 0 && row.lovelace >= 0 && (row.pulp > 0 || row.lovelace > 0) && row.pulp <= remaining
}

fn beats(left: PayRow, right: PayRow) -> Bool {
  let dl = left.yes - left.no
  let dr = right.yes - right.no
  dl > dr || (dl == dr && left.yes > right.yes) || (dl == dr && left.yes == right.yes && left.id < right.id)
}

fn find_row(rows: List<PayRow>, id: Int) -> Option<PayRow> {
  when rows is {
    [] -> None
    [head, ..tail] -> if head.id == id { Some(head) } else { find_row(tail, id) }
  }
}

fn snoc(rows: List<PayRow>, row: PayRow) -> List<PayRow> {
  when rows is {
    [] -> [row]
    [head, ..tail] -> [head, ..snoc(tail, row)]
  }
}

fn sample(id: Int, yes: Int, no: Int, pulp: Int) -> PayRow {
  PayRow { id, recipient: #"aa", pulp, lovelace: 0, yes, no, paid: False, blocked: False }
}

test lower_delta_pay_is_rejected_while_a_higher_one_fits() fail {
  let rows = [sample(1, 10, 3, 100), sample(2, 9, 1, 100)]
  expect pay_is_next(rows, 1, 1_000)
}

test higher_delta_pay_is_the_one_that_fits() {
  let rows = [sample(1, 10, 3, 100), sample(2, 9, 1, 100)]
  pay_is_next(rows, 2, 1_000) && !pay_is_next(rows, 1, 1_000)
}

test oversized_row_is_skipped() {
  let rows = [sample(1, 20, 0, 500), sample(2, 5, 0, 100)]
  pay_is_next(rows, 2, 100) && !pay_is_next(rows, 1, 100)
}

test seventeenth_pay_is_rejected() fail {
  let full = list.map(list.range(0, 15), fn(id) { sample(id, 0, 0, 1) })
  expect append_pay(full, sample(16, 0, 0, 1)) == full
}

test tie_prefers_the_larger_yes_then_the_smaller_id() {
  let rows = [sample(4, 5, 1, 10), sample(2, 6, 2, 10), sample(3, 6, 2, 10)]
  pay_is_next(rows, 2, 100) && !pay_is_next(rows, 3, 100) && !pay_is_next(rows, 4, 100)
}
