use cardano/address.{Script}
use accounting.{
  apply_claim, apply_claim_buckets, apply_execute, apply_reclaim_stake,
  apply_release_escrow, apply_remove, precision,
}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Input, Output, OutputReference, Transaction}
use txutil.{after, before, inline, live, only_out, only_script, paid, paid_ada, script_outs, signed, sole_policy}
use types.{Ballot, Position, Proposal, State, Voucher}

pub type Hold {
  Claim
  Remove
}

pub type Close {
  Vote { voter: ByteArray, pulp: Int, yes: Bool }
  Finish
}

pub type Note {
  Take
  Return
}

validator position(protocol_hash: ByteArray, lp_policy: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  spend(datum: Option<Position>, act: Hold, _self: OutputReference, tx: Transaction) {
    expect Some(pos) = datum
    expect live(tx, settings_policy, settings_name) && signed(tx, pos.owner)
    let pin = only_script(tx.inputs, protocol_hash)
    let pout = only_out(tx.outputs, protocol_hash)
    expect before_state: State = inline(pin.output)
    expect after_state: State = inline(pout)
    expect before_state.ids.lp_policy == lp_policy
    when act is {
      Claim -> {
        let owed = apply_claim(before_state.buckets, pos.shares, pos.debt)
        expect after_state.buckets == apply_claim_buckets(before_state.buckets, owed)
        expect after_state.params == before_state.params && after_state.ids == before_state.ids
        let cont = only_out(tx.outputs, before_state.ids.position_hash)
        expect Position { owner, shares, debt } = inline(cont)
        owner == pos.owner && shares == pos.shares && debt == pos.shares * before_state.buckets.acc_reward / precision && paid(tx.outputs, pos.owner, before_state.ids.pulp_policy, "PULP") == owed
      }
      Remove -> {
        let rem = apply_remove(before_state.buckets, pos.shares)
        expect after_state.buckets == rem.buckets
        expect script_outs(tx.outputs, before_state.ids.position_hash) == []
        paid(tx.outputs, pos.owner, before_state.ids.pulp_policy, "PULP") == rem.pulp_out && paid_ada(tx.outputs, pos.owner) >= rem.lovelace_out
      }
    }
  }

  else(_) {
    fail
  }
}

validator proposal(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  spend(datum: Option<Proposal>, act: Close, _self: OutputReference, tx: Transaction) {
    expect Some(prop) = datum
    expect live(tx, settings_policy, settings_name) && !prop.executed
    let pin = only_script(tx.inputs, protocol_hash)
    let pout = only_out(tx.outputs, protocol_hash)
    expect before_state: State = inline(pin.output)
    expect after_state: State = inline(pout)
    let cont = only_out(tx.outputs, before_state.ids.proposal_hash)
    when act is {
      Vote { voter, pulp, yes } -> {
        expect signed(tx, voter)
        expect after_state.buckets.voting_escrow == before_state.buckets.voting_escrow + pulp
        expect Proposal { id, yes: y, no: n, executed, .. } = inline(cont)
        id == prop.id && !executed && y == if yes { prop.yes + pulp } else { prop.yes } && n == if yes { prop.no } else { prop.no + pulp }
      }
      Finish -> {
        let passed = prop.yes > prop.no
        expect after_state == apply_execute(before_state, prop.kind, passed)
        expect Proposal { executed, .. } = inline(cont)
        executed
      }
    }
  }

  else(_) {
    fail
  }
}

validator vote(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  spend(datum: Option<Ballot>, _redeemer: Data, _self: OutputReference, tx: Transaction) {
    expect Some(ballot) = datum
    expect live(tx, settings_policy, settings_name) && signed(tx, ballot.voter)
    let prop = only_script(tx.reference_inputs, proposal_hash(tx, protocol_hash))
    expect Proposal { id, end, .. } = inline(prop.output)
    expect id == ballot.proposal_id && after(tx, end - 1)
    let pin = only_script(tx.inputs, protocol_hash)
    let pout = only_out(tx.outputs, protocol_hash)
    expect before_state: State = inline(pin.output)
    expect after_state: State = inline(pout)
    expect after_state.buckets == apply_release_escrow(before_state.buckets, ballot.pulp)
    expect script_outs(tx.outputs, before_state.ids.vote_hash) == []
    paid(tx.outputs, ballot.voter, before_state.ids.pulp_policy, "PULP") == ballot.pulp
  }

  else(_) {
    fail
  }
}

validator voucher(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  spend(datum: Option<Voucher>, act: Note, self: OutputReference, tx: Transaction) {
    expect Some(note) = datum
    expect live(tx, settings_policy, settings_name)
    let own = own_note(tx, self)
    let policy = pulp_policy(own.value)
    expect script_outs(tx.outputs, script_hash(own)) == []
    when act is {
      Take -> {
        expect signed(tx, note.recipient) && before(tx, note.expire)
        paid(tx.outputs, note.recipient, policy, "PULP") == note.amount
      }
      Return -> {
        expect after(tx, note.expire - 1)
        let pin = only_script(tx.inputs, protocol_hash)
        let pout = only_out(tx.outputs, protocol_hash)
        expect before_state: State = inline(pin.output)
        expect after_state: State = inline(pout)
        expect before_state.ids.pulp_policy == policy
        after_state.buckets == apply_reclaim_stake(before_state.buckets, note.amount)
      }
    }
  }

  else(_) {
    fail
  }
}

fn own_note(tx: Transaction, self: OutputReference) {
  expect Some(found) = find_note(tx.inputs, self)
  found.output
}

fn find_note(inputs: List<Input>, self: OutputReference) -> Option<Input> {
  when inputs is {
    [] -> None
    [head, ..tail] ->
      if head.output_reference == self {
        Some(head)
      } else {
        find_note(tail, self)
      }
  }
}

fn script_hash(output: Output) -> ByteArray {
  expect Script(hash) = output.address.payment_credential
  hash
}

fn pulp_policy(value) -> ByteArray {
  sole_policy(value)
}

fn proposal_hash(tx: Transaction, protocol_hash: ByteArray) -> ByteArray {
  let pin = only_script(tx.inputs, protocol_hash)
  expect state: State = inline(pin.output)
  state.ids.proposal_hash
}
