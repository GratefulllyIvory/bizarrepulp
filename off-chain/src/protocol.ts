import {
  deserializeDatum,
  guard,
  mint,
  output,
  referenceInput,
  spend,
  stringToHex,
  timeAt,
  TxBuilder,
  type BuiltTx,
  type Data,
  type IFetcher,
  type NetworkInput,
  type TxWallet,
  type UTxO,
  validity,
} from "@meshsdk/core";

import {
  adaAccounted,
  applyAdd,
  applyAnnual,
  applyBuy,
  applyClaim,
  applyCloseQuarter,
  applyEscrow,
  applyExecute,
  applyFreeClaim,
  applyFundDao,
  applyIssue,
  applyReclaimStake,
  applyReleaseEscrow,
  applyRemove,
  applySeed,
  applySpent,
  applySwapAda,
  applySwapPulp,
  PRECISION,
  pulpTotal,
  SUPPLY,
  SURPLUS,
  type Buckets,
  type Kind,
  type State,
} from "./accounting.js";
import { findSettingsUtxo, LANGUAGE_VERSION, type AppProvider, type SettingsRef } from "./contract.js";
import {
  action,
  decodeGame,
  decodeKind,
  decodeListing,
  decodeState,
  decodeVoucher,
  encodeBallot,
  encodeBirth,
  encodeGame,
  encodeListing,
  encodePosition,
  encodeProposal,
  encodeState,
  encodeVoucher,
  keyName,
  rosterIsOnDatum,
  type GameData,
  type ListingData,
} from "./data.js";
import { compileScripts, type PulpScripts, type SeedRef } from "./scripts.js";
import { bundledBlueprint } from "./blueprint.generated.js";

export type Party = { pkh: string; address: string };

export type SlotWindow = { fromSlot: number; untilSlot: number; now: bigint };

const PULP = stringToHex("PULP");
const AUTH = stringToHex("AUTH");
const LP = stringToHex("LP");

const script = (code: string) => ({ code, version: LANGUAGE_VERSION });

/** Next epoch boundary. Plutus refuses a TTL at or past this slot. */
async function epochHorizon(fetcher: IFetcher, tip: number): Promise<number> {
  let epochLength = 1200;
  try {
    const genesis = await fetcher.get("genesis");
    if (Number(genesis?.epoch_length) > 0) epochLength = Number(genesis.epoch_length);
  } catch {
    // The devnet default is 1,200 slots.
  }
  return (Math.floor(tip / epochLength) + 1) * epochLength;
}

export async function slotWindow(
  fetcher: IFetcher,
  network: NetworkInput,
  back = 30,
  ahead = 3000,
): Promise<SlotWindow> {
  const block = await fetcher.get("blocks/latest");
  const tip = Number(block?.slot);
  if (!Number.isFinite(tip)) throw new Error("the devnet returned no slot");
  const fromSlot = Math.max(0, tip - back);
  // A Plutus TTL at or past the next epoch boundary is rejected.
  const untilSlot = Math.min(tip + ahead, (await epochHorizon(fetcher, tip)) - 1);
  if (untilSlot <= tip) throw new Error("no validity room before the epoch horizon");
  return { fromSlot, untilSlot, now: BigInt(timeAt(network, fromSlot)) };
}

/**
 * When the tip reaches the upper bound, move that bound to the new epoch
 * horizon. The lower bound, which the scripts read as "now", stays put.
 */
export async function holdWindow(fetcher: IFetcher, window: SlotWindow): Promise<SlotWindow> {
  const block = await fetcher.get("blocks/latest");
  let tip = Number(block?.slot);
  if (!Number.isFinite(tip)) throw new Error("the devnet returned no slot");
  // invalidHereafter is exclusive. A build that starts a few slots early can
  // be submitted on the bound, which the ledger rejects.
  const slack = 40;
  if (tip + slack < window.untilSlot) return window;
  let untilSlot = (await epochHorizon(fetcher, tip)) - 1;
  if (tip + slack >= untilSlot) {
    const waitSlots = Math.max(1, untilSlot - tip + 2);
    await new Promise((resolve) => setTimeout(resolve, waitSlots * 200 + 500));
    const next = await fetcher.get("blocks/latest");
    tip = Number(next?.slot);
    if (!Number.isFinite(tip)) throw new Error("the devnet returned no slot");
    untilSlot = (await epochHorizon(fetcher, tip)) - 1;
  }
  if (untilSlot <= tip) throw new Error("the devnet tip is outside the Plutus forecast horizon");
  return { ...window, untilSlot };
}

