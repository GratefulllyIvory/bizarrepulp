use aiken/interval.{Finite, is_entirely_after, is_entirely_before}
use cardano/address.{Script, VerificationKey}
use cardano/assets.{ada_policy_id, add, from_lovelace, policies, quantity_of}
use cardano/transaction.{InlineDatum, Input, Output, Transaction}
use protocol_settings

pub fn qty(value, policy, name) -> Int {
  quantity_of(value, policy, name)
}

pub fn lower_time(tx: Transaction) -> Int {
  expect Finite(t) = tx.validity_range.lower_bound.bound_type
  t
}

pub fn after(tx: Transaction, point: Int) -> Bool {
  is_entirely_after(tx.validity_range, point)
}

pub fn before(tx: Transaction, point: Int) -> Bool {
  is_entirely_before(tx.validity_range, point)
}

pub fn signed(tx: Transaction, pkh: ByteArray) -> Bool {
  has_bytes(tx.extra_signatories, pkh)
}

pub fn live(tx: Transaction, policy, name) -> Bool {
  !protocol_settings.read(tx, policy, name).pause_protocol
}

pub fn pays_key(output: Output, pkh: ByteArray) -> Bool {
  when output.address.payment_credential is {
    VerificationKey(hash) -> hash == pkh
    Script(_) -> False
  }
}

pub fn at_script(output: Output, hash: ByteArray) -> Bool {
  when output.address.payment_credential is {
    Script(h) -> h == hash
    VerificationKey(_) -> False
  }
}

pub fn inline(output: Output) -> Data {
  expect InlineDatum(data) = output.datum
  data
}

pub fn paid(outputs: List<Output>, pkh: ByteArray, policy, name) -> Int {
  when outputs is {
    [] -> 0
    [head, ..tail] ->
      paid(tail, pkh, policy, name) + if pays_key(head, pkh) {
        qty(head.value, policy, name)
      } else {
        0
      }
  }
}

pub fn paid_ada(outputs: List<Output>, pkh: ByteArray) -> Int {
  when outputs is {
    [] -> 0
    [head, ..tail] ->
      paid_ada(tail, pkh) + if pays_key(head, pkh) {
        qty(head.value, "", "")
      } else {
        0
      }
  }
}

pub fn only_script(inputs: List<Input>, hash: ByteArray) -> Input {
  expect [found] = filter_script(inputs, hash)
  found
}

pub fn script_outs(outputs: List<Output>, hash: ByteArray) -> List<Output> {
  when outputs is {
    [] -> []
    [head, ..tail] ->
      if at_script(head, hash) {
        [head, ..script_outs(tail, hash)]
      } else {
        script_outs(tail, hash)
      }
  }
}

pub fn only_out(outputs: List<Output>, hash: ByteArray) -> Output {
  expect [found] = script_outs(outputs, hash)
  found
}

/// The non-ADA policy on a script output that holds exactly one token policy.
/// Lovelace is stored under the empty policy and is ignored.
pub fn sole_policy(value) -> ByteArray {
  expect [policy] = drop_ada(policies(value))
  policy
}

pub fn protocol_value(policy, pulp: Int, lovelace: Int) {
  from_lovelace(lovelace)
    |> add(policy, "PULP", pulp)
    |> add(policy, "AUTH", 1)
}

fn filter_script(inputs: List<Input>, hash: ByteArray) -> List<Input> {
  when inputs is {
    [] -> []
    [head, ..tail] ->
      if at_script(head.output, hash) {
        [head, ..filter_script(tail, hash)]
      } else {
        filter_script(tail, hash)
      }
  }
}

fn drop_ada(ids) -> List<ByteArray> {
  when ids is {
    [] -> []
    [head, ..tail] ->
      if head == ada_policy_id {
        drop_ada(tail)
      } else {
        [head, ..drop_ada(tail)]
      }
  }
}

fn has_bytes(xs: List<ByteArray>, x: ByteArray) -> Bool {
  when xs is {
    [] -> False
    [head, ..tail] -> head == x || has_bytes(tail, x)
  }
}
