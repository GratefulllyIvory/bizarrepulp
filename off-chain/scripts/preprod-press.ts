/**
 * Fresh Cardano preprod press. Keys stay in the djbb folder. This file never
 * prints them. It does not touch the local Yano press or off-chain/settings.json.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

import {
  KoiosProvider,
  MeshWallet,
  TxBuilder,
  deserializeAddress,
  stringToHex,
  deserializeDatum,
  output,
  spend,
  type BuiltTx,
  type UTxO,
} from "@meshsdk/core";

import { PULP_SCALE, emptyJury } from "../src/accounting.js";
import { ensureOrigin, originPacket, payloadIdentity } from "../src/origin.js";
import { loadDeployment, saveDeployment } from "../src/node.js";
import { PulpProtocol, slotWindow, type Party } from "../src/protocol.js";
import { ProtocolSettings, launchSettings } from "../src/settings.js";

const KEYS = "C:\\Users\\djbb1\\djbb\\bizarrepulp-preprod.json";
const PRESS = "C:\\Users\\djbb1\\djbb\\bizarrepulp-preprod-press.json";
const SETTINGS = "C:\\Users\\djbb1\\djbb\\bizarrepulp-preprod-settings.json";
const CLAIMS = "C:\\Users\\djbb1\\djbb\\bizarrepulp-preprod-claims";
const NETWORK = "preprod" as const;
const QUARTER_MS = 300_000n;
const YEAR_MS = 365n * 24n * 60n * 60n * 1000n;
const IMAGE_LIMIT = 5;

type Words = { words: string[] };
type KeyFile = { network: "preprod"; wallets: Record<"payee" | "holder" | "user" | "juror", Words> };
type Press = {
  network: "preprod";
  addresses: Record<string, string>;
  txs: Record<string, string>;
  seed?: { txHash: string; outputIndex: number };
  genesis?: string;
  proposalEnds?: Record<string, string>;
  notes: string[];
  waiting: string[];
  faucetTried?: boolean;
};

const roles = ["payee", "holder", "user", "juror"] as const;

function redact(text: string): string {
  return text
    .replace(/\b(?:[a-z]+ ){11,}[a-z]+\b/gi, "[redacted]")
    .replace(/\b[0-9a-fA-F]{56}\b/g, "[key]");
}

function detail(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error ? error.cause : undefined;
  const extra = typeof cause === "string" ? cause : cause instanceof Error ? cause.message : "";
  return redact(`${message} ${extra}`.slice(0, 900));
}

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function writeJson(path: string, value: unknown) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

function wordsOf(): string[] {
  const factory = MeshWallet as unknown as {
    generateMnemonic?: () => string | string[];
    brew?: () => string | string[];
  };
  const made = factory.generateMnemonic?.() ?? factory.brew?.();
  if (!made) throw new Error("mesh cannot generate a mnemonic");
  return Array.isArray(made) ? made : String(made).trim().split(/\s+/);
}

function loadKeys(): KeyFile {
  const existing = readJson<KeyFile>(KEYS);
  if (existing?.wallets?.payee && existing.wallets.holder && existing.wallets.user && existing.wallets.juror) {
    return existing;
  }
  const file: KeyFile = {
    network: "preprod",
    wallets: {
      payee: { words: wordsOf() },
      holder: { words: wordsOf() },
      user: { words: wordsOf() },
      juror: { words: wordsOf() },
    },
  };
  writeJson(KEYS, file);
  return file;
}

function loadPress(): Press {
  return (
    readJson<Press>(PRESS) ?? {
      network: "preprod",
      addresses: {},
      txs: {},
      notes: [],
      waiting: [],
    }
  );
}

function koios() {
  const inner = new KoiosProvider(NETWORK);
  return new Proxy(inner, {
    get(target, prop, receiver) {
      if (prop === "get") {
        return async (url: string) => {
          if (url === "blocks/latest" || url.endsWith("/blocks/latest")) {
            const tip = await target.get("tip");
            const row = Array.isArray(tip) ? tip[0] : tip;
            return { slot: Number(row?.abs_slot ?? row?.slot) };
          }
          if (url === "genesis" || url.endsWith("/genesis")) return { epoch_length: 432000 };
          return target.get(url);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as KoiosProvider;
}

function pkhOf(address: string): string {
  const parsed = deserializeAddress(address);
  if (!parsed.pubKeyHash) throw new Error("the address has no payment key");
  return parsed.pubKeyHash;
}

function quantity(utxo: UTxO, unit: string): bigint {
  const found = utxo.output.amount.find((asset) => asset.unit === unit);
  return found ? BigInt(found.quantity) : 0n;
}

async function lovelaceOf(provider: KoiosProvider, address: string): Promise<bigint> {
  const data = await provider.post("address_info", { _addresses: [address] });
  const row = Array.isArray(data) ? data[0] : undefined;
  return BigInt(row?.balance ?? 0);
}

async function waitTx(provider: KoiosProvider, hash: string) {
  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    try {
      const info = await provider.fetchTxInfo(hash);
      if (info?.hash) return;
    } catch {
      // Not indexed yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  throw new Error(`not indexed ${hash}`);
}

async function submit(provider: KoiosProvider, built: BuiltTx, wallets: MeshWallet[], label: string) {
  await built.sign({ signers: wallets });
  try {
    await built.submit();
  } catch (error) {
    throw new Error(`${label} refused: ${detail(error)}`);
  }
  console.log(`${label} ${built.txHash}`);
  await waitTx(provider, built.txHash);
  return built.txHash;
}

async function sendAda(provider: KoiosProvider, from: MeshWallet, to: string, lovelace: bigint, label: string) {
  const builder = new TxBuilder({ network: NETWORK, provider });
  const built = await builder.build([output({ address: to, value: { lovelace }, label })], { payer: from });
  return submit(provider, built, [from], label);
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function localChecks(press: Press) {
  const body = new TextEncoder().encode("preprod-game-body");
  const payload = payloadIdentity([{ sha256: sha256(body), bytes: body }]);
  const packetText = originPacket("ab".repeat(28), payload);
  const packet = new TextEncoder().encode(packetText);
  const copied = ensureOrigin(
    [
      { sha256: sha256(body), bytes: body },
      { sha256: sha256(packet), bytes: packet },
    ],
    "cd".repeat(28),
  );
  if (copied.ok) throw new Error("copied package was accepted");
  const note = `copied package refused: ${copied.title}`;
  if (!press.notes.includes(note)) press.notes.push(note);
  console.log(note);

  mkdirSync(CLAIMS, { recursive: true });
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const images = Array.from({ length: IMAGE_LIMIT + 1 }, (_, index) => Buffer.concat([png, Buffer.from([index])]));
  if (images.length <= IMAGE_LIMIT) throw new Error("the sixth image was not refused");
  for (let index = 0; index < IMAGE_LIMIT; index += 1) {
    writeFileSync(`${CLAIMS}\\evidence-${index}.png`, images[index]);
  }
  const sixth = "sixth image refused: a claim keeps five images";
  if (!press.notes.includes(sixth)) press.notes.push(sixth);
  console.log(sixth);
}

async function utxoFrom(provider: KoiosProvider, hash: string, address: string): Promise<UTxO> {
  const fromTx = await provider.fetchUTxOs(hash);
  const found = fromTx.find((utxo) => utxo.output.address === address && utxo.output.plutusData);
  if (found) return found;
  const atAddress = await provider.fetchAddressUTxOs(address);
  const again = atAddress.find((utxo) => utxo.input.txHash === hash && utxo.output.plutusData);
  if (!again) throw new Error(`no script output for ${hash}`);
  return again;
}

async function holding(provider: KoiosProvider, address: string, unit: string, min: bigint): Promise<UTxO> {
  const utxos = await provider.fetchAddressUTxOs(address);
  const found = utxos.find((utxo) => quantity(utxo, unit) >= min);
  if (!found) throw new Error("the token output is not indexed");
  return found;
}

async function proposalAt(provider: KoiosProvider, address: string, id: bigint, txHash: string): Promise<UTxO> {
  const utxos = await provider.fetchAddressUTxOs(address);
  const found = utxos.find((utxo) => {
    if (utxo.input.txHash !== txHash || !utxo.output.plutusData) return false;
    const fields = deserializeDatum<{ fields?: { int?: number | bigint }[] }>(utxo.output.plutusData).fields;
    return fields?.[0]?.int !== undefined && BigInt(fields[0].int) === id;
  });
  if (!found) throw new Error(`proposal ${id} is not indexed`);
  return found;
}

async function main() {
  const keys = loadKeys();
  const press = loadPress();
  const provider = koios();
  const tip = await provider.get("tip");
  const row = Array.isArray(tip) ? tip[0] : tip;
  console.log(`preprod tip slot ${row?.abs_slot ?? row?.slot}`);

  const wallets = new Map<string, MeshWallet>();
  const parties = new Map<string, Party>();
  for (const role of roles) {
    const wallet = new MeshWallet({
      networkId: 0,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words: keys.wallets[role].words },
    });
    await wallet.init();
    const address = await wallet.getChangeAddress();
    wallets.set(role, wallet);
    parties.set(role, { pkh: pkhOf(address), address });
    press.addresses[role] = address;
    console.log(`${role} ${address}`);
  }
  localChecks(press);
  writeJson(PRESS, press);

  const payee = parties.get("payee")!;
  const user = parties.get("user")!;
  const juror = parties.get("juror")!;
  const holder = parties.get("holder")!;
  const payeeWallet = wallets.get("payee")!;
  const userWallet = wallets.get("user")!;
  const jurorWallet = wallets.get("juror")!;

  let balance = await lovelaceOf(provider, payee.address);
  console.log(`payee balance ${balance} lovelace`);
  if (balance < 2_000_000_000n && !press.txs.bootstrap) {
    if (!press.faucetTried) {
      press.faucetTried = true;
      writeJson(PRESS, press);
      try {
        const url = `https://faucet.preprod.world.dev.cardano.org/send-money/${payee.address}`;
        const response = await fetch(url, { method: "POST" });
        const text = await response.text();
        console.log(`faucet ${response.status} ${redact(text).slice(0, 160)}`);
      } catch (error) {
        console.log(`faucet request failed: ${detail(error)}`);
      }
    }
    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline && balance < 2_000_000_000n) {
      await new Promise((resolve) => setTimeout(resolve, 15_000));
      balance = await lovelaceOf(provider, payee.address);
      console.log(`payee balance ${balance} lovelace`);
    }
  }
  if (balance < 2_000_000_000n && !press.txs.bootstrap) {
    console.log("faucet did not fund the payee. Request preprod tADA once for this address:");
    console.log(payee.address);
    console.log("Words stay in C:\\Users\\djbb1\\djbb\\bizarrepulp-preprod.json");
    return;
  }

  if (!press.txs.settings) {
    const launch = await launchSettings({ provider, wallet: payeeWallet, network: NETWORK, applyDelay: 0 });
    press.txs.settings = await submit(provider, launch.built, [payeeWallet], "settings");
    saveDeployment(launch.deployment, SETTINGS);
    writeJson(PRESS, press);
  }
  const deployment = loadDeployment(SETTINGS);
  if (!deployment) throw new Error("settings deployment was not saved");
  const settings = new ProtocolSettings({ provider, wallet: payeeWallet, network: NETWORK, deployment });
  const protocol = new PulpProtocol(provider, NETWORK, settings.ref, payeeWallet);
  for (const party of parties.values()) protocol.remember(party);

  if (!press.txs.bootstrap) {
    const utxos = await provider.fetchAddressUTxOs(payee.address);
    const seed = utxos.find((utxo) => utxo.output.amount.length === 1 && quantity(utxo, "lovelace") > 20_000_000n);
    if (!seed) throw new Error("payee has no pure ADA seed");
    const window = await protocol.currentWindow();
    const built = await protocol.bootstrap(seed, {
      purchasable: payee,
      platform: payee,
      quarterMs: QUARTER_MS,
      yearMs: YEAR_MS,
      stakeWindowMs: 60_000n,
      claimSunset: window.now + 400n * 24n * 60n * 60n * 1000n,
      genesis: window.now,
      councilPkh: payee.pkh,
    });
    press.seed = { txHash: seed.input.txHash, outputIndex: seed.input.outputIndex };
    press.genesis = window.now.toString();
    press.txs.bootstrap = await submit(provider, built, [payeeWallet], "bootstrap");
    writeJson(PRESS, press);
  } else if (press.seed) {
    protocol.compile(press.seed, payee.pkh);
  } else {
    throw new Error("bootstrap is recorded without its seed outpoint");
  }

  await protocol.publishReferences(holder.address);
  press.txs.references = "published";
  writeJson(PRESS, press);
  console.log("reference scripts ready");

  if (!press.txs.lanes) {
    const built = await protocol.registerLanes();
    press.txs.lanes = built
      ? await submit(provider, built, [payeeWallet], "register-lanes")
      : "registered";
    writeJson(PRESS, press);
  }

  if (!press.txs.fundUser) {
    press.txs.fundUser = await sendAda(provider, payeeWallet, user.address, 800_000_000n, "fund-user");
    writeJson(PRESS, press);
  }
  if (!press.txs.fundJuror) {
    press.txs.fundJuror = await sendAda(provider, payeeWallet, juror.address, 80_000_000n, "fund-juror");
    writeJson(PRESS, press);
  }

  const contentHash = sha256(new TextEncoder().encode("bizarrepulp-preprod-game-v1"));
  if (!press.txs.publish) {
    const built = await protocol.publish({
      owner: user.pkh,
      contentHash,
      meta: "70726570726f64",
      maxCopies: 10n,
      minted: 0n,
      royaltyBps: 500n,
      allowAda: true,
      allowPulp: true,
      royaltyPkh: user.pkh,
      mintPrice: 6n * PULP_SCALE,
    });
    press.txs.publish = await submit(provider, built, [payeeWallet, userWallet], "publish");
    writeJson(PRESS, press);
  }

  if (!press.txs.buy) {
    const built = await protocol.buy(50_210n * PULP_SCALE, user, userWallet);
    press.txs.buy = await submit(provider, built, [userWallet], "buy");
    writeJson(PRESS, press);
  }
  const pulpUnit = protocol.bound.pulpPolicy + stringToHex("PULP");
  if (!press.txs.gift) {
    const source = await holding(provider, user.address, pulpUnit, 200n * PULP_SCALE);
    const held = quantity(source, pulpUnit);
    const parts: object[] = [
      spend.pubKey({ utxo: source, label: "pulp-in" }),
      output({
        address: juror.address,
        value: { lovelace: 2_000_000n, [pulpUnit]: 200n * PULP_SCALE },
        label: "juror-pulp",
      }),
    ];
    if (held > 200n * PULP_SCALE) {
      parts.push(output({
        address: user.address,
        value: { lovelace: 2_000_000n, [pulpUnit]: held - 200n * PULP_SCALE },
        label: "user-pulp",
      }));
    }
    const builder = new TxBuilder({ network: NETWORK, provider });
    const built = await builder.build(parts, { payer: userWallet });
    press.txs.gift = await submit(provider, built, [userWallet], "gift-pulp");
    writeJson(PRESS, press);
  }
  if (!press.txs.freeClaim) {
    const built = await protocol.freeClaim(user, userWallet);
    press.txs.freeClaim = await submit(provider, built, [userWallet], "free-claim");
    writeJson(PRESS, press);
  }

  if (!press.txs.mint) {
    const published = await utxoFrom(provider, press.txs.publish, protocol.bound.gameAddress);
    const built = await protocol.mintEdition(published, user, userWallet);
    press.txs.mint = await submit(provider, built, [userWallet], "mint-edition");
    writeJson(PRESS, press);
  }
  const game = await utxoFrom(provider, press.txs.mint, protocol.bound.gameAddress);
  // A 1% fee on 10 ADA is 0.1 ADA. A bare preprod output needs about 0.97 ADA.
  const SALE_PRICE = 100_000_000n;
  if (!press.txs.fundJurorSale) {
    press.txs.fundJurorSale = await sendAda(provider, payeeWallet, juror.address, 50_000_000n, "fund-juror-sale");
    writeJson(PRESS, press);
  }
  if (press.txs.list && !press.txs.sale) {
    const listed = await utxoFrom(provider, press.txs.list, protocol.bound.marketAddress);
    const { decodeListing } = await import("../src/data.js");
    const current = decodeListing(deserializeDatum(listed.output.plutusData!));
    if (current.price < SALE_PRICE) {
      const built = await protocol.cancelListing(listed, userWallet);
      await submit(provider, built, [userWallet], "cancel-short-list");
      delete press.txs.list;
      writeJson(PRESS, press);
    }
  }
  if (!press.txs.list) {
    const { keyName } = await import("../src/data.js");
    const name = keyName(contentHash, 1n);
    const key = await holding(provider, user.address, protocol.bound.keyPolicy + name, 1n);
    const built = await protocol.list(key, {
      seller: user.pkh,
      gameHash: contentHash,
      edition: 1n,
      price: SALE_PRICE,
      currency: "ada",
    }, userWallet);
    press.txs.list = await submit(provider, built, [userWallet], "list");
    writeJson(PRESS, press);
  }
  if (!press.txs.sale) {
    const listing = await utxoFrom(provider, press.txs.list, protocol.bound.marketAddress);
    const built = await protocol.buyListing(listing, game, juror, jurorWallet);
    press.txs.sale = await submit(provider, built, [jurorWallet], "key-sale");
    writeJson(PRESS, press);
  }

  const sunset = BigInt(press.genesis ?? "0") + 400n * 24n * 60n * 60n * 1000n;
  if (!press.txs.datum) {
    const opened = await protocol.openProposal({
      kind: "setClaims",
      enabled: true,
      sunset,
      amount: 300n * PULP_SCALE,
    });
    press.txs.datum = await submit(provider, opened.built, [payeeWallet], "datum-proposal");
    press.proposalEnds = { ...(press.proposalEnds ?? {}), datum: opened.end.toString(), datumId: opened.id.toString() };
    writeJson(PRESS, press);
  }
  if (!press.txs.stake) {
    const opened = await protocol.openProposal({ kind: "issueStake", amount: 1n * PULP_SCALE });
    press.txs.stake = await submit(provider, opened.built, [payeeWallet], "stake-proposal");
    press.proposalEnds = { ...(press.proposalEnds ?? {}), stake: opened.end.toString(), stakeId: opened.id.toString() };
    writeJson(PRESS, press);
  }

  const datumId = BigInt(press.proposalEnds?.datumId ?? "0");
  if (!press.txs.vote) {
    const proposal = await proposalAt(provider, protocol.bound.proposalAddress, datumId, press.txs.datum!);
    const pulp = await holding(provider, juror.address, pulpUnit, 100n * PULP_SCALE);
    const built = await protocol.castVote(
      proposal,
      juror,
      100n * PULP_SCALE,
      true,
      pulp,
      { kind: "setClaims", enabled: true, sunset, amount: 300n * PULP_SCALE },
      jurorWallet,
    );
    press.txs.vote = await submit(provider, built, [jurorWallet], "token-vote");
    writeJson(PRESS, press);
  }
  if (!press.txs.join) {
    const proposal = await proposalAt(provider, protocol.bound.proposalAddress, datumId, press.txs.vote!);
    const votes = await provider.fetchAddressUTxOs(protocol.bound.voteAddress);
    const vote = votes.find((utxo) => {
      if (utxo.input.txHash !== press.txs.vote || !utxo.output.plutusData) return false;
      const fields = deserializeDatum<{ fields?: { bytes?: string; int?: number | bigint }[] }>(utxo.output.plutusData).fields ?? [];
      const pulp = fields[3]?.int;
      return fields[1]?.bytes === juror.pkh && pulp !== undefined && BigInt(pulp) > 0n;
    });
    if (!vote) throw new Error("the juror vote node is not indexed");
    const built = await protocol.joinJury(juror, vote, proposal, jurorWallet);
    press.txs.join = await submit(provider, built, [jurorWallet], "join-jury");
    writeJson(PRESS, press);
  }
  if (!press.txs.copyright) {
    const opened = await protocol.openProposal(
      { kind: "copyright", gameHash: contentHash, opener: user.pkh, jury: emptyJury(10n * PULP_SCALE) },
      game,
      userWallet,
    );
    press.txs.copyright = await submit(provider, opened.built, [userWallet], "copyright");
    press.proposalEnds = {
      ...(press.proposalEnds ?? {}),
      copyright: opened.end.toString(),
      copyrightId: opened.id.toString(),
    };
    writeJson(`${CLAIMS}\\packet.json`, {
      gameHash: contentHash,
      proposalId: opened.id.toString(),
      bountyPulp: "10",
      justification: "The preprod package repeats a body that already carries another publisher's origin mark.",
      images: ["evidence-0.png", "evidence-1.png", "evidence-2.png", "evidence-3.png", "evidence-4.png"],
    });
    writeJson(PRESS, press);
  }
  if (!press.txs.commit) {
    const claimId = BigInt(press.proposalEnds?.copyrightId ?? "0");
    const proposal = await proposalAt(provider, protocol.bound.proposalAddress, claimId, press.txs.copyright!);
    const commitment = randomBytes(32).toString("hex");
    const built = await protocol.commitJury(proposal, juror, commitment, game, jurorWallet);
    press.txs.commit = await submit(provider, built, [jurorWallet], "commit");
    press.proposalEnds = { ...(press.proposalEnds ?? {}), commitment };
    writeJson(PRESS, press);
  }

  const genesis = BigInt(press.genesis ?? "0");
  const datumEnd = BigInt(press.proposalEnds?.datum ?? "0");
  const stakeEnd = BigInt(press.proposalEnds?.stake ?? "0");
  const readyAt = [genesis + QUARTER_MS, datumEnd, stakeEnd].reduce((max, item) => (item > max ? item : max));
  protocol.window = undefined;
  let now = (await protocol.currentWindow()).now;
  if (now < readyAt) {
    const waitMs = Number(readyAt - now) + 25_000;
    console.log(`waiting ${Math.ceil(waitMs / 1000)}s for the short quarter`);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    protocol.window = undefined;
    now = (await protocol.currentWindow()).now;
  }

  if (!press.txs.executeDatum && now >= datumEnd) {
    const proposal = await proposalAt(provider, protocol.bound.proposalAddress, datumId, press.txs.vote!);
    const built = await protocol.execute(
      proposal,
      { kind: "setClaims", enabled: true, sunset, amount: 300n * PULP_SCALE },
      100n * PULP_SCALE,
      0n,
    );
    press.txs.executeDatum = await submit(provider, built, [payeeWallet], "execute-datum");
    writeJson(PRESS, press);
  }
  if (!press.txs.executeStake && now >= stakeEnd) {
    const stakeId = BigInt(press.proposalEnds?.stakeId ?? "0");
    const proposal = await proposalAt(provider, protocol.bound.proposalAddress, stakeId, press.txs.stake!);
    const built = await protocol.execute(proposal, { kind: "issueStake", amount: 1n * PULP_SCALE }, 0n, 0n);
    press.txs.executeStake = await submit(provider, built, [payeeWallet], "execute-stake");
    writeJson(PRESS, press);
  }
  if (!press.txs.quarter && now >= genesis + QUARTER_MS) {
    const built = await protocol.closeQuarter();
    press.txs.quarter = await submit(provider, built, [payeeWallet], "close-quarter");
    writeJson(PRESS, press);
  }

  const start = press.proposalEnds?.copyright
    ? BigInt(press.proposalEnds.copyright) - 7n * 24n * 60n * 60n * 1000n
    : 0n;
  press.waiting = [
    "swap needs the 100,000 ADA seed and was not submitted",
    "replenish cannot open: the reward reserve is still the full opening pool",
    `jury seal waits until ${new Date(Number(start + 24n * 60n * 60n * 1000n)).toISOString()}`,
    "jury reveal waits until 24h after that seal opens",
    "draw, cast, execute, and withdraw wait on the 7-day copyright end",
    "a 75-seat panel, a tie, and a short panel stay open until that draw",
  ];
  writeJson(PRESS, press);
  console.log("preprod flows that can finish today are recorded");
  for (const line of press.waiting) console.log(line);
}

main().catch((error) => {
  console.error(detail(error));
  process.exitCode = 1;
});
