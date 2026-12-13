import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import {
  deserializeAddress,
  MeshWallet,
  stringToHex,
  timeAt,
  YaciProvider,
  type BuiltTx,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  applyAdd,
  applyAnnual,
  applyBuy,
  applyCloseQuarter,
  applyExecute,
  applyFreeClaim,
  applyRemove,
  applySeed,
  applySpent,
  applySwapAda,
  applySwapPulp,
  FREE0,
  PURCHASABLE0,
  PULP_SCALE,
  REWARD0,
  SEED_CAP,
} from "./accounting.js";
import { hasBundledBlueprint } from "./contract.js";
import { keyName, type GameData } from "./data.js";
import { indexerJson, prepareYaciProvider, resolveNetwork, waitForTx, waitUntil } from "./node.js";
import { PulpProtocol, slotWindow, type Party, type SlotWindow } from "./protocol.js";
import { launchSettings, ProtocolSettings } from "./settings.js";

// End-to-end regression suite for the PULP protocol on a Yaci devnet.
// It skips unless INDEXER_URL is set and the blueprint is bundled, so
// `just test` stays green with no devnet. CARDANO_INIT_REQUIRE_DEVNET
// turns that skip into a failure once a devnet is actually live.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const requireDevnet = (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";
const WALLET_FILE = "C:\\Users\\djbb1\\djbb\\bizarrepulp-wallets.json";

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("PULP protocol on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error("Devnet is live but no bundled blueprint — build the on-chain component first.");
    });
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function poll<T>(fn: () => Promise<T>, ok: (value: T) => boolean, tries = 60, ms = 1000): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error("timed out waiting for the devnet");
}

type Saved = { note: string; wallets: Record<string, { words: string }> };

function loadSaved(): Saved {
  mkdirSync("C:\\Users\\djbb1\\djbb", { recursive: true });
  if (!existsSync(WALLET_FILE)) {
    const roles = ["admin", "payee", "platform", "royalty", "alice", "bob", "carol", "developer", "trader", "dao", "stake"];
    const wallets: Saved["wallets"] = {};
    for (const role of roles) {
      const brewed = MeshWallet.brew();
      const words = Array.isArray(brewed) ? brewed.join(" ") : String(brewed);
      wallets[role] = { words };
    }
    const saved: Saved = {
      note: "Yaci devnet keys for BizarrePulp. Not for a public network. payee receives purchasable-pool ADA after the 100_000 ADA liquidity seed.",
      wallets,
    };
    writeFileSync(WALLET_FILE, JSON.stringify(saved, null, 2));
  }
  return JSON.parse(readFileSync(WALLET_FILE, "utf8")) as Saved;
}

