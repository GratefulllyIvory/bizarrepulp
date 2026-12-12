import { existsSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";

import { config as loadDotenv } from "dotenv";
import {
  applyCborEncoding,
  BlockfrostProvider,
  customNetwork,
  MeshWallet,
  resolveScriptHash,
  resolveScriptRef,
  type LanguageVersion,
  type NetworkInput,
  YaciProvider,
} from "@meshsdk/core";

import { chainTime, ProtocolSettings, type SettingsDeployment } from "./settings.js";

// Node-only helpers: reading configuration from the environment, persisting the
// Settings deployment, and wiring up a provider + wallet. Importing this in a
// browser bundle would pull in `node:fs` (via dotenv); frontends import the
// package root ("." → ./contract + ./settings), which already carries the
// bundled blueprint, and build their own BrowserWallet.

const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type Network = keyof typeof NETWORK_IDS;

// Demeter's Blockfrost-compatible API, authenticated by the key in the hostname.
const demeterUrl = (network: Network, apiKey: string) =>
  `https://${apiKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`;

// How this project reaches the chain. The choice is driven entirely by the
// shared ../.env, which is the cardano-init interface contract's connection
// seam — this code never names the tool that wrote it:
//
//   • INDEXER_URL set → a local devnet is up (e.g. Yaci DevKit). Use a
//     YaciProvider against its Blockfrost-compatible API; no API key is
//     needed, and the devnet's faucet (YACI_ADMIN_URL) can fund wallets.
//   • INDEXER_URL absent → Demeter's Blockfrost-compatible API, which needs
//     DEMETER_API_KEY.
export type ChainProvider = BlockfrostProvider | YaciProvider;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "blockfrost"; url: string };

export type GiftCardEnv = {
  network: Network;
  networkId: 0 | 1;
  provider: ProviderConfig;
  mnemonic: string[];
};

export type EnvResult =
  | { ok: true; env: GiftCardEnv }
  | { ok: false; missing: string[] };

/**
 * Load configuration from the environment. Reads the given dotenv files (the
 * shared `../.env` for CARDANO_NETWORK + the infrastructure connection details,
 * and the gitignored `.env.local` for secrets) without overriding anything
 * already set in `process.env`.
 *
 * Connecting to a local devnet (INDEXER_URL set): requires MNEMONIC.
 * Connecting to Demeter (INDEXER_URL absent): requires DEMETER_API_KEY and
 * MNEMONIC. CARDANO_NETWORK is optional (preview | preprod | mainnet;
 * default preview).
 */
export function loadEnv(
  envFiles = ["../.env", ".env.local", ".env"],
): EnvResult {
  for (const path of envFiles) {
    if (existsSync(path)) loadDotenv({ path, override: false });
  }

  const network = (process.env.CARDANO_NETWORK ?? "preview") as Network;
  const mnemonicRaw = process.env.MNEMONIC ?? "";
  const indexerUrl = (process.env.INDEXER_URL ?? "").trim();

  const missing: string[] = [];
  if (!(network in NETWORK_IDS))
    missing.push("CARDANO_NETWORK (one of preview|preprod|mainnet)");

  // The connection seam: a local devnet (INDEXER_URL) wins over Demeter.
  let provider: ProviderConfig;
  if (indexerUrl) {
    const adminUrl = (process.env.YACI_ADMIN_URL ?? "").trim();
    provider = { kind: "yaci", url: indexerUrl, adminUrl: adminUrl || undefined };
  } else {
    const apiKey = (process.env.DEMETER_API_KEY ?? "").trim();
    if (!apiKey) missing.push("DEMETER_API_KEY (or start a local devnet: INDEXER_URL)");
    provider = {
      kind: "blockfrost",
      url: demeterUrl(network in NETWORK_IDS ? network : "preview", apiKey),
    };
  }

  // A signing wallet is needed in both modes.
  if (!mnemonicRaw.trim()) missing.push("MNEMONIC");
  if (missing.length > 0) return { ok: false, missing };

  return {
    ok: true,
    env: {
      network,
      networkId: NETWORK_IDS[network],
      provider,
      mnemonic: mnemonicRaw.trim().split(/\s+/),
    },
  };
}

/** Construct the chain provider described by the resolved environment. */
export function createProvider(config: ProviderConfig): ChainProvider {
  if (config.kind === "yaci") {
    // Two-arg form wires up the faucet/topup admin API when available.
    const provider = config.adminUrl
      ? new YaciProvider(config.url, config.adminUrl)
      : new YaciProvider(config.url);
    return prepareYaciProvider(provider);
  }
  // A URL (not a project id) selects Mesh's custom-endpoint mode.
  return new BlockfrostProvider(config.url);
}

const SCRIPT_VERSIONS = ["V3", "V2", "V1"] as const satisfies readonly LanguageVersion[];
const scriptRefByHash = new Map<string, string>();

/**
 * Yano serves a reference script's bytes at `/scripts/{hash}/cbor` and names
 * the hash on each output, but it does not serve `/scripts/{hash}`. Mesh asks
 * that route for the language, then throws, and an address query that touches
 * one such output comes back empty. Fill the script bytes in before that.
 */
