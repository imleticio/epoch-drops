// A vesting position as a dot-matrix timeline (lib/timeline.ts), from the
// vesting start to its end: withdrawn dots dim white, available dots bright
// green → cyan with a soft glow, locked dots dim violet outlines; a thin
// "NOW" marker; start, end and recovery dates in mono below. Then the three
// amounts (withdrawn / available / locked) as a compact stat row.
import type { VestingPosition } from "epoch-drops-off-chain";
import { useId } from "react";

import { assetLabel } from "../lib/create.js";
import { positionTimeline } from "../lib/timeline.js";
import { type BlockState, blockAmounts, releasedText } from "../lib/vesting.js";

const COLS = 48;
const ROWS = 4;

const day = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const fmt = (n: bigint) => n.toLocaleString("en-US");

/** Available dots run green → cyan along the available stretch. */
const availableHue = (share: number) =>
  `color-mix(in oklab, var(--color-green) ${Math.round((1 - share) * 100)}%, var(--color-cyan))`;

const STAT: { state: BlockState; label: string; dot: string }[] = [
  { state: "withdrawn", label: "Withdrawn", dot: "bg-white/40" },
  {
    state: "available",
    label: "Available",
    dot: "bg-green shadow-[0_0_8px_var(--color-green)]",
  },
  { state: "locked", label: "Locked", dot: "bg-violet/70" },
];

export function PositionTimeline({
  position: p,
}: {
  position: VestingPosition;
}) {
  const glow = useId();
  const { states, now } = positionTimeline(p, COLS);
  const first = states.indexOf("available");
  const span = states.filter((s) => s === "available").length;
  const amounts = blockAmounts(p);
  const token = assetLabel(p.token.assetName);

  const dots = states.flatMap((state, x) =>
    Array.from({ length: ROWS }, (_, y) => ({ state, x, y })),
  );

  return (
    <div className="mb-4">
      <div className="relative pt-6">
        <div
          className="absolute top-0 bottom-0 w-px bg-white/60"
          style={{ left: `${now * 100}%` }}
          aria-hidden="true"
        >
          <span
            className={`absolute top-0 font-mono text-[0.6rem] tracking-[0.14em] text-fg ${now > 0.9 ? "right-1.5" : "left-1.5"}`}
          >
            NOW
          </span>
        </div>
        <svg
          role="img"
          aria-label={releasedText(p)}
          viewBox={`0 0 ${COLS} ${ROWS}`}
          className="block h-auto w-full"
        >
          <defs>
            <filter id={glow} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="0.18" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {dots
            .filter((d) => d.state !== "available")
            .map(({ state, x, y }) => (
              <circle
                key={`${x}:${y}`}
                cx={x + 0.5}
                cy={y + 0.5}
                r={0.3}
                strokeWidth={0.07}
                className={
                  state === "withdrawn"
                    ? "fill-white/35"
                    : "fill-violet/10 stroke-violet/60"
                }
              />
            ))}
          <g filter={`url(#${glow})`}>
            {dots
              .filter((d) => d.state === "available")
              .map(({ x, y }) => (
                <circle
                  key={`${x}:${y}`}
                  data-available=""
                  cx={x + 0.5}
                  cy={y + 0.5}
                  r={0.32}
                  style={{
                    fill: availableHue(span > 1 ? (x - first) / (span - 1) : 0),
                  }}
                />
              ))}
          </g>
        </svg>
      </div>
      <div className="mt-2 flex justify-between gap-4 font-mono text-[0.65rem] tracking-[0.08em] text-muted uppercase">
        <span>
          Start <span className="text-fg">{day(p.startTime)}</span>
        </span>
        <span>
          End <span className="text-fg">{day(p.endTime)}</span>
        </span>
      </div>
      <p className="m-0 mt-1 text-right font-mono text-[0.65rem] tracking-[0.08em] text-muted uppercase">
        Recover after <span className="text-fg">{day(p.recoveryTime)}</span>
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-2">
        {STAT.map(({ state, label, dot }) => (
          <div
            key={state}
            className="min-w-0 rounded-panel bg-well px-3 py-2.5 sm:px-4 sm:py-3"
          >
            <dt className="flex items-center gap-1.5 font-mono text-[0.6rem] tracking-[0.12em] text-muted uppercase sm:gap-2 sm:text-[0.65rem] sm:tracking-[0.14em]">
              <span
                aria-hidden="true"
                className={`hidden size-1.5 shrink-0 rounded-full sm:block ${dot}`}
              />
              {label}
            </dt>
            <dd className="m-0 mt-1.5 text-xs font-semibold sm:text-sm">
              {fmt(amounts[state])}{" "}
              <span className="font-normal text-muted">{token}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
