// A wallet address as 5x5 palette dots (lib/identicon.ts); decorative, the
// address itself is shown beside it.
import { identicon } from "../lib/identicon.js";
import { TONE_FILL } from "./EpochEdge.js";

export function Identicon({
  address,
  className = "",
}: {
  address: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 5 5" className={className} aria-hidden="true">
      {identicon(address).flatMap((row, y) =>
        [...row].map((cell, x) => (
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
            key={`${x}:${y}`}
            cx={x + 0.5}
            cy={y + 0.5}
            r={0.38}
            className={
              cell === "." ? "fill-surface-3" : TONE_FILL[Number(cell)]
            }
          />
        )),
      )}
    </svg>
  );
}
