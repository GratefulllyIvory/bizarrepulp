/**
 * One local pipeline step. Prints a single JSON object. Never prints wallet words.
 * Usage: npx tsx src/pipeline-cli.ts <scan|pin|refs|pulp|register|mint|list|buy|status>
 */
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { promisify } from "node:util";

import { applyCborEncoding, deserializeAddress, deserializeDatum, MeshWallet, resolveScriptHash, stringToHex, YaciProvider, type UTxO } from "@meshsdk/core";
import { scriptHashToBech32 } from "@meshsdk/core-cst";

import { decodeGame, decodeListing, keyName, type GameData } from "./data.js";
import { ensureOrigin, ORIGIN_FILE, payloadIdentity, relistRefusal, type OriginFile } from "./origin.js";
import { prepareYaciProvider, resolveNetwork, type GiftCardEnv } from "./node.js";
import { PulpProtocol, type Party } from "./protocol.js";
import type { PulpScripts } from "./scripts.js";

const exec = promisify(execFile);
const indexer = "http://127.0.0.1:7070/api/v1";
const walletsFile = "C:\\Users\\djbb1\\djbb\\bizarrepulp-wallets.json";
const recordFile = "C:\\Users\\djbb1\\djbb\\bizarrepulp-pipeline.json";
const packagesFile = "C:\\Users\\djbb1\\djbb\\bizarrepulp-packages.json";
const exportDir = "C:\\Users\\djbb1\\GodotGames\\DaegonsLastCallExports\\Windows";
const pinDir = "C:\\Users\\djbb1\\djbb\\bizarrepulp-pin";
const salesFile = "C:\\Users\\djbb1\\djbb\\bizarrepulp-sales.json";
const VOTEA = {
  id: "votea",
  title: "Vengeance of the Evermore Assassins",
  directory: "C:\\Users\\djbb1\\GodotGames\\VotEAexports\\Windows",
  files: ["VengeanceOfTheEvermoreAssassins.exe", "VengeanceOfTheEvermoreAssassins.pck"],
};
const defender = "C:\\Program Files\\Windows Defender\\MpCmdRun.exe";

const LIVE = {
  protocol: "afa1f66911cd492bdb82b6413f1fd02136318cd1a932270a2f488693",
  game: "21b1fb78fa70491b6b4bf40932997a62c14f506ef775a7ea1b3e1732",
  gameNft: "210425f04ac63d6829761ef45c7defa3fb0bb9d0d45588a0ef7670d6",
  key: "75d45cfc32217d22034ccc3acf29051d7292637841f28e31658a7d0c",
  market: "a07396c1a71550b5d8e5134ffc186c7f8b46a7cad66f81ab4f0b1a5a",
  position: "68fdc45a6d78be2636b3bd2704baed8a287457ad8fc443cd81da379c",
  proposal: "a8d8fbcb926d33c9d51aac834f90d4115c4f4224f86121501b32fa49",
  voucher: "82d93f52135fc1d9cea5a4c23d749caf1b7d519ee7ece709567c83b6",
  vote: "6cceff84d402781559ebfd2d6db0bb756b7954be1332e60e66e09fe9",
  lp: "25ab987d734ad0c1afa0dcff661af7846d611174d66b1b17bc62d79a",
};

const SETTINGS = {
  policyId: "8a527172e42d77c155eb6fec64f3ec76016fd53dff41163cd7a3b504",
  tokenName: "73657474696e6773",
  address: "",
};

type RecordFile = {
  scan?: { clean: boolean; at: string; detail: string };
  pin?: { cid: string; sha256: string; bytes: number };
  refs?: Record<string, string>;
};

type Result = { ok: boolean; title: string; lines: string[] };

function report(result: Result): never {
  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.exit(result.ok ? 0 : 1);
}

function loadRecord(): RecordFile {
  if (!existsSync(recordFile)) return {};
  return JSON.parse(readFileSync(recordFile, "utf8")) as RecordFile;
}

