use aiken/collection/dict
use aiken/primitive/bytearray.{length}
use accounting.{
  ada_accounted, apply_add, apply_annual, apply_buy, apply_claim,
  apply_claim_buckets, apply_close_quarter, apply_escrow, apply_execute,
  apply_free_claim, apply_fund_dao, apply_issue, apply_reclaim_stake,
  apply_release_escrow, apply_remove, apply_seed, apply_spent, apply_swap_ada,
  apply_swap_pulp, initial_buckets, initial_params, precision, pulp_total, supply,
  shares_for,
}
use cardano/address.{Script}
use cardano/assets.{AssetName, PolicyId, policies}
use cardano/assets
use cardano/transaction.{Input, Output, OutputReference, Transaction}
use txutil.{
  inline, live, lower_time, only_out, only_script, paid, paid_ada, qty, signed,
}
use types.{
  Action, AddLiquidity, Annual, Ballot, Birth, Buckets, Buy, CastVote,
  ClaimRewards, CloseQuarter, Execute, FreeClaim, FundDao, Ids, IssueStake,
  OpenProposal, Pay, Position, Proposal, ReceiveSpent, ReclaimStake,
  ReclaimVote, RemoveLiquidity, Seed, State, SwapAda,
  SwapPulp, Voucher,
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
  settings_policy: PolicyId,
  settings_name: AssetName,
) {
  mint(birth: Birth, policy_id: PolicyId, tx: Transaction) {
    expect live(tx, settings_policy, settings_name)
    expect list_has_ref(tx.inputs, seed)
    expect genesis_mint(tx.mint, policy_id)
    expect birth.quarter_ms > 0 && birth.year_ms > 0 && birth.stake_window_ms > 0
    expect birth.claim_sunset > birth.genesis
    expect length_is(birth.purchasable_pkh, 28) && length_is(birth.platform_pkh, 28)
    let out = only_out(tx.outputs, protocol_hash)
    expect State { ids, params, buckets } = inline(out)
    expect ids == Ids {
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
    }
    expect params == initial_params(
      birth.purchasable_pkh,
      birth.platform_pkh,
      birth.quarter_ms,
      birth.year_ms,
      birth.stake_window_ms,
      birth.claim_sunset,
    )
    expect buckets == initial_buckets(birth.genesis)
    qty(out.value, policy_id, "PULP") == pulp_total(buckets) && qty(out.value, policy_id, "AUTH") == 1
  }

  else(_) {
    fail
  }
}