async function yanoScriptRef(provider: YaciProvider, hash: string): Promise<string | undefined> {
  const key = hash.toLowerCase();
  const cached = scriptRefByHash.get(key);
  if (cached) return cached;
  let body: { cbor?: unknown };
  try {
    body = await provider.get(`scripts/${key}/cbor`);
  } catch {
    return undefined;
  }
  const cbor = typeof body?.cbor === "string" ? body.cbor : "";
  if (cbor === "") return undefined;
  const codes = [cbor];
  try {
    const wrapped = applyCborEncoding(cbor);
    if (wrapped !== cbor) codes.push(wrapped);
  } catch {
    // The endpoint already returned bytes Mesh can try as they stand.
  }
  for (const version of SCRIPT_VERSIONS) {
    for (const code of codes) {
      try {
        if (resolveScriptHash(code, version) !== key) continue;
        const scriptRef = resolveScriptRef({ code, version });
        scriptRefByHash.set(key, scriptRef);
        return scriptRef;
      } catch {
        // This wrapping is not a script of that version.
      }
    }
  }
  return undefined;
}

type ScriptOutput = {
  reference_script_hash?: string | null;
  script_ref?: string | null;
};

/**
 * Teach a Yaci provider to read Yano reference scripts. Safe to call once;
 * a second call wraps the method again and still resolves.
 */
export function prepareYaciProvider(provider: YaciProvider): YaciProvider {
  const host = provider as unknown as {
    toUTxO: (output: ScriptOutput, hash: string) => Promise<unknown>;
    _axiosInstance?: { defaults: { timeout?: number; httpAgent?: http.Agent } };
    _adminAxiosInstance?: { defaults: { timeout?: number; httpAgent?: http.Agent } };
  };
  // A kept-alive indexer call has stalled block production until every socket
  // from this process closed. Close each call, and do not let one sit open.
  for (const client of [host._axiosInstance, host._adminAxiosInstance]) {
    if (!client) continue;
    client.defaults.timeout = 20_000;
    client.defaults.httpAgent = new http.Agent({ keepAlive: false });
  }
  const original = host.toUTxO.bind(provider);
  host.toUTxO = async (output, hash) => {
    if (output?.reference_script_hash && !output.script_ref) {
      const scriptRef = await yanoScriptRef(provider, String(output.reference_script_hash));
      if (scriptRef) output = { ...output, script_ref: scriptRef };
    }
    return original(output, hash);
  };
  return provider;
}

/**
 * The network to build for. A public network is known by name. A local
 * devnet is described as a `customNetwork` with its own slot clock (it
 * restarts with a new genesis): its slot length and epoch length from the
 * indexer's `/genesis` when it serves one (else measured, falling back to
 * 1 s slots), and its start from the latest block's time and slot.
 */
export async function resolveNetwork(
  env: GiftCardEnv,
  provider: ChainProvider,
): Promise<NetworkInput> {
  if (env.provider.kind !== "yaci") return env.network;

  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  let reportedSlot = Number.NaN;
  try {
    const genesis = await provider.get("genesis");
    reportedSlot = Number(genesis?.slot_length);
    if (Number(genesis?.epoch_length) > 0) epochLength = Number(genesis.epoch_length);
    if (Number.isSafeInteger(genesis?.network_magic)) magic = genesis.network_magic;
  } catch {
    // No genesis endpoint (Yaci Store): keep the devnet default of 1 s slots.
  }

  const first = await provider.get("blocks/latest");
  let block = first;
  if (reportedSlot > 0) {
    slotLengthMs = Math.round(reportedSlot * 1000);
  } else {
    // Some devnets publish slot_length 0 when the real length is a fraction
    // of a second (Yano's default is 0.2s). Measure it from the chain.
    await new Promise((resolve) => setTimeout(resolve, 8000));
    block = await provider.get("blocks/latest");
    const dSlot = Number(block?.slot) - Number(first?.slot);
    const dSec = Number(block?.time) - Number(first?.time);
    if (dSlot > 0 && dSec > 0) {
      slotLengthMs = Math.max(50, Math.round((dSec * 1000) / dSlot / 50) * 50);
    }
  }

  const slot = Number(block?.slot);
  const time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) {
    throw new Error("The devnet returned no latest block to derive its slot timing");
  }
  // Blockfrost-style block times are whole seconds. A sub-second slot then
  // lands short of a genesis aligned to a second; add that remainder back.
  let systemStart = time * 1000 - slot * slotLengthMs;
  if (time < 1e12) systemStart += (slot * slotLengthMs) % 1000;
  return customNetwork({
    name: "devnet",
    magic,
    systemStart,
    slotLengthMs,
    epochLength,
  });
}

/**
 * Where the Settings deployment is persisted. It names public chain data (a
 * seed UTxO and a key hash), so committing it is safe; it is per network, and
 * a reset devnet needs a fresh `just settings-init`.
 */
export const DEPLOYMENT_FILE = "settings.json";

export function loadDeployment(path = DEPLOYMENT_FILE): SettingsDeployment | null {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf-8")) as SettingsDeployment;
}

