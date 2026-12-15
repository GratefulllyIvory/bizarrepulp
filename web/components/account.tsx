"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import type { AccountSession, AccountView, CouncilNoticeView } from "@/lib/account-types";
import { WALLETS } from "@/lib/local-devnet";
import { pulpAmount, votingPower } from "@/lib/voting";

import { fieldClass } from "./ui";
import { useWallet } from "./wallet";

type AccountApi = AccountView & {
  ready: boolean;
  error: string | null;
  signUp: (input: { name: string; email: string; password: string }) => Promise<{ needsConfirm: boolean }>;
  confirm: (input: { name: string; email: string; password: string; code: string }) => Promise<void>;
  signIn: (input: { email: string; password: string }) => Promise<void>;
  continueAsGuest: (address: string) => Promise<void>;
  signOut: () => Promise<void>;
  link: (address: string) => Promise<void>;
};

const AccountContext = createContext<AccountApi | null>(null);

export function useAccount(): AccountApi {
  const value = useContext(AccountContext);
  if (!value) throw new Error("account provider missing");
  return value;
}

async function postAccount(path: string, body?: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const payload = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(payload.error || "The account request failed.");
  return payload;
}

export function AccountProvider({ children, initial }: { children: React.ReactNode; initial?: AccountView }) {
  const router = useRouter();
  const wallet = useWallet();
  const [view, setView] = useState<AccountView>(initial ?? { session: null, cognito: false, notices: [] });
  const [ready, setReady] = useState(Boolean(initial));
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const response = await fetch("/api/account", { cache: "no-store" });
    const body = (await response.json()) as AccountView;
    setView({ session: body.session ?? null, cognito: Boolean(body.cognito), notices: body.notices ?? [] });
    setReady(true);
    router.refresh();
  }

  useEffect(() => {
    void refresh().catch(() => setReady(true));
    // The first read fills the menu. Later actions call refresh themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const address = wallet.connected?.address;
    if (!ready || !view.session || view.session.address || !address) return;
    let gone = false;
    void (async () => {
      try {
        await postAccount("/api/account/link", { address });
        if (gone) return;
        const response = await fetch("/api/account", { cache: "no-store" });
        const body = (await response.json()) as AccountView;
        if (gone) return;
        setView({ session: body.session ?? null, cognito: Boolean(body.cognito), notices: body.notices ?? [] });
        router.refresh();
      } catch {
        // The menu still offers the link button.
      }
    })();
    return () => {
      gone = true;
    };
  }, [ready, router, view.session, wallet.connected?.address]);

  async function linkIfPresent() {
    const address = wallet.connected?.address;
    if (!address) return;
    await postAccount("/api/account/link", { address });
  }

  const api: AccountApi = {
    ...view,
    ready,
    error,
    async signUp(input) {
      setError(null);
      try {
        const result = (await postAccount("/api/account/signup", input)) as { needsConfirm?: boolean };
        if (!result.needsConfirm) await linkIfPresent();
        await refresh();
        return { needsConfirm: Boolean(result.needsConfirm) };
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "The account was not created.";
        setError(message);
        throw new Error(message);
      }
    },
    async confirm(input) {
      setError(null);
      try {
        await postAccount("/api/account/confirm", input);
        await linkIfPresent();
        await refresh();
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "The code was not accepted.";
        setError(message);
        throw new Error(message);
      }
    },
    async signIn(input) {
      setError(null);
      try {
        await postAccount("/api/account/signin", input);
        await linkIfPresent();
        await refresh();
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "Sign-in failed.";
        setError(message);
        throw new Error(message);
      }
    },
    async continueAsGuest(address) {
      setError(null);
      try {
        await postAccount("/api/account/guest", { address });
        await refresh();
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "The guest wallet was not opened.";
        setError(message);
        throw new Error(message);
      }
    },
    async signOut() {
      setError(null);
      await fetch("/api/account", { method: "DELETE" });
      await refresh();
    },
    async link(address) {
      setError(null);
      try {
        await postAccount("/api/account/link", { address });
        await refresh();
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "The wallet was not linked.";
        setError(message);
        throw new Error(message);
      }
    },
  };

  return <AccountContext.Provider value={api}>{children}</AccountContext.Provider>;
}

function short(address: string): string {
  return address.length > 18 ? `${address.slice(0, 10)}…${address.slice(-6)}` : address;
}

