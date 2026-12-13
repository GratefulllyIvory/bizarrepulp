import {
  applyParamsToScript,
  builtinByteString,
  outputReference,
  resolveScriptHash,
  TxBuilder,
  type NetworkInput,
} from "@meshsdk/core";

import { findValidator, LANGUAGE_VERSION, type Blueprint } from "./contract.js";

export type SeedRef = { txHash: string; outputIndex: number };

export type SettingsScriptRef = { policyId: string; tokenName: string };

export type PulpScripts = {
  protocol: string;
  protocolHash: string;
  protocolAddress: string;
  bootstrap: string;
  pulpPolicy: string;
  lp: string;
  lpPolicy: string;
  position: string;
  positionHash: string;
  positionAddress: string;
  proposal: string;
  proposalHash: string;
  proposalAddress: string;
  gameNft: string;
  gamePolicy: string;
  game: string;
  gameHash: string;
  gameAddress: string;
  key: string;
  keyPolicy: string;
  market: string;
  marketHash: string;
  marketAddress: string;
  voucher: string;
  voucherHash: string;
  voucherAddress: string;
  vote: string;
  voteHash: string;
  voteAddress: string;
  voteMint: string;
  votePolicy: string;
  claim: string;
  claimHash: string;
  claimAddress: string;
  claimMint: string;
  claimPolicy: string;
  board: string;
  boardHash: string;
  boardAddress: string;
  poolLane: string;
  poolStake: string;
  openLane: string;
  openStake: string;
  governLane: string;
  governStake: string;
  executeLane: string;
  executeStake: string;
  payLane: string;
  payStake: string;
  cycleLane: string;
  cycleStake: string;
  juryLane: string;
  juryStake: string;
  seatLane: string;
  seatStake: string;
};

const code = (blueprint: Blueprint, suffix: string) => findValidator(blueprint, suffix);

function apply(compiled: string, params: object[]): string {
  return applyParamsToScript(compiled, params, "JSON");
}

function bytes(hex: string) {
  return builtinByteString(hex);
}

function hashOf(script: string): string {
  return resolveScriptHash(script, LANGUAGE_VERSION);
}

function addressOf(builder: TxBuilder, script: string): string {
  return builder.scriptAddress({ code: script, version: LANGUAGE_VERSION });
}

/**
 * Parameterise every validator. The protocol spend hash is fixed first. The
 * LP policy is the hash of the mint script that checks that spend script.
 * Bootstrap is parameterised by the seed UTxO and by every hash it records.
 */
