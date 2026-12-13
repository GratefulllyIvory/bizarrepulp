import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { resolvePaymentKeyHash } from "@meshsdk/core";
import { cookies } from "next/headers";

import type { AccountSession } from "./account-types";
import { pulpDataDir, pulpDataFile } from "./data-dir";

const COOKIE = "pulp_account";
const ACCOUNTS = pulpDataFile("bizarrepulp-accounts.json");
const SECRET_FILE = pulpDataFile("bizarrepulp-account-secret");
const MONTH = 60 * 60 * 24 * 30;

type StoredUser = {
  sub: string;
  email: string;
  name: string;
  address: string | null;
  provider: "cognito" | "desk";
  password?: string;
};

type Store = { users: StoredUser[] };

export function cognitoConfigured(): boolean {
  return Boolean(process.env.COGNITO_USER_POOL_ID?.trim() && process.env.COGNITO_CLIENT_ID?.trim());
}

function secret(): string {
  const fromEnv = process.env.ACCOUNT_SECRET?.trim();
  if (fromEnv) return fromEnv;
  if (!existsSync(SECRET_FILE)) {
    mkdirSync(pulpDataDir(), { recursive: true });
    writeFileSync(SECRET_FILE, randomBytes(32).toString("hex"));
  }
  return readFileSync(SECRET_FILE, "utf8").trim();
}

function loadStore(): Store {
  if (!existsSync(ACCOUNTS)) return { users: [] };
  try {
    const parsed = JSON.parse(readFileSync(ACCOUNTS, "utf8")) as Store;
    return Array.isArray(parsed.users) ? parsed : { users: [] };
  } catch {
    return { users: [] };
  }
}

function saveStore(store: Store) {
  mkdirSync(pulpDataDir(), { recursive: true });
  writeFileSync(ACCOUNTS, `${JSON.stringify(store, null, 2)}\n`);
}

function publicUser(user: StoredUser): AccountSession {
  return { sub: user.sub, email: user.email, name: user.name, address: user.address, provider: user.provider };
}

function sign(session: AccountSession): string {
  const body = Buffer.from(JSON.stringify(session)).toString("base64url");
  const mac = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export async function readSession(): Promise<AccountSession | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", secret()).update(body).digest("base64url");
  const left = Buffer.from(mac);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const session = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AccountSession;
    if (!session.sub) return null;
    if (session.provider === "guest") {
      if (!session.address || !validAddress(session.address) || !session.sub.startsWith("guest:")) return null;
      return { sub: session.sub, email: "", name: "", address: session.address, provider: "guest" };
    }
    if (session.provider !== "cognito" && session.provider !== "desk") return null;
    if (!session.email) return null;
    return session;
  } catch {
    return null;
  }
}

