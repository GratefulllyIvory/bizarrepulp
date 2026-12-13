import { LAUNCH_POOLS } from "bizarrepulp-off-chain/desk";

import type { Press } from "./types";

export type SeatCard = {
  index: number;
  tag: "empty" | "drawing" | "filled";
  poolId: string;
  label: string;
  operator: string;
  note: string;
  homepage: string;
  bech32: string;
};

type ChainSeat = NonNullable<Press["protocol"]>["seats"][number];

/** Ten seats for the desk. A press without a roster falls back to the launch list and one empty seat. */
export function seatCards(protocol: Press["protocol"]): SeatCard[] {
  const seats = protocol?.seats;
  const source: ChainSeat[] =
    seats && seats.length > 0
      ? seats
      : [
          ...LAUNCH_POOLS.map((pool, index) => ({
            index,
            tag: "filled" as const,
            poolId: pool.poolId,
            payPkh: null,
          })),
          { index: LAUNCH_POOLS.length, tag: "empty" as const },
        ];
  return source.map((seat) => {
    if (seat.tag === "empty") {
      return { index: seat.index, tag: "empty", poolId: "", label: "Empty slot", operator: "", note: "", homepage: "", bech32: "" };
    }
    if (seat.tag === "drawing") {
      return { index: seat.index, tag: "drawing", poolId: "", label: "Open draw", operator: "", note: "", homepage: "", bech32: "" };
    }
    const known = LAUNCH_POOLS.find((pool) => pool.poolId === seat.poolId);
    return {
      index: seat.index,
      tag: "filled",
      poolId: seat.poolId,
      label: known ? `${known.ticker} · ${known.name}` : "Unlisted pool",
      operator: known?.operator ?? "",
      note: known?.note ?? "",
      homepage: known?.homepage ?? "",
      bech32: known?.bech32 ?? "",
    };
  });
}

export function openSlotCount(seats: SeatCard[]): number {
  return seats.filter((seat) => seat.tag === "empty" || seat.tag === "drawing").length;
}
