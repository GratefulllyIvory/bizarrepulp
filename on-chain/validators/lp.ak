use aiken/collection/dict
use cardano/assets.{AssetName, PolicyId, policies}
use cardano/assets
use cardano/transaction.{Transaction}
use txutil.{inline, live, only_out, only_script, qty}
use types.{State}

/// Mints and burns LP tokens. The supply change has to match the protocol buckets.
validator lp(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  mint(_redeemer: Data, policy_id: PolicyId, tx: Transaction) {
    expect live(tx, settings_policy, settings_name)
    let pin = only_script(tx.inputs, protocol_hash)
    let pout = only_out(tx.outputs, protocol_hash)
    expect before: State = inline(pin.output)
    expect after: State = inline(pout)
    expect before.ids == after.ids && before.ids.lp_policy == policy_id
    expect [got] = policies(tx.mint)
    expect got == policy_id
    expect [Pair(name, _amount)] = assets.tokens(tx.mint, policy_id) |> dict.to_pairs()
    expect name == "LP"
    qty(tx.mint, policy_id, "LP") == after.buckets.lp_supply - before.buckets.lp_supply
  }

  else(_) {
    fail
  }
}