function saveRecord(record: RecordFile) {
  writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`);
}

type PackagedFile = { name: string; bytes: number; sha256: string };
type Packaged = {
  title: string;
  directory: string;
  files: PackagedFile[];
  archive?: string;
  scan?: { clean: boolean; at: string; detail: string };
  pin?: { cid: string; sha256: string; bytes: number };
};

function loadPackages(): Record<string, Packaged> {
  if (!existsSync(packagesFile)) return {};
  const parsed = JSON.parse(readFileSync(packagesFile, "utf8")) as { packages?: Record<string, Packaged> };
  return parsed.packages ?? {};
}

function savePackage(id: string, packaged: Packaged) {
  const packages = loadPackages();
  packages[id] = packaged;
  writeFileSync(packagesFile, `${JSON.stringify({ packages }, null, 2)}\n`);
}

function assertActor(address: string) {
  const expected = process.env.PULP_ACTOR?.trim();
  if (expected && expected !== address) {
    throw new Error("The signed-in account is not the devnet wallet this desk can sign.");
  }
}

function blobOf(directory: string, names: string[]): Buffer {
  const files = names.map((name) => {
    const bytes = readFileSync(`${directory}\\${name}`);
    return Buffer.concat([Buffer.from(`${name}\n${bytes.length}\n`, "utf8"), bytes]);
  });
  return Buffer.concat([Buffer.from("PULP1\n", "utf8"), ...files]);
}

function addressOf(hash: string): string {
  return String(scriptHashToBech32(hash, undefined, 0, false));
}

async function scriptCode(hash: string): Promise<string> {
  const response = await fetch(`${indexer}/scripts/${hash}/cbor`);
  if (!response.ok) throw new Error(`script ${hash} returned ${response.status}`);
  const body = (await response.json()) as { cbor?: string } | string;
  const cbor = typeof body === "string" ? body : (body.cbor ?? "");
  const codes = [cbor];
  try {
    const wrapped = applyCborEncoding(cbor);
    if (wrapped !== cbor) codes.push(wrapped);
  } catch {
    // The endpoint already returned bytes Mesh can try as they stand.
  }
  for (const version of ["V3", "V2", "V1"] as const) {
    for (const code of codes) {
      try {
        if (resolveScriptHash(code, version) === hash) return code;
      } catch {
        // try the next wrapping
      }
    }
  }
  throw new Error(`script ${hash} did not hash to itself`);
}

function pause(ms = 8000) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function included(provider: YaciProvider, txHash: string): Promise<UTxO[]> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await pause();
    try {
      const utxos = await provider.fetchUTxOs(txHash);
      if (utxos.length > 0) return utxos;
    } catch {
      // The indexer has not listed this transaction yet.
    }
  }
  return [];
}

async function ensureSpendable(provider: YaciProvider, address: string) {
  let utxos = await provider.fetchAddressUTxOs(address);
  if (utxos.length === 0) {
    await fund(address, 2000);
    await pause();
    utxos = await provider.fetchAddressUTxOs(address);
  }
  if (utxos.length < 2) {
    await fund(address, 40);
    await pause();
  }
}

async function openWallet(role: string, provider: YaciProvider): Promise<{ wallet: MeshWallet; party: Party }> {
  const saved = JSON.parse(readFileSync(walletsFile, "utf8")) as { wallets: Record<string, { words: string }> };
  if (!saved.wallets[role]) {
    const brewed = MeshWallet.brew();
    saved.wallets[role] = { words: Array.isArray(brewed) ? brewed.join(" ") : String(brewed) };
    writeFileSync(walletsFile, `${JSON.stringify(saved, null, 2)}\n`);
  }
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: saved.wallets[role].words.split(/\s+/) },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  const pubKeyHash = deserializeAddress(address).pubKeyHash;
  if (!pubKeyHash) throw new Error(`${role} has no payment key`);
  return { wallet, party: { address, pkh: pubKeyHash } };
}

async function fund(address: string, ada: number) {
  const response = await fetch("http://127.0.0.1:7070/api/v1/devnet/fund", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address, ada }),
  });
  if (!response.ok) throw new Error(`faucet returned ${response.status}`);
}

async function deskSession() {
  const provider = prepareYaciProvider(new YaciProvider(indexer, "http://127.0.0.1:10000"));
  const network = await resolveNetwork(
    { provider: { kind: "yaci", url: indexer, adminUrl: "http://127.0.0.1:10000" } } as GiftCardEnv,
    provider,
  );
  const desk = await openWallet("desk", provider);
  const seller = await openWallet("seller", provider);
  const vault = await openWallet("vault", provider);
  await ensureSpendable(provider, desk.party.address);
  await ensureSpendable(provider, seller.party.address);
  SETTINGS.address = addressOf(SETTINGS.policyId);
  const protocol = new PulpProtocol(provider, network, SETTINGS, desk.wallet);
  const codes = {
    protocol: await scriptCode(LIVE.protocol),
    game: await scriptCode(LIVE.game),
    gameNft: await scriptCode(LIVE.gameNft),
    key: await scriptCode(LIVE.key),
    market: await scriptCode(LIVE.market),
  };
  const scripts = {
    protocol: codes.protocol,
    protocolHash: LIVE.protocol,
    protocolAddress: addressOf(LIVE.protocol),
    bootstrap: "",
    pulpPolicy: "",
    lp: "",
    lpPolicy: LIVE.lp,
    position: "",
    positionHash: LIVE.position,
    positionAddress: addressOf(LIVE.position),
    proposal: "",
    proposalHash: LIVE.proposal,
    proposalAddress: addressOf(LIVE.proposal),
    gameNft: codes.gameNft,
    gamePolicy: LIVE.gameNft,
    game: codes.game,
    gameHash: LIVE.game,
    gameAddress: addressOf(LIVE.game),
    key: codes.key,
    keyPolicy: LIVE.key,
    market: codes.market,
    marketHash: LIVE.market,
    marketAddress: addressOf(LIVE.market),
    voucher: "",
    voucherHash: LIVE.voucher,
    voucherAddress: addressOf(LIVE.voucher),
    vote: "",
    voteHash: LIVE.vote,
    voteAddress: addressOf(LIVE.vote),
    poolLane: "",
    poolStake: "",
    openLane: "",
    openStake: "",
    governLane: "",
    governStake: "",
    executeLane: "",
    executeStake: "",
    payLane: "",
    payStake: "",
    cycleLane: "",
    cycleStake: "",
    juryLane: "",
    juryStake: "",
    seatLane: "",
    seatStake: "",
  } satisfies PulpScripts;
  protocol.useLive(scripts);
  const record = loadRecord();
  for (const [name, tx] of Object.entries(record.refs ?? {})) {
    const code = codes[name as keyof typeof codes];
    if (!code || !tx) continue;
    const found = (await provider.fetchUTxOs(tx)).find((utxo) => utxo.output.scriptHash || utxo.output.scriptRef);
    if (found) protocol.noteReference(code, found);
  }
  const { state } = await protocol.readState();
  scripts.pulpPolicy = state.ids.pulpPolicy;
  protocol.remember(desk.party);
  protocol.remember(seller.party);
  const saved = JSON.parse(readFileSync(walletsFile, "utf8")) as { wallets: Record<string, { words: string }> };
  for (const role of ["platform", "royalty", "payee"]) {
    if (!saved.wallets[role]) continue;
    const opened = await openWallet(role, provider);
    protocol.remember(opened.party);
  }
  return { provider, protocol, desk, seller, vault, codes, scripts, state };
}

async function pulpOf(provider: YaciProvider, address: string, policy: string): Promise<string> {
  const utxos = await provider.fetchAddressUTxOs(address);
  const unit = `${policy}50554c50`;
  let total = 0n;
  for (const utxo of utxos) {
    const row = utxo.output.amount.find((asset) => asset.unit === unit);
    if (row) total += BigInt(row.quantity);
  }
  return total.toString();
}

function carrying(utxos: UTxO[], unit: string): UTxO | undefined {
  return utxos.find((utxo) => utxo.output.amount.some((asset) => asset.unit === unit && BigInt(asset.quantity) > 0n));
}

async function holds(provider: YaciProvider, address: string, unit: string): Promise<UTxO | undefined> {
  const utxos = await provider.fetchAddressUTxOs(address);
  return utxos.find((utxo) => utxo.output.amount.some((asset) => asset.unit === unit && BigInt(asset.quantity) > 0n));
}

async function resolveExport(
  provider: YaciProvider,
  gameAddress: string,
  directory: string,
  names: string[],
  pinHash: string | undefined,
): Promise<{ hash: string; utxo?: UTxO }> {
  const hashes: string[] = [];
  if (names.every((name) => existsSync(`${directory}\\${name}`))) {
    try {
      hashes.push(payloadIdentity(readExport(directory, names)));
    } catch {
      // The export has no game body yet.
    }
  }
  if (pinHash && !hashes.includes(pinHash)) hashes.push(pinHash);
  for (const hash of hashes) {
    const utxo = await findGame(provider, gameAddress, hash);
    if (utxo) return { hash, utxo };
  }
  return { hash: hashes[0] ?? "" };
}

async function findGame(provider: YaciProvider, address: string, hash: string): Promise<UTxO | undefined> {
  const utxos = await provider.fetchAddressUTxOs(address);
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    try {
      if (decodeGame(deserializeDatum(utxo.output.plutusData)).contentHash === hash) return utxo;
    } catch {
      // not a game datum
    }
  }
  return undefined;
}

function exportNames(directory: string, names: string[]): string[] {
  const all = [...names];
  if (existsSync(`${directory}\\${ORIGIN_FILE}`) && !all.includes(ORIGIN_FILE)) all.push(ORIGIN_FILE);
  return all;
}

function readExport(directory: string, names: string[]): OriginFile[] {
  return exportNames(directory, names).map((name) => {
    const bytes = readFileSync(`${directory}\\${name}`);
    return { sha256: createHash("sha256").update(bytes).digest("hex"), bytes };
  });
}

function packageBlob(): Buffer {
  const files = exportNames(exportDir, ["DaegonsLastCall.exe", "DaegonsLastCall.pck"]).map((name) => {
    const bytes = readFileSync(`${exportDir}\\${name}`);
    const header = Buffer.from(`${name}\n${bytes.length}\n`, "utf8");
    return Buffer.concat([header, bytes]);
  });
  return Buffer.concat([Buffer.from("PULP1\n", "utf8"), ...files]);
}

const B32 = "abcdefghijklmnopqrstuvwxyz234567";

function cidOf(digest: Buffer): string {
  const raw = Buffer.concat([Buffer.from([0x01, 0x55, 0x12, 0x20]), digest]);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of raw) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return `b${out}`;
}

async function scan(): Promise<Result> {
  const { stdout, stderr } = await exec(defender, ["-Scan", "-ScanType", "3", "-File", exportDir], {
    timeout: 180_000,
    windowsHide: true,
  }).catch((caught: { stdout?: string; stderr?: string; code?: number }) => {
    if (caught.code === 2) return { stdout: caught.stdout ?? "", stderr: caught.stderr ?? "Defender reported a threat." };
    throw caught;
  });
  const detail = `${stdout}\n${stderr}`.replace(/\s+/g, " ").trim().slice(0, 500);
  const clean = /found no threats/i.test(detail);
  const record = loadRecord();
  record.scan = { clean, at: new Date().toISOString(), detail: detail || (clean ? "Defender found no threats." : "Defender reported a threat.") };
  saveRecord(record);
  return {
    ok: clean,
    title: clean ? "Defender found no threats." : "Defender reported a threat. The package was not registered.",
    lines: [record.scan.detail, `Scanned ${exportDir}`],
  };
}

async function pin(): Promise<Result> {
  const record = loadRecord();
  if (!record.scan?.clean) return { ok: false, title: "Scan the package before pinning it.", lines: [] };
  const blob = packageBlob();
  const digest = createHash("sha256").update(blob).digest();
  const sha256 = digest.toString("hex");
  const cid = cidOf(digest);
  mkdirSync(pinDir, { recursive: true });
  writeFileSync(`${pinDir}\\${cid}`, blob);
  record.pin = { cid, sha256, bytes: blob.length };
  saveRecord(record);
  const again = createHash("sha256").update(readFileSync(`${pinDir}\\${cid}`)).digest("hex");
  return {
    ok: again === sha256,
    title: "The Windows export is pinned on this machine.",
    lines: [
      `CID ${cid}`,
      `SHA-256 ${sha256}`,
      `${blob.length.toLocaleString("en-US")} bytes. This is a local CIDv1 pin, not a public IPFS gateway.`,
      again === sha256 ? "Reading the pin back matches the hash." : "The pin did not read back.",
    ],
  };
}

async function refs(): Promise<Result> {
  const { protocol, provider, vault, codes } = await deskSession();
  const names = ["protocol", "game", "gameNft", "key", "market"] as const;
  const record = loadRecord();
  record.refs = record.refs ?? {};
  const lines: string[] = [];
  for (const name of names) {
    const code = codes[name];
    const previous = record.refs[name];
    if (previous) {
      const again = (await provider.fetchUTxOs(previous).catch(() => [] as UTxO[])).find(
        (utxo) => utxo.output.scriptHash || utxo.output.scriptRef,
      );
      if (again) {
        protocol.noteReference(code, again);
        lines.push(`${name} already attached ${previous}`);
        continue;
      }
    }
    const built = await protocol.lockReference(code, vault.party.address);
    await built.sign();
    await built.submit();
    record.refs[name] = built.txHash;
    saveRecord(record);
    lines.push(`${name} ${built.txHash}`);
    const found = (await included(provider, built.txHash)).find((utxo) => utxo.output.scriptHash || utxo.output.scriptRef);
    if (!found) return { ok: false, title: `${name} reference was submitted and is not indexed yet.`, lines };
    protocol.noteReference(code, found);
  }
  return { ok: true, title: "Reference scripts are locked on a vault address that does not pay fees.", lines };
}

async function buyPulp(): Promise<Result> {
  if (!loadRecord().refs?.protocol) return { ok: false, title: "Attach the reference scripts first.", lines: [] };
  const { protocol, provider, desk, state } = await deskSession();
  const have = await pulpOf(provider, desk.party.address, state.ids.pulpPolicy);
  if (BigInt(have) >= 600n) {
    return { ok: true, title: "The local wallet already holds at least 600 PULP.", lines: [`Balance ${have} PULP`] };
  }
  const built = await protocol.buy(600n, desk.party);
  await built.sign();
  await built.submit();
  const utxos = await included(provider, built.txHash);
  return {
    ok: utxos.length > 0,
    title: utxos.length > 0 ? "Bought 600 PULP for the local wallet." : "The purchase was submitted and is not indexed yet.",
    lines: [
      `Transaction ${built.txHash}`,
      `Balance before this purchase ${have} PULP`,
      `Floor is ${(state.params.pulpPerAda / 1_000_000n).toString()} PULP per ADA.`,
    ],
  };
}

async function registered(provider: YaciProvider, txHash: string): Promise<boolean> {
  return (await included(provider, txHash)).length > 0;
}

async function guardOrigin(
  directory: string,
  names: string[],
  publisher: string,
  provider: YaciProvider,
  gameAddress: string,
): Promise<Result & { already?: boolean; payloadHash?: string }> {
  const missing = names.filter((name) => !existsSync(`${directory}\\${name}`));
  if (missing.length > 0) {
    return { ok: false, title: "The export files are not on disk.", lines: missing };
  }
  const stamped = ensureOrigin(readExport(directory, names), publisher);
  if (!stamped.ok) return stamped;
  const existing = await findGame(provider, gameAddress, stamped.payloadHash);
  if (existing) {
    let owner = "";
    try {
      owner = existing.output.plutusData ? decodeGame(deserializeDatum(existing.output.plutusData)).owner : "";
    } catch {
      owner = "";
    }
    if (owner !== publisher) return relistRefusal(stamped.payloadHash);
    return {
      ok: true,
      already: true,
      payloadHash: stamped.payloadHash,
      title: "This package is already a game on the press.",
      lines: [`Output ${existing.input.txHash}`, `Payload ${stamped.payloadHash}`],
    };
  }
  if (stamped.created) writeFileSync(`${directory}\\${ORIGIN_FILE}`, stamped.packet);
  return { ok: true, title: "", lines: [], payloadHash: stamped.payloadHash };
}

async function register(): Promise<Result> {
  const record = loadRecord();
  if (!record.scan?.clean) return { ok: false, title: "A clean scan is required before registration.", lines: [] };
  if (!record.pin) return { ok: false, title: "Pin the package before registration.", lines: [] };
  if (!record.refs?.gameNft) return { ok: false, title: "Attach the reference scripts first.", lines: [] };
  const { protocol, provider, seller, scripts } = await deskSession();
  const guard = await guardOrigin(exportDir, ["DaegonsLastCall.exe", "DaegonsLastCall.pck"], seller.party.pkh, provider, scripts.gameAddress);
  if (!guard.ok || guard.already) return guard;
  const game: GameData = {
    owner: seller.party.pkh,
    contentHash: guard.payloadHash ?? "",
    meta: stringToHex("Daegon's Last Call"),
    maxCopies: 100n,
    minted: 0n,
    royaltyBps: 500n,
    allowAda: true,
    allowPulp: true,
    royaltyPkh: (await openWallet("royalty", provider)).party.pkh,
    mintPrice: 60n,
  };
  const built = await protocol.publish(game);
  await built.sign();
  await built.submit();
  const ok = await registered(provider, built.txHash);
  return {
    ok,
    title: ok ? "Registered the game NFT." : "The game NFT was submitted and is not indexed yet.",
    lines: [`Transaction ${built.txHash}`, `Payload ${guard.payloadHash}`, `CID ${record.pin.cid}`, "The key policy names later editions of this game body.", "Pin again so the download includes bizarrepulp.origin."],
  };
}

async function mint(): Promise<Result> {
  const record = loadRecord();
  if (!record.pin) return { ok: false, title: "Pin and register the package first.", lines: [] };
  if (!record.refs?.protocol || !record.refs.game || !record.refs.key) {
    return { ok: false, title: "Attach the reference scripts first.", lines: [] };
  }
  const { protocol, provider, desk, seller, scripts } = await deskSession();
  const resolved = await resolveExport(provider, scripts.gameAddress, exportDir, ["DaegonsLastCall.exe", "DaegonsLastCall.pck"], record.pin.sha256);
  const name = keyName(resolved.hash, 1n);
  const unit = scripts.keyPolicy + name;
  const already =
    (await holds(provider, seller.party.address, unit)) ||
    (await holds(provider, scripts.marketAddress, unit)) ||
    (await holds(provider, desk.party.address, unit));
  if (already) return { ok: true, title: "Edition 1 is already minted.", lines: [`Key ${name}`] };
  const gameUtxo = resolved.utxo;
  if (!gameUtxo) return { ok: false, title: "The game NFT is not on the press yet.", lines: [`Looking for ${resolved.hash}`] };
  const built = await protocol.mintEdition(gameUtxo, seller.party);
  await built.sign();
  await built.submit();
  const ok = await registered(provider, built.txHash);
  return {
    ok,
    title: ok ? "Minted edition 1 to the seller wallet." : "The mint was submitted and is not indexed yet.",
    lines: [`Transaction ${built.txHash}`, `Key ${name}`, "The seller is not the local wallet, so the local wallet can buy it."],
  };
}

async function list(): Promise<Result> {
  const record = loadRecord();
  if (!record.pin) return { ok: false, title: "There is no pinned package to list.", lines: [] };
  const { protocol, provider, seller, scripts } = await deskSession();
  const resolved = await resolveExport(provider, scripts.gameAddress, exportDir, ["DaegonsLastCall.exe", "DaegonsLastCall.pck"], record.pin.sha256);
  const name = keyName(resolved.hash, 1n);
  const unit = scripts.keyPolicy + name;
  if (await holds(provider, scripts.marketAddress, unit)) {
    return { ok: true, title: "Edition 1 is already listed for 60 PULP.", lines: [`Key ${name}`] };
  }
  const keyUtxo = await holds(provider, seller.party.address, unit);
  if (!keyUtxo) return { ok: false, title: "Edition 1 is not in the seller wallet yet.", lines: [`Key ${name}`] };
  const built = await protocol.list(
    keyUtxo,
    { seller: seller.party.pkh, gameHash: resolved.hash, edition: 1n, price: 60n, currency: "pulp" },
    seller.wallet,
  );
  await built.sign();
  await built.submit();
  const ok = await registered(provider, built.txHash);
  return {
    ok,
    title: ok ? "Listed edition 1 for 60 PULP." : "The listing was submitted and is not indexed yet.",
    lines: [`Transaction ${built.txHash}`, "The local wallet can buy it."],
  };
}

function samePayment(listingSeller: string, royaltyPkh: string, owner: string, platformPkh: string, price: bigint, royaltyBps: bigint, feeBps: bigint): boolean {
  const rate = listingSeller === owner ? 0n : royaltyBps;
  const royalty = (price * rate) / 10_000n;
  const fee = (price * feeBps) / 10_000n;
  const rest = price - royalty - fee;
  const due = new Map<string, bigint>();
  for (const [pkh, amount] of [
    [listingSeller, rest],
    [royaltyPkh, royalty],
    [platformPkh, fee],
  ] as const) {
    due.set(pkh, (due.get(pkh) ?? 0n) + amount);
  }
  return due.get(listingSeller) === rest && due.get(royaltyPkh) === royalty && due.get(platformPkh) === fee;
}

async function buy(): Promise<Result> {
  const record = loadRecord();
  if (!record.pin) return { ok: false, title: "There is no pinned package to buy.", lines: [] };
  if (!record.refs?.market) return { ok: false, title: "Attach the reference scripts first.", lines: [] };
  const { protocol, provider, desk, seller, scripts, state } = await deskSession();
  const resolved = await resolveExport(provider, scripts.gameAddress, exportDir, ["DaegonsLastCall.exe", "DaegonsLastCall.pck"], record.pin.sha256);
  const name = keyName(resolved.hash, 1n);
  const unit = scripts.keyPolicy + name;
  if (await holds(provider, desk.party.address, unit)) {
    return { ok: true, title: "The local wallet already holds edition 1.", lines: [`Key ${name}`] };
  }
  let listingUtxo = await holds(provider, scripts.marketAddress, unit);
  const gameUtxo = resolved.utxo;
  if (!listingUtxo || !gameUtxo) return { ok: false, title: "Edition 1 is not listed.", lines: [`Key ${name}`] };
  const game = decodeGame(deserializeDatum(gameUtxo.output.plutusData!));
  const listing = decodeListing(deserializeDatum(listingUtxo.output.plutusData!));
  const notes: string[] = [];
  if (!samePayment(listing.seller, game.royaltyPkh, game.owner, state.params.platformPkh, listing.price, game.royaltyBps, state.params.platformFeeBps)) {
    const counter = await openWallet("counter", provider);
    if (counter.party.pkh === game.royaltyPkh || counter.party.pkh === game.owner || counter.party.pkh === desk.party.pkh || counter.party.pkh === state.params.platformPkh) {
      return { ok: false, title: "The counter wallet collides with the owner, the buyer, or the platform.", lines: [] };
    }
    protocol.remember(counter.party);
    await ensureSpendable(provider, counter.party.address);
    const cancelled = await protocol.cancelListing(listingUtxo, seller.wallet);
    await cancelled.sign();
    await cancelled.submit();
    const returned = carrying(await included(provider, cancelled.txHash), unit);
    if (!returned) return { ok: false, title: "Edition 1 did not return to the owner.", lines: [`Transaction ${cancelled.txHash}`] };
    const moved = await protocol.giveToken(returned, unit, counter.party, seller.wallet);
    await moved.sign();
    await moved.submit();
    const held = carrying(await included(provider, moved.txHash), unit);
    if (!held) return { ok: false, title: "The counter wallet does not hold edition 1.", lines: [`Transaction ${moved.txHash}`] };
    const listed = await protocol.list(
      held,
      { seller: counter.party.pkh, gameHash: resolved.hash, edition: 1n, price: 60n, currency: "pulp" },
      counter.wallet,
    );
    await listed.sign();
    await listed.submit();
    const relisted = carrying(await included(provider, listed.txHash), unit);
    if (!relisted) return { ok: false, title: "The new listing was submitted and is not indexed yet.", lines: [`Transaction ${listed.txHash}`] };
    listingUtxo = relisted;
    notes.push(
      `The owner is also the royalty key, so a direct sale cannot split the payment. Cancelled ${cancelled.txHash}, moved ${moved.txHash}, listed ${listed.txHash}.`,
    );
  }
  const have = await pulpOf(provider, desk.party.address, state.ids.pulpPolicy);
  if (BigInt(have) < 60n) return { ok: false, title: "The local wallet does not have 60 PULP.", lines: [`Balance ${have} PULP. Buy PULP first.`] };
  const built = await protocol.buyListing(listingUtxo, gameUtxo, desk.party, desk.wallet);
  await built.sign();
  await built.submit();
  const ok = await registered(provider, built.txHash);
  return {
    ok,
    title: ok ? "Bought edition 1 with the local wallet." : "The purchase was submitted and is not indexed yet.",
    lines: [`Transaction ${built.txHash}`, `Spent 60 PULP. Previous balance ${have} PULP.`, ...notes],
  };
}

async function status(): Promise<Result> {
  const record = loadRecord();
  const { provider, desk, state } = await deskSession();
  const pulp = await pulpOf(provider, desk.party.address, state.ids.pulpPolicy);
  return {
    ok: true,
    title: "Pipeline status",
    lines: [
      `Local wallet ${pulp} PULP`,
      record.scan ? `Scan ${record.scan.clean ? "clean" : "flagged"} at ${record.scan.at}` : "Not scanned",
      record.pin ? `Pin ${record.pin.cid}` : "Not pinned",
      record.pin ? `Package ${record.pin.sha256}` : "",
    ].filter(Boolean),
  };
}

async function rememberKnown(protocol: PulpProtocol, provider: YaciProvider) {
  const saved = JSON.parse(readFileSync(walletsFile, "utf8")) as { wallets: Record<string, { words: string }> };
  for (const role of Object.keys(saved.wallets)) {
    const opened = await openWallet(role, provider);
    protocol.remember(opened.party);
  }
}

function recordSale(hash: string, edition: string) {
  let sales: Array<{ hash: string; edition: string; at: string }> = [];
  if (existsSync(salesFile)) {
    try {
      const parsed = JSON.parse(readFileSync(salesFile, "utf8")) as { sales?: typeof sales };
      sales = Array.isArray(parsed.sales) ? parsed.sales : [];
    } catch {
      sales = [];
    }
  }
  sales.push({ hash, edition, at: new Date().toISOString() });
  writeFileSync(salesFile, `${JSON.stringify({ sales }, null, 2)}\n`);
}

function argHash(index: number): string {
  const value = process.argv[index] ?? "";
  return /^[0-9a-f]{64}$/.test(value) ? value : "";
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = `${dir}\\${name}`;
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function exportZip(): string | null {
  if (!existsSync(VOTEA.directory)) return null;
  const zips = readdirSync(VOTEA.directory).filter((name) => name.toLowerCase().endsWith(".zip") && !/console/i.test(name));
  return zips.length === 1 ? zips[0] : null;
}

async function defenderFile(target: string): Promise<{ clean: boolean; detail: string }> {
  const { stdout, stderr } = await exec(defender, ["-Scan", "-ScanType", "3", "-File", target], {
    timeout: 300_000,
    windowsHide: true,
  }).catch((caught: { stdout?: string; stderr?: string; code?: number }) => {
    if (caught.code === 2) return { stdout: caught.stdout ?? "", stderr: caught.stderr ?? "Defender reported a threat." };
    throw caught;
  });
  const detail = `${stdout}\n${stderr}`.replace(/\s+/g, " ").trim().slice(0, 500);
  return { clean: /found no threats/i.test(detail), detail: detail || "Defender did not report a result." };
}

async function voteaPackage(): Promise<Packaged> {
  const previous = loadPackages()[VOTEA.id];
  const zip = exportZip();
  if (zip && !previous?.pin) {
    const full = `${VOTEA.directory}\\${zip}`;
    const bytes = readFileSync(full);
    return {
      title: VOTEA.title,
      directory: VOTEA.directory,
      archive: zip,
      files: [{ name: zip, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }],
      scan: previous?.scan,
      pin: previous?.pin,
    };
  }
  const files: PackagedFile[] = [];
  for (const name of VOTEA.files) {
    const path = `${VOTEA.directory}\\${name}`;
    if (!existsSync(path)) throw new Error(`Missing ${path}. Export the Windows preset first.`);
    const bytes = readFileSync(path);
    files.push({ name, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
  }
  return { title: VOTEA.title, directory: VOTEA.directory, files, archive: previous?.archive, scan: previous?.scan, pin: previous?.pin };
}

async function voteaScan(): Promise<Result> {
  const previous = loadPackages()[VOTEA.id];
  const zip = exportZip();
  if (!zip && !previous?.pin) {
    return {
      ok: false,
      title: "A project has to be one .zip.",
      lines: ["Defender scans each file inside the zip. A clean zip is what gets pinned. Zipping does not skip the scan."],
    };
  }
  if (zip && !previous?.pin) {
    const zipPath = `${VOTEA.directory}\\${zip}`;
    const temp = `${process.env.TEMP}\\bp-zip-scan`;
    rmSync(temp, { recursive: true, force: true });
    mkdirSync(temp, { recursive: true });
    await exec("powershell", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${temp.replace(/'/g, "''")}' -Force`], {
      timeout: 120_000,
      windowsHide: true,
    });
    const inner = walkFiles(temp);
    if (inner.length === 0) return { ok: false, title: "The zip has no files to scan.", lines: [] };
    for (const file of inner) {
      const result = await defenderFile(file);
      if (!result.clean) {
        rmSync(temp, { recursive: true, force: true });
        return { ok: false, title: "Defender reported a threat inside the zip.", lines: [result.detail, file] };
      }
    }
    rmSync(temp, { recursive: true, force: true });
    const zipped = await defenderFile(zipPath);
    if (!zipped.clean) return { ok: false, title: "Defender reported a threat in the zip.", lines: [zipped.detail] };
    const packaged = await voteaPackage();
    packaged.scan = { clean: true, at: new Date().toISOString(), detail: `Defender found no threats in ${inner.length} files inside ${zip}.` };
    savePackage(VOTEA.id, packaged);
    return { ok: true, title: "Defender found no threats inside the zip.", lines: [packaged.scan.detail, "The zip is the copy that can be pinned."] };
  }
  const packaged = await voteaPackage();
  const scanned = await defenderFile(VOTEA.directory);
  packaged.scan = { clean: scanned.clean, at: new Date().toISOString(), detail: scanned.detail };
  savePackage(VOTEA.id, packaged);
  return {
    ok: scanned.clean,
    title: scanned.clean ? "Defender found no threats in the registered export." : "Defender reported a threat. The package was not pinned.",
    lines: [packaged.scan.detail, "This registered build stays the scanned exe and pck. A new project has to be one zip, and the scan opens that zip."],
  };
}

