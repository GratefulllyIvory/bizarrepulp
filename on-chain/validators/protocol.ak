use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use aiken/primitive/bytearray.{length}
use accounting.{
  ada_accounted, apply_add, apply_annual, apply_buy, apply_claim, apply_claim_buckets,
  apply_close_quarter, apply_escrow, apply_execute, apply_execute_drawn, apply_free_claim, apply_fund_dao,
  apply_jury_withdraw, apply_reclaim_stake, apply_release_escrow, apply_release_idle, apply_remove, apply_replenish_settle, apply_seed,
  apply_spent, apply_swap_ada, apply_swap_pulp, bid_from_open, copyright_bond, copyright_ms,
  council_opens, dao_max_bps, initial_buckets, initial_params, note_council, pick_replenish, platform_juror_pay, precision, ReplenishBid,
  pulp_total, replenish_covers_claim, replenish_ids_ok, replenish_open_buckets, replenish_output_ok,
  shares_for, supply,
}
use board.{add_vote, append_pay, initial_board, mark_paid, pay_is_next, set_blocked}
use cardano/address.{Credential, Script}
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/assets.{AssetName, PolicyId, policies}
use cardano/assets
use cardano/transaction.{Input, Output, OutputReference, Spend, Transaction, Withdraw as RewardWithdraw}
use jury.{
  after_cast, after_commit, after_draw, after_reveal, after_seal, after_withdraw, bond_to_opener, bounty_each,
  decision_passed, delists, empty_jury, join_roll, jury_size, leave_roll, open_pay, referenced_owner,
  voters_of,
}
use link.{between, claim_outputs_ok, vote_outputs_ok, vote_sentinel_ok}
use sale.{buyer_allowed}
use seats.{
  apply_attach, apply_commit, apply_fill, apply_leave, apply_reveal, apply_withdraw, bond,
  commit_hash, seal_registry, shows_pool, slot_at, stake_payouts,
}
use txutil.{at_script, inline, live, lower_time, only_out, only_script, paid, paid_ada, pays_key, qty, script_outs, signed}
use types.{
  Action, AddLiquidity, Annual, Attest, AttachPay, Birth, Block, Board, Buckets, Buy, CastJury, CastVote,
  ClaimNode, ClaimRewards, CloseQuarter, Commit, CommitJury, Copyright, DrawJury, Execute, Fill, FreeClaim, FundDao,
  Filled, Game, Ids, IssueStake, JoinJury, Jury, Kind, Leave, LeaveJury, Migrate, OpenProposal, Operate, Params, Pay,
  PayRow, Position, Proposal, ReceiveSpent, ReclaimStake, ReclaimVote, Redraw, ReleaseIdle, RemoveLiquidity, Replenish, Reveal, RevealJury,
  SealJury, Seed, SetOpsCap, SettleReplenish, State, SwapAda, SwapPulp, VoteNode, Voucher, Withdraw, WithdrawJury,
}

validator bootstrap(
  seed: OutputReference,
  protocol_hash: ByteArray,
  position_hash: ByteArray,
  proposal_hash: ByteArray,
  game_hash: ByteArray,
  market_hash: ByteArray,
  voucher_hash: ByteArray,
  vote_hash: ByteArray,
  lp_policy: ByteArray,
  key_policy: ByteArray,
  game_policy: ByteArray,
  claim_hash: ByteArray,
  claim_policy: ByteArray,
  board_hash: ByteArray,
  vote_policy: ByteArray,
  pool_stake: ByteArray,
  govern_stake: ByteArray,
  jury_stake: ByteArray,
  seat_stake: ByteArray,
  execute_stake: ByteArray,
  cycle_stake: ByteArray,
  pay_stake: ByteArray,
  open_stake: ByteArray,
  settings_policy: PolicyId,
  settings_name: AssetName,
) {
  mint(birth: Birth, policy_id: PolicyId, tx: Transaction) {
    expect live(tx, settings_policy, settings_name)
    expect list_has_ref(tx.inputs, seed)
    expect genesis_mint(tx.mint, policy_id, claim_policy)
    expect birth.quarter_ms > 0 && birth.year_ms > 0 && birth.stake_window_ms > 0
    expect birth.claim_sunset > birth.genesis
    expect length(birth.purchasable_pkh) == 28 && length(birth.platform_pkh) == 28
    let out = only_out(tx.outputs, protocol_hash)
    expect State { ids, params, buckets } = inline(out)
    expect ids ==
      Ids {
        pulp_policy: policy_id,
        lp_policy,
        position_hash,
        proposal_hash,
        game_hash,
        key_policy,
        game_policy,
        market_hash,
        voucher_hash,
        vote_hash,
        claim_hash,
        claim_policy,
        board_hash,
        vote_policy,
        pool_stake,
        govern_stake,
        jury_stake,
        seat_stake,
        execute_stake,
        cycle_stake,
        pay_stake,
        open_stake,
      }
    expect params ==
      initial_params(
        birth.purchasable_pkh,
        birth.platform_pkh,
        birth.quarter_ms,
        birth.year_ms,
        birth.stake_window_ms,
        birth.claim_sunset,
      )
    expect buckets == initial_buckets(birth.genesis)
    let board = only_out(tx.outputs, board_hash)
    expect inline(board) == initial_board()
    expect qty(board.value, policy_id, "BOARD") == 1
    let sentinel = only_out(tx.outputs, claim_hash)
    expect ClaimNode { pkh, next_pkh } = inline(sentinel)
    expect pkh == #"" && next_pkh == #"" && qty(sentinel.value, claim_policy, "N") == 1
    qty(out.value, policy_id, "PULP") == pulp_total(buckets) && qty(out.value, policy_id, "AUTH") == 1
  }

  else(_) {
    fail
  }
}

