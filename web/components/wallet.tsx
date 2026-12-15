"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";

import { pulp } from "@/lib/format";
import { WALLETS } from "@/lib/local-devnet";

type Asset = { unit: string; quantity: string };

type Connected = {
  name: string;
  address: string;
  networkId: number;
  balance: Asset[];
  ada?: string;
  pulp?: string;
};

type WalletApi = {
  chain: string;
  installed: string[];
  connected: Connected | null;
  error: string | null;
  connect: (id: string) => Promise<void>;
  connectLocal: () => Promise<void>;
  refresh: () => Promise<void>;
  disconnect: () => void;
  utxos: () => Promise<unknown[]>;
  signTx: (tx: string) => Promise<string>;
};

const WalletContext = createContext<WalletApi | null>(null);
const WALLET_KEY = "bizarrepulp-wallet";

function savedWallet(): string {
  try {
    return sessionStorage.getItem(WALLET_KEY) ?? "";
  } catch {
    return "";
  }
}

function rememberWallet(id: string) {
  try {
    sessionStorage.setItem(WALLET_KEY, id);
  } catch {
    // A private window can refuse storage. The connection still lasts for this page.
  }
}

function forgetWallet() {
  try {
    sessionStorage.removeItem(WALLET_KEY);
  } catch {
    // Nothing stored.
  }
}

type BrowserApi = {
  getBalance: () => Promise<Asset[]>;
  getChangeAddress: () => Promise<string>;
  getNetworkId: () => Promise<number>;
  getUtxos: () => Promise<unknown[]>;
  signTx: (tx: string, partialSign?: boolean, returnFullTx?: boolean) => Promise<string>;
};

function shownFunds(balance: Asset[]): { ada: string; pulp: string } {
  const lovelace = balance.find((asset) => asset.unit === "lovelace");
  const pulpAsset = balance.find((asset) => asset.unit.endsWith("50554c50") && asset.unit.length > 8);
  return {
    ada: lovelace ? (Number(lovelace.quantity) / 1_000_000).toLocaleString("en-US") : "0",
    pulp: pulpAsset ? pulp(pulpAsset.quantity) : "0",
  };
}

export function useWallet(): WalletApi {
  const value = useContext(WalletContext);
  if (!value) throw new Error("wallet provider missing");
  return value;
}

export function WalletProvider({
  children,
  initial,
  chain = "preview",
}: {
  children: React.ReactNode;
  initial?: { address: string; ada: string; pulp: string; balance: Asset[] } | null;
  chain?: string;
}) {
  const mainnet = chain === "mainnet";
  const [installed, setInstalled] = useState<string[]>([]);
  const [connected, setConnected] = useState<Connected | null>(
    initial
      ? { name: "local", address: initial.address, networkId: 0, balance: initial.balance, ada: initial.ada, pulp: initial.pulp }
      : null,
  );
  const [error, setError] = useState<string | null>(null);
  const mode = useRef<"local" | "browser" | "none">(initial ? "local" : "none");
  const browser = useRef<BrowserApi | null>(null);

  useEffect(() => {
    let gone = false;
    void import("@meshsdk/wallet").then(async ({ BrowserWallet }) => {
      if (gone) return;
      const names = BrowserWallet.getInstalledWallets().map((wallet) => wallet.name.toLowerCase());
      setInstalled(names);
      const saved = mainnet ? savedWallet() : "";
      if (!saved) return;
      try {
        const wallet = await BrowserWallet.enable(saved);
        if (gone) return;
        const [address, networkId, balance] = await Promise.all([
          wallet.getChangeAddress(),
          wallet.getNetworkId(),
          wallet.getBalance(),
        ]);
        if (networkId !== 1) return;
        browser.current = wallet;
        mode.current = "browser";
        setConnected({ name: saved, address, networkId, balance, ...shownFunds(balance) });
      } catch {
        // The extension grant is gone. The menu can connect again.
      }
    });
    if (!initial && !mainnet) void connectLocal();
    const onFocus = () => {
      if (mode.current === "browser") {
        void refresh();
        return;
      }
      if (mainnet) return;
      void connectLocal();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      gone = true;
      window.removeEventListener("focus", onFocus);
    };
  }, [mainnet]);

  useEffect(() => {
    if (!initial) return;
    setConnected((current) =>
      current?.name === "local"
        ? { ...current, address: initial.address, balance: initial.balance, ada: initial.ada, pulp: initial.pulp }
        : current,
    );
  }, [initial]);

  async function connect(id: string) {
    setError(null);
    try {
      const { BrowserWallet } = await import("@meshsdk/wallet");
      const wallet = await BrowserWallet.enable(id);
      const [address, networkId, balance] = await Promise.all([
        wallet.getChangeAddress(),
        wallet.getNetworkId(),
        wallet.getBalance(),
      ]);
      if (mainnet && networkId !== 1) {
        throw new Error("That wallet is not on mainnet. Switch it to mainnet and connect again.");
      }
      browser.current = wallet;
      mode.current = "browser";
      if (mainnet) rememberWallet(id);
      setConnected({ name: id, address, networkId, balance, ...shownFunds(balance) });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setConnected(null);
      setError(
        message.includes("No Cardano wallet available")
          ? mainnet
            ? "That extension is installed, and it has no wallet inside it."
            : "That extension is installed, and it has no wallet inside it. The local test wallet is the funded devnet key."
          : message || "The wallet did not connect.",
      );
    }
  }

  async function connectLocal() {
    if (mainnet) {
      setError("Connect a browser wallet. This desk does not use the local test key on mainnet.");
      return;
    }
    setError(null);
    mode.current = "local";
    browser.current = null;
    try {
      const response = await fetch("/api/wallet", { cache: "no-store" });
      const body = (await response.json()) as Connected & { error?: string };
      if (!response.ok) throw new Error(body.error || "The local wallet did not connect.");
      setConnected({
        name: "local",
        address: body.address,
        networkId: 0,
        balance: body.balance,
        ada: body.ada,
        pulp: body.pulp,
      });
    } catch (caught) {
      setConnected(null);
      setError(caught instanceof Error ? caught.message : "The local wallet did not connect.");
    }
  }

  async function refresh() {
    if (mode.current === "browser" && browser.current) {
      try {
        const [address, networkId, balance] = await Promise.all([
          browser.current.getChangeAddress(),
          browser.current.getNetworkId(),
          browser.current.getBalance(),
        ]);
        if (mainnet && networkId !== 1) return;
        const funds = shownFunds(balance);
        setConnected((current) => (current ? { ...current, address, networkId, balance, ...funds } : current));
      } catch {
        // The extension is locked or busy. The last balance stays on screen.
      }
      return;
    }
    if (mainnet) return;
    await connectLocal();
  }

  async function utxos() {
    if (!browser.current) throw new Error("Connect a mainnet wallet.");
    return browser.current.getUtxos();
  }

  async function signTx(tx: string) {
    if (!browser.current) throw new Error("Connect a mainnet wallet.");
    return browser.current.signTx(tx, true, false);
  }

  return (
    <WalletContext.Provider value={{ chain, installed, connected, error, connect, connectLocal, refresh, disconnect: () => { mode.current = "none"; browser.current = null; forgetWallet(); setConnected(null); }, utxos, signTx }}>
      {children}
    </WalletContext.Provider>
  );
}