validator protocol(settings_policy: PolicyId, settings_name: AssetName) {
  spend(_datum: Option<Data>, action: Action, self: OutputReference, tx: Transaction) {
    expect live(tx, settings_policy, settings_name)
    let own_in = only_self(tx, self)
    expect Script(hash) = own_in.address.payment_credential
    let own_out = only_out(tx.outputs, hash)
    expect state: State = inline(own_in)
    expect next: State = inline(own_out)
    expect next.ids == state.ids
    let policy = state.ids.pulp_policy
    expect conserved(own_in.value, own_out.value, policy, state.buckets, next.buckets)
    let now = lower_time(tx)
    when action is {
      FreeClaim { claimant } -> {
        expect signed(tx, claimant)
        expect next.params == state.params
        expect next.buckets == apply_free_claim(state.buckets, state.params, claimant, now)
        paid(tx.outputs, claimant, policy, "PULP") == state.params.free_claim_amount
      }
      Buy { pulp, buyer } -> {
        expect signed(tx, buyer)
        expect next.params == state.params
        let buy = apply_buy(state.buckets, state.params, pulp)
        expect next.buckets == buy.buckets
        paid(tx.outputs, buyer, policy, "PULP") == pulp && paid_ada(tx.outputs, state.params.purchasable_pkh) == buy.to_payee
      }
      ReceiveSpent { pulp } -> {
        expect next.params == state.params
        next.buckets == apply_spent(state.buckets, state.params, pulp).buckets
      }
      Seed -> {
        expect next.params == state.params
        let seeded = apply_seed(state.buckets, state.params)
        expect next.buckets == seeded
        // The base is an accounting lock. No LP token is minted for it, and no position can redeem it.
        expect qty(tx.mint, state.ids.lp_policy, "LP") == 0
        script_count(tx.outputs, state.ids.position_hash) == 0
      }
      SwapAda { lovelace, trader } -> {
        expect signed(tx, trader) && next.params == state.params
        let swap = apply_swap_ada(state.buckets, lovelace)
        expect next.buckets == swap.buckets
        paid(tx.outputs, trader, policy, "PULP") == swap.pulp_out
      }
      SwapPulp { pulp, trader } -> {
        expect signed(tx, trader) && next.params == state.params
        let swap = apply_swap_pulp(state.buckets, pulp)
        expect next.buckets == swap.buckets
        paid_ada(tx.outputs, trader) >= swap.lovelace_out
      }
      AddLiquidity { lovelace, pulp, provider } -> {
        expect signed(tx, provider) && next.params == state.params
        let shares = shares_for(state.buckets, lovelace)
        expect next.buckets == apply_add(state.buckets, lovelace, pulp)
        expect qty(tx.mint, state.ids.lp_policy, "LP") == shares
        let pos = only_out(tx.outputs, state.ids.position_hash)
        expect Position { owner, shares: got, debt } = inline(pos)
        owner == provider && got == shares && debt == shares * state.buckets.acc_reward / precision && qty(pos.value, state.ids.lp_policy, "LP") == shares
      }
      RemoveLiquidity { shares, provider } -> {
        expect signed(tx, provider) && next.params == state.params
        let rem = apply_remove(state.buckets, shares)
        expect next.buckets == rem.buckets
        expect qty(tx.mint, state.ids.lp_policy, "LP") == -shares
        expect script_count(tx.outputs, state.ids.position_hash) == 0
        paid(tx.outputs, provider, policy, "PULP") == rem.pulp_out && paid_ada(tx.outputs, provider) >= rem.lovelace_out
      }
      ClaimRewards { shares } -> {
        expect next.params == state.params
        let pos_in = only_script(tx.inputs, state.ids.position_hash)
        expect Position { owner, shares: held, debt } = inline(pos_in.output)
        expect held == shares && signed(tx, owner)
        let owed = apply_claim(state.buckets, shares, debt)
        expect next.buckets == apply_claim_buckets(state.buckets, owed)
        let pos_out = only_out(tx.outputs, state.ids.position_hash)
        expect Position { owner: owner2, shares: shares2, debt: debt2 } = inline(pos_out)
        expect owner2 == owner && shares2 == shares
        expect debt2 == shares * state.buckets.acc_reward / precision
        expect qty(pos_out.value, state.ids.lp_policy, "LP") == shares
        paid(tx.outputs, owner, policy, "PULP") == owed
      }
      OpenProposal { kind } -> {
        expect next.params == state.params
        expect next.buckets == Buckets { ..state.buckets, next_proposal: state.buckets.next_proposal + 1 }
        let prop = only_out(tx.outputs, state.ids.proposal_hash)
        expect Proposal { id, kind: got, yes, no, start, end, voters, executed } = inline(prop)
        id == state.buckets.next_proposal && got == kind && yes == 0 && no == 0 && near(start, now) && end == start + state.params.quarter_ms && voters == [] && !executed
      }
      CastVote { proposal_id, voter, pulp, yes } -> {
        expect signed(tx, voter) && next.params == state.params
        expect next.buckets == apply_escrow(state.buckets, pulp)
        let before = only_script(tx.inputs, state.ids.proposal_hash)
        let after = only_out(tx.outputs, state.ids.proposal_hash)
        expect Proposal { id, kind, yes: yes0, no: no0, start, end, voters, executed } = inline(before.output)
        // `end + 1000` absorbs the same sub-second slot-clock gap as `near`.
        expect id == proposal_id && !executed && !list_has(voters, voter) && now < end + 1000
        let yes1 = if yes { yes0 + pulp } else { yes0 }
        let no1 = if yes { no0 } else { no0 + pulp }
        expect inline(after) == Proposal { id, kind, yes: yes1, no: no1, start, end, voters: snoc(voters, voter), executed }
        let ballot = only_out(tx.outputs, state.ids.vote_hash)
        expect Ballot { proposal_id: pid, voter: who, pulp: locked, yes: choice } = inline(ballot)
        pid == id && who == voter && locked == pulp && choice == yes
      }
      ReclaimVote { proposal_id, voter } -> {
        expect signed(tx, voter) && next.params == state.params
        let ballot = only_script(tx.inputs, state.ids.vote_hash)
        expect Ballot { proposal_id: pid, voter: who, pulp, yes: _ } = inline(ballot.output)
        expect pid == proposal_id && who == voter
        expect script_count(tx.outputs, state.ids.vote_hash) == 0
        let prop = only_script(tx.reference_inputs, state.ids.proposal_hash)
        expect Proposal { id, end, .. } = inline(prop.output)
        expect id == proposal_id && now >= end
        expect next.buckets == apply_release_escrow(state.buckets, pulp)
        paid(tx.outputs, voter, policy, "PULP") == pulp
      }
      Execute -> {
        let before = only_script(tx.inputs, state.ids.proposal_hash)
        let after = only_out(tx.outputs, state.ids.proposal_hash)
        expect Proposal { id, kind, yes, no, start, end, voters, executed } = inline(before.output)
        expect !executed && now >= end
        let passed = yes > no
        expect next == apply_execute(state, kind, passed)
        expect inline(after) == Proposal { id, kind, yes, no, start, end, voters, executed: True }
        when kind is {
          Pay { recipient, pulp, lovelace } ->
            if passed {
              paid(tx.outputs, recipient, policy, "PULP") == pulp && paid_ada(tx.outputs, recipient) == lovelace
            } else {
              paid(tx.outputs, recipient, policy, "PULP") == 0 && paid_ada(tx.outputs, recipient) == 0
            }
          _ -> True
        }
      }
      CloseQuarter -> {
        expect next.params == state.params
        next.buckets == apply_close_quarter(state.buckets, state.params, now)
      }
      Annual -> {
        expect next.params == state.params
        next.buckets == apply_annual(state.buckets, state.params, now)
      }
      IssueStake { recipient, amount } -> {
        expect next.params == state.params
        expect next.buckets == apply_issue(state.buckets, amount)
        let note = only_out(tx.outputs, state.ids.voucher_hash)
        expect Voucher { recipient: who, amount: amt, expire } = inline(note)
        who == recipient && amt == amount && near(expire, now + state.params.stake_window_ms) && qty(note.value, policy, "PULP") == amount
      }
      ReclaimStake -> {
        expect next.params == state.params
        let note = only_script(tx.inputs, state.ids.voucher_hash)
        expect Voucher { amount, expire, .. } = inline(note.output)
        expect now >= expire
        expect script_count(tx.outputs, state.ids.voucher_hash) == 0
        next.buckets == apply_reclaim_stake(state.buckets, amount)
      }
      FundDao { lovelace } -> {
        expect next.params == state.params
        next.buckets == apply_fund_dao(state.buckets, lovelace)
      }
    }
  }

  else(_) {
    fail
  }
}