async function voteaPin(): Promise<Result> {
  const packaged = await voteaPackage();
  if (!packaged.scan?.clean) return { ok: false, title: "Scan the project before pinning it.", lines: [] };
  if (packaged.pin) {
    return {
      ok: true,
      title: "This package is already pinned. The live hash stays.",
      lines: [`CID ${packaged.pin.cid}`, `SHA-256 ${packaged.pin.sha256}`, "A new unpublished project is pinned from its zip after a clean scan of the files inside."],
    };
  }
  const names = packaged.archive ? [packaged.archive] : exportNames(VOTEA.directory, VOTEA.files);
  const blob = blobOf(VOTEA.directory, names);
  const digest = createHash("sha256").update(blob).digest();
  const sha256 = digest.toString("hex");
  const cid = cidOf(digest);
  mkdirSync(pinDir, { recursive: true });
  writeFileSync(`${pinDir}\\${cid}`, blob);
  packaged.pin = { cid, sha256, bytes: blob.length };
  savePackage(VOTEA.id, packaged);
  const again = createHash("sha256").update(readFileSync(`${pinDir}\\${cid}`)).digest("hex");
  return {
    ok: again === sha256,
    title: "Vengeance of the Evermore Assassins is pinned on this machine.",
    lines: [`CID ${cid}`, `SHA-256 ${sha256}`, `${blob.length.toLocaleString("en-US")} bytes. Local CIDv1 pin, not a public gateway.`, again === sha256 ? "Reading the pin back matches the hash." : "The pin did not read back."],
  };
}

