// Dot rails: the app's Epoch edge look (dots lit along the amber → danger →
// violet → cyan ramp). The header's rail shows how far down the page the
// reader is; the menu's epoch card keeps a rail of the current epoch.

// The app's Epoch edge palette, from the start of a rail to its end.
const RAMP = ["amber", "danger", "violet", "cyan"];

/** Where `t` (0..1) falls on the ramp, as a color-mix() of two tokens. */
export function rampColor(t: number): string {
  const steps = RAMP.length - 1;
  const seg = Math.min(steps - 1, Math.floor(t * steps));
  const pct = Math.round((1 - (t * steps - seg)) * 100);
  return `color-mix(in srgb, var(--color-${RAMP[seg]}) ${pct}%, var(--color-${RAMP[seg + 1]}))`;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/**
 * How far down the page the reader is: 0 at the top, 1 exactly at the bottom
 * (overscroll clamped). A page that does not scroll is at 0.
 */
export function scrollProgress(
  scrollY: number,
  scrollHeight: number,
  viewportHeight: number,
): number {
  const range = scrollHeight - viewportHeight;
  return range > 0 ? clamp01(scrollY / range) : 0;
}

/** How many of a rail's `n` dots are lit at `progress` (clamped, rounded). */
export function litCount(n: number, progress: number): number {
  return Math.round(clamp01(progress) * n);
}
