// The header's bottom edge is the epoch clock: one row of dots, 7 px apart
// (in step with the 21 px page grid), across the full width. Dots are lit in
// the amber → pink → violet → cyan palette up to the share of the current
// preprod epoch elapsed (lib/epoch.ts), the "now" dot is marked (and pulses,
// unless motion is reduced), the ends are labelled, and hover or keyboard
// focus shows the exact progress. It is the page's epoch progressbar.
import { useEffect, useRef, useState } from "react";

import {
  epochAt,
  epochDurationText,
  epochEdgeLabels,
  epochEndText,
  epochPercent,
  epochSpokenText,
  epochTrack,
} from "../lib/epoch.js";
import { uiScale } from "../lib/scale.js";

/** Fill of a lit dot by palette tone (lib/epoch.ts `TrackDot`). */
export const TONE_FILL = [
  "fill-amber",
  "fill-danger",
  "fill-violet",
  "fill-cyan",
] as const;

const GAP = 7; // px at the base scale; the row grows with the UI (lib/scale)

/** The current time, ticking every second. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function EpochEdge() {
  const now = useNow();
  const line = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() => window.innerWidth);
  const [scale, setScale] = useState(uiScale);
  useEffect(() => {
    const el = line.current;
    if (!el) return;
    // The row's height is rem-based: a new UI scale resizes it too.
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setWidth(entry.contentRect.width);
      setScale(uiScale());
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const clock = epochAt(now);
  const percent = epochPercent(clock.progress);
  const end = epochEndText(clock.end);
  const left = epochDurationText(clock.remainingMs);
  const labels = epochEdgeLabels(clock);
  // Dots are drawn in base px (the viewBox) and the SVG is scaled up.
  const count = Math.floor(width / (GAP * scale));

  return (
    <div
      // biome-ignore lint/a11y/noNoninteractiveTabindex: focus shows the exact progress
      tabIndex={0}
      role="progressbar"
      aria-label={`Epoch ${clock.epoch}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`${percent}% elapsed, ends ${end}, in ${epochSpokenText(clock.remainingMs)}`}
      className="group relative -mt-1 block cursor-help pb-1.5 focus-visible:-outline-offset-2"
    >
      <div ref={line} className="h-[0.5625rem]">
        <svg
          width={count * GAP * scale}
          height={9 * scale}
          viewBox={`0 0 ${count * GAP} 9`}
          className="block"
          aria-hidden="true"
        >
          {epochTrack(clock.progress, count).map(({ tone, now }, i) => {
            const cx = i * GAP + GAP / 2;
            const fill = tone === null ? "fill-surface-3" : TONE_FILL[tone];
            return now ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: dots are positional
              <g key={i} className={fill}>
                <circle
                  cx={cx}
                  cy={4.5}
                  r={4}
                  opacity={0.3}
                  className="animate-glow motion-reduce:animate-none"
                />
                <circle cx={cx} cy={4.5} r={2.4} />
              </g>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: dots are positional
              <circle key={i} cx={cx} cy={4.5} r={1.5} className={fill} />
            );
          })}
        </svg>
      </div>
      <div
        className="mt-[0.1875rem] hidden justify-between px-3.5 font-mono text-[0.65625rem] leading-none tracking-[0.06em] text-muted uppercase sm:flex"
        aria-hidden="true"
      >
        <span>{labels.start}</span>
        <span>{labels.end}</span>
      </div>
      <div
        className="mt-[0.1875rem] flex justify-between px-4 font-mono text-[0.6875rem] leading-none text-muted sm:hidden"
        aria-hidden="true"
      >
        <span>
          <span className="text-green">● Preprod</span> · Epoch{" "}
          <span className="text-fg">{clock.epoch}</span>
        </span>
        <span>
          <span className="text-fg">{left}</span> left
        </span>
      </div>
      <div
        className="pointer-events-none absolute top-[1.125rem] right-4 z-40 hidden rounded-field bg-surface-2 px-3 py-2.5 text-xs leading-[1.45] whitespace-nowrap shadow-[0_16px_48px_rgb(0_0_0/0.5)] group-hover:block group-focus-visible:block"
        aria-hidden="true"
      >
        <b className="font-semibold">Epoch {clock.epoch}</b> · {percent}%
        elapsed
        <br />
        <span className="font-mono text-muted">
          ends {end} · in {left}
        </span>
      </div>
    </div>
  );
}