validator protocol(settings_policy: PolicyId, settings_name: AssetName, council_pkh: ByteArray) {
  spend(_datum: Option<Data>, action: Action, self: OutputReference, tx: Transaction) {
    expect live(tx, settings_policy, settings_name)
    expect length(council_pkh) == 28
    let own_in = only_self(tx, self)
    expect state: State = inline(own_in)
    let stake = stake_for(action, state.ids)
    expect length(stake) == 28
    expect withdrew_zero(tx, stake)
    withdraw_action(tx, stake) == action
  }

  else(_) {
    fail
  }
}

fn enforce_pool(tx: Transaction, action: Action, own_in: Output, hash: ByteArray, state: State) -> Bool {
  let now = lower_time(tx)
  let policy = state.ids.pulp_policy
  let Pair(board_before, board_after) = load_board(tx, state)
  when action is {
    FreeClaim { claimant } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect signed(tx, claimant) && length(claimant) == 28
      expect next == State { ..state, buckets: apply_free_claim(state.buckets, state.params, now) }
      expect valued(own_in, cont, state, next, policy) && board_after == board_before
      let spent = only_script(tx.inputs, state.ids.claim_hash)
      expect ClaimNode { pkh: pred, next_pkh } = inline(spent.output)
      expect between(pred, claimant, next_pkh)
      expect qty(spent.output.value, state.ids.claim_policy, "N") == 1
      expect qty(tx.mint, state.ids.claim_policy, "N") == 1
      expect claim_outputs_ok(tx.outputs, state.ids.claim_hash, state.ids.claim_policy, pred, claimant, next_pkh)
      paid(tx.outputs, claimant, policy, "PULP") == state.params.free_claim_amount
    }
    Buy { pulp, buyer } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect signed(tx, buyer) && buyer_allowed(buyer, state.params.purchasable_pkh)
      let buy = apply_buy(state.buckets, state.params, pulp)
      expect next == State { ..state, buckets: buy.buckets }
      expect valued(own_in, cont, state, next, policy) && board_after == board_before
      paid(tx.outputs, buyer, policy, "PULP") == pulp && paid_ada(tx.outputs, state.params.purchasable_pkh) == buy.to_payee
    }
    ReceiveSpent { pulp } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect next == State { ..state, buckets: apply_spent(state.buckets, state.params, pulp).buckets }
      valued(own_in, cont, state, next, policy) && board_after == board_before
    }
    Seed -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      let seeded = apply_seed(state.buckets, state.params)
      expect next == State { ..state, buckets: seeded }
      expect qty(tx.mint, state.ids.lp_policy, "LP") == 0
      expect script_count(tx.outputs, state.ids.position_hash) == 0
      valued(own_in, cont, state, next, policy) && board_after == board_before
    }
    SwapAda { lovelace, trader } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect signed(tx, trader)
      let swap = apply_swap_ada(state.buckets, lovelace)
      expect next == State { ..state, buckets: swap.buckets }
      expect valued(own_in, cont, state, next, policy) && board_after == board_before
      paid(tx.outputs, trader, policy, "PULP") == swap.pulp_out
    }
    SwapPulp { pulp, trader } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect signed(tx, trader)
      let swap = apply_swap_pulp(state.buckets, pulp)
      expect next == State { ..state, buckets: swap.buckets }
      expect valued(own_in, cont, state, next, policy) && board_after == board_before
      paid_ada(tx.outputs, trader) >= swap.lovelace_out
    }
    AddLiquidity { lovelace, pulp, provider } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect signed(tx, provider)
      let shares = shares_for(state.buckets, lovelace)
      expect next == State { ..state, buckets: apply_add(state.buckets, lovelace, pulp) }
      expect qty(tx.mint, state.ids.lp_policy, "LP") == shares
      let pos = only_out(tx.outputs, state.ids.position_hash)
      expect Position { owner, shares: got, debt } = inline(pos)
      expect owner == provider && got == shares && debt == shares * state.buckets.acc_reward / precision
      expect qty(pos.value, state.ids.lp_policy, "LP") == shares
      valued(own_in, cont, state, next, policy) && board_after == board_before
    }
    RemoveLiquidity { shares, provider } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect signed(tx, provider)
      let rem = apply_remove(state.buckets, shares)
      expect next == State { ..state, buckets: rem.buckets }
      expect qty(tx.mint, state.ids.lp_policy, "LP") == -shares
      expect script_count(tx.outputs, state.ids.position_hash) == 0
      expect valued(own_in, cont, state, next, policy) && board_after == board_before
      paid(tx.outputs, provider, policy, "PULP") == rem.pulp_out && paid_ada(tx.outputs, provider) >= rem.lovelace_out
    }
    ClaimRewards { shares } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      let pos_in = only_script(tx.inputs, state.ids.position_hash)
      expect Position { owner, shares: held, debt } = inline(pos_in.output)
      expect held == shares && signed(tx, owner)
      let owed = apply_claim(state.buckets, shares, debt)
      expect next == State { ..state, buckets: apply_claim_buckets(state.buckets, owed) }
      let pos_out = only_out(tx.outputs, state.ids.position_hash)
      expect Position { owner: owner2, shares: shares2, debt: debt2 } = inline(pos_out)
      expect owner2 == owner && shares2 == shares
      expect debt2 == shares * state.buckets.acc_reward / precision
      expect qty(pos_out.value, state.ids.lp_policy, "LP") == shares
      expect valued(own_in, cont, state, next, policy) && board_after == board_before
      paid(tx.outputs, owner, policy, "PULP") == owed
    }
    _ -> fail
  }
}

