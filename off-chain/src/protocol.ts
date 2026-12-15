import {
  certificate,
  deserializeDatum,
  guard,
  minCoin,
  mint,
  output,
  referenceInput,
  spend,
  withdrawal,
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
import { scriptHashToRewardAddress } from "@meshsdk/core-cst";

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
  applyReclaimStake,
  applyReleaseEscrow,
  applyReleaseIdle,
  applyRemove,
  applySeed,
  applySpent,
  applySwapAda,
  applySwapPulp,
  COPYRIGHT_BOND,
  COPYRIGHT_MS,
  copyrightBondToOpener,
  copyrightDelists,
  copyrightKindAtExecute,
  JURY_SIZE,
  juryBountyEach,
  juryTally,
  juryVoters,
  noteCouncil,
  stakePayouts,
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
  encodeBirth,
  decodeProposal,
  decodeBoard,
  encodeBoard,
  encodeClaimNode,
  encodeGame,
  encodeInitialBoard,
  encodeVoteNode,
  sealBoard,
  withJuror,
  withPayOpen,
  withPayVote,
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
const BOARD = stringToHex("BOARD");
const CLAIM_NODE = stringToHex("N");
const VOTE_NODE = stringToHex("V");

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

/** Lovelace that keeps one reference script at the chain's min-UTxO. */
export function referenceLovelace(address: string, code: string, coinsPerUtxoSize: number): bigint {
  return minCoin(
    output({
      address,
      value: {},
      scriptRef: { code, version: LANGUAGE_VERSION },
      label: "script-ref",
    }),
    { coinsPerUtxoSize },
  );
}

function tokenOutput(address: string, unit: string, quantity: bigint, label: string) {
  return output({ address, value: { [unit]: quantity }, label });
}

export class PulpProtocol {
  private scripts?: PulpScripts;
  private readonly scriptRefs = new Map<string, UTxO>();
  /** The live datum has the roster field. A 17-field press must be written back the same way. */
  private datumHasPools = true;
  private councilPkh?: string;
  window?: SlotWindow;

  /** Use the scripts already published on this devnet instead of a fresh compile. */
  useLive(scripts: PulpScripts) {
    this.scripts = scripts;
  }

  noteReference(code: string, utxo: UTxO) {
    this.scriptRefs.set(code, utxo);
  }

  /** Publish one reference script and return the built transaction. The caller submits it. */
  async lockReference(code: string, holder: string): Promise<BuiltTx> {
    return this.build([await this.referenceOutput(holder, code)]);
  }

  private async coinsPerUtxoSize(): Promise<number> {
    const params = await this.provider.fetchProtocolParameters(Number.NaN);
    if (!Number.isInteger(params.coinsPerUtxoSize) || params.coinsPerUtxoSize <= 0) {
      throw new Error("reference script: protocol parameters have no coinsPerUtxoSize");
    }
    return params.coinsPerUtxoSize;
  }

  private async referenceOutput(holder: string, code: string, coinsPerUtxoSize?: number) {
    const coins = coinsPerUtxoSize ?? (await this.coinsPerUtxoSize());
    return output({
      address: holder,
      value: { lovelace: referenceLovelace(holder, code, coins) },
      scriptRef: { code, version: LANGUAGE_VERSION },
      label: "script-ref",
    });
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
  compile(seed: SeedRef, councilPkh?: string): PulpScripts {
    if (bundledBlueprint === null) throw new Error("no blueprint is bundled");
    if (!councilPkh || !/^[0-9a-fA-F]{56}$/.test(councilPkh)) {
      throw new Error("compile: a 28-byte council payment key hash is required");
    }
    this.scripts = compileScripts(
      bundledBlueprint,
      { policyId: this.settings.policyId, tokenName: this.settings.tokenName },
      seed,
      this.network,
      councilPkh,
    );
    this.councilPkh = councilPkh;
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
   * Lock each spend and mint script in its own reference output, at that
   * output's min-UTxO. The largest script is near the 16 KB transaction
   * limit, so each one is published alone. `holder` must not be a fee payer:
   * coin selection would spend the output and the reference would disappear.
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
      this.bound.voteMint,
      this.bound.board,
      this.bound.claim,
      this.bound.claimMint,
      this.bound.poolLane,
      this.bound.openLane,
      this.bound.governLane,
      this.bound.executeLane,
      this.bound.payLane,
      this.bound.cycleLane,
      this.bound.juryLane,
      this.bound.seatLane,
    ];
    const held = await this.provider.fetchAddressUTxOs(holder);
    const byHash = new Map<string, string>([
      [this.bound.protocolHash, this.bound.protocol],
      [this.bound.lpPolicy, this.bound.lp],
      [this.bound.positionHash, this.bound.position],
      [this.bound.proposalHash, this.bound.proposal],
      [this.bound.gamePolicy, this.bound.gameNft],
      [this.bound.gameHash, this.bound.game],
      [this.bound.keyPolicy, this.bound.key],
      [this.bound.marketHash, this.bound.market],
      [this.bound.voucherHash, this.bound.voucher],
      [this.bound.voteHash, this.bound.vote],
      [this.bound.votePolicy, this.bound.voteMint],
      [this.bound.boardHash, this.bound.board],
      [this.bound.claimHash, this.bound.claim],
      [this.bound.claimPolicy, this.bound.claimMint],
      [this.bound.poolStake, this.bound.poolLane],
      [this.bound.openStake, this.bound.openLane],
      [this.bound.governStake, this.bound.governLane],
      [this.bound.executeStake, this.bound.executeLane],
      [this.bound.payStake, this.bound.payLane],
      [this.bound.cycleStake, this.bound.cycleLane],
      [this.bound.juryStake, this.bound.juryLane],
      [this.bound.seatStake, this.bound.seatLane],
    ]);
    for (const utxo of held) {
      const hash = utxo.output.scriptHash;
      const code = hash ? byHash.get(hash) : undefined;
      if (!code || this.scriptRefs.has(code)) continue;
      this.noteReference(code, utxo);
      console.log(`reusing reference script (${code.length / 2} bytes)`);
    }
    const coins = await this.coinsPerUtxoSize();
    for (const code of new Set(codes)) {
      if (this.scriptRefs.has(code)) continue;
      console.log(`publishing reference script (${code.length / 2} bytes)`);
      const built = await this.build([await this.referenceOutput(holder, code, coins)]);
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

  private laneStakeScripts() {
    return [
      ["pool", this.bound.poolLane, this.bound.poolStake],
      ["open", this.bound.openLane, this.bound.openStake],
      ["govern", this.bound.governLane, this.bound.governStake],
      ["execute", this.bound.executeLane, this.bound.executeStake],
      ["pay", this.bound.payLane, this.bound.payStake],
      ["cycle", this.bound.cycleLane, this.bound.cycleStake],
      ["jury", this.bound.juryLane, this.bound.juryStake],
      ["seat", this.bound.seatLane, this.bound.seatStake],
    ] as const;
  }

  /** Conway rejects the whole certificate set when any stake credential is already registered. */
  private async stakeCredentialRegistered(hash: string): Promise<boolean> {
    const networkId = this.network === "mainnet" ? 1 : 0;
    const host = this.network === "mainnet" ? "api" : this.network;
    if (host !== "api" && host !== "preprod" && host !== "preview") {
      throw new Error("lane registration lookup needs preprod, preview, or mainnet");
    }
    const response = await fetch(`https://${host}.koios.rest/api/v1/account_info`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        _stake_addresses: [String(scriptHashToRewardAddress(hash, networkId))],
      }),
    });
    if (!response.ok) throw new Error(`lane registration lookup failed (${response.status})`);
    const rows = (await response.json()) as Array<{ status?: string }>;
    return Array.isArray(rows) && rows.some((row) => row.status === "registered");
  }

  /** Names and sizes only. Stake hashes stay off the log. */
  async laneRegistration(): Promise<Array<{ name: string; bytes: number; registered: boolean }>> {
    const rows = [];
    for (const [name, code, hash] of this.laneStakeScripts()) {
      rows.push({
        name,
        bytes: code.length / 2,
        registered: await this.stakeCredentialRegistered(hash),
      });
    }
    return rows;
  }

  /**
   * Register each lane stake credential once. Credentials already on chain are
   * skipped: a second registration fails the whole transaction. The publish
   * handler accepts only registration, so the 2 ADA deposit stays locked.
   * Call this after the lane reference scripts are published and before the
   * first protocol spend. Returns undefined when every lane is already registered.
   */
  async registerLanes(payer: TxWallet = this.payer): Promise<BuiltTx | undefined> {
    const status = await this.laneRegistration();
    const byName = new Map(this.laneStakeScripts().map((lane) => [lane[0], lane]));
    const pending: Array<ReturnType<PulpProtocol["laneStakeScripts"]>[number]> = [];
    for (const row of status) {
      if (row.registered) {
        console.log(`${row.name} lane already registered`);
        continue;
      }
      const lane = byName.get(row.name);
      if (!lane) throw new Error(`missing ${row.name} lane`);
      pending.push(lane);
    }
    if (pending.length === 0) return undefined;
    console.log(`registering ${pending.map(([name, code]) => `${name} (${code.length / 2} bytes)`).join(", ")}`);
    return this.build(
      pending.map(([name, code, hash]) =>
        certificate.stakeRegistration({
          stake: { type: "SCRIPT", value: hash },
          witness: {
            plutus: this.plutus(code),
            redeemer: { data: { alternative: 0, fields: [] } },
          },
          label: `${name}-register`,
        }),
      ),
      payer,
    );
  }

  async readState(): Promise<{ utxo: UTxO; state: State }> {
    const utxos = await this.provider.fetchAddressUTxOs(this.bound.protocolAddress);
    // The spend script hash did not change with the seed, so an earlier genesis
    // can still sit at this address. AUTH belongs to this mint only.
    const auth = authUnit(this.bound.pulpPolicy);
    const utxo = utxos.find((item) => item.output.plutusData !== undefined && quantity(item, auth) === 1n);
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

  private async readBoard(): Promise<UTxO> {
    const utxos = await this.provider.fetchAddressUTxOs(this.bound.boardAddress);
    const unit = this.bound.pulpPolicy + BOARD;
    const utxo = utxos.find((item) => item.output.plutusData !== undefined && quantity(item, unit) === 1n);
    if (!utxo?.output.plutusData) throw new Error("board UTxO not found");
    return utxo;
  }

  /**
   * Every protocol spend also spends the pay board. Pass `boardDatum` when the
   * action rewrites it. Otherwise the same datum and the same lovelace continue.
   */
  private async continueProtocol(utxo: UTxO, redeemer: Data, next: State, boardDatum?: Data) {
    const board = await this.readBoard();
    const lovelace = quantity(board, "lovelace");
    const datum = boardDatum ?? encodeBoard(decodeBoard(deserializeDatum(board.output.plutusData!)));
    const lanes = this.lanesFor(redeemer);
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
      spend.plutus({
        utxo: board,
        script: this.plutus(this.bound.board),
        redeemer: { data: { alternative: 0, fields: [] } },
        label: "board",
      }),
      output({
        address: this.bound.boardAddress,
        value: { lovelace, [this.bound.pulpPolicy + BOARD]: 1n },
        datum: { type: "inline", data: datum },
        label: "board-next",
      }),
      ...lanes.map(([name, code]) =>
        withdrawal.plutus({
          amount: 0n,
          script: this.plutus(code),
          redeemer: { data: redeemer },
          label: `${name}-lane`,
        }),
      ),
    ];
  }

  /** The stake script for this action. Execute also runs the pay lane. */
  private lanesFor(redeemer: Data): Array<[string, string]> {
    const alt = Number((redeemer as { alternative?: number }).alternative);
    const code = (name: string, scriptCode: string): [string, string] => [name, scriptCode];
    const one = (name: string, scriptCode: string) => [code(name, scriptCode)];
    if ([0, 1, 2, 3, 4, 5, 6, 7, 8].includes(alt)) return one("pool", this.bound.poolLane);
    if (alt === 9) return one("open", this.bound.openLane);
    if (alt === 10 || alt === 11) return one("govern", this.bound.governLane);
    if (alt === 12) return [code("execute", this.bound.executeLane), code("pay", this.bound.payLane)];
    if ([13, 14, 15, 16, 23, 31, 33, 34].includes(alt)) return one("cycle", this.bound.cycleLane);
    if ([17, 18, 19, 20, 21, 22].includes(alt)) return one("seat", this.bound.seatLane);
    if ([24, 25, 26, 27, 28, 29, 30, 32].includes(alt)) return one("jury", this.bound.juryLane);
    throw new Error(`no lane for action ${alt}`);
  }

  async bootstrap(seed: UTxO, birth: {
    purchasable: Party;
    platform: Party;
    quarterMs: bigint;
    yearMs: bigint;
    stakeWindowMs: bigint;
    claimSunset: bigint;
    genesis: bigint;
    councilPkh?: string;
  }): Promise<BuiltTx> {
    const scripts = this.compile(
      { txHash: seed.input.txHash, outputIndex: seed.input.outputIndex },
      birth.councilPkh,
    );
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
        claimHash: scripts.claimHash,
        claimPolicy: scripts.claimPolicy,
        boardHash: scripts.boardHash,
        votePolicy: scripts.votePolicy,
        poolStake: scripts.poolStake,
        governStake: scripts.governStake,
        juryStake: scripts.juryStake,
        seatStake: scripts.seatStake,
        executeStake: scripts.executeStake,
        cycleStake: scripts.cycleStake,
        payStake: scripts.payStake,
        openStake: scripts.openStake,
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
        assets: { [PULP]: SUPPLY, [AUTH]: 1n, [BOARD]: 1n },
      }),
      mint.plutus({
        script: script(scripts.claimMint),
        redeemer: { data: { alternative: 0, fields: [] } },
        assets: { [CLAIM_NODE]: 1n },
      }),
      output({
        address: scripts.protocolAddress,
        value: protocolValue(scripts.pulpPolicy, buckets),
        datum: { type: "inline", data: encodeState(state) },
        label: "protocol-next",
      }),
      output({
        address: scripts.boardAddress,
        value: { lovelace: 3_000_000n, [scripts.pulpPolicy + BOARD]: 1n },
        datum: { type: "inline", data: encodeInitialBoard() },
        label: "board",
      }),
      output({
        address: scripts.claimAddress,
        value: { lovelace: 3_000_000n, [scripts.claimPolicy + CLAIM_NODE]: 1n },
        datum: { type: "inline", data: encodeClaimNode() },
        label: "claim-sentinel",
      }),
    ]);
  }

  async freeClaim(claimant: Party, payer?: TxWallet): Promise<BuiltTx> {
    const window = await this.currentWindow();
    const { utxo, state } = await this.readState();
    let buckets = state.buckets;
    try {
      buckets = applyFreeClaim(state.buckets, state.params, claimant.pkh, window.now);
    } catch {
      // Build anyway. A repeat claim or a closed claim is rejected by the script.
    }
    const pred = await this.claimPredecessor(claimant.pkh);
    const node = this.bound.claimPolicy + CLAIM_NODE;
    return this.frame([claimant.pkh], [
      ...await this.continueProtocol(utxo, action.freeClaim(claimant.pkh), { ...state, buckets }),
      spend.plutus({
        utxo: pred.utxo,
        script: this.plutus(this.bound.claim),
        redeemer: { data: { alternative: 0, fields: [claimant.pkh] } },
        label: "claim-node",
      }),
      mint.plutus({
        script: this.plutus(this.bound.claimMint),
        redeemer: { data: { alternative: 1, fields: [] } },
        assets: { [CLAIM_NODE]: 1n },
      }),
      output({
        address: this.bound.claimAddress,
        value: valueOf(pred.utxo),
        datum: { type: "inline", data: encodeClaimNode(pred.pkh, claimant.pkh) },
        label: "claim-pred",
      }),
      output({
        address: this.bound.claimAddress,
        value: { lovelace: 3_000_000n, [node]: 1n },
        datum: { type: "inline", data: encodeClaimNode(claimant.pkh, pred.nextPkh) },
        label: "claim-next",
      }),
      tokenOutput(claimant.address, pulpUnit(state.ids.pulpPolicy), state.params.freeClaimAmount, "claim"),
    ], payer);
  }

  async buy(pulp: bigint, buyer: Party, payer?: TxWallet): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const bought = applyBuy(state.buckets, state.params, pulp);
    const parts = [
      ...await this.continueProtocol(utxo, action.buy(pulp, buyer.pkh), { ...state, buckets: bought.buckets }),
      tokenOutput(buyer.address, pulpUnit(state.ids.pulpPolicy), pulp, "bought"),
    ];
    if (bought.toPayee > 0n) {
      parts.push(output({
        address: await this.partyAddress(state.params.purchasablePkh),
        value: { lovelace: bought.toPayee },
        label: "payee",
      }));
    }
    return this.frame([buyer.pkh], parts, payer);
  }

  async publish(game: GameData): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    return this.frame([game.owner], [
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

  async mintEdition(gameUtxo: UTxO, recipient: Party, payer?: TxWallet): Promise<BuiltTx> {
    const game = decodeGame(deserializeDatum(gameUtxo.output.plutusData!));
    const { utxo, state } = await this.readState();
    const buckets = applySpent(state.buckets, state.params, game.mintPrice);
    const edition = game.minted + 1n;
    const name = keyName(game.contentHash, edition);
    return this.frame([], [
      ...await this.continueProtocol(utxo, action.receiveSpent(game.mintPrice), { ...state, buckets }),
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
    ], payer);
  }

  async mintAndList(gameUtxo: UTxO, price: bigint, seller: Party, payer?: TxWallet): Promise<BuiltTx> {
    if (price <= 0n) throw new Error("A listing needs a price.");
    const game = decodeGame(deserializeDatum(gameUtxo.output.plutusData!));
    if (!game.allowPulp) throw new Error("This game record does not allow a PULP sale.");
    if (game.minted >= game.maxCopies) throw new Error("Every copy allowed by this record is already minted.");
    const { utxo, state } = await this.readState();
    const buckets = applySpent(state.buckets, state.params, game.mintPrice);
    const edition = game.minted + 1n;
    const name = keyName(game.contentHash, edition);
    const listing: ListingData = {
      seller: seller.pkh,
      gameHash: game.contentHash,
      edition,
      price,
      currency: "pulp",
    };
    return this.frame([seller.pkh], [
      ...await this.continueProtocol(utxo, action.receiveSpent(game.mintPrice), { ...state, buckets }),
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
      output({
        address: this.bound.marketAddress,
        value: { lovelace: 3_000_000n, [this.bound.keyPolicy + name]: 1n },
        datum: { type: "inline", data: encodeListing(listing) },
        label: "listing",
      }),
    ], payer);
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
    return this.frame([], await this.continueProtocol(utxo, action.seed(), { ...state, buckets }));
  }

  async swapAda(lovelace: bigint, trader: Party, payer?: TxWallet): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const swap = applySwapAda(state.buckets, lovelace);
    return this.frame([trader.pkh], [
      ...await this.continueProtocol(utxo, action.swapAda(lovelace, trader.pkh), { ...state, buckets: swap.buckets }),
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
      ...await this.continueProtocol(utxo, action.swapPulp(pulp, trader.pkh), { ...state, buckets: swap.buckets }),
      output({ address: trader.address, value, label: "trader" }),
    ], payer);
  }

  async addLiquidity(lovelace: bigint, pulp: bigint, provider: Party, payer?: TxWallet): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const added = applyAdd(state.buckets, lovelace, pulp);
    const debt = (added.shares * state.buckets.accReward) / PRECISION;
    return this.frame([provider.pkh], [
      ...await this.continueProtocol(utxo, action.addLiquidity(lovelace, pulp, provider.pkh), {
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
      ...await this.continueProtocol(utxo, action.removeLiquidity(shares, provider.pkh), {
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
    const buckets = { ...state.buckets, rewardOwed: state.buckets.rewardOwed - owed };
    const nextDebt = (shares * state.buckets.accReward) / PRECISION;
    return this.frame([owner.pkh], [
      spend.plutus({
        utxo: positionUtxo,
        script: this.plutus(this.bound.position),
        redeemer: { data: { alternative: 0, fields: [] } },
        label: "position",
      }),
      ...await this.continueProtocol(utxo, action.claimRewards(shares), { ...state, buckets }),
      output({
        address: this.bound.positionAddress,
        value: { lovelace: 3_000_000n, [lpUnit(this.bound.lpPolicy)]: shares },
        datum: { type: "inline", data: encodePosition(owner.pkh, shares, nextDebt) },
        label: "position-next",
      }),
      tokenOutput(owner.address, pulpUnit(state.ids.pulpPolicy), owed, "rewards"),
    ], payer);
  }

  async openProposal(kind: Kind, gameUtxo?: UTxO, payer?: TxWallet): Promise<{ built: BuiltTx; id: bigint; end: bigint }> {
    const window = await this.currentWindow();
    const { utxo, state } = await this.readState();
    if (kind.kind === "replenish") throw new Error("replenish: open the debate on the protocol; this builder does not");
    const discretionary = kind.kind === "operate" || kind.kind === "setOpsCap" || kind.kind === "migrate";
    if (discretionary && !this.councilPkh) throw new Error("discretionary: only the council can open this proposal");
    const claim = kind.kind === "copyright";
    if (claim && !gameUtxo) throw new Error("copyright: the game record has to be referenced");
    if (claim && !freshJury(kind.jury)) throw new Error("copyright: the jury record has to be empty");
    const id = state.buckets.nextProposal;
    const end = window.now + (claim ? COPYRIGHT_MS : state.params.quarterMs);
    const buckets = claim
      ? {
          ...state.buckets,
          nextProposal: id + 1n,
          copyrightPulp: state.buckets.copyrightPulp + COPYRIGHT_BOND,
          juryPulp: state.buckets.juryPulp + kind.jury.bounty,
        }
      : { ...state.buckets, nextProposal: id + 1n };
    if (discretionary) Object.assign(buckets, noteCouncil(buckets, window.now));
    const board = kind.kind === "pay" ? await this.readBoard() : undefined;
    const boardDatum = board
      ? withPayOpen(deserializeDatum(board.output.plutusData!), {
          id,
          recipient: kind.recipient,
          pulp: kind.pulp,
          lovelace: kind.lovelace,
        })
      : undefined;
    const built = await this.frame(claim ? [kind.opener] : discretionary && this.councilPkh ? [this.councilPkh] : [], [
      ...(claim && gameUtxo ? [referenceInput({ utxo: gameUtxo, label: "game-ref" })] : []),
      ...await this.continueProtocol(utxo, action.openProposal(kind), { ...state, buckets }, boardDatum),
      ...(claim
        ? []
        : [
            mint.plutus({
              script: this.plutus(this.bound.voteMint),
              redeemer: { data: { alternative: 0, fields: [] } },
              assets: { [VOTE_NODE]: 1n },
            }),
            output({
              address: this.bound.voteAddress,
              value: { lovelace: 3_000_000n, [this.bound.votePolicy + VOTE_NODE]: 1n },
              datum: {
                type: "inline",
                data: encodeVoteNode({ proposalId: id, pkh: "", nextPkh: "", pulp: 0n, yes: false }),
              },
              label: "vote-sentinel",
            }),
          ]),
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
    ], payer);
    return { built, id, end };
  }

  async castVote(proposalUtxo: UTxO, voter: Party, pulp: bigint, yesVote: boolean, pulpUtxo: UTxO, kind: Kind, payer?: TxWallet): Promise<BuiltTx> {
    if (kind.kind === "copyright") throw new Error("copyright: a claim is a jury, not a PULP vote");
    const { utxo, state } = await this.readState();
    const fields = datumFields(proposalUtxo);
    const id = intRaw(fields[0]);
    const yesCount = intRaw(fields[2]);
    const noCount = intRaw(fields[3]);
    const start = intRaw(fields[4]);
    const end = intRaw(fields[5]);
    const buckets = applyEscrow(state.buckets, pulp);
    const unit = pulpUnit(state.ids.pulpPolicy);
    const held = quantity(pulpUtxo, unit);
    const pred = await this.votePredecessor(id, voter.pkh);
    const board = kind.kind === "pay" ? await this.readBoard() : undefined;
    const boardDatum = board ? withPayVote(deserializeDatum(board.output.plutusData!), id, pulp, yesVote) : undefined;
    const voteUnit = this.bound.votePolicy + VOTE_NODE;
    const yesData = yesVote ? { alternative: 1, fields: [] } : { alternative: 0, fields: [] };
    const parts = [
      spend.pubKey({ utxo: pulpUtxo, label: "vote-pulp" }),
      ...await this.continueProtocol(utxo, action.castVote(id, voter.pkh, pulp, yesVote), { ...state, buckets }, boardDatum),
      spend.plutus({
        utxo: pred.utxo,
        script: this.plutus(this.bound.vote),
        redeemer: { data: { alternative: 0, fields: [voter.pkh, pulp, yesData] } },
        label: "vote-node",
      }),
      mint.plutus({
        script: this.plutus(this.bound.voteMint),
        redeemer: { data: { alternative: 1, fields: [] } },
        assets: { [VOTE_NODE]: 1n },
      }),
      spend.plutus({
        utxo: proposalUtxo,
        script: this.plutus(this.bound.proposal),
        redeemer: { data: { alternative: 0, fields: [voter.pkh, pulp, yesData] } },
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
            executed: false,
          }),
        },
        label: "proposal-next",
      }),
      output({
        address: this.bound.voteAddress,
        value: valueOf(pred.utxo),
        datum: {
          type: "inline",
          data: encodeVoteNode({
            proposalId: id,
            pkh: pred.pkh,
            nextPkh: voter.pkh,
            pulp: pred.pulp,
            yes: pred.yes,
          }),
        },
        label: "vote-pred",
      }),
      output({
        address: this.bound.voteAddress,
        value: { lovelace: 3_000_000n, [voteUnit]: 1n },
        datum: {
          type: "inline",
          data: encodeVoteNode({
            proposalId: id,
            pkh: voter.pkh,
            nextPkh: pred.nextPkh,
            pulp,
            yes: yesVote,
          }),
        },
        label: "vote-next",
      }),
    ];
    if (held > pulp) {
      parts.push(output({
        address: voter.address,
        value: { [unit]: held - pulp },
        label: "voter-change",
      }));
    }
    return this.frame([voter.pkh], parts, payer);
  }

  async execute(proposalUtxo: UTxO, kind: Kind, yesVotes: bigint, noVotes: bigint, gameUtxo?: UTxO): Promise<BuiltTx> {
    if (kind.kind === "replenish") throw new Error("replenish: settle the whole debate, not one proposal");
    const window = await this.currentWindow();
    const { utxo, state } = await this.readState();
    if (kind.kind === "copyright") {
      const tally = juryTally(kind.jury);
      if (tally.yes !== yesVotes || tally.no !== noVotes) throw new Error("copyright: tally");
      if (!kind.jury.drawn || BigInt(kind.jury.panel.length) !== JURY_SIZE) {
        throw new Error("copyright: the panel has to be full before it can close");
      }
    }
    const passed = kind.kind === "copyright" ? copyrightDelists(kind.jury, yesVotes, noVotes) : yesVotes > noVotes;
    const lottery = kind.kind === "redraw"
      ? decodeBoard(deserializeDatum((await this.readBoard()).output.plutusData!)).registry
      : undefined;
    const next = applyExecute(state, kind, passed, window.now, lottery ? { seed: lottery.seed, revealed: lottery.revealed } : undefined);
    const storedKind = kind.kind === "copyright" ? copyrightKindAtExecute(kind, state.buckets) : kind;
    const parts: object[] = [
      spend.plutus({
        utxo: proposalUtxo,
        script: this.plutus(this.bound.proposal),
        redeemer: { data: { alternative: 1, fields: [] } },
        label: "proposal",
      }),
      ...await this.continueProtocol(utxo, action.execute(), next),
      output({
        address: this.bound.proposalAddress,
        value: { lovelace: 3_000_000n },
        datum: {
          type: "inline",
          data: encodeProposal({
            id: intField(proposalUtxo, 0),
            kind: storedKind,
            yes: yesVotes,
            no: noVotes,
            start: intField(proposalUtxo, 4),
            end: intField(proposalUtxo, 5),
            executed: true,
          }),
        },
        label: "proposal-next",
      }),
    ];
    if (kind.kind === "copyright") {
      if (!gameUtxo) throw new Error("copyright: the game record has to be in the transaction");
      const game = decodeGame(deserializeDatum(gameUtxo.output.plutusData!));
      if (game.contentHash !== kind.gameHash) throw new Error("copyright: that game is not the claim");
      const toOpener = copyrightBondToOpener(kind.jury, yesVotes, noVotes);
      if (passed && !game.delisted) {
        parts.push(
          spend.plutus({
            utxo: gameUtxo,
            script: this.plutus(this.bound.game),
            redeemer: { data: { alternative: 3, fields: [{ alternative: 1, fields: [] }] } },
            label: "game",
          }),
          output({
            address: this.bound.gameAddress,
            value: valueOf(gameUtxo),
            datum: { type: "inline", data: encodeGame({ ...game, delisted: true }) },
            label: "game-next",
          }),
        );
      } else {
        parts.push(referenceInput({ utxo: gameUtxo, label: "game-ref" }));
      }
      const unit = pulpUnit(state.ids.pulpPolicy);
      const voters = juryVoters(kind.jury);
      const back = kind.jury.bounty - juryBountyEach(kind.jury.bounty, voters) * voters;
      const openerPulp = back + (toOpener ? COPYRIGHT_BOND : 0n);
      if (openerPulp > 0n) parts.push(tokenOutput(await this.partyAddress(kind.opener), unit, openerPulp, "copyright-return"));
      if (!toOpener) parts.push(tokenOutput(await this.partyAddress(game.owner), unit, COPYRIGHT_BOND, "copyright-bond"));
    }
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
    if (passed && kind.kind === "operate") {
      parts.push(tokenOutput(
        await this.partyAddress(state.params.purchasablePkh),
        pulpUnit(state.ids.pulpPolicy),
        kind.pulp,
        "operate",
      ));
    }
    if (passed && kind.kind === "issueStake") {
      const unit = pulpUnit(state.ids.pulpPolicy);
      for (const row of stakePayouts(state.params.seats, kind.amount)) {
        parts.push(tokenOutput(await this.partyAddress(row.pkh), unit, row.amount, "stake"));
      }
    }
    const needsCouncil = passed && (kind.kind === "operate" || kind.kind === "setOpsCap" || kind.kind === "migrate");
    if (needsCouncil && !this.councilPkh) throw new Error("discretionary: the council key has to sign a passed proposal");
    return this.frame(needsCouncil && this.councilPkh ? [this.councilPkh] : [], parts);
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
      ...await this.continueProtocol(utxo, action.reclaimVote(ballot.proposalId, voter.pkh), { ...state, buckets }),
      tokenOutput(voter.address, pulpUnit(state.ids.pulpPolicy), ballot.pulp, "returned"),
    ], payer);
  }

  async closeQuarter(): Promise<BuiltTx> {
    const window = await this.currentWindow();
    const { utxo, state } = await this.readState();
    const buckets = applyCloseQuarter(state.buckets, state.params, window.now);
    const board = await this.readBoard();
    const boardDatum = sealBoard(deserializeDatum(board.output.plutusData!));
    return this.frame([], await this.continueProtocol(utxo, action.closeQuarter(), { ...state, buckets }, boardDatum));
  }

  async annual(): Promise<BuiltTx> {
    const window = await this.currentWindow();
    const { utxo, state } = await this.readState();
    const buckets = applyAnnual(state.buckets, state.params, window.now);
    return this.frame([], await this.continueProtocol(utxo, action.annual(), { ...state, buckets }));
  }

  async attest(): Promise<BuiltTx> {
    if (!this.councilPkh) throw new Error("attest: council key");
    const window = await this.currentWindow();
    const { utxo, state } = await this.readState();
    const buckets = noteCouncil(state.buckets, window.now);
    return this.frame([this.councilPkh], await this.continueProtocol(utxo, action.attest(), { ...state, buckets }));
  }

  async releaseIdle(): Promise<BuiltTx> {
    const window = await this.currentWindow();
    const { utxo, state } = await this.readState();
    const buckets = applyReleaseIdle(state.buckets, window.now);
    return this.frame([], await this.continueProtocol(utxo, action.releaseIdle(), { ...state, buckets }));
  }

  async fundDao(lovelace: bigint): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const buckets = applyFundDao(state.buckets, lovelace);
    return this.frame([], await this.continueProtocol(utxo, action.fundDao(lovelace), { ...state, buckets }));
  }

  async issueStake(_recipient: Party, _amount: bigint): Promise<BuiltTx> {
    throw new Error("issueStake: stake is paid only by a passed proposal to seated pay keys");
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
      ...await this.continueProtocol(utxo, action.reclaimStake(), { ...state, buckets }),
    ]);
  }

  /** A prior non-copyright vote, referenced, is enough to join. Join before the claim opens. */
  async joinJury(juror: Party, voteUtxo: UTxO, proposalUtxo: UTxO, payer?: TxWallet): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const board = await this.readBoard();
    const boardDatum = withJuror(deserializeDatum(board.output.plutusData!), juror.pkh, state.buckets.nextProposal);
    return this.frame([juror.pkh], [
      referenceInput({ utxo: voteUtxo, label: "prior-vote" }),
      referenceInput({ utxo: proposalUtxo, label: "prior-proposal" }),
      ...await this.continueProtocol(utxo, action.joinJury(juror.pkh), state, boardDatum),
    ], payer);
  }

  async commitJury(proposalUtxo: UTxO, juror: Party, commitment: string, gameUtxo: UTxO, payer?: TxWallet): Promise<BuiltTx> {
    if (!/^[0-9a-fA-F]{64}$/.test(commitment)) throw new Error("copyright: the commitment is 32 bytes");
    const { utxo, state } = await this.readState();
    const proposal = decodeProposal(deserializeDatum(proposalUtxo.output.plutusData!));
    if (proposal.kind.kind !== "copyright") throw new Error("copyright: commit needs a claim");
    const kind = {
      ...proposal.kind,
      jury: {
        ...proposal.kind.jury,
        commits: [...proposal.kind.jury.commits, { pkh: juror.pkh, hash: commitment }].sort((left, right) =>
          hexLess(left.hash, right.hash) ? -1 : hexLess(right.hash, left.hash) ? 1 : 0,
        ),
      },
    };
    return this.frame([juror.pkh], [
      referenceInput({ utxo: gameUtxo, label: "game-ref" }),
      ...await this.continueProtocol(utxo, action.commitJury(proposal.id, juror.pkh, commitment), state),
      spend.plutus({
        utxo: proposalUtxo,
        script: this.plutus(this.bound.proposal),
        redeemer: { data: { alternative: 2, fields: [juror.pkh, commitment] } },
        label: "proposal",
      }),
      output({
        address: this.bound.proposalAddress,
        value: { lovelace: quantity(proposalUtxo, "lovelace") },
        datum: {
          type: "inline",
          data: encodeProposal({
            id: proposal.id,
            kind,
            yes: proposal.yes,
            no: proposal.no,
            start: proposal.start,
            end: proposal.end,
            executed: proposal.executed,
          }),
        },
        label: "proposal-next",
      }),
    ], payer);
  }

  private async claimPredecessor(claimant: string): Promise<{ utxo: UTxO; pkh: string; nextPkh: string }> {
    const utxos = await this.provider.fetchAddressUTxOs(this.bound.claimAddress);
    const nodeUnit = this.bound.claimPolicy + CLAIM_NODE;
    const nodes = utxos.flatMap((utxo) => {
      if (!utxo.output.plutusData || quantity(utxo, nodeUnit) !== 1n) return [];
      const fields = datumFields(utxo);
      return [{ utxo, pkh: bytesField(fields[0]), nextPkh: bytesField(fields[1]) }];
    });
    const pred = nodes.find((node) => betweenKeys(node.pkh, claimant, node.nextPkh));
    if (!pred) throw new Error("claim: no predecessor for this key");
    return pred;
  }

  private async votePredecessor(proposalId: bigint, voter: string): Promise<{
    utxo: UTxO;
    pkh: string;
    nextPkh: string;
    pulp: bigint;
    yes: boolean;
  }> {
    const utxos = await this.provider.fetchAddressUTxOs(this.bound.voteAddress);
    const nodes = utxos.flatMap((utxo) => {
      if (!utxo.output.plutusData) return [];
      const fields = datumFields(utxo);
      const id = intRaw(fields[0]);
      if (id !== proposalId) return [];
      return [{
        utxo,
        pkh: bytesField(fields[1]),
        nextPkh: bytesField(fields[2]),
        pulp: intRaw(fields[3]),
        yes: boolField(fields[4]),
      }];
    });
    const matches = nodes.filter((node) => betweenKeys(node.pkh, voter, node.nextPkh));
    // A fresh sentinel covers every key. Prefer it over an older chain that reused this proposal id.
    const pred = matches.find((node) => node.pkh.length === 0 && node.nextPkh.length === 0) ?? matches[0];
    if (!pred) throw new Error("vote: no predecessor for this key");
    return pred;
  }
}

function bytesField(value: unknown): string {
  if (typeof value === "string") return value;
  const item = value as { bytes?: string };
  if (typeof item?.bytes === "string") return item.bytes;
  throw new Error("expected a bytes field");
}

function boolField(value: unknown): boolean {
  const item = value as { alternative?: number; constructor?: number };
  return Number(item.alternative ?? item.constructor) === 1;
}

function hexLess(left: string, right: string): boolean {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return a.length < b.length;
}

function betweenKeys(pred: string, key: string, next: string): boolean {
  return key.length > 0 && hexLess(pred, key) && (next.length === 0 || hexLess(key, next));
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

function freshJury(jury: { accepting: boolean; drawn: boolean; trimming: boolean; commits: unknown[]; panel: unknown[]; seed: string; bounty: bigint }): boolean {
  return jury.accepting && !jury.drawn && !jury.trimming && jury.commits.length === 0 && jury.panel.length === 0 && jury.seed === "" && jury.bounty >= 0n;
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