async function voteaGame() {
  const packaged = loadPackages()[VOTEA.id];
  if (!packaged?.pin) return null;
  const session = await deskSession();
  assertActor(session.desk.party.address);
  await rememberKnown(session.protocol, session.provider);
  const resolved = await resolveExport(session.provider, session.scripts.gameAddress, VOTEA.directory, VOTEA.files, packaged.pin.sha256);
  return { ...session, packaged, gameUtxo: resolved.utxo, bodyHash: resolved.hash };
}

async function voteaRegister(): Promise<Result> {
  const packaged = await voteaPackage();
  if (!packaged.scan?.clean) return { ok: false, title: "A clean scan is required before registration.", lines: [] };
  if (!packaged.pin) return { ok: false, title: "Pin the Vengeance export before registration.", lines: [] };
  const record = loadRecord();
  if (!record.refs?.gameNft) return { ok: false, title: "Attach the reference scripts first.", lines: [] };
  const session = await deskSession();
  assertActor(session.desk.party.address);
  const guard = await guardOrigin(VOTEA.directory, VOTEA.files, session.desk.party.pkh, session.provider, session.scripts.gameAddress);
  if (!guard.ok || guard.already) return guard;
  const royalty = await openWallet("royalty", session.provider);
  if (royalty.party.pkh === session.desk.party.pkh || royalty.party.pkh === session.seller.party.pkh) {
    return { ok: false, title: "The royalty key collides with the maker or the seller.", lines: [] };
  }
  const game: GameData = {
    owner: session.desk.party.pkh,
    contentHash: guard.payloadHash ?? "",
    meta: stringToHex(VOTEA.title),
    maxCopies: 100n,
    minted: 0n,
    royaltyBps: 500n,
    allowAda: true,
    allowPulp: true,
    royaltyPkh: royalty.party.pkh,
    mintPrice: 60n,
  };
  const built = await session.protocol.publish(game);
  await built.sign();
  await built.submit();
  const ok = await registered(session.provider, built.txHash);
  return {
    ok,
    title: ok ? "Registered Vengeance of the Evermore Assassins to the signed-in wallet." : "The game NFT was submitted and is not indexed yet.",
    lines: [`Transaction ${built.txHash}`, `Payload ${guard.payloadHash}`, `Maker ${session.desk.party.pkh}`, "Edition keys name this game body. The origin packet is not part of the hash.", "Pin again so the download includes bizarrepulp.origin."],
  };
}