fn enforce_open(tx: Transaction, action: Action, own_in: Output, hash: ByteArray, state: State, council_pkh: ByteArray) -> Bool {
  let now = lower_time(tx)
  let policy = state.ids.pulp_policy
  let Pair(board_before, board_after) = load_board(tx, state)
  when action is {
    OpenProposal { kind } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      let prop = only_out(tx.outputs, state.ids.proposal_hash)
      expect Proposal { id, kind: got, yes, no, start, end, executed } = inline(prop)
      expect id == state.buckets.next_proposal && got == kind && yes == 0 && no == 0 && near(start, now) && end == proposal_end(kind, start, state.params.quarter_ms, state.buckets) && !executed
      let opened = opened_buckets(state.buckets, kind, start, end, now)
      let buckets = if council_opens(kind) { note_council(opened, now) } else { opened }
      expect next == State { ..state, buckets }
      expect copyright_open_ok(tx, state, kind)
      expect !council_opens(kind) || signed(tx, council_pkh)
      expect when kind is {
        Copyright { .. } -> qty(tx.mint, state.ids.vote_policy, "V") == 0
        _ -> vote_sentinel_ok(tx.outputs, state.ids.vote_hash, state.ids.vote_policy, id) && qty(tx.mint, state.ids.vote_policy, "V") == 1
      }
      expect valued(own_in, cont, state, next, policy)
      board_after == opened_board(board_before, id, kind)
    }
    _ -> fail
  }
}

fn enforce_govern(tx: Transaction, action: Action, own_in: Output, hash: ByteArray, state: State) -> Bool {
  let now = lower_time(tx)
  let policy = state.ids.pulp_policy
  let Pair(board_before, board_after) = load_board(tx, state)
  when action is {
    CastVote { proposal_id, voter, pulp, yes } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect signed(tx, voter) && length(voter) == 28
      expect next == State { ..state, buckets: apply_escrow(state.buckets, pulp) }
      let before = only_script(tx.inputs, state.ids.proposal_hash)
      let after = only_out(tx.outputs, state.ids.proposal_hash)
      expect Proposal { id, kind, yes: yes0, no: no0, start, end, executed } = inline(before.output)
      expect when kind is {
        Copyright { .. } -> False
        _ -> True
      }
      expect id == proposal_id && !executed && now < end + 1000
      let yes1 = if yes { yes0 + pulp } else { yes0 }
      let no1 = if yes { no0 } else { no0 + pulp }
      expect inline(after) == Proposal { id, kind, yes: yes1, no: no1, start, end, executed }
      let spent = only_script(tx.inputs, state.ids.vote_hash)
      expect VoteNode { proposal_id: pid, pkh: pred, next_pkh, pulp: pred_pulp, yes: pred_yes } =
        inline(spent.output)
      expect pid == id && between(pred, voter, next_pkh)
      expect qty(tx.mint, state.ids.vote_policy, "V") == 1
      expect vote_outputs_ok(tx.outputs, state.ids.vote_hash, state.ids.vote_policy, id, pred, pred_pulp, pred_yes, voter, next_pkh, pulp, yes)
      expect valued(own_in, cont, state, next, policy)
      board_after == voted_board(board_before, id, kind, pulp, yes)
    }
    ReclaimVote { proposal_id, voter } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect signed(tx, voter)
      let spent = only_script(tx.inputs, state.ids.vote_hash)
      expect VoteNode { proposal_id: pid, pkh, pulp, .. } = inline(spent.output)
      expect pid == proposal_id && pkh == voter && length(pkh) == 28
      expect script_outs(tx.outputs, state.ids.vote_hash) == []
      expect qty(tx.mint, state.ids.vote_policy, "V") == -1
      let prop = only_script(tx.reference_inputs, state.ids.proposal_hash)
      expect Proposal { id, end, .. } = inline(prop.output)
      expect id == proposal_id && now >= end
      expect next == State { ..state, buckets: apply_release_escrow(state.buckets, pulp) }
      expect valued(own_in, cont, state, next, policy) && board_after == board_before
      paid(tx.outputs, voter, policy, "PULP") == pulp
    }
    _ -> fail
  }
}

fn enforce_execute(tx: Transaction, action: Action, own_in: Output, hash: ByteArray, state: State, council_pkh: ByteArray) -> Bool {
  let now = lower_time(tx)
  let policy = state.ids.pulp_policy
  when action is {
    Execute -> {
      let before = only_script(tx.inputs, state.ids.proposal_hash)
      expect Proposal { id, kind, yes, no, start, end, executed } = inline(before.output)
      expect !executed && now >= end
      expect when kind is {
        Replenish { .. } -> False
        Copyright { jury, .. } -> jury.drawn && list.length(jury.panel) == jury_size
        _ -> True
      }
      let passed = decision_passed(kind, yes, no)
      expect council_ok(tx, council_pkh, kind, passed)
      let cont = continuation(tx, hash, kind, passed)
      expect next: State = inline(cont)
      expect next ==
        when kind is {
          Redraw -> {
            let Pair(board_before, board_after) = load_board(tx, state)
            expect board_after == board_before
            apply_execute_drawn(state, kind, passed, now, board_before.registry.seed, board_before.registry.revealed)
          }
          _ -> apply_execute(state, kind, passed, now)
        }
      expect valued(own_in, cont, state, next, policy)
      let after = only_out(tx.outputs, state.ids.proposal_hash)
      expect inline(after) ==
        Proposal { id, kind: kind_with_pay(kind, state), yes, no, start, end, executed: True }
      // Payments and the pay-board update live on the pay lane. This withdrawal forces that lane to run.
      expect length(state.ids.pay_stake) == 28
      expect withdrew_zero(tx, state.ids.pay_stake)
      withdraw_action(tx, state.ids.pay_stake) == action
    }
    _ -> fail
  }
}

fn enforce_pay(tx: Transaction, action: Action, state: State) -> Bool {
  let now = lower_time(tx)
  when action is {
    Execute -> {
      let before = only_script(tx.inputs, state.ids.proposal_hash)
      expect Proposal { id, kind, yes, no, end, executed, .. } = inline(before.output)
      expect !executed && now >= end
      let passed = decision_passed(kind, yes, no)
      let Pair(board_before, board_after) = load_board(tx, state)
      expect execute_order(board_before, state, id, kind, passed)
      expect board_after == executed_board(board_before, id, kind, passed)
      execute_pays(tx, state, kind, yes, no, passed, state.ids.pulp_policy)
    }
    _ -> fail
  }
}

