# BizarrePulp

Team: BizzarePulp

Member: GratefulllyIvory

BizarrePulp is a Cardano press for numbered game keys. Supply is fixed at 330,000,000,000 PULP. A maker publishes a game, sets a copy limit and a royalty, and buyers hold the numbered editions. The floor is 100 PULP for 1 ADA. A primary sale pays the seller and a 1% platform fee. After the key leaves the maker, a resale also pays the royalty the maker set, from 0% to 49%. The publish form opens at 5%. PULP spent to mint copies splits back into the purchasable pool, the DAO, stake, and liquidity-provider rewards. Project funding leaves the DAO reserve only after a community vote.

The pitch is [pitch.pdf](pitch.pdf). The longer rule statement is the whitepaper page in `web/app/whitepaper/page.tsx` and `spec/protocol.md`.

## Run the desk against preprod

```bash
npm install --prefix off-chain
npm install --prefix web
just build
cp web/.env.example web/.env.local
just frontend
```

`web/.env.local` takes `BLOCKFROST_PROJECT_ID` or `KOIOS_TOKEN`. With `CARDANO_NETWORK=preprod` and both keys blank, the desk uses the public Koios preprod API. The desk listens on http://localhost:3000.

## Build and test

```bash
just build
just test
```

`just build` compiles the Aiken validators and the TypeScript off-chain package. `just test` runs the Aiken checks, the off-chain tests, and the devnet smoke test. The devnet smoke test passes without Yaci DevKit installed.

## Preprod deployment

Network: Cardano preprod.

Bootstrap transaction: `e5eef9258a38fd1e4482e32b054e42c8ac0c685ba39610dd4160502587b2909c`

Settings transaction: `8fa197da8f3fbb84577ee446745c610910c92cc50962ba2d0f5e00a30d90fdc3`

These are the scripts and policies on that press.

| Piece | Address or policy |
| --- | --- |
| Settings policy | `d510d8a257c455624b6fb20249f13a1464a90b746ffb98942da735e1` |
| Settings address | `addr_test1wr23pk9z2lz92cjtd7eqyj038g2xf2gtw3hlhxy59knntcg0anugc` |
| PULP policy | `570191e2b30e6551571215b7b8641f125c0a4288ffd27086bf72bc1f` |
| Protocol address | `addr_test1wzlk36g6vkwlv0pdn7k50s6vdwvjdn6746j7ntsptgk3ees4jpef6` |
| Protocol hash | `bf68e91a659df63c2d9fad47c34c6b9926cf5eaea5e9ae015a2d1ce6` |
| Board address | `addr_test1wpypl02v7gdkhap26t09x67aje5m58laadcss2aazpeqy6q3mmua0` |
| Board hash | `481fbd4cf21b6bf42ad2de536bdd9669ba1ffdeb71082bbd10720268` |
| Claim-list address | `addr_test1wp5lq36lylmlmcf4tsv9ld5cexnd879h59vulqfjlqw2hagscmsmv` |
| Claim-name policy | `13d500d36d55f04b444661366becef322ee8db95c56a41eda55d76c8` |
| Game address | `addr_test1wq2h4masmd6lp263jjaaaxhmtcwdn48v9zn0mnemcd5eukgawksge` |
| Game hash | `157aefb0db75f0ab5194bbde9afb5e1cd9d4ec28a6fdcf3bc3699e59` |
| Game policy | `6382ce017a8dbeac925979405664a1c63747e32f6a316eaf8f1300d6` |
| Market address | `addr_test1wzzu94xydxpfqfzy52qkjtsn9yqysgwar4mj78tjrtsxl4gly7ykd` |
| Market hash | `85c2d4c46982902444a281692e1329004821dd1d772f1d721ae06fd5` |
| Key policy | `e0826cc13ac796cedfc4234cbe326ff04effcb9f4099013d685f410c` |
| Position hash | `b75c99a8b683b7f1a59e23b980b039f954f5e169d0aeaeeee9062adb` |
| Proposal hash | `fc7e75a6bf694194d973ed8d9b106952872d74f4748179ea60ae870c` |
| Voucher hash | `aedeb355073f4b8836c45ca3367317edc20f7a70ffc78b7fd28e3d4a` |

That deployed genesis still floors a new royalty at 5% (500 basis points). The live datum also stores a 1% platform fee (100 basis points) and a 49% royalty ceiling (4900). An earlier token, policy `84c911a55bed3353de5bc8c56daa14872119a814b76151ed3aa582c8`, is still locked on the same protocol address. The press in this table is the output whose PULP policy is `570191e2b30e6551571215b7b8641f125c0a4288ffd27086bf72bc1f`. This commit lowers the floor in `initial_params` to 0. The publish form still opens at 5%. A rebuild of this commit does not reproduce the protocol hash above, because the floor is part of the protocol script. The addresses in the table are the press that is on preprod today.
