use accounting.{apply_spent, denom}
use aiken/builtin
use aiken/collection/dict
use aiken/crypto.{blake2b_256}
use aiken/primitive/bytearray.{length}
use cardano/address.{Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/assets
use cardano/transaction.{Input, OutputReference, Transaction}
use txutil.{inline, live, only_out, only_script, qty, signed, sole_policy}
use types.{Game, State}

pub type NameParts {
  hash: ByteArray,
  edition: Int,
}

pub type GameAct {
  Expand { max_copies: Int }
  MintEdition
}

pub fn key_name(hash: ByteArray, edition: Int) -> ByteArray {
  let data: Data = NameParts { hash, edition }
  blake2b_256(builtin.serialise_data(data))
}

validator game_nft(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  mint(info: Game, policy_id, tx: Transaction) {
    expect live(tx, settings_policy, settings_name)
    expect length(info.content_hash) == 32
    expect info.minted == 0 && info.max_copies > 0 && info.mint_price > 0
    expect info.allow_ada || info.allow_pulp
    let proto = only_script(tx.reference_inputs, protocol_hash)
    expect state: State = inline(proto.output)
    expect info.royalty_bps >= state.params.royalty_min_bps && info.royalty_bps <= state.params.royalty_max_bps
    expect denom(state.params) > 0 && info.mint_price % denom(state.params) == 0
    expect one_token(tx.mint, policy_id, info.content_hash)
    let out = only_out(tx.outputs, state.ids.game_hash)
    expect got: Game = inline(out)
    expect got == info
    qty(out.value, policy_id, info.content_hash) == 1
  }

  else(_) {
    fail
  }
}

validator game(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  spend(datum: Option<Game>, act: GameAct, self: OutputReference, tx: Transaction) {
    expect Some(before) = datum
    expect live(tx, settings_policy, settings_name)
    let own = own_output(tx, self)
    expect Script(hash) = own.address.payment_credential
    let cont = only_out(tx.outputs, hash)
    expect after: Game = inline(cont)
    let nft = nft_policy(own.value, before.content_hash)
    expect qty(cont.value, nft, before.content_hash) == 1
    when act is {
      Expand { max_copies } -> {
        expect signed(tx, before.owner) && max_copies > before.max_copies
        after == Game { ..before, max_copies }
      }
      MintEdition -> {
        expect after == Game { ..before, minted: before.minted + 1 }
        expect after.minted <= after.max_copies
        let proto = only_script(tx.inputs, protocol_hash)
        expect state: State = inline(proto.output)
        one_token(tx.mint, state.ids.key_policy, key_name(before.content_hash, after.minted))
      }
    }
  }

  else(_) {
    fail
  }
}

validator key(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  mint(_redeemer: Data, policy_id, tx: Transaction) {
    expect live(tx, settings_policy, settings_name)
    let pin = only_script(tx.inputs, protocol_hash)
    let pout = only_out(tx.outputs, protocol_hash)
    expect before: State = inline(pin.output)
    expect after: State = inline(pout)
    expect before.ids.key_policy == policy_id
    expect after.ids == before.ids && after.params == before.params
    let gin = only_script(tx.inputs, before.ids.game_hash)
    let gout = only_out(tx.outputs, before.ids.game_hash)
    expect info: Game = inline(gin.output)
    expect next: Game = inline(gout)
    expect next == Game { ..info, minted: info.minted + 1 } && next.minted <= next.max_copies
    expect one_token(tx.mint, policy_id, key_name(info.content_hash, next.minted))
    after.buckets == apply_spent(before.buckets, before.params, info.mint_price).buckets
  }

  else(_) {
    fail
  }
}

fn one_token(mint, policy, name) -> Bool {
  expect [Pair(got, amount)] = assets.tokens(mint, policy) |> dict.to_pairs()
  got == name && amount == 1
}

fn nft_policy(value, name) -> ByteArray {
  let policy = sole_policy(value)
  expect qty(value, policy, name) == 1
  policy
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
