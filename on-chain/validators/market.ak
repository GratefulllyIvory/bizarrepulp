use cardano/address.{Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Input, OutputReference, Transaction}
use game.{key_name}
use txutil.{inline, live, only_script, paid, paid_ada, script_outs, signed}
use types.{Ada, Game, Listing, Pulp, State}

pub type MarketAct {
  Buy { buyer: ByteArray }
  Cancel
}

validator market(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  spend(datum: Option<Listing>, act: MarketAct, _self: OutputReference, tx: Transaction) {
    expect Some(listing) = datum
    expect live(tx, settings_policy, settings_name)
    expect listing.price > 0
    let proto = only_script(tx.reference_inputs, protocol_hash)
    expect state: State = inline(proto.output)
    let name = key_name(listing.game_hash, listing.edition)
    expect script_outs(tx.outputs, state.ids.market_hash) == []
    when act is {
      Cancel -> {
        expect signed(tx, listing.seller)
        paid(tx.outputs, listing.seller, state.ids.key_policy, name) == 1
      }
      Buy { buyer } -> {
        expect signed(tx, buyer) && buyer != listing.seller
        expect paid(tx.outputs, buyer, state.ids.key_policy, name) == 1
        let title = game_with(tx.reference_inputs, state.ids.game_hash, listing.game_hash)
        let rate = if listing.seller == title.owner { 0 } else { title.royalty_bps }
        let royalty = listing.price * rate / 10_000
        let fee = listing.price * state.params.platform_fee_bps / 10_000
        expect royalty >= 0 && fee >= 0 && royalty + fee < listing.price
        let rest = listing.price - royalty - fee
        when listing.currency is {
          Ada -> {
            expect title.allow_ada
            paid_ada(tx.outputs, listing.seller) == rest && paid_ada(tx.outputs, title.royalty_pkh) == royalty && paid_ada(tx.outputs, state.params.platform_pkh) == fee
          }
          Pulp -> {
            expect title.allow_pulp
            paid(tx.outputs, listing.seller, state.ids.pulp_policy, "PULP") == rest && paid(tx.outputs, title.royalty_pkh, state.ids.pulp_policy, "PULP") == royalty && paid(tx.outputs, state.params.platform_pkh, state.ids.pulp_policy, "PULP") == fee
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

fn at_hash(input: Input, hash: ByteArray) -> Bool {
  when input.output.address.payment_credential is {
    Script(h) -> h == hash
    VerificationKey(_) -> False
  }
}