function pulpUnit(policy: string): string {
  return policy + PULP;
}

function authUnit(policy: string): string {
  return policy + AUTH;
}

function lpUnit(policy: string): string {
  return policy + LP;
}

function protocolValue(policy: string, buckets: Buckets) {
  return {
    lovelace: SURPLUS + adaAccounted(buckets),
    [pulpUnit(policy)]: pulpTotal(buckets),
    [authUnit(policy)]: 1n,
  };
}

/** Lovelace that covers a min-UTxO output holding one fungible token on this devnet. */
const MIN_TOKEN_ADA = 2_000_000n;

function tokenOutput(address: string, unit: string, quantity: bigint, label: string) {
  return output({ address, value: { [unit]: quantity }, label });
}

export class PulpProtocol {
  private scripts?: PulpScripts;
  private readonly scriptRefs = new Map<string, UTxO>();
  /** The live datum has the roster field. A 17-field press must be written back the same way. */
  private datumHasPools = true;
  window?: SlotWindow;

  /** Use the scripts already published on this devnet instead of a fresh compile. */
  useLive(scripts: PulpScripts) {
    this.scripts = scripts;
  }

  noteReference(code: string, utxo: UTxO) {
    this.scriptRefs.set(code, utxo);
  }

  /** Publish one reference script and return the built transaction. The caller submits it. */
  lockReference(code: string, holder: string): Promise<BuiltTx> {
    return this.build([
      output({
        address: holder,
        value: { lovelace: 90_000_000n },
        scriptRef: { code, version: LANGUAGE_VERSION },
        label: "script-ref",
      }),
    ]);
  }

  constructor(
    private readonly provider: AppProvider,
    private readonly network: NetworkInput,
    private readonly settings: SettingsRef,
    private readonly payer: TxWallet,
  ) {}

  get bound(): PulpScripts {
    if (!this.scripts) throw new Error("bootstrap the protocol before using it");
    return this.scripts;
  }

  /** Compile against a seed. Bootstrap spends that seed. */
  compile(seed: SeedRef): PulpScripts {
    if (bundledBlueprint === null) throw new Error("no blueprint is bundled");
    this.scripts = compileScripts(
      bundledBlueprint,
      { policyId: this.settings.policyId, tokenName: this.settings.tokenName },
      seed,
      this.network,
    );
    return this.scripts;
  }

  async currentWindow(): Promise<SlotWindow> {
    this.window = this.window
      ? await holdWindow(this.provider, this.window)
      : await slotWindow(this.provider, this.network);
    return this.window;
  }

  /** The script attached, or the reference output published for it. */
  private plutus(code: string) {
    const reference = this.scriptRefs.get(code);
    return reference
      ? { reference, version: LANGUAGE_VERSION }
      : { code, version: LANGUAGE_VERSION };
  }