async function mintTo(role: "seller" | "desk"): Promise<Result & { edition?: string }> {
  const found = await voteaGame();
  if (!found?.packaged.pin) return { ok: false, title: "Pin and register the package first.", lines: [] };
  if (!found.gameUtxo) return { ok: false, title: "The game NFT is not on the press yet.", lines: [] };
  const game = decodeGame(deserializeDatum(found.gameUtxo.output.plutusData!));
  if (game.minted >= game.maxCopies) return { ok: false, title: "Every copy allowed by this record is already minted.", lines: [] };
  const edition = game.minted + 1n;
  const recipient = role === "desk" ? found.desk : found.seller;
  const built = await found.protocol.mintEdition(found.gameUtxo, recipient.party);
  await built.sign();
  await built.submit();
  const ok = await registered(found.provider, built.txHash);
  return {
    ok,
    edition: edition.toString(),
    title: ok ? `Minted edition ${edition} to the ${role} wallet.` : "The mint was submitted and is not indexed yet.",
    lines: [`Transaction ${built.txHash}`, `Key ${keyName(found.bodyHash, edition)}`],
  };
}

async function listFrom(role: "seller" | "desk", edition: bigint, price: bigint, currency: "ada" | "pulp" = "pulp"): Promise<Result> {
  const found = await voteaGame();
  if (!found?.packaged.pin) return { ok: false, title: "There is no pinned package to list.", lines: [] };
  const holder = role === "desk" ? found.desk : found.seller;
  const name = keyName(found.bodyHash, edition);
  const unit = found.scripts.keyPolicy + name;
  if (await holds(found.provider, found.scripts.marketAddress, unit)) {
    return { ok: true, title: `Edition ${edition} is already listed.`, lines: [`Key ${name}`] };
  }
  const keyUtxo = await holds(found.provider, holder.party.address, unit);
  if (!keyUtxo) return { ok: false, title: `Edition ${edition} is not in the ${role} wallet.`, lines: [`Key ${name}`] };
  const built = await found.protocol.list(
    keyUtxo,
    { seller: holder.party.pkh, gameHash: found.bodyHash, edition, price, currency },
    holder.wallet,
  );
  await built.sign();
  await built.submit();
  const ok = await registered(found.provider, built.txHash);
  const label = currency === "ada" ? `${Number(price) / 1_000_000} ADA` : `${price} PULP`;
  return {
    ok,
    title: ok ? `Listed edition ${edition} for ${label}.` : "The listing was submitted and is not indexed yet.",
    lines: [`Transaction ${built.txHash}`, "The listing shows under the game and on the key you hold."],
  };
}

