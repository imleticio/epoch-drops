// A vesting position as a grid of blocks: withdrawn, available to withdraw,
// and still locked. Hovering (or focusing) a legend entry highlights its
// blocks; blocks that change state animate, so a withdrawal "dissolves" the
// available ones on the next refresh.
import type { VestingPosition } from "epoch-drops-off-chain";
import { useState } from "react";

import { assetLabel } from "../lib/create.js";
import {
  type BlockState,
  blockAmounts,
  blockStates,
  releasedText,
} from "../lib/vesting.js";

const CELLS = 100;

const LEGEND: { state: BlockState; label: string }[] = [
  { state: "withdrawn", label: "Withdrawn" },
  { state: "available", label: "Available" },
  { state: "locked", label: "Locked" },
];

const fmt = (n: bigint) => n.toLocaleString("en-US");

const STATE_CLASS: Record<BlockState, string> = {
  withdrawn: "bg-white/8 inset-ring inset-ring-line-strong",
  available: "bg-green shadow-[0_0_8px_rgb(61_255_160/0.45)]",
  locked:
    "bg-[repeating-linear-gradient(45deg,var(--color-surface-3)_0_2px,var(--color-well)_2px_4px)]",
};

export function VestingBlocks({ position }: { position: VestingPosition }) {
  const [focus, setFocus] = useState<BlockState | null>(null);
  const states = blockStates(position, CELLS);
  const amounts = blockAmounts(position);

  const blockClass = (state: BlockState) => {
    const dimmed = focus !== null && focus !== state;
    const pulse = state === "available" && focus === null;
    return [
      "aspect-square rounded-[2px] transition-all duration-500 motion-reduce:transition-none",
      STATE_CLASS[state],
      dimmed ? "scale-80 opacity-15" : "",
      pulse ? "animate-glow motion-reduce:animate-none" : "",
    ].join(" ");
  };

  return (
    <div className="mb-4">
      <div
        className="grid grid-cols-10 gap-[0.1875rem] sm:grid-cols-25"
        role="img"
        aria-label={releasedText(position)}
      >
        {states.map((state, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed-size grid
            key={i}
            className={blockClass(state)}
            style={{
              transitionDelay: `${(i % 10) * 18 + Math.floor(i / 10) * 6}ms`,
            }}
          />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-2">
        {LEGEND.map(({ state, label }) => (
          <li key={state}>
            <button
              type="button"
              className="bg-white/6 px-3 py-1.5 text-[0.8rem] text-muted"
              aria-pressed={focus === state}
              onMouseEnter={() => setFocus(state)}
              onMouseLeave={() => setFocus(null)}
              onFocus={() => setFocus(state)}
              onBlur={() => setFocus(null)}
            >
              <span
                className={`size-2.5 rounded-[2px] ${STATE_CLASS[state]}`}
              />
              <span>{label}</span>
              <strong className="font-mono font-medium text-fg">
                {fmt(amounts[state])} {assetLabel(position.token.assetName)}
              </strong>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
