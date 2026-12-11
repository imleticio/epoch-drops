// The vesting schedule as a dot-matrix chart (lib/schedule.ts): columns rise
// linearly from the vesting start to the vesting end, stay full through the
// claim window (dimmer), and end at the claim deadline. Lit dots take a hue
// along time (amber → pink → violet → cyan, the dot-transition palette) with a
// soft glow of their own colour; claim-window dots are the same hue, dimmer.
// Dates below, on one line.
import { useId } from "react";

import type { Schedule } from "../lib/create.js";
import { scheduleChart } from "../lib/schedule.js";

const COLS = 24;
const HUES = [
  "--color-amber",
  "--color-danger",
  "--color-violet",
  "--color-cyan",
];
/** Claim-window dots: the column's hue at this opacity. */
const WINDOW_OPACITY = 0.45;

/** The hue of column `x`: blended between the two nearest palette tokens. */
function hue(x: number): string {
  const p = (x / (COLS - 1)) * (HUES.length - 1);
  const i = Math.min(HUES.length - 2, Math.floor(p));
  const share = Math.round((1 - (p - i)) * 100);
  return `color-mix(in oklab, var(${HUES[i]}) ${share}%, var(${HUES[i + 1]}))`;
}

const day = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function SchedulePreview({
  schedule,
  rows = 8,
}: {
  schedule: Schedule;
  /** Chart height in dots. */
  rows?: number;
}) {
  const glow = useId();
  const chart = scheduleChart(schedule, COLS, rows);
  if (!chart) {
    return (
      <p className="m-0 text-xs text-muted">
        Set valid dates to preview the schedule.
      </p>
    );
  }
  const start = day(schedule.vestingStart);
  const end = day(schedule.vestingEnd);
  const deadline = day(schedule.claimDeadline);
  const dots = chart.columns.flatMap((height, x) =>
    Array.from({ length: rows }, (_, row) => ({
      x,
      y: rows - 1 - row,
      lit: row < height,
      window: x > chart.endColumn,
    })),
  );
  return (
    <div>
      <svg
        role="img"
        aria-label={`Linear unlock from ${start} to ${end}; claims close ${deadline}.`}
        viewBox={`0 0 ${COLS} ${rows}`}
        className="block h-auto w-full"
      >
        <defs>
          <filter id={glow} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="0.14" result="blur" />
            <feComponentTransfer in="blur" result="soft">
              <feFuncA type="linear" slope="0.55" />
            </feComponentTransfer>
            <feMerge>
              <feMergeNode in="soft" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        {dots
          .filter((d) => !d.lit)
          .map(({ x, y }) => (
            <circle
              key={`${x}:${y}`}
              cx={x + 0.5}
              cy={y + 0.5}
              r={0.3}
              className="fill-white/10"
            />
          ))}
        <g filter={`url(#${glow})`}>
          {dots
            .filter((d) => d.lit)
            .map(({ x, y, window }) => (
              <circle
                key={`${x}:${y}`}
                data-lit=""
                cx={x + 0.5}
                cy={y + 0.5}
                r={0.3}
                style={{
                  fill: hue(x),
                  fillOpacity: window ? WINDOW_OPACITY : 1,
                }}
              />
            ))}
        </g>
      </svg>
      <dl className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-[0.7rem]">
        {[
          ["Start", start],
          ["Fully vested", end],
          ["Claim by", deadline],
        ].map(([term, date]) => (
          <div key={term} className="flex gap-1 whitespace-nowrap">
            <dt className="text-muted">{term}</dt>
            <dd className="m-0 font-semibold">{date}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
