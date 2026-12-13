use aiken/primitive/bytearray.{length}
use cardano/address.{Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Input, OutputReference, Transaction}
use game.{key_name}
use sale.{edition_open, sale_amounts}
use txutil.{inline, live, only_script, paid, paid_ada, qty, script_outs, signed}
use types.{Ada, Game, Listing, Pulp, State}

pub type MarketAct {
  Buy { buyer: ByteArray }
  Cancel
}

/// `council_pkh` is one council payment-key hash. This pass requires that
/// 28-byte hash in the extra signatories wherever a council action is taken.
/// A later council of several signers is a new script, not a native-script hash
/// in this parameter.
validator market(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName, council_pkh: ByteArray) {
  spend(datum: Option<Listing>, act: MarketAct, self: OutputReference, tx: Transaction) {
    expect Some(listing) = datum
    expect live(tx, settings_policy, settings_name) && length(council_pkh) == 28
    expect listing.price > 0
    let proto = only_script(tx.reference_inputs, protocol_hash)
    expect state: State = inline(proto.output)
    let name = key_name(listing.game_hash, listing.edition)
    let own = own_output(tx, self)
    expect Script(market_hash) = own.address.payment_credential
    // The payment check sums every output to a key. A second listing in this
    // transaction would treat one payment as enough for both sales.
    expect qty(own.value, state.ids.key_policy, name) == 1
    expect script_outs(tx.outputs, state.ids.market_hash) == []
    when act is {
      Cancel -> {
        expect signed(tx, listing.seller)
        paid(tx.outputs, listing.seller, state.ids.key_policy, name) == 1
      }
      Buy { buyer } -> {
        expect input_count(tx.inputs, market_hash) == 1
        expect input_count(tx.inputs, state.ids.voucher_hash) == 0
        expect signed(tx, buyer) && buyer != listing.seller
        expect paid(tx.outputs, buyer, state.ids.key_policy, name) == 1
        let title = game_with(tx.reference_inputs, state.ids.game_hash, listing.game_hash)
        expect edition_open(title)
        let amounts =
          sale_amounts(
            listing.seller,
            title.owner,
            title.royalty_pkh,
            state.params.platform_pkh,
            listing.price,
            title.royalty_bps,
            state.params.platform_fee_bps,
          )
        when listing.currency is {
          Ada -> {
            expect title.allow_ada
            expect paid_ada(tx.outputs, listing.seller) == amounts.seller
            expect title.royalty_pkh == listing.seller || paid_ada(tx.outputs, title.royalty_pkh) == amounts.royalty
            state.params.platform_pkh == listing.seller || state.params.platform_pkh == title.royalty_pkh || paid_ada(tx.outputs, state.params.platform_pkh) == amounts.platform
          }
          Pulp -> {
            expect title.allow_pulp
            expect paid(tx.outputs, listing.seller, state.ids.pulp_policy, "PULP") == amounts.seller
            expect title.royalty_pkh == listing.seller || paid(tx.outputs, title.royalty_pkh, state.ids.pulp_policy, "PULP") == amounts.royalty
            state.params.platform_pkh == listing.seller || state.params.platform_pkh == title.royalty_pkh || paid(tx.outputs, state.params.platform_pkh, state.ids.pulp_policy, "PULP") == amounts.platform
          }
        }
      }
    }
  }

  else(_) {
    fail
  }
}

fn game_with(inputs: List<Input>, game_hash: ByteArray, content: ByteArray) -> Game {
  when inputs is {
    [] -> fail
    [head, ..tail] ->
      if at_hash(head, game_hash) {
        expect info: Game = inline(head.output)
        if info.content_hash == content {
          info
        } else {
          game_with(tail, game_hash, content)
        }
      } else {
        game_with(tail, game_hash, content)
      }
  }
}

fn own_output(tx: Transaction, self: OutputReference) {
  expect Some(found) = find_out(tx.inputs, self)
  found.output
}

fn find_out(inputs: List<Input>, self: OutputReference) {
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

fn input_count(inputs: List<Input>, hash: ByteArray) -> Int {
  when inputs is {
    [] -> 0
    [head, ..tail] -> input_count(tail, hash) + if at_hash(head, hash) { 1 } else { 0 }
  }
}

fn at_hash(input: Input, hash: ByteArray) -> Bool {
  when input.output.address.payment_credential is {
    Script(h) -> h == hash
    VerificationKey(_) -> False
  }
}