  /**
   * Lock each spend and mint script in its own reference output. The protocol
   * spend script is about 15 KB, so inlining it leaves no room under the
   * 16 KB transaction limit once another input or script is added.
   * `holder` must not be a fee payer: coin selection would spend the output
   * and the reference would disappear.
   */
  async publishReferences(holder: string): Promise<void> {
    const codes = [
      this.bound.protocol,
      this.bound.lp,
      this.bound.position,
      this.bound.proposal,
      this.bound.gameNft,
      this.bound.game,
      this.bound.key,
      this.bound.market,
      this.bound.voucher,
      this.bound.vote,
    ];
    for (const code of new Set(codes)) {
      if (this.scriptRefs.has(code)) continue;
      console.log(`publishing reference script (${code.length / 2} bytes)`);
      const built = await this.build([
        output({
          address: holder,
          // About 4310 lovelace per byte. 90 ADA covers a 15 KB script.
          value: { lovelace: 90_000_000n },
          scriptRef: { code, version: LANGUAGE_VERSION },
          label: "script-ref",
        }),
      ]);
      await built.sign();
      await built.submit();
      console.log(`reference script submitted ${built.txHash}`);
      const deadline = Date.now() + 180_000;
      let found: UTxO | undefined;
      while (Date.now() < deadline && !found) {
        try {
          const utxos = await this.provider.fetchUTxOs(built.txHash);
          found = utxos.find((utxo) => utxo.output.scriptRef || utxo.output.scriptHash);
        } catch {
          found = undefined;
        }
        if (!found) await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      if (!found) throw new Error("reference script output was not indexed");
      this.scriptRefs.set(code, found);
    }
  }

  async readState(): Promise<{ utxo: UTxO; state: State }> {
    const utxos = await this.provider.fetchAddressUTxOs(this.bound.protocolAddress);
    const utxo = utxos.find((item) => item.output.plutusData !== undefined);
    if (!utxo?.output.plutusData) throw new Error("protocol UTxO not found");
    const raw = deserializeDatum(utxo.output.plutusData);
    this.datumHasPools = rosterIsOnDatum(raw);
    const state = decodeState(raw);
    return { utxo, state };
  }

  private async build(parts: readonly object[], payer: TxWallet = this.payer): Promise<BuiltTx> {
    const builder = new TxBuilder({ network: this.network, provider: this.provider });
    return builder.build(parts as Parameters<TxBuilder["build"]>[0], { payer });
  }

  private async frame(signers: string[], parts: readonly object[], payer?: TxWallet) {
    const settingsUtxo = await findSettingsUtxo(this.provider, this.settings);
    if (!settingsUtxo) throw new Error("settings UTxO not found");
    const window = await this.currentWindow();
    return this.build(
      [
        validity({ invalidBefore: window.fromSlot, invalidHereafter: window.untilSlot }),
        referenceInput({ utxo: settingsUtxo, label: "settings" }),
        ...signers.map((keyHash) => guard.pubKey({ keyHash })),
        ...parts,
      ],
      payer,
    );
  }

  private continueProtocol(utxo: UTxO, redeemer: Data, next: State) {
    return [
      spend.plutus({
        utxo,
        script: this.plutus(this.bound.protocol),
        redeemer: { data: redeemer },
        label: "protocol",
      }),
      output({
        address: this.bound.protocolAddress,
        value: protocolValue(this.bound.pulpPolicy, next.buckets),
        datum: { type: "inline", data: encodeState(next, this.datumHasPools) },
        label: "protocol-next",
      }),
    ];
  }

  async bootstrap(seed: UTxO, birth: {
    purchasable: Party;
    platform: Party;
    quarterMs: bigint;
    yearMs: bigint;
    stakeWindowMs: bigint;
    claimSunset: bigint;
    genesis: bigint;
  }): Promise<BuiltTx> {
    const scripts = this.compile({ txHash: seed.input.txHash, outputIndex: seed.input.outputIndex });
    const { initialBuckets, initialParams } = await import("./accounting.js");
    const params = initialParams({
      purchasablePkh: birth.purchasable.pkh,
      platformPkh: birth.platform.pkh,
      quarterMs: birth.quarterMs,
      yearMs: birth.yearMs,
      stakeWindowMs: birth.stakeWindowMs,
      claimSunset: birth.claimSunset,
    });
    const buckets = initialBuckets(birth.genesis);
    const state: State = {
      ids: {
        pulpPolicy: scripts.pulpPolicy,
        lpPolicy: scripts.lpPolicy,
        positionHash: scripts.positionHash,
        proposalHash: scripts.proposalHash,
        gameHash: scripts.gameHash,
        keyPolicy: scripts.keyPolicy,
        gamePolicy: scripts.gamePolicy,
        marketHash: scripts.marketHash,
        voucherHash: scripts.voucherHash,
        voteHash: scripts.voteHash,
      },
      params,
      buckets,
    };
    return this.frame([], [
      spend.pubKey({ utxo: seed, label: "seed" }),
      mint.plutus({
        script: script(scripts.bootstrap),
        redeemer: { data: encodeBirth({
          purchasablePkh: birth.purchasable.pkh,
          platformPkh: birth.platform.pkh,
          quarterMs: birth.quarterMs,
          yearMs: birth.yearMs,
          stakeWindowMs: birth.stakeWindowMs,
          claimSunset: birth.claimSunset,
          genesis: birth.genesis,
        }) },
        assets: { [PULP]: SUPPLY, [AUTH]: 1n },
      }),
      output({
        address: scripts.protocolAddress,
        value: protocolValue(scripts.pulpPolicy, buckets),
        datum: { type: "inline", data: encodeState(state) },
        label: "protocol-next",
      }),
    ]);
  }

  async freeClaim(claimant: Party): Promise<BuiltTx> {
    const window = await this.currentWindow();
    const { utxo, state } = await this.readState();
    let buckets = state.buckets;
    try {
      buckets = applyFreeClaim(state.buckets, state.params, claimant.pkh, window.now);
    } catch {
      // Build anyway. A repeat claim or a closed claim is rejected by the script.
    }
    return this.frame([claimant.pkh], [
      ...this.continueProtocol(utxo, action.freeClaim(claimant.pkh), { ...state, buckets }),
      tokenOutput(claimant.address, pulpUnit(state.ids.pulpPolicy), state.params.freeClaimAmount, "claim"),
    ]);
  }

  async buy(pulp: bigint, buyer: Party): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const bought = applyBuy(state.buckets, state.params, pulp);
    const parts = [
      ...this.continueProtocol(utxo, action.buy(pulp, buyer.pkh), { ...state, buckets: bought.buckets }),
      tokenOutput(buyer.address, pulpUnit(state.ids.pulpPolicy), pulp, "bought"),
    ];
    if (bought.toPayee > 0n) {
      parts.push(output({
        address: await this.partyAddress(state.params.purchasablePkh),
        value: { lovelace: bought.toPayee },
        label: "payee",
      }));
    }
    return this.frame([buyer.pkh], parts);
  }

