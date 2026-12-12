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
): PulpScripts {
  const builder = new TxBuilder({ network });
  const settingsParams = [bytes(settings.policyId), bytes(settings.tokenName)];
  const protocol = apply(code(blueprint, "protocol.spend"), settingsParams);
  const protocolHash = hashOf(protocol);
  const protocolBytes = bytes(protocolHash);

  const lp = apply(code(blueprint, "lp.mint"), [protocolBytes, ...settingsParams]);
  const lpPolicy = hashOf(lp);

  const withProtocol = (suffix: string) =>
    apply(code(blueprint, suffix), [protocolBytes, ...settingsParams]);

  const position = apply(code(blueprint, "position.spend"), [
    protocolBytes,
    bytes(lpPolicy),
    ...settingsParams,
  ]);
  const proposal = withProtocol("proposal.spend");
  const gameNft = withProtocol("game_nft.mint");
  const game = withProtocol("game.spend");
  const key = withProtocol("key.mint");
  const market = withProtocol("market.spend");
  const voucher = withProtocol("voucher.spend");
  const vote = withProtocol("vote.spend");

  const positionHash = hashOf(position);
  const proposalHash = hashOf(proposal);
  const gameHash = hashOf(game);
  const gamePolicy = hashOf(gameNft);
  const keyPolicy = hashOf(key);
  const marketHash = hashOf(market);
  const voucherHash = hashOf(voucher);
  const voteHash = hashOf(vote);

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
  };
}
