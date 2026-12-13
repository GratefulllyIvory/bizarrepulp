use aiken/primitive/bytearray.{length}
use cardano/address.{Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Input, OutputReference, Transaction}
use txutil.{inline, live, only_out, only_script, qty}
use types.{State}

/// The pay board and the lottery registry. The protocol spend authorises the next datum.
/// This script only refuses a spend that does not also spend the protocol output,
/// and it keeps the BOARD token on the continuing output.
///
/// `council_pkh` is one 28-byte council payment-key hash. The protocol actions
/// that need the council (operate, the ops cap, migrate, and blocking a pay row)
/// require it as a signer. A later council of several signers is a new script.
validator board(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName, council_pkh: ByteArray) {
  spend(_datum: Option<Data>, _redeemer: Data, self: OutputReference, tx: Transaction) {
    expect live(tx, settings_policy, settings_name) && length(council_pkh) == 28
    let pin = only_script(tx.inputs, protocol_hash)
    expect state: State = inline(pin.output)
    let own = own_output(tx, self)
    expect Script(hash) = own.address.payment_credential
    let cont = only_out(tx.outputs, hash)
    expect qty(own.value, state.ids.pulp_policy, "BOARD") == 1
    expect qty(cont.value, state.ids.pulp_policy, "BOARD") == 1
    qty(own.value, "", "") == qty(cont.value, "", "")
  }

  else(_) {
    fail
  }
}

fn own_output(tx: Transaction, self: OutputReference) {
  expect Some(found) = find_out(tx.inputs, self)
  found.output
}

fn find_out(inputs: List<Input>, self: OutputReference) -> Option<Input> {
  when inputs is {
    [] -> None
    [head, ..tail] ->
      if head.output_reference == self {
        Some(head)
      } else {
        find_out(tail, self)
      }
  }
}
