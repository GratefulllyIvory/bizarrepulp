import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { pulpDataFile } from "./data-dir";

const FILE = pulpDataFile("bizarrepulp-sales.json");

export type Sale = { hash: string; edition: string; at: string };

const KNOWN: Sale[] = [
  {
    hash: "fe52c46bbb97db3132f685b449def21174c1d1066409678ceed036b68d57dfc9",
    edition: "1",
    at: "2026-12-11T18:00:00.000Z",
  },
  {
    hash: "e55efd1fdb833e67b08edb35d4505aedb984bea99e8eb6465d289acb67398f46",
    edition: "1",
    at: "2026-12-11T16:00:00.000Z",
  },
];

function read(): Sale[] {
  if (!existsSync(FILE)) return [];
  try {
    const parsed = JSON.parse(readFileSync(FILE, "utf8")) as { sales?: Sale[] };
    return Array.isArray(parsed.sales) ? parsed.sales : [];
  } catch {
    return [];
  }
}

export function loadSales(): Sale[] {
  const sales = read();
  let changed = false;
  for (const known of KNOWN) {
    if (!sales.some((sale) => sale.hash === known.hash && sale.edition === known.edition)) {
      sales.push(known);
      changed = true;
    }
  }
  if (changed || !existsSync(FILE)) writeFileSync(FILE, `${JSON.stringify({ sales }, null, 2)}\n`);
  return sales;
}

export function salesThisMonth(now = new Date()): Record<string, number> {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const counts: Record<string, number> = {};
  for (const sale of loadSales()) {
    const at = new Date(sale.at);
    if (Number.isNaN(at.getTime()) || at.getUTCFullYear() !== year || at.getUTCMonth() !== month) continue;
    counts[sale.hash] = (counts[sale.hash] ?? 0) + 1;
  }
  return counts;
}