async function deskGame(hash: string) {
  const session = await deskSession();
  assertActor(session.desk.party.address);
  await rememberKnown(session.protocol, session.provider);
  const gameUtxo = hash ? await findGame(session.provider, session.scripts.gameAddress, hash) : undefined;
  return { ...session, hash, gameUtxo };
}

async function listHeld(hash: string, edition: bigint, price: bigint, currency: "ada" | "pulp"): Promise<Result> {
  const found = await deskGame(hash);
  if (!found.gameUtxo) return { ok: false, title: "That game is not on the press.", lines: [] };
  const name = keyName(hash, edition);
  const unit = found.scripts.keyPolicy + name;
  if (await holds(found.provider, found.scripts.marketAddress, unit)) {
    return { ok: true, title: `Edition ${edition} is already listed.`, lines: [`Key ${name}`] };
  }
  const keyUtxo = await holds(found.provider, found.desk.party.address, unit);
  if (!keyUtxo) return { ok: false, title: `Edition ${edition} is not in the linked wallet.`, lines: [`Key ${name}`] };
  const built = await found.protocol.list(
    keyUtxo,
    { seller: found.desk.party.pkh, gameHash: hash, edition, price, currency },
    found.desk.wallet,
  );
  await built.sign();
  await built.submit();
  const ok = await registered(found.provider, built.txHash);
  const label = currency === "ada" ? `${Number(price) / 1_000_000} ADA` : `${price} PULP`;
  return {
    ok,
    title: ok ? `Listed edition ${edition} for ${label}.` : "The listing was submitted and is not indexed yet.",
    lines: [`Transaction ${built.txHash}`, "The copy stays in your library with a For sale stamp. Cancel it from that card or from the game page."],
  };
}