function buttonLabel(connected: Connected | null, mainnet: boolean): string {
  if (!connected) return mainnet ? "Connect wallet" : "Use local wallet";
  if (connected.name !== "local") return connected.name;
  const ada = connected.ada ?? "0";
  const pulp = connected.pulp ?? "0";
  return `${ada} ADA · ${pulp} PULP`;
}

export function FundsLine({ className = "" }: { className?: string }) {
  const { chain, connected } = useWallet();
  if (!connected) {
    return (
      <p className={`text-sm text-body ${className}`}>
        {chain === "mainnet" ? "Connect a mainnet wallet to see its PULP." : "Connect the local wallet to see its PULP."}
      </p>
    );
  }
  return (
    <p className={`text-sm text-white ${className}`}>
      You have <span className="font-semibold">{connected.ada ?? "0"} ADA</span> and{" "}
      <span className="font-semibold">{connected.pulp ?? "0"} PULP</span>.
    </p>
  );
}

export function WalletDock() {
  const { chain, installed, connected, error, connect, connectLocal, disconnect } = useWallet();
  const mainnet = chain === "mainnet";
  const [open, setOpen] = useState(false);
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          if (!connected && !mainnet) void connectLocal();
          setOpen((value) => !value);
        }}
        className="rounded-sm bg-steam px-3 py-1.5 text-sm font-semibold text-header"
        aria-expanded={open}
      >
        {buttonLabel(connected, mainnet)}
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-80 rounded-md border border-line bg-header p-3 shadow-2xl">
          {connected ? (
            <p className="mb-2 text-sm font-semibold text-white">
              {connected.ada ?? "0"} ADA · {connected.pulp ?? "0"} PULP
            </p>
          ) : null}
          <p className="mb-2 text-xs text-muted">
            {mainnet
              ? "Connect a mainnet wallet. Buy, claim, publish, and mint ask that wallet to sign. This site does not hold a spend key."
              : "This key is funded on the Yano devnet. A browser extension can be installed and still have no wallet inside it, and it still cannot see this node. Quote buttons do not submit. The publish pipeline does."}
          </p>
          {mainnet ? null : (
          <button
            type="button"
            onClick={() => void connectLocal()}
            className={`mb-2 w-full rounded-sm border px-2 py-2 text-left text-sm ${
              connected?.name === "local" ? "border-steam bg-steam/15 text-white" : "border-ok/40 text-ok hover:border-ok"
            }`}
          >
            Local test wallet
          </button>
          )}
          <p className="mb-1.5 text-[11px] text-muted">Browser extensions</p>
          <div className="grid grid-cols-2 gap-1.5">
            {WALLETS.map((wallet) => {
              const ready = installed.includes(wallet.id);
              const active = connected?.name === wallet.id;
              return (
                <button
                  key={wallet.id}
                  type="button"
                  disabled={!ready}
                  onClick={() => void connect(wallet.id)}
                  className={`flex items-center justify-between rounded-sm border px-2 py-1.5 text-left text-sm disabled:cursor-not-allowed disabled:opacity-40 ${
                    active ? "border-steam bg-steam/15 text-white" : "border-white/10 text-body hover:border-steam/60"
                  }`}
                >
                  <span>{wallet.label}</span>
                  <span className="font-mono text-[10px] uppercase">{ready ? "ready" : "off"}</span>
                </button>
              );
            })}
          </div>
          {connected ? (
            <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
              <p className="font-mono text-[11px] break-all text-steam">{connected.address}</p>
              {connected.networkId === 1 ? (
                <p className="text-xs text-muted">Mainnet wallet. The transaction is built here and signed in this wallet.</p>
              ) : (
                <p className="text-xs text-muted">Testnet wallet. Stock wallets do not speak to Yano magic 42 unless you point them at it.</p>
              )}
              <button type="button" onClick={disconnect} className="text-xs text-steam">
                Disconnect
              </button>
            </div>
          ) : null}
          {error ? <p className="mt-2 text-xs text-pink">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
