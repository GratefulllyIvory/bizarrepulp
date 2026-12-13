use aiken/collection/list
use aiken/collection/pairs
use aiken/primitive/bytearray.{length}
use accounting.{
  apply_claim, apply_claim_buckets, apply_jury_withdraw, apply_reclaim_stake, apply_release_escrow, apply_remove,
  precision,
}
use cardano/address.{Script}
use cardano/assets.{AssetName, PolicyId, policies}
use cardano/transaction.{Input, Output, OutputReference, Spend, Transaction}
use jury.{after_cast, after_commit, after_draw, after_reveal, after_seal, after_withdraw, board_roll, bounty_each, referenced_owner, voters_of}
use link.{between, vote_outputs_ok, vote_sentinel_ok}
use txutil.{after, before, inline, live, lower_time, only_out, only_script, paid, paid_ada, qty, script_outs, signed, sole_policy}
use types.{Action, Copyright, Execute, Migrate, Position, Proposal, Replenish, SettleReplenish, State, VoteMint, VoteNode, Voucher}

pub type Hold {
  Claim
  Remove
}

pub type Close {
  Vote { voter: ByteArray, pulp: Int, yes: Bool }
  Finish
  CommitJury { juror: ByteArray, commitment: ByteArray }
  SealJury
  RevealJury { juror: ByteArray, salt: ByteArray }
  DrawJury
  CastJury { juror: ByteArray, yes: Bool }
  WithdrawJury { juror: ByteArray }
}

pub type Note {
  Take
  Return
}

pub type VoteAct {
  Cast { voter: ByteArray, pulp: Int, yes: Bool }
  Reclaim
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
    expect live(tx, settings_policy, settings_name)
    let pin = only_script(tx.inputs, protocol_hash)
    expect before_state: State = inline(pin.output)
    let now = lower_time(tx)
    when act is {
      Vote { voter, pulp, yes } -> {
        expect !prop.executed
        let cont = only_out(tx.outputs, before_state.ids.proposal_hash)
        let pout = only_out(tx.outputs, protocol_hash)
        expect after_state: State = inline(pout)
        expect when prop.kind is {
          Copyright { .. } -> False
          _ -> True
        }
        expect signed(tx, voter) && length(voter) == 28
        expect after_state.buckets.voting_escrow == before_state.buckets.voting_escrow + pulp
        expect after_state.params == before_state.params && after_state.ids == before_state.ids
        expect Proposal { id, yes: y, no: n, executed, .. } = inline(cont)
        expect id == prop.id && !executed && now < prop.end + 1000
        expect y == if yes { prop.yes + pulp } else { prop.yes } && n == if yes { prop.no } else { prop.no + pulp }
        let spent = only_script(tx.inputs, before_state.ids.vote_hash)
        expect VoteNode { proposal_id: pid, pkh: pred, next_pkh, pulp: pred_pulp, yes: pred_yes } =
          inline(spent.output)
        expect pid == prop.id && between(pred, voter, next_pkh)
        expect qty(tx.mint, before_state.ids.vote_policy, "V") == 1
        vote_outputs_ok(
          tx.outputs,
          before_state.ids.vote_hash,
          before_state.ids.vote_policy,
          prop.id,
          pred,
          pred_pulp,
          pred_yes,
          voter,
          next_pkh,
          pulp,
          yes,
        )
      }
      Finish -> {
        // The govern lane recomputes the buckets. This script only checks the
        // clock and that the protocol spend is the matching close.
        expect !prop.executed && now >= prop.end
        expect Some(raw) = pairs.get_first(tx.redeemers, Spend(pin.output_reference))
        expect act: Action = raw
        when prop.kind is {
          Replenish { .. } -> {
            expect before_state.buckets.replenish_end == prop.end
            act == SettleReplenish
          }
          Migrate { .. } -> act == Execute
          Copyright { .. } -> {
            expect act == Execute
            let cont = only_out(tx.outputs, before_state.ids.proposal_hash)
            expect Proposal { id, yes, no, start, end, executed, .. } = inline(cont)
            id == prop.id && yes == prop.yes && no == prop.no && start == prop.start && end == prop.end && executed
          }
          _ -> {
            expect act == Execute
            let cont = only_out(tx.outputs, before_state.ids.proposal_hash)
            expect Proposal { id, kind, yes, no, start, end, executed } = inline(cont)
            id == prop.id && kind == prop.kind && yes == prop.yes && no == prop.no && start == prop.start && end == prop.end && executed
          }
        }
      }
      CommitJury { juror, commitment } -> {
        expect !prop.executed && signed(tx, juror)
        let cont = only_out(tx.outputs, before_state.ids.proposal_hash)
        let board = only_script(tx.inputs, before_state.ids.board_hash)
        expect Copyright { game_hash, .. } = prop.kind
        let owner = referenced_owner(tx.reference_inputs, before_state.ids.game_hash, before_state.ids.game_policy, game_hash)
        inline(cont) == after_commit(prop, juror, commitment, board_roll(board.output), owner, now)
      }
      SealJury -> {
        expect !prop.executed
        let cont = only_out(tx.outputs, before_state.ids.proposal_hash)
        inline(cont) == after_seal(prop, now)
      }
      RevealJury { juror, salt } -> {
        expect !prop.executed && signed(tx, juror)
        let cont = only_out(tx.outputs, before_state.ids.proposal_hash)
        inline(cont) == after_reveal(prop, juror, salt, now)
      }
      DrawJury -> {
        expect !prop.executed
        let cont = only_out(tx.outputs, before_state.ids.proposal_hash)
        inline(cont) == after_draw(prop, now)
      }
      CastJury { juror, yes } -> {
        expect !prop.executed && signed(tx, juror)
        let cont = only_out(tx.outputs, before_state.ids.proposal_hash)
        inline(cont) == after_cast(prop, juror, yes, now)
      }
      WithdrawJury { juror } -> {
        expect prop.executed && signed(tx, juror)
        let cont = only_out(tx.outputs, before_state.ids.proposal_hash)
        let pout = only_out(tx.outputs, protocol_hash)
        expect after_state: State = inline(pout)
        expect Copyright { jury, .. } = prop.kind
        let share = bounty_each(jury.bounty, voters_of(jury))
        expect inline(cont) == after_withdraw(prop, juror)
        after_state ==
          State { ..before_state, buckets: apply_jury_withdraw(before_state.buckets, jury.reward_each, share) }
      }
    }
  }

  else(_) {
    fail
  }
}

