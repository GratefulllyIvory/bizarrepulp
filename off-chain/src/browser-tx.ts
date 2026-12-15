import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { deserializeAddress, deserializeDatum, KoiosProvider, stringToHex, TxBuilder, type UTxO } from "@meshsdk/core";
import { CborWriter, CostModel, Costmdls, Transaction } from "@meshsdk/core-cst";
import { blake2b } from "@noble/hashes/blake2b";

import { decodeGame, decodeListing, keyName } from "./data.js";
import { MAINNET_PAYEE_ADDRESS, MAINNET_PAYEE_PKH } from "./payee.js";
import { PulpProtocol, type Party } from "./protocol.js";

const SEED = {
  txHash: "902e571071390a89e4fcd04d0221eb544ff16857a73db1ec0c9d7daafaa667e2",
  outputIndex: 1,
};
const SETTINGS = {
  policyId: "549c7224c3459fb3e44d339ee8897f100045b9c1b82a4d6ceaa67ed0",
  tokenName: "73657474696e6773",
  address: "addr1w92fcu3ycdzelvlyf5eea6yf0ugqq3decxuz5ntva2n8a5qq6vufx",
};
const COUNCIL_ADDRESS =
  "addr1qx4t2gr3l3uc30l2s469hx5m7s9n2c2qnjs7n28vtvxfr6urucdwwwftx9y3hwgdl3xngn2xmg43znytg77dkkuyq0rqf6p4dc";
const MAX_TX_BYTES = 16384;
const PULP_SCALE = 1_000_000n;

export type ChainAction = "claim" | "buy-pulp" | "publish" | "mint-edition" | "mint-and-list" | "cancel-listing" | "list-key" | "buy-listing";

export type ChainRequest = {
  action: ChainAction;
  changeAddress: string;
  utxos: UTxO[];
  pulp?: string;
  contentHash?: string;
  title?: string;
  maxCopies?: string;
  royaltyBps?: string;
  mintPrice?: string;
  allowAda?: boolean;
  allowPulp?: boolean;
  royaltyAddress?: string;
  price?: string;
  edition?: string;
  currency?: "ada" | "pulp";
};

export type BuiltChainTx = {
  partialTx: string;
  bytes: number;
};

const REFERENCE_SCRIPTS = [
  ["pool", "poolStake", "poolLane"],
  ["protocol", "protocolHash", "protocol"],
  ["board", "boardHash", "board"],
  ["game", "gameHash", "game"],
  ["key", "keyPolicy", "key"],
] as const;

