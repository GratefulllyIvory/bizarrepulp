/**
 * Script hashes of the mainnet press bootstrapped in
 * 1baf91eb866e9d28679820f1979b9dac5e8ac4b238bc7ebc68f6b1c3801d06b4.
 * These match that transaction. A new genesis would mint new hashes.
 */
export const MAINNET_SCRIPTS = {
  protocol: "6c6156a13c9a4231f5680e77ac2ef775eecdb1f02bb04894eb3ddc1d",
  game: "1b8bad2b8e64176e3c9558f337dd5527854e0d1ee4f02d68bdb66cfb",
  market: "7f7e76b9473d9f6ccb5f6c8856c873f920a4712f8d388bd3380a461d",
  position: "236864a26f68787c787910c032b08e30664d38d2392f41073e583eed",
  proposal: "c5a204dd3f5df4c7aca2a756cb4e706236f10ef7878cf7b55f585181",
  voucher: "c8dd22e476c7f0854e9f7c7474e7d49a9e97a0b3ab24525a398a625a",
  board: "0628360d2d8cd8ff6846ccdcdcc4af779e136a6d3b80b14d34d2798b",
  claim: "165d4f66247655abeed8764eeac26422d51e12b6c2c27ace66c0eb50",
} as const;

export const MAINNET_POLICIES = {
  settings: "549c7224c3459fb3e44d339ee8897f100045b9c1b82a4d6ceaa67ed0",
  pulp: "baa8d68313a6c7335c9bf9bdce2176e9b901fd012422b06d46df097e",
  game: "a021469fa58c0202edd8eabd215b2e272493af5b1aa964a94d1d7df6",
  key: "1f13c4a618d13fd692791138f112a48b3596e4c0b228b6c1d0861eed",
  claimName: "337ba56c8a8cfba9300e9c700270163e1516ea66d8f55c339aa868e6",
} as const;

export const MAINNET_ADDRESSES = {
  protocol: "addr1w9kxz44p8jdyyv04dq880tpw7a67and37q4mqjy5av7ac8gcgesna",
  board: "addr1wyrzsdsd9kxd3lmggmxdehxy4ameuym2d5acpv2dxnf8nzc7xuafa",
  claim: "addr1wyt96nmxy3m9t2lwmpmya6kzvs3d28sjkmpvy7kwvmqwk5qhvltvp",
  settings: "addr1w92fcu3ycdzelvlyf5eea6yf0ugqq3decxuz5ntva2n8a5qq6vufx",
} as const;