async function writeSession(session: AccountSession | null, persist = true) {
  const jar = await cookies();
  if (!session) {
    jar.set(COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
    return;
  }
  jar.set(COOKIE, sign(session), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    ...(persist ? { maxAge: MONTH } : {}),
  });
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function passwordProblem(password: string): string | null {
  if (password.length < 8) return "Use at least 8 characters.";
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
    return "Use an upper-case letter, a lower-case letter, and a number.";
  }
  return null;
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

function passwordMatches(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const next = scryptSync(password, salt, 32);
  const prev = Buffer.from(hash, "hex");
  return next.length === prev.length && timingSafeEqual(next, prev);
}

export function validAddress(address: string): boolean {
  return /^addr(_test)?1[0-9a-z]{20,200}$/.test(address);
}

export function accountByPaymentKey(pkh: string): AccountSession | null {
  if (!pkh) return null;
  let found: AccountSession | null = null;
  for (const user of loadStore().users) {
    if (!user.address) continue;
    try {
      if (resolvePaymentKeyHash(user.address) === pkh) found = publicUser(user);
    } catch {
      // Skip an address this desk cannot parse.
    }
  }
  return found;
}

function clientId(): string {
  const id = process.env.COGNITO_CLIENT_ID?.trim();
  if (!id) throw new Error("COGNITO_CLIENT_ID is not set.");
  return id;
}

function secretHash(username: string): string | undefined {
  const clientSecret = process.env.COGNITO_CLIENT_SECRET?.trim();
  if (!clientSecret) return undefined;
  return createHmac("sha256", clientSecret).update(`${username}${clientId()}`).digest("base64");
}

async function cognito(action: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const region = process.env.COGNITO_REGION?.trim() || "us-east-1";
  const response = await fetch(`https://cognito-idp.${region}.amazonaws.com/`, {
    method: "POST",
    headers: {
      "content-type": "application/x-amz-json-1.1",
      "x-amz-target": `AWSCognitoIdentityProviderService.${action}`,
    },
    body: JSON.stringify(body),
  });
  const json = (await response.json().catch(() => ({}))) as { message?: string; __type?: string };
  if (!response.ok) {
    const type = json.__type ?? "";
    throw new Error(cognitoMessage(type, json.message ?? `${action} failed.`));
  }
  return json as Record<string, unknown>;
}

function cognitoMessage(type: string, message: string): string {
  if (type.includes("UsernameExistsException")) return "An account with that email already exists. Sign in.";
  if (type.includes("NotAuthorizedException")) return "That email or password does not match.";
  if (type.includes("UserNotConfirmedException")) return "Enter the confirmation code from your email.";
  if (type.includes("CodeMismatchException")) return "That confirmation code does not match.";
  if (type.includes("InvalidPasswordException")) return message;
  if (message.includes("Auth flow not enabled")) {
    return "This Cognito app client does not allow password sign-in. Enable ALLOW_USER_PASSWORD_AUTH on the client.";
  }
  return message;
}

function remember(user: StoredUser): AccountSession {
  const store = loadStore();
  const index = store.users.findIndex((item) => item.sub === user.sub || item.email === user.email);
  if (index >= 0) {
    const previous = store.users[index];
    store.users[index] = { ...previous, ...user, address: user.address ?? previous.address, password: user.password ?? previous.password };
  } else {
    store.users.push(user);
  }
  saveStore(store);
  return publicUser(store.users[index >= 0 ? index : store.users.length - 1]);
}

function tokenClaims(idToken: string, fallback: { email: string; name: string }): AccountSession {
  const part = idToken.split(".")[1];
  if (!part) throw new Error("Cognito returned a token this desk could not read.");
  const claims = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as { sub?: string; email?: string; name?: string };
  if (!claims.sub) throw new Error("Cognito returned a token without an account id.");
  const saved = loadStore().users.find((item) => item.sub === claims.sub);
  return remember({
    sub: claims.sub,
    email: claims.email ?? fallback.email,
    name: typeof claims.name === "string" && claims.name ? claims.name : fallback.name,
    address: saved?.address ?? null,
    provider: "cognito",
  });
}

export async function signUp(input: { name: string; email: string; password: string }): Promise<{ needsConfirm: boolean }> {
  const name = input.name.trim();
  const email = normalizeEmail(input.email);
  if (name.length < 1 || name.length > 40) throw new Error("Enter a display name.");
  if (!validEmail(email)) throw new Error("Enter an email address.");
  const problem = passwordProblem(input.password);
  if (problem) throw new Error(problem);

  if (!cognitoConfigured()) {
    const store = loadStore();
    if (store.users.some((user) => user.email === email)) throw new Error("An account with that email already exists. Sign in.");
    const session = remember({
      sub: randomUUID(),
      email,
      name,
      address: null,
      provider: "desk",
      password: hashPassword(input.password),
    });
    await writeSession(session);
    return { needsConfirm: false };
  }

  const hash = secretHash(email);
  const result = await cognito("SignUp", {
    ClientId: clientId(),
    Username: email,
    Password: input.password,
    ...(hash ? { SecretHash: hash } : {}),
    UserAttributes: [
      { Name: "email", Value: email },
      { Name: "name", Value: name },
    ],
  });
  if (result.UserConfirmed === true && typeof result.UserSub === "string") {
    await writeSession(remember({ sub: result.UserSub, email, name, address: null, provider: "cognito" }));
    return { needsConfirm: false };
  }
  return { needsConfirm: true };
}

export async function confirmAccount(input: { name: string; email: string; password: string; code: string }): Promise<void> {
  if (!cognitoConfigured()) throw new Error("This desk confirms accounts as soon as they are created.");
  const email = normalizeEmail(input.email);
  const code = input.code.trim();
  if (!code) throw new Error("Enter the confirmation code.");
  const hash = secretHash(email);
  await cognito("ConfirmSignUp", {
    ClientId: clientId(),
    Username: email,
    ConfirmationCode: code,
    ...(hash ? { SecretHash: hash } : {}),
  });
  await signIn({ email, password: input.password, name: input.name });
}

export async function signIn(input: { email: string; password: string; name?: string }): Promise<void> {
  const email = normalizeEmail(input.email);
  if (!validEmail(email) || !input.password) throw new Error("Enter the email and password.");

  if (!cognitoConfigured()) {
    const user = loadStore().users.find((item) => item.email === email && item.provider === "desk");
    if (!user?.password || !passwordMatches(input.password, user.password)) {
      throw new Error("That email or password does not match.");
    }
    await writeSession(publicUser(user));
    return;
  }

  const hash = secretHash(email);
  const result = await cognito("InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH",
    ClientId: clientId(),
    AuthParameters: {
      USERNAME: email,
      PASSWORD: input.password,
      ...(hash ? { SECRET_HASH: hash } : {}),
    },
  });
  const auth = result.AuthenticationResult as { IdToken?: string } | undefined;
  if (!auth?.IdToken) throw new Error("Cognito did not return a session.");
  await writeSession(tokenClaims(auth.IdToken, { email, name: input.name?.trim() || email }));
}

export async function signOut(): Promise<void> {
  await writeSession(null);
}

export async function continueAsGuest(address: string): Promise<AccountSession> {
  if (!validAddress(address)) throw new Error("Connect a Cardano wallet first.");
  let payment = "";
  try {
    payment = resolvePaymentKeyHash(address);
  } catch {
    throw new Error("That address has no payment key.");
  }
  const session: AccountSession = {
    sub: `guest:${payment}`,
    email: "",
    name: "",
    address,
    provider: "guest",
  };
  await writeSession(session, false);
  return session;
}

export async function linkWallet(address: string): Promise<AccountSession> {
  const session = await readSession();
  if (!session) throw new Error("Create an account before linking a wallet.");
  if (session.provider === "guest") return continueAsGuest(address);
  if (!validAddress(address)) throw new Error("That is not a Cardano address.");
  const store = loadStore();
  const user = store.users.find((item) => item.sub === session.sub);
  if (!user) throw new Error("This account is not on this desk anymore. Sign in again.");
  user.address = address;
  saveStore(store);
  const next = publicUser(user);
  await writeSession(next);
  return next;
}