(canRun ? describe : describe.skip)("PULP protocol on a Yaci devnet", () => {
  it("runs the critical flows, then rejects a paused action", async () => {
    const provider = prepareYaciProvider(new YaciProvider(indexerUrl, adminUrl));
    const saved = loadSaved();
    const wallets = new Map<string, MeshWallet>();
    const parties = new Map<string, Party>();

    for (const [role, entry] of Object.entries(saved.wallets)) {
      const wallet = new MeshWallet({
        networkId: 0,
        fetcher: provider,
        submitter: provider,
        key: { type: "mnemonic", words: entry.words.split(/\s+/) },
      });
      await wallet.init();
      const address = await wallet.getChangeAddress();
      const pubKeyHash = deserializeAddress(address).pubKeyHash;
      if (!pubKeyHash) throw new Error(`${role} has no payment key`);
      wallets.set(role, wallet);
      parties.set(role, { address, pkh: pubKeyHash });
    }

    const party = (role: string) => {
      const found = parties.get(role);
      if (!found) throw new Error(`missing ${role}`);
      return found;
    };
    const wallet = (role: string) => {
      const found = wallets.get(role);
      if (!found) throw new Error(`missing ${role}`);
      return found;
    };

    console.log(`Purchasable pool payee (devnet stand-in): ${party("payee").address}`);
    console.log("funding wallets");

    const fund = async (role: string, amounts: string[]) => {
      const address = party(role).address;
      const before = (await provider.fetchAddressUTxOs(address)).length;
      for (const ada of amounts) await provider.addressTopup(address, ada);
      await poll(
        () => provider.fetchAddressUTxOs(address),
        (utxos) => utxos.length >= before + amounts.length,
        90,
        2000,
      );
    };

    await fund("admin", ["20", "120000", "120000"]);
    await fund("alice", ["20", "2000"]);
    await fund("bob", ["20", "500"]);
    await fund("carol", ["20", "500"]);
    await fund("developer", ["20", "200"]);
    await fund("trader", ["20", "200"]);

    const network = await resolveNetwork(
      {
        network: "preview",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
        mnemonic: saved.wallets.admin!.words.split(/\s+/),
      },
      provider,
    );

    const admin = wallet("admin");
    const settingsInput = { provider, wallet: admin, network };
    const launch = await launchSettings({ ...settingsInput, applyDelay: 0 });
    await launch.built.sign();
    await launch.built.submit();
    await waitForTx(provider, launch.built.txHash);
    const settings = new ProtocolSettings({ ...settingsInput, deployment: launch.deployment });
    expect(await settings.read()).toEqual({ paused: false, pending: null });

    const protocol = new PulpProtocol(provider, network, settings.ref, admin);
    for (const role of parties.keys()) protocol.remember(party(role));
    // Plutus will not accept a TTL past the next epoch boundary (4 minutes here).
    // Start the timed flows with at least a couple of minutes of room.
    // Reading the tip once a second through this window has stalled Yano's block
    // producer until the test process exits, so this waits with one quiet sleep.
    console.log("waiting for epoch room");
    const readTip = async () => {
      const { status, body } = await indexerJson("blocks/latest");
      if (status !== 200) throw new Error(`blocks/latest returned ${status}`);
      const tip = Number((body as { slot?: unknown })?.slot);
      if (!Number.isFinite(tip)) throw new Error("the devnet returned no slot while waiting for epoch room");
      return tip;
    };
    let tip = await readTip();
    let horizon = (Math.floor(tip / 1200) + 1) * 1200;
    let room = horizon - tip;
    if (room < 700) {
      const waitMs = room * 200 + 15_000;
      console.log(`epoch room ${room} slots at tip ${tip}, sleeping ${Math.round(waitMs / 1000)}s`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      tip = await readTip();
      horizon = (Math.floor(tip / 1200) + 1) * 1200;
      room = horizon - tip;
      if (room < 700) throw new Error(`still ${room} slots from the epoch horizon at tip ${tip}`);
    }
    console.log(`epoch room ${room} slots at tip ${tip}`);
    let window = await slotWindow(provider, network);
    const use = (next: SlotWindow) => {
      window = next;
      protocol.window = next;
    };
    use(window);

    const send = async (built: BuiltTx, signers: MeshWallet[]) => {
      await built.sign({ signers });
      try {
        await built.submit();
      } catch (error) {
        const cause = error instanceof Error ? error.cause : error;
        const detail = typeof cause === "string" ? cause : cause instanceof Error ? cause.message : JSON.stringify(cause);
        console.log(`submit refused: ${detail.slice(0, 800)}`);
        throw error;
      }
      await waitForTx(provider, built.txHash);
      return built.txHash;
    };

    const pulpOf = (utxo: UTxO) => {
      const unit = protocol.bound.pulpPolicy + stringToHex("PULP");
      const asset = utxo.output.amount.find((item) => item.unit === unit);
      return asset ? BigInt(asset.quantity) : 0n;
    };

    const holding = async (role: string, atLeast: bigint) => {
      const utxos = await provider.fetchAddressUTxOs(party(role).address);
      const found = utxos
        .filter((utxo) => pulpOf(utxo) >= atLeast)
        .sort((a, b) => Number(pulpOf(a) - pulpOf(b)));
      if (!found[0]) throw new Error(`${role} has no UTxO with ${atLeast} PULP`);
      return found[0];
    };

    const datumUtxo = async (txHash: string, address: string) => {
      const utxos = await provider.fetchUTxOs(txHash);
      const found = utxos.find((utxo) => utxo.output.address === address && utxo.output.plutusData);
      if (!found) throw new Error(`no datum output at ${address} in ${txHash}`);
      return found;
    };

    const lovelaceTo = async (txHash: string, address: string) => {
      const utxos = await provider.fetchUTxOs(txHash);
      return utxos
        .filter((utxo) => utxo.output.address === address)
        .reduce((sum, utxo) => {
          const ada = utxo.output.amount.find((asset) => asset.unit === "lovelace");
          return sum + BigInt(ada?.quantity ?? 0);
        }, 0n);
    };

    const adminUtxos = await provider.fetchAddressUTxOs(party("admin").address);
    const seed = adminUtxos
      .filter(
        (utxo) =>
          !utxo.output.scriptRef &&
          utxo.output.amount.every((asset) => asset.unit === "lovelace" || asset.unit === ""),
      )
      .sort((a, b) => {
        const ada = (utxo: UTxO) =>
          BigInt(utxo.output.amount.find((asset) => asset.unit === "lovelace" || asset.unit === "")?.quantity ?? 0);
        const left = ada(a);
        const right = ada(b);
        return left < right ? 1 : left > right ? -1 : 0;
      })[0];
    if (!seed) throw new Error("admin has no pure ADA seed UTxO");

    console.log("bootstrapping");
    const birthTx = await send(
      await protocol.bootstrap(seed, {
        purchasable: party("payee"),
        platform: party("platform"),
        quarterMs: 400n,
        yearMs: 1n,
        stakeWindowMs: 20_000n,
        claimSunset: 4_000_000_000_000n,
        genesis: 1_000_000n,
      }),
      [admin],
    );
    const opened = await protocol.readState();
    expect(opened.state.buckets.platform).toBe(177_870_000_000n);
    expect(opened.state.buckets.freeClaim).toBe(FREE0);
    expect(opened.state.params.claimsEnabled).toBe(true);
    expect(opened.state.buckets.purchasable).toBe(PURCHASABLE0);
    expect(opened.utxo.input.txHash).toBe(birthTx);
    const brewed = MeshWallet.brew();
    const holderWords = Array.isArray(brewed) ? brewed : String(brewed).split(/\s+/);
    const holder = new MeshWallet({
      networkId: 0,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words: holderWords },
    });
    await holder.init();
    await protocol.publishReferences(await holder.getChangeAddress());

    const quarterBefore = opened.state;
    await send(await protocol.closeQuarter(), [admin]);
    const quarter = await protocol.readState();
    expect(quarter.state.buckets).toEqual(
      applyCloseQuarter(quarterBefore.buckets, quarterBefore.params, window.now),
    );

    const yearBefore = quarter.state;
    await send(await protocol.annual(), [admin]);
    const year = await protocol.readState();
    expect(year.state.buckets).toEqual(applyAnnual(yearBefore.buckets, yearBefore.params, window.now));

    const claimBefore = year.state;
    expect(claimBefore.buckets.freeClaim).toBe(FREE0);
    await send(await protocol.freeClaim(party("alice")), [admin, wallet("alice")]);
    const claimed = await protocol.readState();
    expect(claimed.state.buckets).toEqual(
      applyFreeClaim(claimBefore.buckets, claimBefore.params, party("alice").pkh, window.now),
    );
    await expect(protocol.freeClaim(party("alice"))).rejects.toThrow();

    const buy = async (pulp: bigint, buyer: string) => {
      const before = (await protocol.readState()).state;
      const expected = applyBuy(before.buckets, before.params, pulp);
      const tx = await send(await protocol.buy(pulp, party(buyer)), [admin, wallet(buyer)]);
      const after = await protocol.readState();
      expect(after.state.buckets).toEqual(expected.buckets);
      return { tx, expected };
    };

    await buy(100n * PULP_SCALE, "alice");
    await buy(9_999_900n * PULP_SCALE, "alice");
    const paid = await buy(100n * PULP_SCALE, "alice");
    expect(paid.expected.toPayee).toBe(1_000_000n);
    expect(await lovelaceTo(paid.tx, party("payee").address)).toBe(1_000_000n);
    expect((await protocol.readState()).state.buckets.purchaseLovelace).toBe(SEED_CAP);

    await buy(180n * PULP_SCALE, "admin");

    const seedBefore = (await protocol.readState()).state;
    await send(await protocol.seedPool(), [admin]);
    const seeded = await protocol.readState();
    expect(seeded.state.buckets).toEqual(applySeed(seedBefore.buckets, seedBefore.params));
    expect(seeded.state.buckets.seeded).toBe(true);
    expect(seeded.state.buckets.purchasable).toBe(seedBefore.buckets.purchasable);
    expect(await provider.fetchAddressUTxOs(protocol.bound.positionAddress)).toEqual([]);

    const contentHash = "ab".repeat(32);
    const game: GameData = {
      owner: party("developer").pkh,
      contentHash,
      meta: stringToHex("bizarrepulp"),
      maxCopies: 2n,
      minted: 0n,
      royaltyBps: 500n,
      allowAda: true,
      allowPulp: true,
      royaltyPkh: party("royalty").pkh,
      mintPrice: 60n * PULP_SCALE,
    };
    const publishTx = await send(await protocol.publish(game), [admin]);
    let gameUtxo = await datumUtxo(publishTx, protocol.bound.gameAddress);

    const mint = async () => {
      const before = (await protocol.readState()).state;
      const tx = await send(await protocol.mintEdition(gameUtxo, party("developer")), [admin]);
      const after = await protocol.readState();
      expect(after.state.buckets).toEqual(applySpent(before.buckets, before.params, game.mintPrice));
      gameUtxo = await datumUtxo(tx, protocol.bound.gameAddress);
      return tx;
    };

    await mint();
    const minted = applySpent(seeded.state.buckets, seeded.state.params, game.mintPrice);
    expect(minted.rewardReserve).toBe(REWARD0 + 10n * PULP_SCALE);
    expect(minted.dao).toBe(seeded.state.buckets.dao + 10n * PULP_SCALE);

    await mint();
    await expect(protocol.mintEdition(gameUtxo, party("developer"))).rejects.toThrow();
    const expandTx = await send(
      await protocol.expand(gameUtxo, 3n, party("developer")),
      [admin, wallet("developer")],
    );
    gameUtxo = await datumUtxo(expandTx, protocol.bound.gameAddress);
    await mint();

    const poolBefore = (await protocol.readState()).state;
    const added = applyAdd(poolBefore.buckets, 1_000_000n, 100n * PULP_SCALE);
    const addTx = await send(
      await protocol.addLiquidity(1_000_000n, 100n * PULP_SCALE, party("alice"), wallet("alice")),
      [wallet("alice")],
    );
    expect((await protocol.readState()).state.buckets).toEqual(added.buckets);
    const lpPosition = await datumUtxo(addTx, protocol.bound.positionAddress);
    const removed = applyRemove(added.buckets, added.shares);
    await send(
      await protocol.removeLiquidity(lpPosition, party("alice"), admin),
      [admin, wallet("alice")],
    );
    expect((await protocol.readState()).state.buckets).toEqual(removed.buckets);

    const swapBefore = (await protocol.readState()).state;
    const swapped = applySwapAda(swapBefore.buckets, 1_000_000n);
    await send(await protocol.swapAda(1_000_000n, party("trader"), wallet("trader")), [wallet("trader")]);
    expect((await protocol.readState()).state.buckets).toEqual(swapped.buckets);
    const traderPulp = await holding("trader", swapped.pulpOut);
    const back = applySwapPulp(swapped.buckets, swapped.pulpOut);
    await send(
      await protocol.swapPulp(traderPulp, swapped.pulpOut, party("trader"), admin),
      [admin, wallet("trader")],
    );
    expect((await protocol.readState()).state.buckets).toEqual(back.buckets);

    const edition = 1n;
    const name = keyName(contentHash, edition);
    const keyUnit = protocol.bound.keyPolicy + name;
    const developerUtxos = await provider.fetchAddressUTxOs(party("developer").address);
    const keyUtxo = developerUtxos.find((utxo) => utxo.output.amount.some((asset) => asset.unit === keyUnit));
    if (!keyUtxo) throw new Error("developer did not receive edition 1");
    const listing = {
      seller: party("developer").pkh,
      gameHash: contentHash,
      edition,
      price: 100_000_000n,
      currency: "ada" as const,
    };
    const listTx = await send(await protocol.list(keyUtxo, listing, admin), [admin, wallet("developer")]);
    const listingUtxo = await datumUtxo(listTx, protocol.bound.marketAddress);
    const primaryTx = await send(
      await protocol.buyListing(listingUtxo, gameUtxo, party("bob"), wallet("bob")),
      [wallet("bob")],
    );
    expect(await lovelaceTo(primaryTx, party("developer").address)).toBe(99_000_000n);
    expect(await lovelaceTo(primaryTx, party("platform").address)).toBe(1_000_000n);
    expect(await lovelaceTo(primaryTx, party("royalty").address)).toBe(0n);

    const bobKey = (await provider.fetchUTxOs(primaryTx)).find((utxo) =>
      utxo.output.amount.some((asset) => asset.unit === keyUnit),
    );
    if (!bobKey) throw new Error("bob did not receive the key");
    const relistTx = await send(
      await protocol.list(bobKey, { ...listing, seller: party("bob").pkh }, wallet("bob")),
      [wallet("bob")],
    );
    const relisting = await datumUtxo(relistTx, protocol.bound.marketAddress);
    const secondaryTx = await send(
      await protocol.buyListing(relisting, gameUtxo, party("carol"), wallet("carol")),
      [wallet("carol")],
    );
    expect(await lovelaceTo(secondaryTx, party("bob").address)).toBe(94_000_000n);
    expect(await lovelaceTo(secondaryTx, party("royalty").address)).toBe(5_000_000n);
    expect(await lovelaceTo(secondaryTx, party("platform").address)).toBe(1_000_000n);

    await send(await protocol.fundDao(2_000_000n), [admin]);
    const proposalKind = { kind: "pay" as const, recipient: party("dao").pkh, pulp: 1000n * PULP_SCALE, lovelace: 2_000_000n };
    const openedProposal = await protocol.openProposal(proposalKind);
    const openTx = await send(openedProposal.built, [admin]);
    let proposalUtxo = await datumUtxo(openTx, protocol.bound.proposalAddress);
    const voteTx = await send(
      await protocol.castVote(proposalUtxo, party("alice"), 100n * PULP_SCALE, true, await holding("alice", 100n * PULP_SCALE), proposalKind),
      [admin, wallet("alice")],
    );
    proposalUtxo = await datumUtxo(voteTx, protocol.bound.proposalAddress);
    const ballot = await datumUtxo(voteTx, protocol.bound.voteAddress);

    use({ ...window, fromSlot: window.fromSlot + 5, now: BigInt(timeAt(network, window.fromSlot + 5)) });
    const beforePayout = (await protocol.readState()).state;
    const payoutTx = await send(await protocol.execute(proposalUtxo, proposalKind, 100n * PULP_SCALE, 0n), [admin]);
    expect((await protocol.readState()).state.buckets).toEqual(
      applyExecute(beforePayout, proposalKind, true).buckets,
    );
    expect(await lovelaceTo(payoutTx, party("dao").address)).toBe(2_000_000n);
    proposalUtxo = await datumUtxo(payoutTx, protocol.bound.proposalAddress);

    await send(
      await protocol.reclaimVote(ballot, proposalUtxo, party("alice"), admin),
      [admin, wallet("alice")],
    );

    // The opening window is minutes old. Issue and take inside a fresh range
    // that still ends before the voucher expires (20s after its lower bound).
    const stakeNow = await slotWindow(provider, network, 5, 90);
    use(stakeNow);
    const issueTx = await send(await protocol.issueStake(party("stake"), 1_000n * PULP_SCALE), [admin]);
    const voucher = await datumUtxo(issueTx, protocol.bound.voucherAddress);
    await send(await protocol.takeStake(voucher, party("stake")), [admin, wallet("stake")]);

    const reclaimWindow = await slotWindow(provider, network, 20, 200);
    const expire = reclaimWindow.now + 20_000n;
    use(reclaimWindow);
    const expiringTx = await send(await protocol.issueStake(party("stake"), 1_000n * PULP_SCALE), [admin]);
    const expiring = await datumUtxo(expiringTx, protocol.bound.voucherAddress);
    await waitUntil(provider, Number(expire) + 2_000);
    const later = await slotWindow(provider, network, 2, 600);
    use(later);
    const daoBefore = (await protocol.readState()).state.buckets.dao;
    await send(await protocol.reclaimStake(expiring), [admin]);
    expect((await protocol.readState()).state.buckets.dao).toBe(daoBefore + 1_000n * PULP_SCALE);

    const disable = {
      kind: "setClaims" as const,
      enabled: false,
      sunset: 4_000_000_000_000n,
      amount: 300n * PULP_SCALE,
    };
    const disableOpen = await protocol.openProposal(disable);
    const disableTx = await send(disableOpen.built, [admin]);
    proposalUtxo = await datumUtxo(disableTx, protocol.bound.proposalAddress);
    const disableVote = await send(
      await protocol.castVote(proposalUtxo, party("alice"), 100n * PULP_SCALE, true, await holding("alice", 100n * PULP_SCALE), disable),
      [admin, wallet("alice")],
    );
    proposalUtxo = await datumUtxo(disableVote, protocol.bound.proposalAddress);
    use({ ...window, fromSlot: window.fromSlot + 5, now: BigInt(timeAt(network, window.fromSlot + 5)) });
    await send(await protocol.execute(proposalUtxo, disable, 100n * PULP_SCALE, 0n), [admin]);
    expect((await protocol.readState()).state.params.claimsEnabled).toBe(true);
    expect((await protocol.readState()).state.buckets.freeClaim).toBe(FREE0);

    const pause = await settings.proposePaused(true);
    await send(pause.built, [admin]);
    await waitUntil(provider, pause.applyAfter);
    await send(await settings.apply(), [admin]);
    expect((await settings.read()).paused).toBe(true);
    await expect(protocol.buy(100n * PULP_SCALE, party("alice"))).rejects.toThrow();
  }, 1_200_000);
});