export function AccountButton() {
  const account = useAccount();
  const wallet = useWallet();
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    function closeOnOutside(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [open]);
  const [mode, setMode] = useState<"signin" | "create">("create");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const session = account.session;
  const pulp = wallet.connected?.pulp ?? "0";
  const ada = wallet.connected?.ada ?? "0";
  const guest = session?.provider === "guest";
  const linked = session?.address && wallet.connected?.address === session.address;

  async function submit() {
    setBusy(true);
    try {
      if (confirming) {
        await account.confirm({ name, email, password, code });
        setConfirming(false);
        setPassword("");
        setCode("");
        return;
      }
      if (mode === "create") {
        const result = await account.signUp({ name, email, password });
        if (result.needsConfirm) {
          setConfirming(true);
          return;
        }
        setPassword("");
        return;
      }
      await account.signIn({ email, password });
      setPassword("");
    } catch {
      // The provider stores the message.
    } finally {
      setBusy(false);
    }
  }

  const who = session?.provider === "guest" ? "Guest" : session?.name.split(" ")[0];
  const walletName = wallet.connected && wallet.connected.name !== "local" ? wallet.connected.name : "";
  const label = session
    ? `${who} · ${wallet.connected ? `${walletName ? `${walletName} · ` : ""}${pulp} PULP` : "connect wallet"}`
    : wallet.connected
      ? `${walletName ? `${walletName} · ` : ""}${ada} ADA · ${pulp} PULP`
      : "Connect";

  return (
    <div className="relative shrink-0" ref={menuRef}>
      <button
        type="button"
        onClick={() => {
          if (!wallet.connected && wallet.chain !== "mainnet") void wallet.connectLocal();
          setOpen((value) => !value);
        }}
        className="flex max-w-[18rem] items-center gap-2 rounded-full bg-steam px-3 py-1.5 text-sm font-semibold text-header"
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <span className="grid h-6 w-6 place-items-center rounded-full bg-header text-[11px] text-steam">
          {(who ?? "B").slice(0, 1).toUpperCase()}
        </span>
        {label}
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-[22rem] rounded-2xl border border-white/10 bg-[#12141c] p-4 text-body shadow-2xl" role="dialog" aria-label="Account">
          {session ? (
            <SignedIn
              session={session}
              ada={ada}
              pulp={pulp}
              connectedAddress={wallet.connected?.address ?? ""}
              connectedName={walletName}
              linked={Boolean(linked)}
              guest={Boolean(guest)}
              cognito={account.cognito}
              notices={account.notices}
              onLink={() => {
                if (!wallet.connected) return;
                void account.link(wallet.connected.address);
              }}
              onSignOut={() => void account.signOut()}
            />
          ) : (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <div className="grid grid-cols-2 gap-1 rounded-full bg-black/40 p-1 text-sm">
                <button type="button" onClick={() => { setMode("signin"); setConfirming(false); }} className={`rounded-full px-3 py-1.5 ${mode === "signin" ? "bg-white/10 text-white" : "text-muted"}`}>
                  Sign in
                </button>
                <button type="button" onClick={() => { setMode("create"); setConfirming(false); }} className={`rounded-full px-3 py-1.5 ${mode === "create" ? "bg-white/10 text-white" : "text-muted"}`}>
                  Create account
                </button>
              </div>
              <p className="text-xs leading-relaxed text-muted">
                {account.cognito
                  ? "Cognito keeps this account. The wallet linked here is what the library uses for purchased keys and published projects."
                  : "Cognito is not configured on this desk yet. The account stays on this machine, and the same sign-in switches to the user pool when COGNITO_USER_POOL_ID and COGNITO_CLIENT_ID are set."}
              </p>
              {mode === "create" && !confirming ? (
                <label className="block text-xs text-muted">
                  Display name
                  <input className={`${fieldClass} mt-1`} value={name} onChange={(event) => setName(event.target.value)} autoComplete="nickname" />
                </label>
              ) : null}
              <label className="block text-xs text-muted">
                Email
                <input className={`${fieldClass} mt-1`} type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
              </label>
              {confirming ? (
                <label className="block text-xs text-muted">
                  Email code
                  <input className={`${fieldClass} mt-1`} value={code} onChange={(event) => setCode(event.target.value)} autoComplete="one-time-code" />
                </label>
              ) : (
                <label className="block text-xs text-muted">
                  Password
                  <input className={`${fieldClass} mt-1`} type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "create" ? "new-password" : "current-password"} />
                </label>
              )}
              <button type="submit" disabled={busy} className="w-full rounded-xl bg-steam px-3 py-2.5 text-sm font-semibold text-header disabled:opacity-40">
                {busy ? "Working…" : confirming ? "Confirm email" : mode === "create" ? "Create account" : "Sign in"}
              </button>
              <button
                type="button"
                disabled={busy || !wallet.connected}
                onClick={() => {
                  if (!wallet.connected) return;
                  setBusy(true);
                  void account.continueAsGuest(wallet.connected.address).finally(() => setBusy(false));
                }}
                className="w-full rounded-xl border border-white/15 px-3 py-2.5 text-sm text-white disabled:opacity-40"
              >
                Continue as guest
              </button>
              <p className="text-xs leading-relaxed text-muted">
                {wallet.connected
                  ? "A guest uses the connected wallet and saves no name, email, or password. The profile shows that wallet's keys, ADA, PULP, and transactions."
                  : "Connect a wallet below, then continue as a guest. Nothing about that wallet is written into an account."}
              </p>
            </form>
          )}
          <WalletChoices />
          {account.error ? <p className="mt-3 text-xs text-pink">{account.error}</p> : null}
          {wallet.error ? <p className="mt-2 text-xs text-pink">{wallet.error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function SignedIn({
  session,
  ada,
  pulp,
  connectedAddress,
  connectedName,
  linked,
  guest,
  cognito,
  notices,
  onLink,
  onSignOut,
}: {
  session: AccountSession;
  ada: string;
  pulp: string;
  connectedAddress: string;
  connectedName: string;
  linked: boolean;
  guest: boolean;
  cognito: boolean;
  notices: CouncilNoticeView[];
  onLink: () => void;
  onSignOut: () => void;
}) {
  const displayName = guest ? "Guest" : session.name;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Link href="/dashboard" aria-label="Open profile" className="grid h-10 w-10 place-items-center rounded-full bg-steam/20 text-sm font-semibold text-white">
          {displayName.slice(0, 1).toUpperCase()}
        </Link>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">{displayName}</p>
          <p className="truncate text-xs text-muted">{guest ? "No account is stored." : session.email}</p>
        </div>
      </div>
      <p className="text-[11px] tracking-wide text-muted uppercase">{guest ? "Wallet only" : cognito ? "Cognito account" : "Desk account"}</p>
      {notices.length > 0 ? (
        <div className="space-y-1 rounded-xl border border-steam/40 bg-steam/10 px-3 py-2">
          <p className="text-xs font-semibold text-white">Council signature needed</p>
          {notices.map((notice) => (
            <Link key={notice.proposalId} href="/dao?tab=discretionary" className="block text-xs text-steam">
              Proposal {notice.proposalId}: {notice.label}
            </Link>
          ))}
        </div>
      ) : null}
      <p className="text-[11px] tracking-wide text-muted uppercase">{connectedName ? `Connected ${connectedName}` : "Connected wallet"}</p>
      <p className="text-sm font-semibold text-white">{ada} ADA · {pulp} PULP</p>
      <p className="text-xs text-steam">Voting power {votingPower(pulpAmount(pulp)).toFixed(2)} · cap 5 at 1,000,000 PULP</p>
      {connectedAddress ? <p className="font-mono text-[11px] text-steam">{short(connectedAddress)}</p> : <p className="text-xs text-muted">Connect a wallet to see its address.</p>}
      {session.address && connectedAddress && session.address !== connectedAddress ? (
        <p className="text-xs leading-relaxed text-muted">Saved on this account: {short(session.address)}. The balance above is the connected wallet, and a purchase signs with that wallet.</p>
      ) : null}
      {linked ? (
        <p className="text-xs text-muted">
          {guest
            ? "This page reads the connected wallet. No account is stored."
            : "This wallet is the one on the account. Collected and created both read it."}
        </p>
      ) : (
        <>
          <p className="text-xs leading-relaxed text-muted">
            Buy and Cancel follow the connected wallet. The button below writes that wallet onto this account in place of the saved address.
          </p>
          <button type="button" onClick={onLink} className="w-full rounded-xl border border-ok/40 px-3 py-2 text-sm text-ok">
            {guest ? "Read the connected wallet instead" : "Replace the saved wallet with the connected one"}
          </button>
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Link href="/dashboard" className="rounded-xl bg-white/5 px-3 py-2 text-center text-sm text-white">
          Collected
        </Link>
        <Link href="/dashboard?tab=created" className="rounded-xl bg-white/5 px-3 py-2 text-center text-sm text-white">
          Created
        </Link>
      </div>
      <button type="button" onClick={onSignOut} className="text-xs text-steam">
        {guest ? "Leave guest" : "Sign out"}
      </button>
    </div>
  );
}

function WalletChoices() {
  const { chain, installed, connected, connect, connectLocal, disconnect } = useWallet();
  const mainnet = chain === "mainnet";
  return (
    <div className="mt-4 border-t border-white/10 pt-3">
      {mainnet ? null : (
      <button
        type="button"
        onClick={() => void connectLocal()}
        className={`mb-2 w-full rounded-xl border px-3 py-2 text-left text-sm ${
          connected?.name === "local" ? "border-steam bg-steam/10 text-white" : "border-white/10 text-body"
        }`}
      >
        Local devnet wallet
        {connected?.name === "local" ? <span className="mt-0.5 block font-mono text-[10px] text-muted">{short(connected.address)}</span> : null}
      </button>
      )}
      <div className="grid grid-cols-2 gap-1.5">
        {WALLETS.map((item) => {
          const ready = installed.includes(item.id);
          const active = connected?.name === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={!ready}
              onClick={() => void connect(item.id)}
              className={`rounded-lg border px-2 py-1.5 text-left text-xs disabled:opacity-40 ${
                active ? "border-steam text-white" : "border-white/10 text-body"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-muted">
        {mainnet
          ? "Connect a mainnet wallet. Buy, claim, publish, and mint ask that wallet to sign. This site does not hold a spend key."
          : "This key is funded on the Yano devnet. A browser extension can be installed and still have no wallet inside it, and it still cannot see this node. Swap quotes do not submit. Buy PULP, key sales, and publish do."}
      </p>
      {connected ? (
        <button type="button" onClick={disconnect} className="mt-2 text-xs text-steam">
          Disconnect
        </button>
      ) : null}
    </div>
  );
}