  async publish(game: GameData): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    return this.frame([], [
      referenceInput({ utxo, label: "protocol-ref" }),
      mint.plutus({
        script: this.plutus(this.bound.gameNft),
        redeemer: { data: encodeGame(game) },
        assets: { [game.contentHash]: 1n },
      }),
      output({
        address: this.bound.gameAddress,
        value: { lovelace: 3_000_000n, [this.bound.gamePolicy + game.contentHash]: 1n },
        datum: { type: "inline", data: encodeGame(game) },
        label: "game",
      }),
    ]);
  }

  async expand(gameUtxo: UTxO, maxCopies: bigint, owner: Party): Promise<BuiltTx> {
    const game = decodeGame(deserializeDatum(gameUtxo.output.plutusData!));
    const next = { ...game, maxCopies };
    return this.frame([owner.pkh], [
      spend.plutus({
        utxo: gameUtxo,
        script: this.plutus(this.bound.game),
        redeemer: { data: { alternative: 0, fields: [maxCopies] } },
        label: "game",
      }),
      output({
        address: this.bound.gameAddress,
        value: valueOf(gameUtxo),
        datum: { type: "inline", data: encodeGame(next) },
        label: "game-next",
      }),
    ]);
  }

  async mintEdition(gameUtxo: UTxO, recipient: Party): Promise<BuiltTx> {
    const game = decodeGame(deserializeDatum(gameUtxo.output.plutusData!));
    const { utxo, state } = await this.readState();
    const buckets = applySpent(state.buckets, state.params, game.mintPrice);
    const edition = game.minted + 1n;
    const name = keyName(game.contentHash, edition);
    return this.frame([], [
      ...this.continueProtocol(utxo, action.receiveSpent(game.mintPrice), { ...state, buckets }),
      spend.plutus({
        utxo: gameUtxo,
        script: this.plutus(this.bound.game),
        redeemer: { data: { alternative: 1, fields: [] } },
        label: "game",
      }),
      output({
        address: this.bound.gameAddress,
        value: { lovelace: 3_000_000n, [this.bound.gamePolicy + game.contentHash]: 1n },
        datum: { type: "inline", data: encodeGame({ ...game, minted: edition }) },
        label: "game-next",
      }),
      mint.plutus({
        script: this.plutus(this.bound.key),
        redeemer: { data: { alternative: 0, fields: [] } },
        assets: { [name]: 1n },
      }),
      tokenOutput(recipient.address, this.bound.keyPolicy + name, 1n, "key"),
    ]);
  }

  async cancelListing(listingUtxo: UTxO, payer?: TxWallet): Promise<BuiltTx> {
    const listing = decodeListing(deserializeDatum(listingUtxo.output.plutusData!));
    const { utxo } = await this.readState();
    const name = keyName(listing.gameHash, listing.edition);
    return this.frame([listing.seller], [
      referenceInput({ utxo, label: "protocol-ref" }),
      spend.plutus({
        utxo: listingUtxo,
        script: this.plutus(this.bound.market),
        redeemer: { data: { alternative: 1, fields: [] } },
        label: "listing",
      }),
      tokenOutput(await this.partyAddress(listing.seller), this.bound.keyPolicy + name, 1n, "returned"),
    ], payer);
  }

  async giveToken(utxo: UTxO, unit: string, to: Party, payer?: TxWallet): Promise<BuiltTx> {
    return this.frame([], [
      spend.pubKey({ utxo, label: "token-in" }),
      tokenOutput(to.address, unit, 1n, "token-out"),
    ], payer);
  }

  async list(keyUtxo: UTxO, listing: ListingData, payer?: TxWallet): Promise<BuiltTx> {
    const name = keyName(listing.gameHash, listing.edition);
    return this.frame([listing.seller], [
      spend.pubKey({ utxo: keyUtxo, label: "key-in" }),
      output({
        address: this.bound.marketAddress,
        value: { lovelace: 3_000_000n, [this.bound.keyPolicy + name]: 1n },
        datum: { type: "inline", data: encodeListing(listing) },
        label: "listing",
      }),
    ], payer);
  }

  async buyListing(listingUtxo: UTxO, gameUtxo: UTxO, buyer: Party, payer?: TxWallet): Promise<BuiltTx> {
    const listing = decodeListing(deserializeDatum(listingUtxo.output.plutusData!));
    const game = decodeGame(deserializeDatum(gameUtxo.output.plutusData!));
    const { utxo, state } = await this.readState();
    const rate = listing.seller === game.owner ? 0n : game.royaltyBps;
    const royalty = (listing.price * rate) / 10_000n;
    const fee = (listing.price * state.params.platformFeeBps) / 10_000n;
    const rest = listing.price - royalty - fee;
    const name = keyName(listing.gameHash, listing.edition);
    const unit = listing.currency === "ada" ? "lovelace" : pulpUnit(state.ids.pulpPolicy);
    const pay = (address: string, amount: bigint, label: string) =>
      output({ address, value: { [unit]: amount }, label });
    const parts = [
      referenceInput({ utxo, label: "protocol-ref" }),
      referenceInput({ utxo: gameUtxo, label: "game-ref" }),
      spend.plutus({
        utxo: listingUtxo,
        script: this.plutus(this.bound.market),
        redeemer: { data: { alternative: 0, fields: [buyer.pkh] } },
        label: "listing",
      }),
      tokenOutput(buyer.address, this.bound.keyPolicy + name, 1n, "sold"),
    ];
    if (rest <= 0n) throw new Error("listing price does not cover the fee");
    parts.push(pay(await this.partyAddress(listing.seller), rest, "seller"));
    if (royalty > 0n) parts.push(pay(await this.partyAddress(game.royaltyPkh), royalty, "royalty"));
    if (fee > 0n) parts.push(pay(await this.partyAddress(state.params.platformPkh), fee, "fee"));
    return this.frame([buyer.pkh], parts, payer);
  }

  private addresses = new Map<string, string>();

  remember(party: Party) {
    this.addresses.set(party.pkh, party.address);
  }

  private async partyAddress(pkh: string): Promise<string> {
    const address = this.addresses.get(pkh);
    if (!address) throw new Error(`no address recorded for ${pkh}`);
    return address;
  }

  async seedPool(): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const buckets = applySeed(state.buckets, state.params);
    return this.frame([], this.continueProtocol(utxo, action.seed(), { ...state, buckets }));
  }

  async swapAda(lovelace: bigint, trader: Party, payer?: TxWallet): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const swap = applySwapAda(state.buckets, lovelace);
    return this.frame([trader.pkh], [
      ...this.continueProtocol(utxo, action.swapAda(lovelace, trader.pkh), { ...state, buckets: swap.buckets }),
      tokenOutput(trader.address, pulpUnit(state.ids.pulpPolicy), swap.pulpOut, "swapped"),
    ], payer);
  }

  async swapPulp(pulpUtxo: UTxO, pulp: bigint, trader: Party, payer?: TxWallet): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const swap = applySwapPulp(state.buckets, pulp);
    const unit = pulpUnit(state.ids.pulpPolicy);
    const held = quantity(pulpUtxo, unit);
    // A token output needs more than the pool's ADA when the swap is small.
    // The pool still pays exactly lovelaceOut; the payer supplies the rest.
    const coin = held > pulp && swap.lovelaceOut < MIN_TOKEN_ADA ? MIN_TOKEN_ADA : swap.lovelaceOut;
    const value: { lovelace: bigint; [asset: string]: bigint } = { lovelace: coin };
    if (held > pulp) value[unit] = held - pulp;
    return this.frame([trader.pkh], [
      spend.pubKey({ utxo: pulpUtxo, label: "pulp-in" }),
      ...this.continueProtocol(utxo, action.swapPulp(pulp, trader.pkh), { ...state, buckets: swap.buckets }),
      output({ address: trader.address, value, label: "trader" }),
    ], payer);
  }

  async addLiquidity(lovelace: bigint, pulp: bigint, provider: Party, payer?: TxWallet): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const added = applyAdd(state.buckets, lovelace, pulp);
    const debt = (added.shares * state.buckets.accReward) / PRECISION;
    return this.frame([provider.pkh], [
      ...this.continueProtocol(utxo, action.addLiquidity(lovelace, pulp, provider.pkh), {
        ...state,
        buckets: added.buckets,
      }),
      mint.plutus({
        script: this.plutus(this.bound.lp),
        redeemer: { data: { alternative: 0, fields: [] } },
        assets: { [LP]: added.shares },
      }),
      output({
        address: this.bound.positionAddress,
        value: { lovelace: 3_000_000n, [lpUnit(this.bound.lpPolicy)]: added.shares },
        datum: { type: "inline", data: encodePosition(provider.pkh, added.shares, debt) },
        label: "position",
      }),
    ], payer);
  }

  async removeLiquidity(positionUtxo: UTxO, provider: Party, payer?: TxWallet): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const shares = intField(positionUtxo, 1);
    const removed = applyRemove(state.buckets, shares);
    return this.frame([provider.pkh], [
      spend.plutus({
        utxo: positionUtxo,
        script: this.plutus(this.bound.position),
        redeemer: { data: { alternative: 1, fields: [] } },
        label: "position",
      }),
      ...this.continueProtocol(utxo, action.removeLiquidity(shares, provider.pkh), {
        ...state,
        buckets: removed.buckets,
      }),
      mint.plutus({
        script: this.plutus(this.bound.lp),
        redeemer: { data: { alternative: 0, fields: [] } },
        assets: { [LP]: -shares },
      }),
      output({
        address: provider.address,
        value: {
          lovelace: removed.lovelaceOut < MIN_TOKEN_ADA ? MIN_TOKEN_ADA : removed.lovelaceOut,
          [pulpUnit(state.ids.pulpPolicy)]: removed.pulpOut,
        },
        label: "withdrawn",
      }),
    ], payer);
  }

  async claimRewards(positionUtxo: UTxO, owner: Party, payer?: TxWallet): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const shares = intField(positionUtxo, 1);
    const debt = intField(positionUtxo, 2);
    const owed = applyClaim(state.buckets, shares, debt);
    const buckets = { ...state.buckets, rewardReserve: state.buckets.rewardReserve - owed };
    const nextDebt = (shares * state.buckets.accReward) / PRECISION;
    return this.frame([owner.pkh], [
      spend.plutus({
        utxo: positionUtxo,
        script: this.plutus(this.bound.position),
        redeemer: { data: { alternative: 0, fields: [] } },
        label: "position",
      }),
      ...this.continueProtocol(utxo, action.claimRewards(shares), { ...state, buckets }),
      output({
        address: this.bound.positionAddress,
        value: { lovelace: 3_000_000n, [lpUnit(this.bound.lpPolicy)]: shares },
        datum: { type: "inline", data: encodePosition(owner.pkh, shares, nextDebt) },
        label: "position-next",
      }),
      tokenOutput(owner.address, pulpUnit(state.ids.pulpPolicy), owed, "rewards"),
    ], payer);
  }

  async openProposal(kind: Kind): Promise<{ built: BuiltTx; id: bigint; end: bigint }> {
    const window = await this.currentWindow();
    const { utxo, state } = await this.readState();
    const id = state.buckets.nextProposal;
    const end = window.now + state.params.quarterMs;
    const buckets = { ...state.buckets, nextProposal: id + 1n };
    const built = await this.frame([], [
      ...this.continueProtocol(utxo, action.openProposal(kind), { ...state, buckets }),
      output({
        address: this.bound.proposalAddress,
        value: { lovelace: 3_000_000n },
        datum: {
          type: "inline",
          data: encodeProposal({
            id,
            kind,
            yes: 0n,
            no: 0n,
            start: window.now,
            end,
            voters: [],
            executed: false,
          }),
        },
        label: "proposal",
      }),
    ]);
    return { built, id, end };
  }

  async castVote(proposalUtxo: UTxO, voter: Party, pulp: bigint, yesVote: boolean, pulpUtxo: UTxO, kind: Kind): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const fields = datumFields(proposalUtxo);
    const id = intRaw(fields[0]);
    const yesCount = intRaw(fields[2]);
    const noCount = intRaw(fields[3]);
    const start = intRaw(fields[4]);
    const end = intRaw(fields[5]);
    const voters = listBytes(fields[6]);
    const buckets = applyEscrow(state.buckets, pulp);
    const unit = pulpUnit(state.ids.pulpPolicy);
    const held = quantity(pulpUtxo, unit);
    const parts = [
      spend.pubKey({ utxo: pulpUtxo, label: "vote-pulp" }),
      ...this.continueProtocol(utxo, action.castVote(id, voter.pkh, pulp, yesVote), { ...state, buckets }),
      spend.plutus({
        utxo: proposalUtxo,
        script: this.plutus(this.bound.proposal),
        redeemer: { data: { alternative: 0, fields: [voter.pkh, pulp, yesVote ? { alternative: 1, fields: [] } : { alternative: 0, fields: [] }] } },
        label: "proposal",
      }),
      output({
        address: this.bound.proposalAddress,
        value: { lovelace: 3_000_000n },
        datum: {
          type: "inline",
          data: encodeProposal({
            id,
            kind,
            yes: yesVote ? yesCount + pulp : yesCount,
            no: yesVote ? noCount : noCount + pulp,
            start,
            end,
            voters: [...voters, voter.pkh],
            executed: false,
          }),
        },
        label: "proposal-next",
      }),
      output({
        address: this.bound.voteAddress,
        value: { lovelace: 3_000_000n },
        datum: {
          type: "inline",
          data: encodeBallot({ proposalId: id, voter: voter.pkh, pulp, yes: yesVote }),
        },
        label: "ballot",
      }),
    ];
    if (held > pulp) {
      parts.push(output({
        address: voter.address,
        value: { [unit]: held - pulp },
        label: "voter-change",
      }));
    }
    return this.frame([voter.pkh], parts);
  }

  async execute(proposalUtxo: UTxO, kind: Kind, yesVotes: bigint, noVotes: bigint): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const passed = yesVotes > noVotes;
    const next = applyExecute(state, kind, passed);
    const parts = [
      spend.plutus({
        utxo: proposalUtxo,
        script: this.plutus(this.bound.proposal),
        redeemer: { data: { alternative: 1, fields: [] } },
        label: "proposal",
      }),
      ...this.continueProtocol(utxo, action.execute(), next),
      output({
        address: this.bound.proposalAddress,
        value: { lovelace: 3_000_000n },
        datum: {
          type: "inline",
          data: encodeProposal({
            id: intField(proposalUtxo, 0),
            kind,
            yes: yesVotes,
            no: noVotes,
            start: intField(proposalUtxo, 4),
            end: intField(proposalUtxo, 5),
            voters: listBytes(datumFields(proposalUtxo)[6]),
            executed: true,
          }),
        },
        label: "proposal-next",
      }),
    ];
    if (passed && kind.kind === "pay") {
      const value: { lovelace?: bigint; [unit: string]: bigint | undefined } = {};
      if (kind.lovelace > 0n) value.lovelace = kind.lovelace;
      if (kind.pulp > 0n) value[pulpUnit(state.ids.pulpPolicy)] = kind.pulp;
      parts.push(output({
        address: await this.partyAddress(kind.recipient),
        value: value as { lovelace: bigint },
        label: "payout",
      }));
    }
    return this.frame([], parts);
  }

  async reclaimVote(ballotUtxo: UTxO, proposalUtxo: UTxO, voter: Party, payer?: TxWallet): Promise<BuiltTx> {
    const ballot = decodeBallot(ballotUtxo);
    const { utxo, state } = await this.readState();
    const buckets = applyReleaseEscrow(state.buckets, ballot.pulp);
    return this.frame([voter.pkh], [
      referenceInput({ utxo: proposalUtxo, label: "proposal-ref" }),
      spend.plutus({
        utxo: ballotUtxo,
        script: this.plutus(this.bound.vote),
        redeemer: { data: { alternative: 0, fields: [] } },
        label: "ballot",
      }),
      ...this.continueProtocol(utxo, action.reclaimVote(ballot.proposalId, voter.pkh), { ...state, buckets }),
      tokenOutput(voter.address, pulpUnit(state.ids.pulpPolicy), ballot.pulp, "returned"),
    ], payer);
  }

  async closeQuarter(): Promise<BuiltTx> {
    const window = await this.currentWindow();
    const { utxo, state } = await this.readState();
    const buckets = applyCloseQuarter(state.buckets, state.params, window.now);
    return this.frame([], this.continueProtocol(utxo, action.closeQuarter(), { ...state, buckets }));
  }

  async annual(): Promise<BuiltTx> {
    const window = await this.currentWindow();
    const { utxo, state } = await this.readState();
    const buckets = applyAnnual(state.buckets, state.params, window.now);
    return this.frame([], this.continueProtocol(utxo, action.annual(), { ...state, buckets }));
  }

  async fundDao(lovelace: bigint): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const buckets = applyFundDao(state.buckets, lovelace);
    return this.frame([], this.continueProtocol(utxo, action.fundDao(lovelace), { ...state, buckets }));
  }

  async issueStake(recipient: Party, amount: bigint): Promise<BuiltTx> {
    const window = await this.currentWindow();
    const { utxo, state } = await this.readState();
    const buckets = applyIssue(state.buckets, amount);
    const expire = window.now + state.params.stakeWindowMs;
    return this.frame([], [
      ...this.continueProtocol(utxo, action.issueStake(recipient.pkh, amount), { ...state, buckets }),
      output({
        address: this.bound.voucherAddress,
        value: { lovelace: 3_000_000n, [pulpUnit(state.ids.pulpPolicy)]: amount },
        datum: { type: "inline", data: encodeVoucher(recipient.pkh, amount, expire) },
        label: "voucher",
      }),
    ]);
  }

  async takeStake(voucherUtxo: UTxO, recipient: Party): Promise<BuiltTx> {
    const note = decodeVoucher(deserializeDatum(voucherUtxo.output.plutusData!));
    return this.frame([recipient.pkh], [
      spend.plutus({
        utxo: voucherUtxo,
        script: this.plutus(this.bound.voucher),
        redeemer: { data: { alternative: 0, fields: [] } },
        label: "voucher",
      }),
      tokenOutput(recipient.address, pulpUnit(this.bound.pulpPolicy), note.amount, "stake"),
    ]);
  }

  async reclaimStake(voucherUtxo: UTxO): Promise<BuiltTx> {
    const note = decodeVoucher(deserializeDatum(voucherUtxo.output.plutusData!));
    const { utxo, state } = await this.readState();
    const buckets = applyReclaimStake(state.buckets, note.amount);
    return this.frame([], [
      spend.plutus({
        utxo: voucherUtxo,
        script: this.plutus(this.bound.voucher),
        redeemer: { data: { alternative: 1, fields: [] } },
        label: "voucher",
      }),
      ...this.continueProtocol(utxo, action.reclaimStake(), { ...state, buckets }),
    ]);
  }
}