export function compileScripts(
  blueprint: Blueprint,
  settings: SettingsScriptRef,
  seed: SeedRef,
  network: NetworkInput,
  councilPkh: string,
): PulpScripts {
  if (!/^[0-9a-fA-F]{56}$/.test(councilPkh)) {
    throw new Error("compile: a 28-byte council payment key hash is required");
  }
  const builder = new TxBuilder({ network });
  const settingsParams = [bytes(settings.policyId), bytes(settings.tokenName)];
  const council = bytes(councilPkh);
  const protocol = apply(code(blueprint, "protocol.spend"), [...settingsParams, council]);
  const protocolHash = hashOf(protocol);
  const protocolBytes = bytes(protocolHash);

  const lane = (suffix: string, withCouncil = false) =>
    apply(code(blueprint, suffix), withCouncil ? [protocolBytes, ...settingsParams, council] : [protocolBytes, ...settingsParams]);
  const poolLane = lane("pool_lane.withdraw");
  const openLane = lane("open_lane.withdraw", true);
  const governLane = lane("govern_lane.withdraw");
  const executeLane = lane("execute_lane.withdraw", true);
  const payLane = lane("pay_lane.withdraw");
  const cycleLane = lane("cycle_lane.withdraw", true);
  const juryLane = lane("jury_lane.withdraw");
  const seatLane = lane("seat_lane.withdraw");
  const poolStake = hashOf(poolLane);
  const openStake = hashOf(openLane);
  const governStake = hashOf(governLane);
  const executeStake = hashOf(executeLane);
  const payStake = hashOf(payLane);
  const cycleStake = hashOf(cycleLane);
  const juryStake = hashOf(juryLane);
  const seatStake = hashOf(seatLane);

  const lp = apply(code(blueprint, "lp.mint"), [protocolBytes, ...settingsParams]);
  const lpPolicy = hashOf(lp);

  const withProtocol = (suffix: string) =>
    apply(code(blueprint, suffix), [protocolBytes, ...settingsParams]);
  const withCouncil = (suffix: string) =>
    apply(code(blueprint, suffix), [protocolBytes, ...settingsParams, council]);

  const position = apply(code(blueprint, "position.spend"), [
    protocolBytes,
    bytes(lpPolicy),
    ...settingsParams,
  ]);
  const proposal = withProtocol("proposal.spend");
  const gameNft = withProtocol("game_nft.mint");
  const game = withCouncil("game.spend");
  const key = withProtocol("key.mint");
  const market = withCouncil("market.spend");
  const voucher = withProtocol("voucher.spend");
  const vote = withProtocol("vote.spend");
  const claim = withProtocol("claim.spend");
  const board = withCouncil("board.spend");

  const positionHash = hashOf(position);
  const proposalHash = hashOf(proposal);
  const gameHash = hashOf(game);
  const gamePolicy = hashOf(gameNft);
  const keyPolicy = hashOf(key);
  const marketHash = hashOf(market);
  const voucherHash = hashOf(voucher);
  const voteHash = hashOf(vote);
  const claimHash = hashOf(claim);
  const boardHash = hashOf(board);
  const claimMint = apply(code(blueprint, "claim_mint.mint"), [
    protocolBytes,
    bytes(claimHash),
    outputReference(seed.txHash, seed.outputIndex),
  ]);
  const voteMint = apply(code(blueprint, "vote_mint.mint"), [
    protocolBytes,
    bytes(voteHash),
    ...settingsParams,
  ]);
  const claimPolicy = hashOf(claimMint);
  const votePolicy = hashOf(voteMint);

  const bootstrap = apply(code(blueprint, "bootstrap.mint"), [
    outputReference(seed.txHash, seed.outputIndex),
    protocolBytes,
    bytes(positionHash),
    bytes(proposalHash),
    bytes(gameHash),
    bytes(marketHash),
    bytes(voucherHash),
    bytes(voteHash),
    bytes(lpPolicy),
    bytes(keyPolicy),
    bytes(gamePolicy),
    bytes(claimHash),
    bytes(claimPolicy),
    bytes(boardHash),
    bytes(votePolicy),
    bytes(poolStake),
    bytes(governStake),
    bytes(juryStake),
    bytes(seatStake),
    bytes(executeStake),
    bytes(cycleStake),
    bytes(payStake),
    bytes(openStake),
    ...settingsParams,
  ]);

  return {
    protocol,
    protocolHash,
    protocolAddress: addressOf(builder, protocol),
    bootstrap,
    pulpPolicy: hashOf(bootstrap),
    lp,
    lpPolicy,
    position,
    positionHash,
    positionAddress: addressOf(builder, position),
    proposal,
    proposalHash,
    proposalAddress: addressOf(builder, proposal),
    gameNft,
    gamePolicy,
    game,
    gameHash,
    gameAddress: addressOf(builder, game),
    key,
    keyPolicy,
    market,
    marketHash,
    marketAddress: addressOf(builder, market),
    voucher,
    voucherHash,
    voucherAddress: addressOf(builder, voucher),
    vote,
    voteHash,
    voteAddress: addressOf(builder, vote),
    voteMint,
    votePolicy,
    claim,
    claimHash,
    claimAddress: addressOf(builder, claim),
    claimMint,
    claimPolicy,
    board,
    boardHash,
    boardAddress: addressOf(builder, board),
    poolLane,
    poolStake,
    openLane,
    openStake,
    governLane,
    governStake,
    executeLane,
    executeStake,
    payLane,
    payStake,
    cycleLane,
    cycleStake,
    juryLane,
    juryStake,
    seatLane,
    seatStake,
  };
}
