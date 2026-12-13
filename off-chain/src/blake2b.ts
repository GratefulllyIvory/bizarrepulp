const MASK64 = (1n << 64n) - 1n;
const BLAKE2B_IV = [
  0x6a09e667f3bcc908n,
  0xbb67ae8584caa73bn,
  0x3c6ef372fe94f82bn,
  0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n,
  0x9b05688c2b3e6c1fn,
  0x1f83d9abfb41bd6bn,
  0x5be0cd19137e2179n,
];
const BLAKE2B_SIGMA = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];

function rotr64(x: bigint, n: bigint): bigint {
  return ((x >> n) | (x << (64n - n))) & MASK64;
}

function blakeG(v: bigint[], a: number, b: number, c: number, d: number, x: bigint, y: bigint) {
  v[a] = (v[a] + v[b] + x) & MASK64;
  v[d] = rotr64(v[d] ^ v[a], 32n);
  v[c] = (v[c] + v[d]) & MASK64;
  v[b] = rotr64(v[b] ^ v[c], 24n);
  v[a] = (v[a] + v[b] + y) & MASK64;
  v[d] = rotr64(v[d] ^ v[a], 16n);
  v[c] = (v[c] + v[d]) & MASK64;
  v[b] = rotr64(v[b] ^ v[c], 63n);
}

function blakeCompress(h: bigint[], block: Uint8Array, bytes: bigint, last: boolean) {
  const m: bigint[] = [];
  for (let i = 0; i < 16; i += 1) {
    let word = 0n;
    for (let b = 0; b < 8; b += 1) word |= BigInt(block[i * 8 + b] ?? 0) << BigInt(8 * b);
    m.push(word);
  }
  const v = h.slice();
  for (let i = 0; i < 8; i += 1) v.push(BLAKE2B_IV[i]);
  v[12] = (v[12] ^ (bytes & MASK64)) & MASK64;
  v[13] = (v[13] ^ ((bytes >> 64n) & MASK64)) & MASK64;
  if (last) v[14] = (v[14] ^ MASK64) & MASK64;
  for (let r = 0; r < 12; r += 1) {
    const s = BLAKE2B_SIGMA[r % 10];
    blakeG(v, 0, 4, 8, 12, m[s[0]], m[s[1]]);
    blakeG(v, 1, 5, 9, 13, m[s[2]], m[s[3]]);
    blakeG(v, 2, 6, 10, 14, m[s[4]], m[s[5]]);
    blakeG(v, 3, 7, 11, 15, m[s[6]], m[s[7]]);
    blakeG(v, 0, 5, 10, 15, m[s[8]], m[s[9]]);
    blakeG(v, 1, 6, 11, 12, m[s[10]], m[s[11]]);
    blakeG(v, 2, 7, 8, 13, m[s[12]], m[s[13]]);
    blakeG(v, 3, 4, 9, 14, m[s[14]], m[s[15]]);
  }
  for (let i = 0; i < 8; i += 1) h[i] = (h[i] ^ v[i] ^ v[i + 8]) & MASK64;
}

/** Blake2b-256 of a hex string. Node's OpenSSL build does not expose this digest. */
export function blake2b256(hex: string): string {
  const input = Buffer.from(hex, "hex");
  const h = BLAKE2B_IV.slice();
  h[0] = (h[0] ^ 0x01010020n) & MASK64;
  const block = new Uint8Array(128);
  let offset = 0;
  let seen = 0n;
  while (offset < input.length) {
    block.fill(0);
    const take = Math.min(128, input.length - offset);
    block.set(input.subarray(offset, offset + take));
    offset += take;
    seen += BigInt(take);
    if (offset === input.length) break;
    blakeCompress(h, block, seen, false);
  }
  blakeCompress(h, block, seen, true);
  let out = "";
  for (let i = 0; i < 4; i += 1) {
    let word = h[i];
    for (let b = 0; b < 8; b += 1) {
      out += Number(word & 0xffn).toString(16).padStart(2, "0");
      word >>= 8n;
    }
  }
  return out;
}
