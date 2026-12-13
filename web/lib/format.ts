const PULP_SCALE = 1_000_000n;

/** `value` is base units. 1 PULP = 1,000,000 base units. */
export function pulp(value: string | bigint): string {
  const amount = BigInt(value);
  const sign = amount < 0n ? "-" : "";
  const abs = amount < 0n ? -amount : amount;
  const whole = abs / PULP_SCALE;
  const frac = (abs % PULP_SCALE).toString().padStart(6, "0").replace(/0+$/, "");
  const body = frac ? `${whole.toLocaleString("en-US")}.${frac}` : whole.toLocaleString("en-US");
  return `${sign}${body}`;
}

/** A copy count or other whole number. Not a PULP amount. */
export function count(value: string | bigint): string {
  return BigInt(value).toLocaleString("en-US");
}

export function pulpBase(text: string): bigint {
  const trimmed = text.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(trimmed)) throw new Error("Enter PULP with at most 6 decimal places.");
  const [whole, frac = ""] = trimmed.split(".");
  const base = BigInt(whole) * PULP_SCALE + BigInt(frac.padEnd(6, "0"));
  if (base <= 0n) throw new Error("Enter PULP with at most 6 decimal places.");
  return base;
}

export function ada(lovelace: string | bigint): string {
  const value = BigInt(lovelace);
  const sign = value < 0n ? "-" : "";
  const abs = value < 0n ? -value : value;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  const body = frac ? `${whole.toLocaleString("en-US")}.${frac}` : whole.toLocaleString("en-US");
  return `${sign}${body}`;
}

export function short(value: string, edge = 8): string {
  if (value.length <= edge * 2 + 1) return value;
  return `${value.slice(0, edge)}…${value.slice(-edge)}`;
}

export function hexText(hex: string): string {
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0 || hex.length === 0) return hex;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  const text = new TextDecoder().decode(bytes);
  if ([...text].every((char) => char >= " " && char !== "\u007f")) return text;
  return hex;
}

export function lovelaceOf(adaText: string): bigint {
  const trimmed = adaText.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(trimmed)) {
    throw new Error("Enter ADA with at most 6 decimal places.");
  }
  const [whole, frac = ""] = trimmed.split(".");
  return BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, "0"));
}
