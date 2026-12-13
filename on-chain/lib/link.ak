use aiken/collection/list
use aiken/primitive/bytearray
use cardano/transaction.{Output}
use txutil.{inline, qty, script_outs}
use types.{ClaimNode, VoteNode}

/// In-memory picture of the on-chain claim list. The spend path checks `between`
/// against the predecessor it consumes. This list is what that proof maintains.
pub type Link {
  pkh: ByteArray,
  next_pkh: ByteArray,
}

pub type VoteLink {
  proposal_id: Int,
  pkh: ByteArray,
  next_pkh: ByteArray,
}

/// Empty `next` is the tail, so it is not an upper bound. A duplicate is not strictly between.
pub fn between(pred: ByteArray, key: ByteArray, next: ByteArray) -> Bool {
  bytearray.length(key) != 0 && bytearray.compare(pred, key) == Less && (bytearray.length(next) == 0 || bytearray.compare(key, next) == Less)
}

pub fn genesis_claims() -> List<Link> {
  [Link { pkh: #"", next_pkh: #"" }]
}

pub fn insert_claim(nodes: List<Link>, key: ByteArray) -> List<Link> {
  let pred = predecessor(nodes, key)
  expect between(pred.pkh, key, pred.next_pkh)
  snoc(set_next(nodes, pred.pkh, key), Link { pkh: key, next_pkh: pred.next_pkh })
}

pub fn genesis_votes(proposal_id: Int) -> List<VoteLink> {
  [VoteLink { proposal_id, pkh: #"", next_pkh: #"" }]
}

pub fn insert_vote(nodes: List<VoteLink>, proposal_id: Int, key: ByteArray) -> List<VoteLink> {
  let pred = vote_predecessor(nodes, proposal_id, key)
  expect between(pred.pkh, key, pred.next_pkh)
  vote_snoc(
    set_vote_next(nodes, proposal_id, pred.pkh, key),
    VoteLink { proposal_id, pkh: key, next_pkh: pred.next_pkh },
  )
}

fn predecessor(nodes: List<Link>, key: ByteArray) -> Link {
  when nodes is {
    [] -> fail
    [head, ..tail] ->
      if between(head.pkh, key, head.next_pkh) {
        head
      } else {
        predecessor(tail, key)
      }
  }
}

fn vote_predecessor(nodes: List<VoteLink>, proposal_id: Int, key: ByteArray) -> VoteLink {
  when nodes is {
    [] -> fail
    [head, ..tail] ->
      if head.proposal_id == proposal_id && between(head.pkh, key, head.next_pkh) {
        head
      } else {
        vote_predecessor(tail, proposal_id, key)
      }
  }
}

fn set_next(nodes: List<Link>, pred: ByteArray, key: ByteArray) -> List<Link> {
  list.map(nodes, fn(node) {
    if node.pkh == pred { Link { ..node, next_pkh: key } } else { node }
  })
}

fn set_vote_next(nodes: List<VoteLink>, proposal_id: Int, pred: ByteArray, key: ByteArray) -> List<VoteLink> {
  list.map(nodes, fn(node) {
    if node.proposal_id == proposal_id && node.pkh == pred {
      VoteLink { ..node, next_pkh: key }
    } else {
      node
    }
  })
}

fn snoc(nodes: List<Link>, node: Link) -> List<Link> {
  when nodes is {
    [] -> [node]
    [head, ..tail] -> [head, ..snoc(tail, node)]
  }
}

pub fn claim_outputs_ok(
  outputs: List<Output>,
  claim_hash: ByteArray,
  policy: ByteArray,
  pred: ByteArray,
  claimant: ByteArray,
  next_pkh: ByteArray,
) -> Bool {
  let outs = script_outs(outputs, claim_hash)
  expect list.length(outs) == 2
  expect ClaimNode { pkh: p2, next_pkh: n2 } = inline(find_claim(outs, pred))
  expect ClaimNode { pkh: c2, next_pkh: n3 } = inline(find_claim(outs, claimant))
  p2 == pred && n2 == claimant && c2 == claimant && n3 == next_pkh && qty(find_claim(outs, pred).value, policy, "N") == 1 && qty(find_claim(outs, claimant).value, policy, "N") == 1
}

pub fn vote_outputs_ok(
  outputs: List<Output>,
  vote_hash: ByteArray,
  policy: ByteArray,
  proposal_id: Int,
  pred: ByteArray,
  pred_pulp: Int,
  pred_yes: Bool,
  voter: ByteArray,
  next_pkh: ByteArray,
  pulp: Int,
  yes: Bool,
) -> Bool {
  let outs = script_outs(outputs, vote_hash)
  expect list.length(outs) == 2
  expect VoteNode { proposal_id: i1, pkh: p1, next_pkh: n1, pulp: pulp1, yes: yes1 } =
    inline(find_vote(outs, proposal_id, pred))
  expect VoteNode { proposal_id: i2, pkh: p2, next_pkh: n2, pulp: pulp2, yes: yes2 } =
    inline(find_vote(outs, proposal_id, voter))
  i1 == proposal_id && p1 == pred && n1 == voter && pulp1 == pred_pulp && yes1 == pred_yes && i2 == proposal_id && p2 == voter && n2 == next_pkh && pulp2 == pulp && yes2 == yes && qty(find_vote(outs, proposal_id, pred).value, policy, "V") == 1 && qty(find_vote(outs, proposal_id, voter).value, policy, "V") == 1
}

pub fn vote_sentinel_ok(outputs: List<Output>, vote_hash: ByteArray, policy: ByteArray, proposal_id: Int) -> Bool {
  let outs = script_outs(outputs, vote_hash)
  expect [out] = outs
  expect VoteNode { proposal_id: id, pkh, next_pkh, pulp, yes } = inline(out)
  id == proposal_id && bytearray.length(pkh) == 0 && bytearray.length(next_pkh) == 0 && pulp == 0 && !yes && qty(out.value, policy, "V") == 1
}

fn find_claim(outs: List<Output>, pkh: ByteArray) -> Output {
  when outs is {
    [] -> fail
    [head, ..tail] -> {
      expect ClaimNode { pkh: got, .. } = inline(head)
      if got == pkh { head } else { find_claim(tail, pkh) }
    }
  }
}

fn find_vote(outs: List<Output>, proposal_id: Int, pkh: ByteArray) -> Output {
  when outs is {
    [] -> fail
    [head, ..tail] -> {
      expect VoteNode { proposal_id: id, pkh: got, .. } = inline(head)
      if id == proposal_id && got == pkh { head } else { find_vote(tail, proposal_id, pkh) }
    }
  }
}

fn vote_snoc(nodes: List<VoteLink>, node: VoteLink) -> List<VoteLink> {
  when nodes is {
    [] -> [node]
    [head, ..tail] -> [head, ..vote_snoc(tail, node)]
  }
}

test second_claim_by_the_same_key_fails() fail {
  let first = insert_claim(genesis_claims(), #"aa")
  expect insert_claim(first, #"aa") == first
}

test two_distinct_claims_link() {
  let twice = insert_claim(insert_claim(genesis_claims(), #"bb"), #"aa")
  list.length(twice) == 3
}

test second_vote_by_the_same_key_fails() fail {
  let first = insert_vote(genesis_votes(1), 1, #"aa")
  expect insert_vote(first, 1, #"aa") == first
}

test the_same_key_can_vote_on_a_second_proposal() {
  let first = insert_vote(genesis_votes(1), 1, #"aa")
  let both = insert_vote(list.concat(first, genesis_votes(2)), 2, #"aa")
  list.length(both) == 4
}