function decodeBallot(utxo: UTxO): { proposalId: bigint; voter: string; pulp: bigint; yes: boolean } {
  const fields = datumFields(utxo);
  return {
    proposalId: intRaw(fields[0]),
    voter: bytesRaw(fields[1]),
    pulp: intRaw(fields[2]),
    yes: (fields[3] as { alternative?: number }).alternative === 1,
  };
}

function datumFields(utxo: UTxO): unknown[] {
  const decoded = deserializeDatum<{ fields?: unknown[] }>(utxo.output.plutusData!);
  if (!decoded.fields) throw new Error("datum has no fields");
  return decoded.fields;
}

function intField(utxo: UTxO, index: number): bigint {
  return intRaw(datumFields(utxo)[index]);
}

function intRaw(value: unknown): bigint {
  const item = value as { int?: number | bigint };
  if (item?.int === undefined) throw new Error("expected an int field");
  return BigInt(item.int);
}

function bytesRaw(value: unknown): string {
  const item = value as { bytes?: string };
  if (!item?.bytes) throw new Error("expected a bytes field");
  return item.bytes;
}

function listBytes(value: unknown): string[] {
  const item = value as { list?: { bytes?: string }[] };
  return (item.list ?? []).map((entry) => entry.bytes ?? "");
}

function kindFrom(value: unknown): Kind {
  return decodeKind(value);
}

function valueOf(utxo: UTxO): { lovelace: bigint } & Record<string, bigint> {
  const value: Record<string, bigint> = {};
  for (const asset of utxo.output.amount) value[asset.unit] = BigInt(asset.quantity);
  return value as { lovelace: bigint } & Record<string, bigint>;
}

function quantity(utxo: UTxO, unit: string): bigint {
  const amounts = utxo.output.amount;
  const found = amounts.find((asset) => asset.unit === unit);
  return found ? BigInt(found.quantity) : 0n;
}