export function saveDeployment(
  deployment: SettingsDeployment,
  path = DEPLOYMENT_FILE,
): void {
  writeFileSync(path, `${JSON.stringify(deployment, null, 2)}\n`);
}

/**
 * Wire up a provider (Yaci devnet or Demeter, per the environment) and a
 * mnemonic-backed MeshWallet. The wallet is initialized and ready to use.
 */
export async function createWalletFromEnv(env: GiftCardEnv): Promise<{
  wallet: MeshWallet;
  provider: ChainProvider;
}> {
  // The wallet and the contracts share this one provider object on purpose:
  // MeshWallet reads its UTxOs through the provider's shared cache (kept for
  // 10 s), and a submit clears that cache, so the next build sees the UTxOs
  // the last one spent as gone.
  const provider = createProvider(env.provider);
  const wallet = new MeshWallet({
    networkId: env.networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: env.mnemonic },
  });
  await wallet.init();
  return { wallet, provider };
}

/**
 * Wire up the provider, the wallet, and the Settings instance in `deployment`.
 * Frontends construct ProtocolSettings directly with their own wallet.
 */
export async function connectSettings(options: {
  env: GiftCardEnv;
  deployment: SettingsDeployment;
}): Promise<{
  settings: ProtocolSettings;
  wallet: MeshWallet;
  provider: ChainProvider;
  network: NetworkInput;
}> {
  const { env, deployment } = options;
  const { wallet, provider } = await createWalletFromEnv(env);
  const network = await resolveNetwork(env, provider);
  const settings = new ProtocolSettings({ provider, wallet, network, deployment });
  return { settings, wallet, provider, network };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Wait until a submitted tx is on chain (its outputs are queryable). Indexers
 * return 404 for a not-yet-included tx, so errors are retried. With `address`,
 * also wait until that address lists the tx's outputs: a public indexer can
 * serve a tx before its address index catches up, and the next command would
 * see a stale wallet.
 */
/** One indexer GET with no connection pool. A kept-alive call has stalled block production. */
export function indexerJson(path: string, timeoutMs = 8_000): Promise<{ status: number; body: unknown }> {
  const base = (process.env.INDEXER_URL ?? "").trim();
  if (base === "") return Promise.reject(new Error("INDEXER_URL is not set"));
  const url = `${base}${path.replace(/^\//, "")}`;
  return new Promise((resolve, reject) => {
    const req = http.get(url, { agent: false, headers: { connection: "close" } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let body: unknown = null;
        if (text !== "") {
          try {
            body = JSON.parse(text);
          } catch {
            body = text;
          }
        }
        resolve({ status: res.statusCode ?? 0, body });
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error("indexer timeout")));
    req.on("error", reject);
  });
}

async function txIndexed(txHash: string): Promise<boolean> {
  if ((process.env.INDEXER_URL ?? "").trim() === "") return false;
  const { status, body } = await indexerJson(`txs/${txHash}`);
  if (status !== 200) return false;
  const block = (body as { block?: unknown })?.block;
  return typeof block === "string" && block !== "";
}

export async function waitForTx(
  provider: ChainProvider,
  txHash: string,
  address?: string,
  timeoutMs = 180_000,
): Promise<void> {
  const started = Date.now();
  const deadline = started + timeoutMs;
  let noted = false;
  while (Date.now() < deadline) {
    try {
      const indexed = await txIndexed(txHash);
      if (
        indexed &&
        (address === undefined ||
          (await provider.fetchAddressUTxOs(address)).some((u) => u.input.txHash === txHash))
      )
        return;
    } catch {
      // not indexed yet
    }
    if (!noted && Date.now() - started > 20_000) {
      console.log(`still waiting for ${txHash}`);
      noted = true;
    }
    // Leave the indexer idle for a moment. A steady poll has stalled production
    // until this process closed its sockets.
    await wait(Date.now() - started > 15_000 ? 8_000 : 2_000);
  }
  throw new Error(`tx ${txHash} was not confirmed in time`);
}

/**
 * Wait until the chain (its latest block) reaches `time` (POSIX ms), so a
 * validity range starting there is accepted.
 */
export async function waitUntil(
  provider: ChainProvider,
  time: number,
  timeoutMs = 600_000,
): Promise<void> {
  const ms = time - Date.now();
  if (ms > 0) await wait(ms);
  const deadline = Date.now() + timeoutMs;
  while ((await chainTime(provider)) < time) {
    if (Date.now() > deadline) throw new Error("the chain did not advance in time");
    await wait(2000);
  }
}

/**
 * On a local Yaci devnet, fund an address from the built-in faucet so a fresh
 * wallet has something to spend. No-op on Demeter (use a pre-funded wallet
 * there). Requires YACI_ADMIN_URL to have been published to ../.env by the
 * devnet's `just dev`.
 *
 * `ada` is the amount in **ADA** (Yaci's topup unit), not lovelace.
 */
export async function topupOnDevnet(
  provider: ChainProvider,
  address: string,
  ada: string,
): Promise<boolean> {
  if (provider instanceof YaciProvider) {
    await provider.addressTopup(address, ada);
    return true;
  }
  return false;
}
