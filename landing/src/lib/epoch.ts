// Cardano preprod epochs: epoch 4 started 2022-06-21 00:00 UTC and each one
// lasts 5 days.

const ZERO = Date.UTC(2022, 5, 21);
const EPOCH_MS = 5 * 864e5;

export interface EpochNow {
  epoch: number;
  /** How far through the epoch, 0..1. */
  progress: number;
  leftMs: number;
}

/** The preprod epoch at `now` (ms since the Unix epoch). */
export function preprodEpoch(now: number): EpochNow {
  const elapsed = now - ZERO;
  const index = Math.floor(elapsed / EPOCH_MS);
  const into = elapsed - index * EPOCH_MS;
  return {
    epoch: 4 + index,
    progress: into / EPOCH_MS,
    leftMs: EPOCH_MS - into,
  };
}

/** Time left as "4d 12h 06m". */
export function formatLeft(ms: number): string {
  const minutes = Math.floor(ms / 6e4);
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = String(minutes % 60).padStart(2, "0");
  return `${d}d ${h}h ${m}m`;
}

export interface RailDot {
  state: "lit" | "now" | "off";
  /** The dot's colour on the epoch ramp (lit and "now" dots only). */
  color?: string;
}

// The app's Epoch edge palette, from the start of the epoch to its end.
const RAMP = ["amber", "danger", "violet", "cyan"];

/** Where `t` (0..1) falls on the ramp, as a color-mix() of two tokens. */
function rampColor(t: number): string {
  const steps = RAMP.length - 1;
  const seg = Math.min(steps - 1, Math.floor(t * steps));
  const pct = Math.round((1 - (t * steps - seg)) * 100);
  return `color-mix(in srgb, var(--color-${RAMP[seg]}) ${pct}%, var(--color-${RAMP[seg + 1]}))`;
}

/** A rail of `n` dots lit up to the epoch's `progress`, the next one "now". */
export function railDots(n: number, progress: number): RailDot[] {
  const lit = Math.floor(progress * n);
  return Array.from({ length: n }, (_, k) => {
    if (k > lit) return { state: "off" };
    const color = rampColor(k / Math.max(1, n - 1));
    return { state: k < lit ? "lit" : "now", color };
  });
}