/// The node and the builder can disagree by a fraction of a slot when the
/// slot length is not a whole second. A bound within one second is the same slot.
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

fn list_has_ref(inputs: List<Input>, seed: OutputReference) -> Bool {
  when inputs is {
    [] -> False
    [head, ..tail] -> head.output_reference == seed || list_has_ref(tail, seed)
  }
}

fn length_is(bytes: ByteArray, n: Int) -> Bool {
  length(bytes) == n
}

/// Genesis may mint only AUTH and the full PULP supply. No other name or policy.
fn genesis_mint(mint, policy) -> Bool {
  expect [got] = policies(mint)
  expect got == policy
  expect [Pair(a, qa), Pair(b, qb)] =
    assets.tokens(mint, policy) |> dict.to_pairs()
  (a == "AUTH" && qa == 1 && b == "PULP" && qb == supply) || (a == "PULP" && qa == supply && b == "AUTH" && qb == 1)
}

fn script_count(outputs: List<Output>, hash: ByteArray) -> Int {
  when outputs is {
    [] -> 0
    [head, ..tail] ->
      script_count(tail, hash) + if at(head, hash) { 1 } else { 0 }
  }
}

fn at(output: Output, hash: ByteArray) -> Bool {
  when output.address.payment_credential is {
    Script(h) -> h == hash
    _ -> False
  }
}

fn list_has(xs: List<ByteArray>, x: ByteArray) -> Bool {
  when xs is {
    [] -> False
    [head, ..tail] -> head == x || list_has(tail, x)
  }
}

fn snoc(xs: List<ByteArray>, x: ByteArray) -> List<ByteArray> {
  when xs is {
    [] -> [x]
    [head, ..tail] -> [head, ..snoc(tail, x)]
  }
}