function koios(): KoiosProvider {
  const inner = new KoiosProvider("api");
  return new Proxy(inner, {
    get(target, prop, receiver) {
      if (prop === "get") {
        return async (url: string) => {
          if (url === "blocks/latest" || url.endsWith("/blocks/latest")) {
            const tip = await target.get("tip");
            const row = Array.isArray(tip) ? tip[0] : tip;
            return { slot: Number(row?.abs_slot ?? row?.slot), height: Number(row?.block_no), epoch: Number(row?.epoch_no) };
          }
          if (url === "genesis" || url.endsWith("/genesis")) {
            return { epoch_length: 432000, slot_length: 1, network_magic: 764824073 };
          }
          return target.get(url);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as KoiosProvider;
}

function councilPkh(): string {
  const parsed = deserializeAddress(COUNCIL_ADDRESS);
  if (!parsed.pubKeyHash || !/^[0-9a-fA-F]{56}$/.test(parsed.pubKeyHash)) {
    throw new Error("The council address has no payment key.");
  }
  return parsed.pubKeyHash;
}

async function paymentAddress(pkh: string): Promise<string> {
  if (pkh.toLowerCase() === MAINNET_PAYEE_PKH) return MAINNET_PAYEE_ADDRESS;
  const response = await fetch("https://api.koios.rest/api/v1/credential_utxos", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ _payment_credentials: [pkh.toLowerCase()] }),
  });
  if (!response.ok) throw new Error("A payee address could not be read from mainnet.");
  const rows = (await response.json()) as Array<{ address?: string }>;
  const address = rows.map((row) => row.address ?? "").find((item) => item.startsWith("addr1"));
  if (!address) throw new Error("A payee on this sale has no spendable output, so the payment has no address.");
  return address;
}

function partyOf(address: string): Party {
  const parsed = deserializeAddress(address);
  if (!parsed.pubKeyHash || !/^[0-9a-fA-F]{56}$/.test(parsed.pubKeyHash)) {
    throw new Error("The wallet address has no payment key.");
  }
  return { pkh: parsed.pubKeyHash.toLowerCase(), address };
}

function ownedUtxos(utxos: UTxO[], pkh: string): UTxO[] {
  const council = councilPkh().toLowerCase();
  return utxos.filter((utxo) => {
    if (utxo.output.scriptRef || utxo.output.scriptHash) return false;
    if (utxo.output.address === COUNCIL_ADDRESS) return false;
    try {
      const found = deserializeAddress(utxo.output.address).pubKeyHash?.toLowerCase();
      if (!found || found === council) return false;
      return found === pkh;
    } catch {
      return false;
    }
  });
}

function wholePulp(value: string | undefined, label: string): bigint {
  if (!value || !/^\d+$/.test(value) || value === "0") throw new Error(`${label} must be a whole number of PULP.`);
  return BigInt(value) * PULP_SCALE;
}

function hwCli(): string {
  const fromEnv = process.env.CARDANO_HW_CLI?.trim();
  if (fromEnv) return fromEnv;
  return "C:\\Users\\djbb1\\AppData\\Local\\cardano-hw-cli\\1.19.0\\cardano-hw-cli\\cardano-hw-cli.exe";
}

function canonicalize(hex: string): string {
  const exe = hwCli();
  if (!existsSync(exe)) return hex;
  const stamp = `${process.pid}-${Date.now()}`;
  const input = path.join(tmpdir(), `pulp-unsigned-${stamp}.json`);
  const output = path.join(tmpdir(), `pulp-canonical-${stamp}.json`);
  try {
    writeFileSync(
      input,
      `${JSON.stringify({ type: "Unwitnessed Tx ConwayEra", description: "unsigned", cborHex: hex })}\n`,
    );
    const transform = spawnSync(exe, ["transaction", "transform", "--tx-file", input, "--out-file", output], {
      encoding: "utf8",
    });
    if (transform.status !== 0) throw new Error("The transaction could not be canonicalized.");
    const validate = spawnSync(exe, ["transaction", "validate", "--tx-file", output], { encoding: "utf8" });
    if (validate.status !== 0) throw new Error("The transaction is not canonical.");
    const parsed = JSON.parse(readFileSync(output, "utf8")) as { cborHex?: string };
    if (!parsed.cborHex || !/^[0-9a-fA-F]+$/.test(parsed.cborHex)) throw new Error("The canonical transaction was empty.");
    return parsed.cborHex.toLowerCase();
  } finally {
    for (const file of [input, output]) {
      try {
        if (existsSync(file)) unlinkSync(file);
      } catch {
        // A leftover temp file holds the unsigned transaction only.
      }
    }
  }
}

async function correctScriptDataHash(hex: string, provider: KoiosProvider): Promise<string> {
  const tx = Transaction.fromCbor(hex as never);
  const models = (await provider.fetchCostModels()) as number[][];
  const v3 = (models[models.length - 1] ?? []).map(Number);
  if (v3.length !== 350) throw new Error("Mainnet did not return the Plutus V3 cost model.");
  const redeemers = tx.witnessSet().redeemers();
  const datums = tx.witnessSet().plutusData();
  if (!redeemers || redeemers.size() === 0) throw new Error("The transaction has no redeemer.");
  const costmdls = new Costmdls();
  costmdls.insert(CostModel.newPlutusV3(v3));
  const writer = new CborWriter();
  writer.writeEncodedValue(Buffer.from(redeemers.toCbor(), "hex"));
  if (datums && datums.size() > 0) writer.writeEncodedValue(Buffer.from(datums.toCbor(), "hex"));
  writer.writeEncodedValue(Buffer.from(costmdls.languageViewsEncoding(), "hex"));
  const expected = Buffer.from(blake2b(Buffer.from(writer.encode()), { dkLen: 32 })).toString("hex");
  const supplied = String(tx.body().scriptDataHash() ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(supplied)) throw new Error("The script data hash was not readable.");
  if (supplied === expected) return hex.toLowerCase();
  const parts = hex.toLowerCase().split(supplied);
  if (parts.length !== 2) throw new Error("The script data hash could not be corrected.");
  return `${parts[0]}${expected}${parts[1]}`;
}

function finishPlain(built: { tx: string }): BuiltChainTx {
  const partialTx = canonicalize(built.tx);
  const bytes = partialTx.length / 2;
  if (bytes > MAX_TX_BYTES) throw new Error(`The transaction is ${bytes.toLocaleString("en-US")} bytes. Cardano accepts 16,384.`);
  return { partialTx, bytes };
}

async function finish(built: { tx: string }, provider: KoiosProvider): Promise<BuiltChainTx> {
  const canonical = canonicalize(built.tx);
  const partialTx = await correctScriptDataHash(canonical, provider);
  const bytes = partialTx.length / 2;
  if (bytes > MAX_TX_BYTES) throw new Error(`The transaction is ${bytes.toLocaleString("en-US")} bytes. Cardano accepts 16,384.`);
  const checked = Transaction.fromCbor(partialTx as never);
  if (!checked.body().scriptDataHash()) throw new Error("The corrected transaction has no script data hash.");
  return { partialTx, bytes };
}

function protocolFor(provider: KoiosProvider, payer: Party, utxos: UTxO[]): PulpProtocol {
  const protocol = new PulpProtocol(provider, "mainnet", SETTINGS, { changeAddress: payer.address, utxos } as never);
  protocol.compile(SEED, councilPkh());
  return protocol;
}

async function poolLaneReady(protocol: PulpProtocol): Promise<boolean> {
  const rows = await protocol.laneRegistration();
  return rows.some((row) => row.name === "pool" && row.registered);
}

function scriptsFor(action: ChainAction): string[] {
  if (action === "mint-edition" || action === "mint-and-list") return ["pool", "protocol", "board", "game", "key"];
  if (action === "claim" || action === "buy-pulp") return ["pool", "protocol", "board"];
  return [];
}

async function attachReferences(protocol: PulpProtocol, provider: KoiosProvider): Promise<Set<string>> {
  const byHash = new Map<string, { name: string; code: string }>();
  for (const [name, hashKey, codeKey] of REFERENCE_SCRIPTS) {
    byHash.set(protocol.bound[hashKey].toLowerCase(), { name, code: protocol.bound[codeKey] });
  }
  const found = new Set<string>();
  const utxos = await provider.fetchAddressUTxOs(COUNCIL_ADDRESS);
  for (const utxo of utxos) {
    const hash = utxo.output.scriptHash?.toLowerCase();
    const match = hash ? byHash.get(hash) : undefined;
    if (!match || found.has(match.name)) continue;
    protocol.noteReference(match.code, utxo);
    found.add(match.name);
  }
  return found;
}

export async function buildUserAction(request: ChainRequest): Promise<BuiltChainTx> {
  const payer = partyOf(request.changeAddress);
  if (!request.changeAddress.startsWith("addr1")) throw new Error("A mainnet wallet address is required.");
  if (payer.pkh === councilPkh().toLowerCase()) {
    throw new Error("This wallet holds the locked reference scripts. Connect the other wallet to buy or cancel. This desk will not spend these outputs.");
  }
  const utxos = ownedUtxos(request.utxos, payer.pkh);
  if (utxos.length === 0) throw new Error("The wallet returned no outputs it can spend.");
  const provider = koios();
  const protocol = protocolFor(provider, payer, utxos);
  const needs = scriptsFor(request.action);
  if (needs.length > 0) {
    const found = await attachReferences(protocol, provider);
    const missing = needs.filter((name) => !found.has(name));
    if (missing.length > 0) {
      const label = request.action === "mint-edition" || request.action === "mint-and-list" ? "mint" : request.action === "claim" ? "claim" : "purchase";
      throw new Error(
        `A PULP ${label} points at the ${missing.join(", ")} reference ${missing.length === 1 ? "script" : "scripts"}. ${missing.length === 1 ? "That output is" : "Those outputs are"} not on mainnet yet.`,
      );
    }
    if (!(await poolLaneReady(protocol))) throw new Error("The pool lane stake credential is not registered yet.");
  }
  if (request.action === "claim") return finish(await protocol.freeClaim(payer, { changeAddress: payer.address, utxos } as never), provider);
  if (request.action === "buy-pulp") {
    const pulp = wholePulp(request.pulp, "PULP");
    return finish(await protocol.buy(pulp, payer, { changeAddress: payer.address, utxos } as never), provider);
  }
  if (request.action === "publish") {
    const contentHash = (request.contentHash ?? "").replace(/^0x/, "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(contentHash)) throw new Error("The package hash must be 64 hex characters.");
    const title = request.title?.trim() ?? "";
    if (!title) throw new Error("A title is required.");
    const copies = request.maxCopies ?? "";
    if (!/^\d+$/.test(copies) || BigInt(copies) < 1n) throw new Error("Max copies must be a whole number.");
    const royalty = request.royaltyBps ?? "";
    if (!/^\d+$/.test(royalty)) throw new Error("Royalty basis points are required.");
    const royaltyParty = partyOf(request.royaltyAddress?.trim() || request.changeAddress);
    const built = await protocol.publish({
      owner: payer.pkh,
      contentHash,
      meta: stringToHex(title),
      maxCopies: BigInt(copies),
      minted: 0n,
      royaltyBps: BigInt(royalty),
      allowAda: request.allowAda !== false,
      allowPulp: request.allowPulp === true,
      royaltyPkh: royaltyParty.pkh,
      mintPrice: wholePulp(request.mintPrice, "Mint price"),
    });
    return finish(built, provider);
  }
  if (request.action === "cancel-listing") {
    const contentHash = (request.contentHash ?? "").replace(/^0x/, "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(contentHash)) throw new Error("The package hash must be 64 hex characters.");
    if (!request.edition || !/^\d+$/.test(request.edition)) throw new Error("The edition number is required.");
    const edition = BigInt(request.edition);
    protocol.remember(payer);
    const listed = await provider.fetchAddressUTxOs(protocol.bound.marketAddress);
    const listingUtxo = listed.find((utxo) => {
      if (!utxo.output.plutusData) return false;
      try {
        const listing = decodeListing(deserializeDatum(utxo.output.plutusData));
        return listing.gameHash === contentHash && listing.edition === edition;
      } catch {
        return false;
      }
    });
    if (!listingUtxo?.output.plutusData) throw new Error("That edition is not listed.");
    const listing = decodeListing(deserializeDatum(listingUtxo.output.plutusData));
    if (listing.seller !== payer.pkh) throw new Error("Connect the wallet that listed this key. That wallet signs the cancel.");
    return finish(await protocol.cancelListing(listingUtxo, { changeAddress: payer.address, utxos } as never), provider);
  }
  if (request.action === "list-key") {
    const contentHash = (request.contentHash ?? "").replace(/^0x/, "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(contentHash)) throw new Error("The package hash must be 64 hex characters.");
    if (!request.edition || !/^\d+$/.test(request.edition)) throw new Error("The edition number is required.");
    const currency = request.currency === "ada" ? "ada" : request.currency === "pulp" ? "pulp" : "";
    if (!currency) throw new Error("Choose ADA or PULP for the listing.");
    if (!request.price || !/^\d+$/.test(request.price) || request.price === "0") throw new Error("Enter a price greater than zero.");
    const price = BigInt(request.price);
    const edition = BigInt(request.edition);
    const games = await provider.fetchAddressUTxOs(protocol.bound.gameAddress);
    const gameUtxo = games.find((utxo) => {
      if (!utxo.output.plutusData) return false;
      try {
        return decodeGame(deserializeDatum(utxo.output.plutusData)).contentHash === contentHash;
      } catch {
        return false;
      }
    });
    if (!gameUtxo?.output.plutusData) throw new Error("That package is not registered on the mainnet press.");
    const game = decodeGame(deserializeDatum(gameUtxo.output.plutusData));
    if (currency === "pulp" && !game.allowPulp) throw new Error("This game record does not allow a PULP sale.");
    if (currency === "ada" && !game.allowAda) throw new Error("This game record does not allow an ADA sale.");
    const unit = (protocol.bound.keyPolicy + keyName(contentHash, edition)).toLowerCase();
    const keyUtxo = utxos.find((utxo) => utxo.output.amount.some((asset) => asset.unit.toLowerCase() === unit && BigInt(asset.quantity) >= 1n));
    if (!keyUtxo) throw new Error("That edition is not in this wallet. Connect the wallet that holds the key.");
    protocol.remember(payer);
    return finishPlain(await protocol.list(keyUtxo, { seller: payer.pkh, gameHash: contentHash, edition, price, currency }, { changeAddress: payer.address, utxos } as never));
  }
  if (request.action === "buy-listing") {
    const contentHash = (request.contentHash ?? "").replace(/^0x/, "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(contentHash)) throw new Error("The package hash must be 64 hex characters.");
    if (!request.edition || !/^\d+$/.test(request.edition)) throw new Error("The edition number is required.");
    const edition = BigInt(request.edition);
    const listed = await provider.fetchAddressUTxOs(protocol.bound.marketAddress);
    const listingUtxo = listed.find((utxo) => {
      if (!utxo.output.plutusData) return false;
      try {
        const listing = decodeListing(deserializeDatum(utxo.output.plutusData));
        return listing.gameHash === contentHash && listing.edition === edition;
      } catch {
        return false;
      }
    });
    if (!listingUtxo?.output.plutusData) throw new Error("That edition is not listed.");
    const listing = decodeListing(deserializeDatum(listingUtxo.output.plutusData));
    if (listing.seller.toLowerCase() === payer.pkh) throw new Error("A wallet cannot buy its own listing.");
    const games = await provider.fetchAddressUTxOs(protocol.bound.gameAddress);
    const gameUtxo = games.find((utxo) => {
      if (!utxo.output.plutusData) return false;
      try {
        return decodeGame(deserializeDatum(utxo.output.plutusData)).contentHash === contentHash;
      } catch {
        return false;
      }
    });
    if (!gameUtxo?.output.plutusData) throw new Error("That package is not registered on the mainnet press.");
    const game = decodeGame(deserializeDatum(gameUtxo.output.plutusData));
    if (listing.currency === "pulp" && !game.allowPulp) throw new Error("This game record does not allow a PULP sale.");
    if (listing.currency === "ada" && !game.allowAda) throw new Error("This game record does not allow an ADA sale.");
    const { state } = await protocol.readState();
    protocol.remember(payer);
    const known = new Map<string, string>();
    const rememberPkh = async (pkh: string) => {
      if (known.has(pkh)) return;
      const address = pkh === payer.pkh ? payer.address : await paymentAddress(pkh);
      known.set(pkh, address);
      protocol.remember({ pkh, address });
    };
    await rememberPkh(listing.seller);
    await rememberPkh(game.royaltyPkh);
    await rememberPkh(state.params.platformPkh);
    return finish(await protocol.buyListing(listingUtxo, gameUtxo, payer, { changeAddress: payer.address, utxos } as never), provider);
  }
  const contentHash = (request.contentHash ?? "").replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(contentHash)) throw new Error("The package hash must be 64 hex characters.");
  const games = await provider.fetchAddressUTxOs(protocol.bound.gameAddress);
  const gameUtxo = games.find((utxo) => {
    if (!utxo.output.plutusData) return false;
    try {
      return decodeGame(deserializeDatum(utxo.output.plutusData)).contentHash === contentHash;
    } catch {
      return false;
    }
  });
  if (!gameUtxo) throw new Error("That package is not registered on the mainnet press.");
  if (request.action === "mint-and-list") {
    const price = wholePulp(request.price ?? "60", "List price");
    return finish(await protocol.mintAndList(gameUtxo, price, payer, { changeAddress: payer.address, utxos } as never), provider);
  }
  return finish(await protocol.mintEdition(gameUtxo, payer, { changeAddress: payer.address, utxos } as never), provider);
}

export async function submitWitnessed(partialTx: string, witness: string): Promise<string> {
  if (!/^[0-9a-fA-F]+$/.test(partialTx) || !/^[0-9a-fA-F]+$/.test(witness)) {
    throw new Error("The transaction or the witness is not hex.");
  }
  const provider = koios();
  const builder = new TxBuilder({ network: "mainnet", provider });
  const built = await builder.fromCbor(partialTx);
  await built.addWitnesses(witness);
  await built.submit();
  return built.txHash;
}