fn enforce_cycle(tx: Transaction, action: Action, own_in: Output, hash: ByteArray, state: State, council_pkh: ByteArray) -> Bool {
  let now = lower_time(tx)
  let policy = state.ids.pulp_policy
  let Pair(board_before, board_after) = load_board(tx, state)
  when action is {
    CloseQuarter -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect next == State { ..state, buckets: apply_close_quarter(state.buckets, state.params, now) }
      expect valued(own_in, cont, state, next, policy)
      board_after == Board { ..board_before, registry: seal_registry(board_before.registry) }
    }
    Annual -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect next == State { ..state, buckets: apply_annual(state.buckets, state.params, now) }
      valued(own_in, cont, state, next, policy) && board_after == board_before
    }
    SettleReplenish -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect state.buckets.replenish_end > 0 && now >= state.buckets.replenish_end
      let bids = open_replenish_bids(tx.inputs, state.ids.proposal_hash, state.buckets.replenish_end)
      expect replenish_ids_ok(bids, state.buckets.replenish_ids)
      expect replenish_output_ok(proposals_at(tx.outputs, state.ids.proposal_hash), bids)
      expect next ==
        State {
          ..state,
          buckets: apply_replenish_settle(state.buckets, pick_replenish(bids, state.buckets.dao), now),
        }
      valued(own_in, cont, state, next, policy) && board_after == board_before
    }
    ReclaimStake -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      let note = only_script(tx.inputs, state.ids.voucher_hash)
      expect Voucher { amount, expire, .. } = inline(note.output)
      expect now >= expire
      expect script_count(tx.outputs, state.ids.voucher_hash) == 0
      expect next == State { ..state, buckets: apply_reclaim_stake(state.buckets, amount) }
      valued(own_in, cont, state, next, policy) && board_after == board_before
    }
    FundDao { lovelace } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect next == State { ..state, buckets: apply_fund_dao(state.buckets, lovelace) }
      valued(own_in, cont, state, next, policy) && board_after == board_before
    }
    Block { id, blocked } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect signed(tx, council_pkh)
      expect next == State { ..state, buckets: note_council(state.buckets, now) }
      expect board_after == Board { ..board_before, rows: set_blocked(board_before.rows, id, blocked) }
      valued(own_in, cont, state, next, policy)
    }
    Attest -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect signed(tx, council_pkh)
      expect next == State { ..state, buckets: note_council(state.buckets, now) }
      valued(own_in, cont, state, next, policy) && board_after == board_before
    }
    ReleaseIdle -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect next == State { ..state, buckets: apply_release_idle(state.buckets, now) }
      valued(own_in, cont, state, next, policy) && board_after == board_before
    }
    _ -> fail
  }
}

fn enforce_jury(tx: Transaction, action: Action, own_in: Output, hash: ByteArray, state: State) -> Bool {
  let now = lower_time(tx)
  let policy = state.ids.pulp_policy
  let Pair(board_before, board_after) = load_board(tx, state)
  when action is {
    JoinJury { juror } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect signed(tx, juror)
      expect holds_key(tx, state.ids.key_policy, juror) || prior_vote(tx, state, juror)
      expect next == state
      expect board_after == Board { ..board_before, roll: join_roll(board_before.roll, juror, state.buckets.next_proposal) }
      valued(own_in, cont, state, next, policy)
    }
    LeaveJury { juror } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect signed(tx, juror)
      expect next == state
      expect board_after == Board { ..board_before, roll: leave_roll(board_before.roll, juror) }
      valued(own_in, cont, state, next, policy)
    }
    CommitJury { proposal_id, juror, commitment } -> {
      expect signed(tx, juror)
      jury_step(tx, own_in, hash, state, next_state_unchanged(tx, hash), board_before, board_after, policy, proposal_id, fn(prop) {
        expect Copyright { game_hash, .. } = prop.kind
        let owner = referenced_owner(tx.reference_inputs, state.ids.game_hash, state.ids.game_policy, game_hash)
        after_commit(prop, juror, commitment, board_before.roll, owner, now)
      })
    }
    SealJury { proposal_id } ->
      jury_step(tx, own_in, hash, state, next_state_unchanged(tx, hash), board_before, board_after, policy, proposal_id, fn(prop) {
        after_seal(prop, now)
      })
    RevealJury { proposal_id, juror, salt } -> {
      expect signed(tx, juror)
      jury_step(tx, own_in, hash, state, next_state_unchanged(tx, hash), board_before, board_after, policy, proposal_id, fn(prop) {
        after_reveal(prop, juror, salt, now)
      })
    }
    DrawJury { proposal_id } ->
      jury_step(tx, own_in, hash, state, next_state_unchanged(tx, hash), board_before, board_after, policy, proposal_id, fn(prop) {
        after_draw(prop, now)
      })
    CastJury { proposal_id, juror, yes } -> {
      expect signed(tx, juror)
      jury_step(tx, own_in, hash, state, next_state_unchanged(tx, hash), board_before, board_after, policy, proposal_id, fn(prop) {
        after_cast(prop, juror, yes, now)
      })
    }
    WithdrawJury { proposal_id, juror } -> {
      expect signed(tx, juror)
      let before = only_script(tx.inputs, state.ids.proposal_hash)
      expect prop: Proposal = inline(before.output)
      expect prop.id == proposal_id && prop.executed
      expect Copyright { jury, .. } = prop.kind
      expect jury.pay_open
      let share = bounty_each(jury.bounty, voters_of(jury))
      let reward = jury.reward_each
      expect reward > 0 || share > 0
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect next == State { ..state, buckets: apply_jury_withdraw(state.buckets, reward, share) }
      expect valued(own_in, cont, state, next, policy)
      let after = only_out(tx.outputs, state.ids.proposal_hash)
      expect inline(after) == after_withdraw(prop, juror)
      expect board_after == board_before
      paid(tx.outputs, juror, policy, "PULP") == reward + share
    }
    _ -> fail
  }
}

