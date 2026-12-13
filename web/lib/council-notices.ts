import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { pulpDataFile } from "./data-dir";

/// Site accounts linked to the council. The file stores emails only.
/// The council key stays off this machine.
const SIGNERS = pulpDataFile("bizarrepulp-council-signers.json");
const NOTICES = pulpDataFile("bizarrepulp-council-notices.json");

export type CouncilNotice = {
  proposalId: string;
  email: string;
  label: string;
  at: string;
};

export type SignableProposal = {
  id: string;
  label: string;
  channel: string;
  yes: string;
  no: string;
  end: string;
  executed: boolean;
};

type SignerFile = { emails?: unknown };
type NoticeFile = { notices?: CouncilNotice[] };

/// A discretionary proposal passes on a positive yes delta, yes greater than no.
/// The notice waits until the proposal has ended, so a later no cannot flip it, and the draw is still unsigned.
export function proposalReadyToSign(item: SignableProposal, now = Date.now()): boolean {
  if (item.channel !== "discretionary" || item.executed) return false;
  const end = Number(item.end);
  if (!Number.isFinite(end) || now < end) return false;
  try {
    return BigInt(item.yes) > BigInt(item.no);
  } catch {
    return false;
  }
}

export function councilSignerEmails(): string[] {
  if (!existsSync(SIGNERS)) return [];
  try {
    const parsed = JSON.parse(readFileSync(SIGNERS, "utf8")) as SignerFile;
    if (!Array.isArray(parsed.emails)) return [];
    const emails = parsed.emails
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.length > 0);
    return [...new Set(emails)];
  } catch {
    return [];
  }
}

function loadNotices(): CouncilNotice[] {
  if (!existsSync(NOTICES)) return [];
  try {
    const parsed = JSON.parse(readFileSync(NOTICES, "utf8")) as NoticeFile;
    return Array.isArray(parsed.notices) ? parsed.notices.filter(noticeOk) : [];
  } catch {
    return [];
  }
}

function noticeOk(item: CouncilNotice): boolean {
  return Boolean(item && item.proposalId && item.email && item.label && item.at);
}

/// Writes one notice per signer account the first time a discretionary proposal is ready to sign.
export function recordCouncilNotices(proposals: SignableProposal[], now = Date.now()): { signers: number; waiting: number } {
  const ready = proposals.filter((item) => proposalReadyToSign(item, now));
  const signers = councilSignerEmails();
  if (ready.length === 0 || signers.length === 0) return { signers: signers.length, waiting: ready.length };
  const notices = loadNotices();
  const seen = new Set(notices.map((item) => `${item.email}:${item.proposalId}`));
  let added = 0;
  for (const proposal of ready) {
    for (const email of signers) {
      const key = `${email}:${proposal.id}`;
      if (seen.has(key)) continue;
      notices.push({
        proposalId: proposal.id,
        email,
        label: proposal.label,
        at: new Date(now).toISOString(),
      });
      seen.add(key);
      added += 1;
    }
  }
  if (added > 0) writeFileSync(NOTICES, `${JSON.stringify({ notices }, null, 2)}\n`);
  return { signers: signers.length, waiting: ready.length };
}

export function noticesFor(email: string): CouncilNotice[] {
  const key = email.trim().toLowerCase();
  if (!key) return [];
  return loadNotices().filter((item) => item.email === key);
}
