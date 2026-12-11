// The UI scale: the root font size grows on large screens (styles.css) and
// every rem-based size follows. Canvas and SVG drawings in CSS px multiply
// their px constants by this factor to stay in proportion.

const BASE_PX = 16;

/** The root font size (a computed `font-size`, e.g. "20px") over 16px. */
export function remScale(fontSize: string): number {
  const px = Number.parseFloat(fontSize);
  return px > 0 ? px / BASE_PX : 1;
}

/** The current UI scale, read from the document's root font size. */
export function uiScale(): number {
  return remScale(getComputedStyle(document.documentElement).fontSize);
}
