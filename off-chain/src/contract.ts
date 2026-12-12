import {
  applyParamsToScript,
  builtinByteString,
  BuiltinByteString,
  BuiltTx,
  deserializeDatum,
  IFetcher,
  Integer,
  ISubmitter,
  List,
  mConStr0,
  mConStr1,
  mint,
  NetworkInput,
  output,
  outputReference,
  referenceInput,
  resolveScriptHash,
  spend,
  stringToHex,
  TxBuilder,
  TxWallet,
  UTxO,
} from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";

// Core, framework-agnostic bindings for the GiftCard contract, gated by the
// contracts-library Settings protocol (beta). This module has no Node-only
// dependencies (no `fs`), so it is safe to import in a browser frontend as well
// as a backend. The on-chain blueprint is bundled in at build time from
// ../blueprint/plutus.json (see scripts/bundle-blueprint.mjs), so the contract
// always knows its validators — consumers never supply them.
//
// The `redeem` validator reads the Settings UTxO (a reference input) and
// refuses to release a gift card while `pause_protocol` is true. Which Settings
// instance it reads is fixed by its parameters (`SettingsRef`).

/** Plutus language version the on-chain validators are compiled to. */
export const LANGUAGE_VERSION = "V3" as const;

/**
 * Shape of the CIP-57 blueprint produced by the on-chain `aiken build`. Only
 * the fields this library reads are named; the index signatures tolerate the
 * many other fields a real plutus.json carries (preamble, redeemer, datum, …).
 */
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

/** Compiled code of one validator in the bundled blueprint. */
export function bundledCode(suffix: string): string {
  if (bundledBlueprint === null) {
    throw new Error(
      "No blueprint was bundled into this build. Build the on-chain component " +
        "(its `just build` writes ../blueprint/plutus.json), then run the " +
        "off-chain `just build`.",
    );
  }
  return findValidator(bundledBlueprint, suffix);
}

/** A reference to the seed UTxO that parameterises a gift card. */
export type SeedUtxo = {
  txHash: string;
  outputIndex: number;
};

/**
 * The Settings instance the gift cards are gated by: the settings NFT
 * (policy id + hex token name) and the address of the UTxO holding it. See
 * `settingsRefFor` in ./settings.ts.
 */
export type SettingsRef = {
  policyId: string;
  tokenName: string;
  address: string;
};

/**
 * The parameterised scripts and derived identifiers for a single gift card.
 * Useful on a frontend to display the policy id / script address without
 * building a transaction.
 */
export type GiftCardScripts = {
  giftCardScript: string;
  policyId: string;
  redeemScript: string;
  redeemAddress: string;
  /** The full asset unit (policy id + hex token name) of the gift-card token. */
  unit: string;
};

// Aiken prefixes validator titles with their module name, e.g.
// "giftcard.gift_card.mint". We match on the "<validator>.<purpose>" suffix so
// the lookup is independent of the module (file) name.
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const validator = blueprint.validators.find(
    (v) => v.title === suffix || v.title.endsWith(`.${suffix}`),
  );
  if (!validator) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(
      `Validator "${suffix}" not found in blueprint. Available: ${known}`,
    );
  }
  return validator.compiledCode;
}

/** The blueprint inlined at build time, or null if none was bundled. */
export { bundledBlueprint };

/** Whether a blueprint was bundled into this build. */
export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

/**
 * Where the contracts read the chain and send transactions. Every Mesh
 * provider (BlockfrostProvider, YaciProvider, ...) is both. Give a MeshWallet
 * the same provider object: its UTxO reads are cached for 10 s, and a submit
 * clears that cache.
 */
export type AppProvider = IFetcher & ISubmitter;

/** @deprecated Use AppProvider. */
export type GiftCardProvider = AppProvider;

/** The UTxO holding the settings NFT, or undefined if it isn't on chain. */
export async function findSettingsUtxo(
  fetcher: IFetcher,
  settings: SettingsRef,
): Promise<UTxO | undefined> {
  const utxos = await fetcher.fetchAddressUTxOs(
    settings.address,
    settings.policyId + settings.tokenName,
  );
  return utxos.find((u) => u.output.plutusData !== undefined);
}

