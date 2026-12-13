use accounting.{apply_spent, denom}
use aiken/builtin
use aiken/collection/dict
use aiken/crypto.{blake2b_256}
use aiken/primitive/bytearray.{length}
use cardano/address.{Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/assets
use cardano/transaction.{Input, OutputReference, Transaction}
use sale.{edition_open}
use txutil.{inline, live, lower_time, only_out, only_script, qty, signed, sole_policy}
use jury.{delists}
use types.{Copyright, Game, Proposal, State}

pub type NameParts {
  hash: ByteArray,
  edition: Int,
}

pub type GameAct {
  Expand { max_copies: Int }
  MintEdition
  SetAdult { adult: Bool }
  SetDelisted { delisted: Bool }
  SetTags { tags: Int }
}

pub fn key_name(hash: ByteArray, edition: Int) -> ByteArray {
  let data: Data = NameParts { hash, edition }
  blake2b_256(builtin.serialise_data(data))
}

validator game_nft(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  mint(info: Game, policy_id, tx: Transaction) {
    expect live(tx, settings_policy, settings_name)
    expect signed(tx, info.owner)
    expect length(info.content_hash) == 32 && length(info.royalty_pkh) == 28
    expect !info.delisted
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

validator game(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName, council_pkh: ByteArray) {
  spend(datum: Option<Game>, act: GameAct, self: OutputReference, tx: Transaction) {
    expect Some(before) = datum
    expect live(tx, settings_policy, settings_name) && length(council_pkh) == 28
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
        expect edition_open(before)
        expect after == Game { ..before, minted: before.minted + 1 }
        expect after.minted <= after.max_copies
        let proto = only_script(tx.inputs, protocol_hash)
        expect state: State = inline(proto.output)
        one_token(tx.mint, state.ids.key_policy, key_name(before.content_hash, after.minted))
      }
      SetAdult { adult } -> {
        if adult {
          expect signed(tx, before.owner) || signed(tx, council_pkh)
        } else {
          expect signed(tx, council_pkh)
        }
        after == Game { ..before, adult }
      }
      SetDelisted { delisted } -> {
        expect delisted && !before.delisted
        expect after == Game { ..before, delisted: True }
        let proto = only_script(tx.inputs, protocol_hash)
        expect state: State = inline(proto.output)
        let prop_in = only_script(tx.inputs, state.ids.proposal_hash)
        expect Proposal { id, kind, yes, no, start, end, executed } = inline(prop_in.output)
        expect !executed && lower_time(tx) >= end
        expect Copyright { game_hash, jury, .. } = kind
        expect delists(jury, yes, no)
        expect game_hash == before.content_hash
        let prop_out = only_out(tx.outputs, state.ids.proposal_hash)
        expect Proposal { id: id2, kind: kind2, yes: yes2, no: no2, start: start2, end: end2, executed: done } =
          inline(prop_out)
        done && id2 == id && kind2 == kind && yes2 == yes && no2 == no && start2 == start && end2 == end
      }
      SetTags { tags } -> {
        expect signed(tx, before.owner)
        after == Game { ..before, tags }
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
    expect edition_open(info) && edition_open(next)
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
