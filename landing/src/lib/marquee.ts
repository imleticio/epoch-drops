// The hero sign's marquee: a slow drift that speeds up while the page scrolls
// and eases back once it stops.

/** Drift speed with the page still (px/s). */
const BASE_SPEED = 40;
/** Extra drift per px/s of scroll velocity. */
const SCROLL_GAIN = 0.35;
/** The fastest the sign ever moves (px/s). */
const MAX_SPEED = 600;

/**
 * `current` eased toward `target` over `dtMs`, with time constant `tauMs`
 * (frame-rate independent; never overshoots).
 */
export function approach(
  current: number,
  target: number,
  dtMs: number,
  tauMs: number,
): number {
  return target + (current - target) * Math.exp(-dtMs / tauMs);
}

/** The drift speed (px/s) for a scroll velocity (px/s, either direction). */
export function marqueeSpeed(scrollVelocity: number): number {
  return Math.min(
    MAX_SPEED,
    BASE_SPEED + SCROLL_GAIN * Math.abs(scrollVelocity),
  );
}

/** `offset` wrapped into one copy of the track (`width` px; 0 if unmeasured). */
export function wrapOffset(offset: number, width: number): number {
  return width > 0 ? ((offset % width) + width) % width : 0;
}