async function voteaMint(): Promise<Result> {
  const role = process.argv[3] === "desk" ? "desk" : "seller";
  return mintTo(role);
}

async function voteaSell(): Promise<Result> {
  const edition = BigInt(process.argv[3] ?? "");
  const price = BigInt(process.argv[4] ?? "");
  const currency = process.argv[5] === "ada" ? "ada" : "pulp";
  const hash = argHash(6) || (await voteaPackage()).pin?.sha256 || "";
  if (edition < 1n || price < 1n || !hash) return { ok: false, title: "A listing needs an edition, a price, and the game.", lines: [] };
  return listHeld(hash, edition, price, currency);
}

async function voteaCancel(): Promise<Result> {
  const edition = BigInt(process.argv[3] ?? "");
  const hash = argHash(4) || (await voteaPackage()).pin?.sha256 || "";
  if (edition < 1n || !hash) return { ok: false, title: "Name the edition to take back.", lines: [] };
  const found = await deskGame(hash);
  const utxos = await found.provider.fetchAddressUTxOs(found.scripts.marketAddress);
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    try {
      const listing = decodeListing(deserializeDatum(utxo.output.plutusData));
      if (listing.gameHash !== hash || listing.edition !== edition || listing.seller !== found.desk.party.pkh) continue;
      const built = await found.protocol.cancelListing(utxo, found.desk.wallet);
      await built.sign();
      await built.submit();
      const ok = await registered(found.provider, built.txHash);
      return {
        ok,
        title: ok ? `Cancelled the listing for edition ${edition}.` : "The cancel was submitted and is not indexed yet.",
        lines: [`Transaction ${built.txHash}`, "The key is back on the linked wallet."],
      };
    } catch {
      // not this listing
    }
  }
  return { ok: false, title: "That listing is not on the linked wallet.", lines: [] };
}

