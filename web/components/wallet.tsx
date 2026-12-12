"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";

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
  installed: string[];
  connected: Connected | null;
  error: string | null;
  connect: (id: string) => Promise<void>;
  connectLocal: () => Promise<void>;
  refresh: () => Promise<void>;
  disconnect: () => void;
};

const WalletContext = createContext<WalletApi | null>(null);

type BrowserApi = {
  getBalance: () => Promise<Asset[]>;
};

function shownFunds(balance: Asset[]): { ada: string; pulp: string } {
  const lovelace = balance.find((asset) => asset.unit === "lovelace");
  const pulpAsset = balance.find((asset) => asset.unit.endsWith("50554c50") && asset.unit.length > 8);
  return {
    ada: lovelace ? (Number(lovelace.quantity) / 1_000_000).toLocaleString("en-US") : "0",
    pulp: pulpAsset ? Number(pulpAsset.quantity).toLocaleString("en-US") : "0",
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
}: {
  children: React.ReactNode;
  initial?: { address: string; ada: string; pulp: string; balance: Asset[] } | null;
}) {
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
    void import("@meshsdk/wallet").then(({ BrowserWallet }) => {
      if (gone) return;
      const names = BrowserWallet.getInstalledWallets().map((wallet) => wallet.name.toLowerCase());
      setInstalled(names);
    });
    if (!initial) void connectLocal();
    const onFocus = () => {
      if (mode.current === "browser") return;
      void connectLocal();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      gone = true;
      window.removeEventListener("focus", onFocus);
    };
  }, []);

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
      browser.current = wallet;
      mode.current = "browser";
      setConnected({ name: id, address, networkId, balance, ...shownFunds(balance) });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setConnected(null);
      setError(
        message.includes("No Cardano wallet available")
          ? "That extension is installed, and it has no wallet inside it. The local test wallet is the funded devnet key."
          : message || "The wallet did not connect.",
      );
    }
  }

  async function connectLocal() {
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
      const balance = await browser.current.getBalance();
      const funds = shownFunds(balance);
      setConnected((current) => (current ? { ...current, balance, ...funds } : current));
      return;
    }
    await connectLocal();
  }

  return (
    <WalletContext.Provider value={{ installed, connected, error, connect, connectLocal, refresh, disconnect: () => { mode.current = "none"; browser.current = null; setConnected(null); } }}>
      {children}
    </WalletContext.Provider>
  );
}

function buttonLabel(connected: Connected | null): string {
  if (!connected) return "Use local wallet";
  if (connected.name !== "local") return connected.name;
  const ada = connected.ada ?? "0";
  const pulp = connected.pulp ?? "0";
  return `${ada} ADA · ${pulp} PULP`;
}

export function FundsLine({ className = "" }: { className?: string }) {
  const { connected } = useWallet();
  if (!connected) {
    return <p className={`text-sm text-body ${className}`}>Connect the local wallet to see its PULP.</p>;
  }
  return (
    <p className={`text-sm text-white ${className}`}>
      You have <span className="font-semibold">{connected.ada ?? "0"} ADA</span> and{" "}
      <span className="font-semibold">{connected.pulp ?? "0"} PULP</span>.
    </p>
  );
}

export function WalletDock() {
  const { installed, connected, error, connect, connectLocal, disconnect } = useWallet();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          if (!connected) void connectLocal();
          setOpen((value) => !value);
        }}
        className="rounded-sm bg-steam px-3 py-1.5 text-sm font-semibold text-header"
        aria-expanded={open}
      >
        {buttonLabel(connected)}
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-80 rounded-md border border-line bg-header p-3 shadow-2xl">
          {connected ? (
            <p className="mb-2 text-sm font-semibold text-white">
              {connected.ada ?? "0"} ADA · {connected.pulp ?? "0"} PULP
            </p>
          ) : null}
          <p className="mb-2 text-xs text-muted">This key is funded on the Yano devnet. A browser extension can be installed and still have no wallet inside it, and it still cannot see this node. Quote buttons do not submit. The publish pipeline does.</p>
          <button
            type="button"
            onClick={() => void connectLocal()}
            className={`mb-2 w-full rounded-sm border px-2 py-2 text-left text-sm ${
              connected?.name === "local" ? "border-steam bg-steam/15 text-white" : "border-ok/40 text-ok hover:border-ok"
            }`}
          >
            Local test wallet
          </button>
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
                <p className="text-xs text-pink">This wallet is on mainnet. The local press is a testnet. Do not sign from this desk.</p>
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
