// Scroll choreography helpers. Scrubbed effects run on CSS scroll timelines
// where supported; these give the script fallback the same progress, and
// split section headings into words for their reveal.

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** The page scrub: 0 at the top, 1 after one viewport of scroll. */
export function pageProgress(scrollY: number, viewport: number): number {
  return clamp01(scrollY / viewport);
}

/**
 * The view scrub's range, as in CSS `animation-range: entry 10% cover 45%`
 * on a view() timeline (keep global.css in step).
 */
export const VIEW_RANGE = { entry: 0.1, cover: 0.45 } as const;

/**
 * An element's view scrub (0..1) from its box `top` and `height` in a
 * `viewport`-tall window: starts 10% into its entry, ends 45% of the way
 * through covering the viewport.
 */
export function viewRangeProgress(
  top: number,
  height: number,
  viewport: number,
): number {
  const scrolled = viewport - top;
  const start = VIEW_RANGE.entry * height;
  const end = VIEW_RANGE.cover * (viewport + height);
  return clamp01((scrolled - start) / (end - start));
}

/**
 * The entry scrub (0..1), as in CSS `animation-range: entry 0% entry 100%`:
 * done once the element has fully come into view from the bottom, so even
 * the page's last card completes.
 */
export function entryProgress(
  top: number,
  height: number,
  viewport: number,
): number {
  return clamp01((viewport - top) / height);
}

export interface HeadingWord {
  text: string;
  accent: boolean;
  /** Its place in the reveal: the accent words land last. */
  i: number;
}

/** A heading's words in reveal order: the title, then its accent. */
export function headingWords(title: string, accent = ""): HeadingWord[] {
  const split = (s: string, isAccent: boolean) =>
    s
      .split(/\s+/)
      .filter(Boolean)
      .map((text) => ({ text, accent: isAccent }));
  return [...split(title, false), ...split(accent, true)].map((w, i) => ({
    ...w,
    i,
  }));
}