async function voteaFulfill(): Promise<Result> {
  const minted = await mintTo("seller");
  if (!minted.ok || !minted.edition) return minted;
  const listed = await listFrom("seller", BigInt(minted.edition), 60n);
  return {
    ok: listed.ok,
    title: listed.ok ? `Minted and listed edition ${minted.edition} for 60 PULP.` : listed.title,
    lines: [...minted.lines, ...listed.lines],
  };
}

async function voteaBuy(): Promise<Result> {
  const wanted = process.argv[3] ? BigInt(process.argv[3]) : null;
  const currency = process.argv[4] === "ada" ? "ada" : "pulp";
  const hash = argHash(5) || (await voteaPackage()).pin?.sha256 || "";
  const found = await deskGame(hash);
  if (!found.gameUtxo) return { ok: false, title: "That package is not on the press.", lines: [] };
  const utxos = await found.provider.fetchAddressUTxOs(found.scripts.marketAddress);
  const choices: Array<{ utxo: UTxO; price: bigint; edition: bigint }> = [];
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    try {
      const listing = decodeListing(deserializeDatum(utxo.output.plutusData));
      if (listing.gameHash !== hash || listing.currency !== currency) continue;
      if (listing.seller === found.desk.party.pkh) continue;
      if (wanted !== null && listing.edition !== wanted) continue;
      choices.push({ utxo, price: listing.price, edition: listing.edition });
    } catch {
      // not a listing
    }
  }
  choices.sort((left, right) => (left.price < right.price ? -1 : 1));
  const pick = choices[0];
  if (!pick) {
    return { ok: false, title: `No other wallet has a ${currency.toUpperCase()} listing for that edition.`, lines: ["Your own listing can be cancelled. It cannot be bought by the same wallet."] };
  }
  if (currency === "pulp") {
    const have = await pulpOf(found.provider, found.desk.party.address, found.state.ids.pulpPolicy);
    if (BigInt(have) < pick.price) {
      return { ok: false, title: "The linked wallet does not have enough PULP.", lines: [`Balance ${have} PULP. The listing is ${pick.price} PULP.`] };
    }
  } else {
    const held = await found.provider.fetchAddressUTxOs(found.desk.party.address);
    let lovelace = 0n;
    for (const utxo of held) {
      const row = utxo.output.amount.find((asset) => asset.unit === "lovelace");
      if (row) lovelace += BigInt(row.quantity);
    }
    if (lovelace < pick.price + 5_000_000n) {
      return { ok: false, title: "The linked wallet does not have enough ADA for this listing.", lines: [`The price is ${Number(pick.price) / 1_000_000} ADA.`] };
    }
  }
  const built = await found.protocol.buyListing(pick.utxo, found.gameUtxo, found.desk.party, found.desk.wallet);
  await built.sign();
  await built.submit();
  const ok = await registered(found.provider, built.txHash);
  if (ok) recordSale(hash, pick.edition.toString());
  const label = currency === "ada" ? `${Number(pick.price) / 1_000_000} ADA` : `${pick.price} PULP`;
  return {
    ok,
    title: ok ? `Bought edition ${pick.edition} with ${currency === "ada" ? "ADA" : "PULP"}.` : "The purchase was submitted and is not indexed yet.",
    lines: [`Transaction ${built.txHash}`, `Spent ${label}.`, "Holding one key does not block another copy. Download checks this one against the pin."],
  };
}

async function claimPulp(): Promise<Result> {
  const { protocol, provider, desk } = await deskSession();
  assertActor(desk.party.address);
  const built = await protocol.freeClaim(desk.party);
  await built.sign();
  await built.submit();
  const ok = await registered(provider, built.txHash);
  return {
    ok,
    title: ok ? "Claimed the free PULP for this wallet." : "The claim was submitted and is not indexed yet.",
    lines: [`Transaction ${built.txHash}`],
  };
}

async function buyPulpAmount(): Promise<Result> {
  const amount = BigInt(process.argv[3] ?? "");
  if (amount < 1n) return { ok: false, title: "Enter how much PULP to buy.", lines: [] };
  const { protocol, provider, desk, state } = await deskSession();
  assertActor(desk.party.address);
  const have = await pulpOf(provider, desk.party.address, state.ids.pulpPolicy);
  const built = await protocol.buy(amount, desk.party);
  await built.sign();
  await built.submit();
  const ok = await registered(provider, built.txHash);
  return {
    ok,
    title: ok ? `Bought ${amount} PULP.` : "The purchase was submitted and is not indexed yet.",
    lines: [`Transaction ${built.txHash}`, `Balance before this purchase ${have} PULP`, `Floor is ${state.params.pulpPerAda.toString()} PULP per ADA.`],
  };
}

const step = process.argv[2];
const steps: Record<string, () => Promise<Result>> = {
  scan,
  pin,
  refs,
  pulp: buyPulp,
  register,
  mint,
  list,
  buy,
  status,
  "votea-scan": voteaScan,
  "votea-pin": voteaPin,
  "votea-register": voteaRegister,
  "votea-mint": voteaMint,
  "votea-sell": voteaSell,
  "votea-cancel": voteaCancel,
  "votea-buy": voteaBuy,
  "votea-fulfill": voteaFulfill,
  claim: claimPulp,
  "buy-pulp": buyPulpAmount,
};

if (!steps[step]) report({ ok: false, title: "Unknown pipeline step.", lines: [step ?? ""] });
function explain(caught: unknown): string {
  if (!caught || typeof caught !== "object") return String(caught);
  const error = caught as { message?: string; cause?: unknown; details?: unknown };
  const parts = [error.message ?? "The step failed."];
  const cause = error.cause as { message?: string; failures?: unknown } | undefined;
  if (cause?.message) parts.push(cause.message);
  if (cause?.failures) parts.push(JSON.stringify(cause.failures));
  const details = error.details as { tx?: string } | undefined;
  if (details?.tx) writeFileSync("C:\\Users\\djbb1\\AppData\\Local\\Temp\\pulp-failed.hex", details.tx);
  return parts.join(" ").replace(/\s+/g, " ").trim().slice(0, 1500);
}

steps[step]().then(report).catch((caught: unknown) => {
  report({ ok: false, title: "The step failed.", lines: [explain(caught)] });
});
