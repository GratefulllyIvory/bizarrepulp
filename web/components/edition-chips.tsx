import { editionChips, type EditionChip } from "@/lib/edition-chips";

const TONE: Record<EditionChip, string> = {
  Published: "bg-[#4c6b22] text-[#e8ffb0]",
  "Keys listed": "bg-black/50 text-steam",
  "Sold Out": "bg-pink/20 text-pink",
};

export function EditionChips({
  game,
  listings,
  className = "",
}: {
  game: { hash: string; minted: string; maxCopies: string };
  listings: Array<{ gameHash: string }>;
  className?: string;
}) {
  return (
    <span className={`flex flex-wrap gap-1 ${className}`}>
      {editionChips(game, listings).map((chip) => (
        <span key={chip} className={`rounded-sm px-2 py-1 text-[11px] font-semibold tracking-wide uppercase ${TONE[chip]}`}>
          {chip}
        </span>
      ))}
    </span>
  );
}
