export type Quote = { ok: boolean; title: string; lines: string[] };

export type Press = {
  online: boolean;
  slot: number | null;
  height: number | null;
  epoch: number | null;
  indexer: string;
  note: string | null;
  protocol: null | {
    address: string;
    tx: string;
    pulpPolicy: string;
    keyPolicy: string;
    freeClaimAmount: string;
    pulpPerAda: string;
    claimsEnabled: boolean;
    royaltyMinBps: number;
    royaltyMaxBps: number;
    platformFeeBps: number;
    daoMinBps: number;
    spentDen: string;
    spentPurchasable: string;
    spentDao: string;
    spentStake: string;
    spentRewards: string;
    claimSunset: string;
    purchasablePkh: string;
    claimedCount: number;
    rosterOnChain: boolean;
    seats: Array<
      | { index: number; tag: "empty" }
      | { index: number; tag: "drawing" }
      | { index: number; tag: "filled"; poolId: string; payPkh: string | null }
    >;
    pools: Array<{ poolId: string; weight: string }>;
    buckets: {
      platform: string;
      dao: string;
      freeClaim: string;
      purchasable: string;
      stake: string;
      rewardReserve: string;
      rewardOwed: string;
      poolPulp: string;
      poolLovelace: string;
      lpSupply: string;
      purchaseLovelace: string;
      daoLovelace: string;
      votingEscrow: string;
      seeded: boolean;
      quarter: string;
      quarterSpent: string;
      quarterStartDao: string;
    };
  };
  games: Array<{
    tx: string;
    title: string;
    hash: string;
    minted: string;
    maxCopies: string;
    royaltyBps: number;
    allowAda: boolean;
    allowPulp: boolean;
    mintPrice: string;
    owner: string;
    slot: number | null;
    outputIndex: number | null;
    delisted: boolean;
  }>;
  listings: Array<{
    tx: string;
    edition: string;
    price: string;
    currency: string;
    seller: string;
    gameHash: string;
  }>;
  proposals: Array<{
    tx: string;
    id: string;
    label: string;
    yes: string;
    no: string;
    executed: boolean;
    voters: number;
    channel: "funding" | "rules" | "copyright" | "discretionary";
    lane: "datum" | "stake" | "";
    end: string;
    gameHash: string;
    replenish: boolean;
  }>;
  positions: Array<{
    tx: string;
    owner: string;
    shares: string;
    debt: string;
  }>;
  vouchers: Array<{
    tx: string;
    recipient: string;
    amount: string;
    expire: string;
  }>;
};
