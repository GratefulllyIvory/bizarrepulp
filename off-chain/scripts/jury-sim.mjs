// Local simulation of a v1 copyright jury.
// One hundred and ten accounts each sign one activity payload.
// The chain scripts on the running devnet are older, so this does not broadcast.
import { createHash, generateKeyPairSync, sign, verify } from "node:crypto";

const JURY_SIZE = 99;
const QUORUM = 11;
const ACCOUNTS = 110;

function hash(bytes) {
  return createHash("sha256").update(bytes).digest();
}

function pkhOf(index, publicKey) {
  const der = publicKey.export({ type: "spki", format: "der" });
  return hash(Buffer.concat([Buffer.from("pkh"), Buffer.from([index]), der])).subarray(0, 28);
}

function activityOf(pkh, privateKey) {
  const payload = Buffer.concat([Buffer.from("bizarrepulp-jury-activity-v1"), pkh]);
  const signature = sign(null, payload, privateKey);
  if (!verify(null, payload, privateKey, signature)) throw new Error("activity signature failed");
  return { payload: payload.toString("hex"), signature: signature.toString("hex"), tx: hash(signature).toString("hex") };
}

function score(seed, pkh) {
  return hash(Buffer.concat([seed, pkh]));
}

function takeLowest(panel, seedHex) {
  const seed = Buffer.from(seedHex, "hex");
  const ranked = [...panel].sort((a, b) => Buffer.compare(score(seed, a.pkh), score(seed, b.pkh)) || Buffer.compare(a.pkh, b.pkh));
  return ranked.slice(0, JURY_SIZE);
}

function draw(jury) {
  if (jury.accepting || jury.drawn || jury.seed.length !== 64) throw new Error("draw: the reveal is not ready");
  const panel = takeLowest(jury.panel, jury.seed);
  const full = panel.length === JURY_SIZE;
  return { ...jury, panel, drawn: full, accepting: !full };
}

function cast(jury, pkh, yes) {
  if (!jury.drawn) throw new Error("vote: the panel is not full");
  const hit = jury.panel.find((row) => row.pkh.equals(pkh));
  if (!hit) throw new Error("vote: this account was not selected");
  if (hit.vote !== null) throw new Error("vote: this seat already voted");
  return {
    ...jury,
    panel: jury.panel.map((row) => (row.pkh.equals(pkh) ? { ...row, vote: yes } : row)),
  };
}

function tally(jury) {
  let yes = 0;
  let no = 0;
  for (const row of jury.panel) {
    if (row.vote === true) yes += 1;
    else if (row.vote === false) no += 1;
  }
  return { yes, no };
}

function conclude(jury) {
  const count = tally(jury);
  const full = jury.drawn && jury.panel.length === JURY_SIZE;
  const heard = full && count.yes + count.no >= QUORUM;
  return { ...count, full, heard, delist: heard && count.yes > count.no, open: !full };
}

const accounts = [];
for (let i = 0; i < ACCOUNTS; i += 1) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pkh = pkhOf(i, publicKey);
  const activity = activityOf(pkh, privateKey);
  accounts.push({ index: i, pkh, publicKey, activity });
}

const seed = hash(Buffer.concat(accounts.slice(0, 40).map((row) => row.activity.tx).map((tx) => Buffer.from(tx, "hex")))).toString("hex");
let jury = {
  seed,
  accepting: false,
  drawn: false,
  panel: accounts.slice(0, 40).map((row) => ({ pkh: row.pkh, vote: null })),
};
const partial = draw(jury);
let outsiderRejected = false;
try {
  cast(partial, accounts[40].pkh, true);
} catch (error) {
  outsiderRejected = String(error.message).includes("not full");
}
const partialResult = conclude(partial);

jury = {
  ...partial,
  accepting: false,
  panel: accounts.slice(0, ACCOUNTS).map((row) => ({ pkh: row.pkh, vote: null })),
};
const selected = draw(jury);
const skipped = accounts.filter((row) => !selected.panel.some((seat) => seat.pkh.equals(row.pkh)));
let unselectedRejected = false;
try {
  cast(selected, skipped[0].pkh, true);
} catch (error) {
  unselectedRejected = String(error.message).includes("not selected");
}

let voting = selected;
for (let i = 0; i < 24; i += 1) voting = cast(voting, selected.panel[i].pkh, true);
for (let i = 24; i < 36; i += 1) voting = cast(voting, selected.panel[i].pkh, false);
const heard = conclude(voting);

let tied = selected;
for (let i = 0; i < 8; i += 1) tied = cast(tied, selected.panel[i].pkh, true);
for (let i = 8; i < 16; i += 1) tied = cast(tied, selected.panel[i].pkh, false);
const tie = conclude(tied);

let thin = selected;
for (let i = 0; i < 10; i += 1) thin = cast(thin, selected.panel[i].pkh, true);
const belowQuorum = conclude(thin);

const silent = voting.panel.filter((row) => row.vote === null).length;
const signaturesOk = accounts.every((row) =>
  verify(null, Buffer.from(row.activity.payload, "hex"), row.publicKey, Buffer.from(row.activity.signature, "hex")),
);

const report = {
  accounts: accounts.length,
  activityTxs: accounts.length,
  signaturesOk,
  firstActivityTx: accounts[0].activity.tx,
  shortSelection: { selected: partial.panel.length, concluded: !partialResult.open, outsiderCouldVote: !outsiderRejected },
  fullSelection: {
    candidates: ACCOUNTS,
    selected: selected.panel.length,
    unselected: skipped.length,
    unselectedCouldVote: !unselectedRejected,
    votedYes: heard.yes,
    votedNo: heard.no,
    silent,
    heard: heard.heard,
    delist: heard.delist,
    tieDelist: tie.delist,
    tenYesDelist: belowQuorum.delist,
  },
};

if (
  !signaturesOk ||
  partial.panel.length !== 40 ||
  partial.drawn ||
  !outsiderRejected ||
  selected.panel.length !== 99 ||
  skipped.length !== 11 ||
  !unselectedRejected ||
  heard.yes !== 24 ||
  heard.no !== 12 ||
  silent !== 63 ||
  !heard.delist ||
  tie.delist ||
  belowQuorum.delist
) {
  console.log(JSON.stringify(report, null, 2));
  throw new Error("jury simulation did not match the v1 rules");
}

console.log(JSON.stringify(report, null, 2));
