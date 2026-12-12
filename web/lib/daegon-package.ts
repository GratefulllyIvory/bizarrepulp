export type ExportFile = {
  name: string;
  bytes: number;
  sha256: string;
};

/**
 * Windows Desktop release of the Godot project at
 * C:\Users\djbb1\GodotGames\daegons-last-call, preset "Windows Desktop".
 * packageHash is SHA-256 over UTF-8 lines `name\nsha256\nbytes\n`,
 * sorted by file name. contentHash is SHA-256 of the local pin blob
 * `PULP1\n` plus each file as `name\nbytes\n` and its raw bytes.
 * cid is the CIDv1 raw sha2-256 of that same blob. The bytes live in
 * C:\Users\djbb1\djbb\bizarrepulp-pin. That pin is not a public gateway.
 * Windows Defender scanned the export folder and reported no threats.
 * Release preset embed_pck is false, so the build is the exe plus the pck.
 * The debug console wrapper was not part of this release export.
 */
export const DAEGON_PACKAGE = {
  title: "Daegon's Last Call",
  preset: "Windows Desktop",
  architecture: "x86_64",
  editor: "Godot 4.6.2.stable",
  project: "C:\\Users\\djbb1\\GodotGames\\daegons-last-call",
  directory: "C:\\Users\\djbb1\\GodotGames\\DaegonsLastCallExports\\Windows",
  splash: "/capsule/daegons-last-call.jpg",
  packageHash: "c49d709797d962b8821348366628cd44961c32e5ad32e0726c6f05ce86def447",
  contentHash: "e55efd1fdb833e67b08edb35d4505aedb984bea99e8eb6465d289acb67398f46",
  cid: "bafkreihfl36r7w4dhzt3bdw3gxkfawxnxgcl5km6r23emxjitlfwoompiy",
  files: [
    {
      name: "DaegonsLastCall.exe",
      bytes: 104553472,
      sha256: "0f62f71cb565b8c52cde789257f84ce37d3a3f1e3b740a1f09e4013ad6e850dc",
    },
    {
      name: "DaegonsLastCall.pck",
      bytes: 19329168,
      sha256: "f5ea9671c87daa6591602d0611a8cc5037bb8c2c5fa8b5091d235ec3e118b594",
    },
  ] as ExportFile[],
  ipfs: false,
  scanned: true,
};

export function packageArt(hash: string): string | null {
  if (hash === DAEGON_PACKAGE.packageHash) return DAEGON_PACKAGE.splash;
  if (DAEGON_PACKAGE.contentHash && hash === DAEGON_PACKAGE.contentHash) return DAEGON_PACKAGE.splash;
  return null;
}
