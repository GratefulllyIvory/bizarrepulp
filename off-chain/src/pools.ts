/// Opening stake-pool roster. The same 28-byte ids are baked into
/// `on-chain/lib/accounting.ak` as `opening_seats`. A passed SetPools
/// proposal replaces the whole list. Weights are the allocation record.
/// IssueStake still pays a delegator key and does not read this list.

export type Seat = {
  poolId: string;
  weight: bigint;
};

export type LaunchPool = Seat & {
  ticker: string;
  name: string;
  operator: string;
  bech32: string;
  homepage: string;
  note: string;
};

export const LAUNCH_POOLS: LaunchPool[] = [
  {
    poolId: "7a4c1ee9d663dd8d3b1bedf13155cc624c5dfa95f432c30d198cd3c6",
    weight: 1n,
    ticker: "GRANA",
    name: "GranADA Pool",
    operator: "LaPetite",
    bech32: "pool10fxpa6wkv0wc6wcmahcnz4wvvfx9m7547sevxrge3nfuv7yh8m0",
    homepage: "https://granadapool.com",
    note: "Named for launch.",
  },
  {
    poolId: "ec6cdcad62633e065be5d96eecea28464144a1827adc0cba98d29a23",
    weight: 1n,
    ticker: "LEAD",
    name: "LEAD Stake Pool",
    operator: "Droperatorz",
    bech32: "pool1a3kdettzvvlqvkl9m9hwe63ggeq5fgvz0twqew5c62dzx99vsed",
    homepage: "https://www.leadstakepool.com",
    note: "Named for launch. Listed on DripDropz distributions.",
  },
  {
    poolId: "6658713e2cbfa4e347691a0435953f5acbe9f03d330e94caa3a0cfb4",
    weight: 1n,
    ticker: "ADAOZ",
    name: "ADA Australia",
    operator: "ADAOZ",
    bech32: "pool1vev8z03vh7jwx3mfrgzrt9fltt97nupaxv8ffj4r5r8mgwts5ze",
    homepage: "",
    note: "Named for launch.",
  },
  {
    poolId: "00beef9385526062d41cd7293746048c6a9a13ab8b591920cf40c706",
    weight: 1n,
    ticker: "BCSH1",
    name: "Blue Cheese Stakehouse",
    operator: "Blue Cheese",
    bech32: "pool1qzlwlyu92fsx94qu6u5nw3sy334f5yat3dv3jgx0grrsv0kp422",
    homepage: "https://bluecheesestakehouse.com",
    note: "Named for launch.",
  },
  {
    poolId: "000001b844f4e4c900ae0dfdc84a8845f71090b82fb473e6c70a31ee",
    weight: 1n,
    ticker: "FROG2",
    name: "ADAfrog 2",
    operator: "ADAfrog",
    bech32: "pool1qqqqrwzy7njvjq9wph7usj5gghm3py9c97688ek8pgc7uem9cfz",
    homepage: "https://adafrog.io",
    note: "Named for launch. Listed on DripDropz distributions.",
  },
  {
    poolId: "00000110093effbf3ce788aebd3e7506b80322bd3995ad432e61fad5",
    weight: 1n,
    ticker: "FROG",
    name: "ADAfrog",
    operator: "ADAfrog",
    bech32: "pool1qqqqzyqf8mlm70883zht60n4q6uqxg4a8x266sewv8ad2grkztl",
    homepage: "https://adafrog.io",
    note: "Listed on DripDropz distributions.",
  },
  {
    poolId: "00000368a25a58d3c46bea611ddabf77679b8d1fd854c75a41ea399c",
    weight: 1n,
    ticker: "WOLF",
    name: "AdaWolf",
    operator: "ADAfrog",
    bech32: "pool1qqqqx69ztfvd83rtafs3mk4lwanehrglmp2vwkjpaguecs2t4c2",
    homepage: "https://adafrog.io",
    note: "Listed on DripDropz distributions.",
  },
  {
    poolId: "00beef0a9be2f6d897ed24a613cf547bb20cd282a04edfc53d477114",
    weight: 1n,
    ticker: "BCSH",
    name: "Blue Cheese Stakehouse",
    operator: "Blue Cheese",
    bech32: "pool1qzlw7z5mutmd39ldyjnp8n650weqe55z5p8dl3fagac3ge0nx8l",
    homepage: "https://bluecheesestakehouse.com",
    note: "Sister pool of BCSH1. Id from the operator metadata record.",
  },
  {
    poolId: "9dda57fac3474adbe8b64be48aafeff6aa31f59909231f202b642d33",
    weight: 1n,
    ticker: "TOPO",
    name: "TOPO",
    operator: "TOPO Labs",
    bech32: "pool1nhd907krga9dh69kf0jg4tl0764rravepy337gptvsknxyyx94k",
    homepage: "https://topopool.com",
    note: "Droperatorz member. Id published by the operator.",
  },
];

export function seatsOk(seats: Seat[]): boolean {
  if (seats.length < 1 || seats.length > 10) return false;
  const seen = new Set<string>();
  for (const seat of seats) {
    if (seat.weight <= 0n) return false;
    if (!/^[0-9a-f]{56}$/.test(seat.poolId)) return false;
    if (seen.has(seat.poolId)) return false;
    seen.add(seat.poolId);
  }
  return true;
}

export function launchSeats(): Seat[] {
  return LAUNCH_POOLS.map(({ poolId, weight }) => ({ poolId, weight }));
}