/// One vote node per voter per proposal. The head sentinel is minted when the proposal opens.
validator vote(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  spend(datum: Option<VoteNode>, act: VoteAct, _self: OutputReference, tx: Transaction) {
    expect Some(node) = datum
    expect live(tx, settings_policy, settings_name)
    let pin = only_script(tx.inputs, protocol_hash)
    let pout = only_out(tx.outputs, protocol_hash)
    expect before_state: State = inline(pin.output)
    expect after_state: State = inline(pout)
    when act is {
      Cast { voter, pulp, yes } -> {
        expect signed(tx, voter) && length(voter) == 28
        expect between(node.pkh, voter, node.next_pkh)
        expect node.proposal_id >= 0
        expect after_state.buckets.voting_escrow == before_state.buckets.voting_escrow + pulp
        expect qty(tx.mint, before_state.ids.vote_policy, "V") == 1
        vote_outputs_ok(
          tx.outputs,
          before_state.ids.vote_hash,
          before_state.ids.vote_policy,
          node.proposal_id,
          node.pkh,
          node.pulp,
          node.yes,
          voter,
          node.next_pkh,
          pulp,
          yes,
        )
      }
      Reclaim -> {
        expect signed(tx, node.pkh) && length(node.pkh) == 28
        expect script_outs(tx.outputs, before_state.ids.vote_hash) == []
        expect qty(tx.mint, before_state.ids.vote_policy, "V") == -1
        let prop = only_script(tx.reference_inputs, before_state.ids.proposal_hash)
        expect Proposal { id, end, .. } = inline(prop.output)
        expect id == node.proposal_id && lower_time(tx) >= end
        expect after_state.buckets == apply_release_escrow(before_state.buckets, node.pulp)
        paid(tx.outputs, node.pkh, before_state.ids.pulp_policy, "PULP") == node.pulp
      }
    }
  }

  else(_) {
    fail
  }
}

validator vote_mint(protocol_hash: ByteArray, vote_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  mint(act: VoteMint, policy_id: PolicyId, tx: Transaction) {
    expect live(tx, settings_policy, settings_name)
    expect [got] = policies(tx.mint)
    expect got == policy_id
    let pin = only_script(tx.inputs, protocol_hash)
    let pout = only_out(tx.outputs, protocol_hash)
    expect before_state: State = inline(pin.output)
    expect after_state: State = inline(pout)
    expect before_state.ids.vote_policy == policy_id
    when act is {
      VoteMint.Open -> {
        expect script_count(tx.inputs, vote_hash) == 0
        expect qty(tx.mint, policy_id, "V") == 1
        expect after_state.buckets.next_proposal == before_state.buckets.next_proposal + 1
        vote_sentinel_ok(tx.outputs, vote_hash, policy_id, before_state.buckets.next_proposal)
      }
      VoteMint.Cast -> {
        expect script_count(tx.inputs, vote_hash) == 1
        qty(tx.mint, policy_id, "V") == 1
      }
      VoteMint.Reclaim -> {
        expect script_count(tx.inputs, vote_hash) == 1
        expect script_outs(tx.outputs, vote_hash) == []
        qty(tx.mint, policy_id, "V") == -1
      }
    }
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
    expect script_count(tx.inputs, script_hash(own)) == 1
    expect qty(own.value, policy, "PULP") == note.amount
    expect script_outs(tx.outputs, script_hash(own)) == []
    when act is {
      Take -> {
        expect signed(tx, note.recipient) && before(tx, note.expire)
        let proto = only_script(tx.reference_inputs, protocol_hash)
        expect state: State = inline(proto.output)
        expect script_count(tx.inputs, state.ids.market_hash) == 0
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

fn script_count(rows: List<Input>, hash: ByteArray) -> Int {
  list.foldl(rows, 0, fn(row, n) { n + if at_in(row, hash) { 1 } else { 0 } })
}

fn at_in(input: Input, hash: ByteArray) -> Bool {
  when input.output.address.payment_credential is {
    Script(got) -> got == hash
    _ -> False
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