fn enforce_seat(tx: Transaction, action: Action, own_in: Output, hash: ByteArray, state: State) -> Bool {
  let policy = state.ids.pulp_policy
  let Pair(board_before, board_after) = load_board(tx, state)
  when action is {
    Leave { seat } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect Filled { pool_id, .. } = slot_at(state.params.seats, seat)
      expect shows_pool(tx, pool_id)
      expect next == State { ..state, params: Params { ..state.params, seats: apply_leave(state.params.seats, seat) } }
      valued(own_in, cont, state, next, policy) && board_after == board_before
    }
    AttachPay { seat, pay_pkh } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect Filled { pool_id, pay_pkh: None } = slot_at(state.params.seats, seat)
      expect shows_pool(tx, pool_id)
      expect next ==
        State { ..state, params: Params { ..state.params, seats: apply_attach(state.params.seats, seat, pay_pkh) } }
      valued(own_in, cont, state, next, policy) && board_after == board_before
    }
    Commit { hash: commitment } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect next ==
        State { ..state, buckets: Buckets { ..state.buckets, bond_pulp: state.buckets.bond_pulp + bond } }
      expect board_after == Board { ..board_before, registry: apply_commit(board_before.registry, commitment) }
      expect next.buckets.bond_pulp == board_after.registry.bonds
      valued(own_in, cont, state, next, policy)
    }
    Reveal { pool_id, salt, pay_pkh } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect shows_pool(tx, pool_id)
      expect next ==
        State { ..state, buckets: Buckets { ..state.buckets, bond_pulp: state.buckets.bond_pulp - bond } }
      expect board_after == Board { ..board_before, registry: apply_reveal(board_before.registry, pool_id, salt, pay_pkh) }
      expect next.buckets.bond_pulp == board_after.registry.bonds
      expect paid(tx.outputs, pay_pkh, policy, "PULP") == bond
      valued(own_in, cont, state, next, policy)
    }
    Withdraw { pool_id, salt, pay_pkh } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect shows_pool(tx, pool_id) && signed(tx, pay_pkh)
      expect next ==
        State { ..state, buckets: Buckets { ..state.buckets, bond_pulp: state.buckets.bond_pulp - bond } }
      expect board_after ==
        Board { ..board_before, registry: apply_withdraw(board_before.registry, commit_hash(pool_id, salt)) }
      expect next.buckets.bond_pulp == board_after.registry.bonds
      expect paid(tx.outputs, pay_pkh, policy, "PULP") == bond
      valued(own_in, cont, state, next, policy)
    }
    Fill { seat, pool_id } -> {
      let cont = only_out(tx.outputs, hash)
      expect next: State = inline(cont)
      expect next ==
        State {
          ..state,
          params: Params {
            ..state.params,
            seats: apply_fill(state.params.seats, seat, pool_id, board_before.registry.seed, board_before.registry.revealed),
          },
        }
      valued(own_in, cont, state, next, policy) && board_after == board_before
    }
    _ -> fail
  }
}

/// The rules for one group of actions. A protocol spend requires a zero
/// withdrawal from the matching stake script, and that script checks the spend
/// redeemer is the same action. Each script stays small enough to publish.
fn run_lane(
  tx: Transaction,
  action: Action,
  account: Credential,
  protocol_hash: ByteArray,
  settings_policy: PolicyId,
  settings_name: AssetName,
  want: fn(Ids) -> ByteArray,
  enforce: fn(Output, ByteArray, State) -> Bool,
) -> Bool {
  expect Script(own) = account
  expect live(tx, settings_policy, settings_name)
  let pin = only_script(tx.inputs, protocol_hash)
  expect Script(hash) = pin.output.address.payment_credential
  expect hash == protocol_hash
  expect state: State = inline(pin.output)
  expect want(state.ids) == own && stake_for(action, state.ids) == own
  expect spent_action(tx, pin.output_reference) == action
  enforce(pin.output, hash, state)
}

