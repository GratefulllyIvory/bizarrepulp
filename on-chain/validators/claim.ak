use aiken/collection/dict
use aiken/collection/list
use aiken/primitive/bytearray.{length}
use accounting.{apply_free_claim}
use cardano/address.{Script}
use cardano/assets.{AssetName, PolicyId, policies}
use cardano/assets
use cardano/transaction.{Input, OutputReference, Transaction}
use link.{between, claim_outputs_ok}
use txutil.{inline, live, lower_time, only_out, only_script, paid, qty, signed}
use types.{ClaimMint, ClaimNode, State}

pub type ClaimAct {
  Insert { claimant: ByteArray }
}

/// Spending a claim node rewrites the predecessor and inserts one key. A second
/// insert of the same key is not strictly between its neighbours.
validator claim(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  spend(datum: Option<ClaimNode>, act: ClaimAct, _self: OutputReference, tx: Transaction) {
    expect Some(node) = datum
    expect live(tx, settings_policy, settings_name)
    let Insert { claimant } = act
    expect signed(tx, claimant) && length(claimant) == 28
    expect between(node.pkh, claimant, node.next_pkh)
    let pin = only_script(tx.inputs, protocol_hash)
    let pout = only_out(tx.outputs, protocol_hash)
    expect before: State = inline(pin.output)
    expect after: State = inline(pout)
    expect after.params == before.params && after.ids == before.ids
    expect after.buckets == apply_free_claim(before.buckets, before.params, lower_time(tx))
    expect qty(tx.mint, before.ids.claim_policy, "N") == 1
    expect claim_outputs_ok(tx.outputs, before.ids.claim_hash, before.ids.claim_policy, node.pkh, claimant, node.next_pkh)
    paid(tx.outputs, claimant, before.ids.pulp_policy, "PULP") == before.params.free_claim_amount
  }

  else(_) {
    fail
  }
}

/// Genesis is one-shot on the bootstrap seed. Insert requires the predecessor as an input.
/// Uniqueness is the ordered node, not the token name.
validator claim_mint(protocol_hash: ByteArray, claim_hash: ByteArray, seed: OutputReference) {
  mint(act: ClaimMint, policy_id: PolicyId, tx: Transaction) {
    when act is {
      ClaimMint.Genesis -> {
        expect has_ref(tx.inputs, seed)
        expect script_count(tx.inputs, claim_hash) == 0
        expect qty(tx.mint, policy_id, "N") == 1
        expect list.length(assets.tokens(tx.mint, policy_id) |> dict.to_pairs()) == 1
        let sentinel = only_out(tx.outputs, claim_hash)
        expect ClaimNode { pkh, next_pkh } = inline(sentinel)
        expect pkh == #"" && next_pkh == #""
        let proto = only_out(tx.outputs, protocol_hash)
        expect State { ids, .. } = inline(proto)
        ids.claim_policy == policy_id && qty(sentinel.value, policy_id, "N") == 1
      }
      ClaimMint.Insert -> {
        expect [got] = policies(tx.mint)
        expect got == policy_id
        expect script_count(tx.inputs, claim_hash) == 1
        qty(tx.mint, policy_id, "N") == 1
      }
    }
  }

  else(_) {
    fail
  }
}

fn script_count(rows: List<Input>, hash: ByteArray) -> Int {
  list.foldl(rows, 0, fn(row, n) { n + if at_in(row, hash) { 1 } else { 0 } })
}

fn at_in(input: Input, hash: ByteArray) -> Bool {
  when input.output.address.payment_credential is {
    Script(got) -> got == hash
    _ -> False
  }
}

fn has_ref(inputs: List<Input>, seed: OutputReference) -> Bool {
  list.any(inputs, fn(input) { input.output_reference == seed })
}
