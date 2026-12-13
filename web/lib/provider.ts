import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export type ChainAsset = { unit: string; quantity: string };

export type ChainUtxo = {
  tx_hash: string;
  output_index: number;
  inline_datum?: string | null;
  amount: ChainAsset[];
};

export type ChainTip = { slot: number | null; height: number | null; epoch: number | null };

type Mode = "yano" | "blockfrost" | "koios";

function rootEnv(name: string): string {
  const fromProcess = process.env[name]?.trim();
  if (fromProcess) return fromProcess;
  const envPath = path.join(process.cwd(), "..", ".env");
  if (!existsSync(envPath)) return "";
  const line = readFileSync(envPath, "utf8")
    .split(/\r?\n/)
    .find((item) => item.startsWith(`${name}=`));
  return line?.slice(name.length + 1).trim() ?? "";
}

export function cardanoNetwork(): string {
  return (rootEnv("CARDANO_NETWORK") || "preview").toLowerCase();
}

export function chainMode(): Mode {
  if (rootEnv("BLOCKFROST_PROJECT_ID")) return "blockfrost";
  const network = cardanoNetwork();
  if (network === "preprod" || network === "mainnet" || rootEnv("KOIOS_TOKEN")) return "koios";
  return "yano";
}

export function providerLabel(): string {
  const mode = chainMode();
  if (mode === "blockfrost") return `blockfrost:${cardanoNetwork()}`;
  if (mode === "koios") return cardanoNetwork() === "mainnet" ? "koios:mainnet" : "koios:preprod";
  const indexer = rootEnv("INDEXER_URL");
  return indexer || "http://localhost:7070/api/v1/";
}

function koiosBase(): string {
  return cardanoNetwork() === "mainnet" ? "https://api.koios.rest/api/v1" : "https://preprod.koios.rest/api/v1";
}

function yanoBase(): string {
  const indexer = rootEnv("INDEXER_URL") || "http://localhost:7070/api/v1/";
  return indexer.endsWith("/") ? indexer : `${indexer}/`;
}

function blockfrostBase(): string {
  return cardanoNetwork() === "mainnet"
    ? "https://cardano-mainnet.blockfrost.io/api/v0/"
    : "https://cardano-preprod.blockfrost.io/api/v0/";
}

async function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

async function postJson(url: string, body: unknown, headers: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", ...headers },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

function koiosHeaders(): Record<string, string> {
  const token = rootEnv("KOIOS_TOKEN");
  return token ? { authorization: `Bearer ${token}` } : {};
}

function assetsFromKoios(value: unknown, list: unknown): ChainAsset[] {
  const amount: ChainAsset[] = [];
  if (typeof value === "string" || typeof value === "number") {
    amount.push({ unit: "lovelace", quantity: String(value) });
  }
  if (Array.isArray(list)) {
    for (const asset of list) {
      if (!asset || typeof asset !== "object") continue;
      const row = asset as { policy_id?: string; asset_name?: string; quantity?: string };
      if (!row.policy_id || row.quantity === undefined) continue;
      amount.push({ unit: `${row.policy_id}${row.asset_name ?? ""}`, quantity: String(row.quantity) });
    }
  }
  return amount;
}

export async function chainTip(): Promise<ChainTip> {
  const mode = chainMode();
  if (mode === "blockfrost") {
    const block = (await getJson(`${blockfrostBase()}blocks/latest`, {
      project_id: rootEnv("BLOCKFROST_PROJECT_ID"),
    })) as { slot?: number; height?: number; epoch?: number };
    return { slot: block.slot ?? null, height: block.height ?? null, epoch: block.epoch ?? null };
  }
  if (mode === "koios") {
    const tip = (await getJson(`${koiosBase()}/tip`, koiosHeaders())) as
      | { abs_slot?: number; block_no?: number; epoch_no?: number }
      | Array<{ abs_slot?: number; block_no?: number; epoch_no?: number }>;
    const row = Array.isArray(tip) ? tip[0] : tip;
    return { slot: row?.abs_slot ?? null, height: row?.block_no ?? null, epoch: row?.epoch_no ?? null };
  }
  const block = (await getJson(`${yanoBase()}blocks/latest`, {})) as { slot?: number; height?: number; epoch?: number };
  return { slot: block.slot ?? null, height: block.height ?? null, epoch: block.epoch ?? null };
}

function datumHex(inline: unknown): string {
  if (!inline || typeof inline !== "object") return "";
  const bytes = (inline as { bytes?: unknown }).bytes;
  return typeof bytes === "string" ? bytes : "";
}

async function koiosDatumBytes(hashes: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const unique = [...new Set(hashes.filter((hash) => hash.length > 0))];
  if (unique.length === 0) return found;
  const body = (await postJson(
    `${koiosBase()}/datum_info`,
    { _datum_hashes: unique },
    koiosHeaders(),
  )) as Array<{ datum_hash?: string; bytes?: string }>;
  for (const row of body) {
    if (row.datum_hash && row.bytes) found.set(row.datum_hash, row.bytes);
  }
  return found;
}

export async function addressUtxos(address: string): Promise<ChainUtxo[]> {
  const mode = chainMode();
  if (mode === "blockfrost") {
    const rows = (await getJson(`${blockfrostBase()}addresses/${address}/utxos`, {
      project_id: rootEnv("BLOCKFROST_PROJECT_ID"),
    })) as Array<{ tx_hash?: string; output_index?: number; inline_datum?: string | null; amount?: ChainAsset[] }>;
    return rows.map((row) => ({
      tx_hash: row.tx_hash ?? "",
      output_index: row.output_index ?? 0,
      inline_datum: row.inline_datum ?? null,
      amount: row.amount ?? [],
    }));
  }
  if (mode === "koios") {
    const rows = (await postJson(
      `${koiosBase()}/address_utxos`,
      { _addresses: [address], _extended: true },
      koiosHeaders(),
    )) as Array<{
      tx_hash?: string;
      tx_index?: number;
      value?: string;
      asset_list?: unknown;
      is_spent?: boolean;
      datum_hash?: string | null;
      inline_datum?: { bytes?: string | null } | null;
    }>;
    const live = rows.filter((row) => row.is_spent !== true && row.tx_hash);
    const missing = live.flatMap((row) => (datumHex(row.inline_datum) || !row.datum_hash ? [] : [row.datum_hash]));
    const lookedUp = await koiosDatumBytes(missing);
    return live.map((row) => ({
      tx_hash: row.tx_hash ?? "",
      output_index: row.tx_index ?? 0,
      inline_datum: datumHex(row.inline_datum) || (row.datum_hash ? lookedUp.get(row.datum_hash) ?? null : null),
      amount: assetsFromKoios(row.value, row.asset_list),
    }));
  }
  const body = await getJson(`${yanoBase()}addresses/${address}/utxos`, {});
  const rows = Array.isArray(body) ? body : [];
  return rows.map((row) => {
    const utxo = row as {
      tx_hash?: string;
      output_index?: number;
      outputIndex?: number;
      inline_datum?: string | null;
      amount?: ChainAsset[];
    };
    return {
      tx_hash: utxo.tx_hash ?? "",
      output_index: utxo.output_index ?? utxo.outputIndex ?? 0,
      inline_datum: utxo.inline_datum ?? null,
      amount: utxo.amount ?? [],
    };
  });
}
