export const BUCKETS = ["platform", "dao", "free", "purchasable", "stake", "reward"] as const;
export type Bucket = (typeof BUCKETS)[number];
export type Shares = Record<Bucket, number>;

export const BUCKET_LABELS: Record<Bucket, string> = {
  platform: "Platform treasury",
  dao: "DAO",
  free: "Free claim",
  purchasable: "Purchasable",
  stake: "Stake pools",
  reward: "Reward pool",
};