validator pool_lane(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  withdraw(action: Action, account: Credential, tx: Transaction) {
    run_lane(tx, action, account, protocol_hash, settings_policy, settings_name, ids_pool, fn(own_in, hash, state) {
      enforce_pool(tx, action, own_in, hash, state)
    })
  }

  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

validator open_lane(
  protocol_hash: ByteArray,
  settings_policy: PolicyId,
  settings_name: AssetName,
  council_pkh: ByteArray,
) {
  withdraw(action: Action, account: Credential, tx: Transaction) {
    expect length(council_pkh) == 28
    run_lane(tx, action, account, protocol_hash, settings_policy, settings_name, ids_open, fn(own_in, hash, state) {
      enforce_open(tx, action, own_in, hash, state, council_pkh)
    })
  }

  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

validator govern_lane(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  withdraw(action: Action, account: Credential, tx: Transaction) {
    run_lane(tx, action, account, protocol_hash, settings_policy, settings_name, ids_govern, fn(own_in, hash, state) {
      enforce_govern(tx, action, own_in, hash, state)
    })
  }

  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

validator execute_lane(
  protocol_hash: ByteArray,
  settings_policy: PolicyId,
  settings_name: AssetName,
  council_pkh: ByteArray,
) {
  withdraw(action: Action, account: Credential, tx: Transaction) {
    expect length(council_pkh) == 28
    run_lane(tx, action, account, protocol_hash, settings_policy, settings_name, ids_execute, fn(own_in, hash, state) {
      enforce_execute(tx, action, own_in, hash, state, council_pkh)
    })
  }

  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

validator pay_lane(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  withdraw(action: Action, account: Credential, tx: Transaction) {
    expect Script(own) = account
    expect live(tx, settings_policy, settings_name)
    let pin = only_script(tx.inputs, protocol_hash)
    expect Script(hash) = pin.output.address.payment_credential
    expect hash == protocol_hash
    expect state: State = inline(pin.output)
    expect state.ids.pay_stake == own
    expect spent_action(tx, pin.output_reference) == action
    enforce_pay(tx, action, state)
  }

  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

validator cycle_lane(
  protocol_hash: ByteArray,
  settings_policy: PolicyId,
  settings_name: AssetName,
  council_pkh: ByteArray,
) {
  withdraw(action: Action, account: Credential, tx: Transaction) {
    expect length(council_pkh) == 28
    run_lane(tx, action, account, protocol_hash, settings_policy, settings_name, ids_cycle, fn(own_in, hash, state) {
      enforce_cycle(tx, action, own_in, hash, state, council_pkh)
    })
  }

  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

validator jury_lane(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  withdraw(action: Action, account: Credential, tx: Transaction) {
    run_lane(tx, action, account, protocol_hash, settings_policy, settings_name, ids_jury, fn(own_in, hash, state) {
      enforce_jury(tx, action, own_in, hash, state)
    })
  }

  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

validator seat_lane(protocol_hash: ByteArray, settings_policy: PolicyId, settings_name: AssetName) {
  withdraw(action: Action, account: Credential, tx: Transaction) {
    run_lane(tx, action, account, protocol_hash, settings_policy, settings_name, ids_seat, fn(own_in, hash, state) {
      enforce_seat(tx, action, own_in, hash, state)
    })
  }

  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

fn ids_pool(ids: Ids) -> ByteArray {
  ids.pool_stake
}

fn ids_open(ids: Ids) -> ByteArray {
  ids.open_stake
}

fn ids_govern(ids: Ids) -> ByteArray {
  ids.govern_stake
}

fn ids_jury(ids: Ids) -> ByteArray {
  ids.jury_stake
}

fn ids_seat(ids: Ids) -> ByteArray {
  ids.seat_stake
}

fn ids_execute(ids: Ids) -> ByteArray {
  ids.execute_stake
}

fn ids_cycle(ids: Ids) -> ByteArray {
  ids.cycle_stake
}

fn stake_for(action: Action, ids: Ids) -> ByteArray {
  when action is {
    FreeClaim { .. } -> ids.pool_stake
    Buy { .. } -> ids.pool_stake
    ReceiveSpent { .. } -> ids.pool_stake
    Seed -> ids.pool_stake
    SwapAda { .. } -> ids.pool_stake
    SwapPulp { .. } -> ids.pool_stake
    AddLiquidity { .. } -> ids.pool_stake
    RemoveLiquidity { .. } -> ids.pool_stake
    ClaimRewards { .. } -> ids.pool_stake
    OpenProposal { .. } -> ids.open_stake
    CastVote { .. } -> ids.govern_stake
    ReclaimVote { .. } -> ids.govern_stake
    Execute -> ids.execute_stake
    CloseQuarter -> ids.cycle_stake
    Annual -> ids.cycle_stake
    ReclaimStake -> ids.cycle_stake
    FundDao { .. } -> ids.cycle_stake
    Block { .. } -> ids.cycle_stake
    SettleReplenish -> ids.cycle_stake
    Attest -> ids.cycle_stake
    ReleaseIdle -> ids.cycle_stake
    JoinJury { .. } -> ids.jury_stake
    LeaveJury { .. } -> ids.jury_stake
    CommitJury { .. } -> ids.jury_stake
    SealJury { .. } -> ids.jury_stake
    RevealJury { .. } -> ids.jury_stake
    DrawJury { .. } -> ids.jury_stake
    CastJury { .. } -> ids.jury_stake
    WithdrawJury { .. } -> ids.jury_stake
    Leave { .. } -> ids.seat_stake
    AttachPay { .. } -> ids.seat_stake
    Commit { .. } -> ids.seat_stake
    Reveal { .. } -> ids.seat_stake
    Withdraw { .. } -> ids.seat_stake
    Fill { .. } -> ids.seat_stake
  }
}

fn withdrew_zero(tx: Transaction, stake: ByteArray) -> Bool {
  expect Some(amount) = pairs.get_first(tx.withdrawals, Script(stake))
  amount == 0
}

fn withdraw_action(tx: Transaction, stake: ByteArray) -> Action {
  expect Some(raw) = pairs.get_first(tx.redeemers, RewardWithdraw(Script(stake)))
  expect action: Action = raw
  action
}

fn spent_action(tx: Transaction, spent: OutputReference) -> Action {
  expect Some(raw) = pairs.get_first(tx.redeemers, Spend(spent))
  expect action: Action = raw
  action
}


fn valued(own_in: Output, cont: Output, state: State, next: State, policy: ByteArray) -> Bool {
  next.ids == state.ids && conserved(own_in.value, cont.value, policy, state.buckets, next.buckets)
}

fn opened_board(before: Board, id: Int, kind: Kind) -> Board {
  when kind is {
    Pay { recipient, pulp, lovelace } ->
      Board {
        ..before,
        rows: append_pay(
          before.rows,
          PayRow { id, recipient, pulp, lovelace, yes: 0, no: 0, paid: False, blocked: False },
        ),
      }
    _ -> before
  }
}

fn voted_board(before: Board, id: Int, kind: Kind, pulp: Int, yes: Bool) -> Board {
  when kind is {
    Pay { .. } -> Board { ..before, rows: add_vote(before.rows, id, pulp, yes) }
    _ -> before
  }
}

fn executed_board(before: Board, id: Int, kind: Kind, passed: Bool) -> Board {
  when kind is {
    Pay { .. } -> if passed { Board { ..before, rows: mark_paid(before.rows, id) } } else { before }
    _ -> before
  }
}

fn execute_order(before: Board, state: State, id: Int, kind: Kind, passed: Bool) -> Bool {
  when kind is {
    Pay { .. } ->
      if passed {
        let cap = state.buckets.quarter_start_dao * dao_max_bps / 10_000
        pay_is_next(before.rows, id, cap - state.buckets.quarter_spent)
      } else {
        True
      }
    _ -> True
  }
}

fn kind_with_pay(kind: Kind, state: State) -> Kind {
  when kind is {
    Copyright { game_hash, opener, jury } ->
      Copyright { game_hash, opener, jury: open_pay(jury, platform_juror_pay(state.buckets, voters_of(jury))) }
    _ -> kind
  }
}

fn execute_pays(tx: Transaction, state: State, kind: Kind, yes: Int, no: Int, passed: Bool, policy: ByteArray) -> Bool {
  when kind is {
    Copyright { game_hash, opener, jury } -> {
      expect passed == delists(jury, yes, no)
      settle_copyright(tx, state, game_hash, opener, jury, passed, bond_to_opener(kind, yes, no), policy)
    }
    Pay { recipient, pulp, lovelace } ->
      if !passed {
        True
      } else {
        paid(tx.outputs, recipient, policy, "PULP") == pulp && paid_ada(tx.outputs, recipient) == lovelace
      }
    Operate { pulp } ->
      if !passed {
        True
      } else {
        paid(tx.outputs, state.params.purchasable_pkh, policy, "PULP") == pulp
      }
    IssueStake { amount } ->
      if !passed {
        True
      } else {
        list.all(stake_payouts(state.params.seats, amount), fn(row) { paid(tx.outputs, row.pkh, policy, "PULP") == row.amount })
      }
    _ -> True
  }
}

fn proposal_end(kind: Kind, start: Int, quarter_ms: Int, b: Buckets) -> Int {
  when kind is {
    Copyright { .. } -> start + copyright_ms
    Replenish { .. } -> if b.replenish_end > start { b.replenish_end } else { start + copyright_ms }
    _ -> start + quarter_ms
  }
}

fn opened_buckets(b: Buckets, kind: Kind, start: Int, end: Int, now: Int) -> Buckets {
  when kind is {
    Copyright { game_hash, opener, jury } -> {
      expect length(game_hash) == 32 && length(opener) == 28
      expect jury == empty_jury(jury.bounty)
      expect replenish_covers_claim(b, end, now)
      Buckets {
        ..b,
        next_proposal: b.next_proposal + 1,
        copyright_pulp: b.copyright_pulp + copyright_bond,
        jury_pulp: b.jury_pulp + jury.bounty,
      }
    }
    Replenish { amount } -> replenish_open_buckets(b, start, end, amount, now)
    _ -> Buckets { ..b, next_proposal: b.next_proposal + 1 }
  }
}

fn copyright_open_ok(tx: Transaction, state: State, kind: Kind) -> Bool {
  when kind is {
    Copyright { game_hash, opener, jury } -> {
      expect signed(tx, opener)
      expect jury == empty_jury(jury.bounty)
      expect Some(game) = first_input_game(tx.reference_inputs, state.ids.game_hash, state.ids.game_policy, game_hash)
      !game.delisted
    }
    _ -> True
  }
}

/// A passing jury sets that one game delisted and returns the bond to the opener.
/// A heard loss pays the bond to the publisher and does not spend the game.
/// Fewer than the quorum, or no draw, is not a hearing: the bond returns to the opener.
/// A game already delisted by an earlier claim is not spent again.
fn settle_copyright(
  tx: Transaction,
  state: State,
  game_hash: ByteArray,
  opener: ByteArray,
  jury: Jury,
  delist: Bool,
  to_opener: Bool,
  pulp_policy: ByteArray,
) -> Bool {
  let script = state.ids.game_hash
  let policy = state.ids.game_policy
  let voters = voters_of(jury)
  let share = bounty_each(jury.bounty, voters)
  let back = jury.bounty - share * voters
  expect !jury.pay_open
  let owner =
    when first_input_game(tx.inputs, script, policy, game_hash) is {
      Some(before) -> {
        expect delist && to_opener && !before.delisted
        expect Some(after) = first_output_game(tx.outputs, script, policy, game_hash)
        expect after == Game { ..before, delisted: True }
        before.owner
      }
      None -> {
        expect Some(held) = first_input_game(tx.reference_inputs, script, policy, game_hash)
        expect !delist || (to_opener && held.delisted)
        held.owner
      }
    }
  let bond_here = if to_opener { opener } else { owner }
  let with_bond = if bond_here == opener { copyright_bond } else { 0 }
  expect paid(tx.outputs, opener, pulp_policy, "PULP") == back + with_bond
  bond_here == opener || paid(tx.outputs, bond_here, pulp_policy, "PULP") == copyright_bond
}

fn read_game(output: Output, script: ByteArray, policy: ByteArray, hash: ByteArray) -> Option<Game> {
  if at(output, script) && qty(output.value, policy, hash) == 1 {
    expect game: Game = inline(output)
    if game.content_hash == hash {
      Some(game)
    } else {
      None
    }
  } else {
    None
  }
}

fn first_input_game(rows: List<Input>, script: ByteArray, policy: ByteArray, hash: ByteArray) -> Option<Game> {
  when rows is {
    [] -> None
    [head, ..tail] ->
      when read_game(head.output, script, policy, hash) is {
        Some(game) -> Some(game)
        None -> first_input_game(tail, script, policy, hash)
      }
  }
}

fn first_output_game(rows: List<Output>, script: ByteArray, policy: ByteArray, hash: ByteArray) -> Option<Game> {
  when rows is {
    [] -> None
    [head, ..tail] ->
      when read_game(head, script, policy, hash) is {
        Some(game) -> Some(game)
        None -> first_output_game(tail, script, policy, hash)
      }
  }
}

fn council_ok(tx: Transaction, council_pkh: ByteArray, kind: Kind, passed: Bool) -> Bool {
  if !passed {
    True
  } else {
    when kind is {
      Operate { .. } -> signed(tx, council_pkh)
      SetOpsCap { .. } -> signed(tx, council_pkh)
      Migrate { .. } -> signed(tx, council_pkh)
      _ -> True
    }
  }
}

fn continuation(tx: Transaction, own_hash: ByteArray, kind: Kind, passed: Bool) -> Output {
  when kind is {
    Migrate { script_hash } ->
      if passed {
        expect length(script_hash) == 28
        expect script_hash == own_hash || script_count(tx.outputs, own_hash) == 0
        only_out(tx.outputs, script_hash)
      } else {
        only_out(tx.outputs, own_hash)
      }
    _ -> only_out(tx.outputs, own_hash)
  }
}

fn load_board(tx: Transaction, state: State) -> Pair<Board, Board> {
  let input = only_script(tx.inputs, state.ids.board_hash)
  let output = only_out(tx.outputs, state.ids.board_hash)
  expect before: Board = inline(input.output)
  expect after: Board = inline(output)
  expect qty(input.output.value, state.ids.pulp_policy, "BOARD") == 1
  expect qty(output.value, state.ids.pulp_policy, "BOARD") == 1
  expect qty(input.output.value, "", "") == qty(output.value, "", "")
  Pair(before, after)
}

fn near(left: Int, right: Int) -> Bool {
  let gap = if left >= right { left - right } else { right - left }
  gap < 1000
}

fn conserved(before, after, policy, old, new) -> Bool {
  qty(before, policy, "AUTH") == 1 && qty(after, policy, "AUTH") == 1 && qty(before, policy, "PULP") == pulp_total(old) && qty(after, policy, "PULP") == pulp_total(new) && qty(after, "", "") - ada_accounted(new) == qty(before, "", "") - ada_accounted(old)
}

fn only_self(tx: Transaction, self: OutputReference) {
  expect Some(found) = find_self(tx.inputs, self)
  found.output
}

fn find_self(inputs: List<Input>, self: OutputReference) -> Option<Input> {
  when inputs is {
    [] -> None
    [head, ..tail] ->
      if head.output_reference == self {
        Some(head)
      } else {
        find_self(tail, self)
      }
  }
}

fn next_state_unchanged(tx: Transaction, hash: ByteArray) -> State {
  expect next: State = inline(only_out(tx.outputs, hash))
  next
}

fn jury_step(
  tx: Transaction,
  own_in: Output,
  hash: ByteArray,
  state: State,
  next: State,
  board_before: Board,
  board_after: Board,
  policy: ByteArray,
  proposal_id: Int,
  step: fn(Proposal) -> Proposal,
) -> Bool {
  expect next == state && board_after == board_before
  let before = only_script(tx.inputs, state.ids.proposal_hash)
  let after = only_out(tx.outputs, state.ids.proposal_hash)
  expect prop: Proposal = inline(before.output)
  expect prop.id == proposal_id
  expect inline(after) == step(prop)
  valued(own_in, only_out(tx.outputs, hash), state, next, policy)
}

fn holds_key(tx: Transaction, policy: ByteArray, juror: ByteArray) -> Bool {
  list.any(tx.inputs, fn(input) {
    pays_key(input.output, juror) && list.any(policies(input.output.value), fn(got) { got == policy })
  }) && !list.any(policies(tx.mint), fn(got) { got == policy })
}

fn prior_vote(tx: Transaction, state: State, juror: ByteArray) -> Bool {
  when find_vote(tx.reference_inputs, state.ids.vote_hash, juror) is {
    Some(proposal_id) ->
      when find_kind(tx.reference_inputs, state.ids.proposal_hash, proposal_id) is {
        Some(kind) ->
          when kind is {
            Copyright { .. } -> False
            _ -> True
          }
        None -> False
      }
    None -> False
  }
}

fn find_vote(rows: List<Input>, vote_hash: ByteArray, juror: ByteArray) -> Option<Int> {
  when rows is {
    [] -> None
    [head, ..tail] ->
      if at_script(head.output, vote_hash) {
        expect node: VoteNode = inline(head.output)
        if node.pkh == juror && node.pulp > 0 {
          Some(node.proposal_id)
        } else {
          find_vote(tail, vote_hash, juror)
        }
      } else {
        find_vote(tail, vote_hash, juror)
      }
  }
}

fn find_kind(rows: List<Input>, proposal_hash: ByteArray, proposal_id: Int) -> Option<Kind> {
  when rows is {
    [] -> None
    [head, ..tail] ->
      if at_script(head.output, proposal_hash) {
        expect prop: Proposal = inline(head.output)
        if prop.id == proposal_id { Some(prop.kind) } else { find_kind(tail, proposal_hash, proposal_id) }
      } else {
        find_kind(tail, proposal_hash, proposal_id)
      }
  }
}

fn list_has_ref(inputs: List<Input>, seed: OutputReference) -> Bool {
  when inputs is {
    [] -> False
    [head, ..tail] -> head.output_reference == seed || list_has_ref(tail, seed)
  }
}

fn genesis_mint(mint, policy, claim_policy) -> Bool {
  let ids = policies(mint)
  expect list.length(ids) == 2 && listed(ids, policy) && listed(ids, claim_policy)
  qty(mint, policy, "AUTH") == 1 && qty(mint, policy, "PULP") == supply && qty(mint, policy, "BOARD") == 1 && list.length(assets.tokens(mint, policy) |> dict.to_pairs()) == 3 && qty(mint, claim_policy, "N") == 1 && list.length(assets.tokens(mint, claim_policy) |> dict.to_pairs()) == 1
}

fn listed(ids: List<ByteArray>, id: ByteArray) -> Bool {
  list.any(ids, fn(got) { got == id })
}

fn script_count(outputs: List<Output>, hash: ByteArray) -> Int {
  when outputs is {
    [] -> 0
    [head, ..tail] -> script_count(tail, hash) + if at(head, hash) { 1 } else { 0 }
  }
}

fn open_replenish_bids(rows: List<Input>, hash: ByteArray, cycle: Int) -> List<ReplenishBid> {
  list.foldl(
    rows,
    [],
    fn(input, acc) {
      if at(input.output, hash) {
        expect prop: Proposal = inline(input.output)
        [bid_from_open(prop, cycle), ..acc]
      } else {
        acc
      }
    },
  )
}

fn proposals_at(rows: List<Output>, hash: ByteArray) -> List<Proposal> {
  list.foldl(
    rows,
    [],
    fn(output, acc) {
      if at(output, hash) {
        expect prop: Proposal = inline(output)
        [prop, ..acc]
      } else {
        acc
      }
    },
  )
}

fn at(output: Output, hash: ByteArray) -> Bool {
  when output.address.payment_credential is {
    Script(got) -> got == hash
    _ -> False
  }
}
