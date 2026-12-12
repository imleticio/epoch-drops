// The page's shared motion clock. Every loop runs only while its element is on
// screen, the tab is visible and the header's pause button is not pressed.
// Under prefers-reduced-motion nothing loops: callers keep the end state the
// server rendered.
import { dotMatrixLayout } from "../lib/dotmatrix";

export const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

let paused = false;
export const isPaused = (): boolean => paused;

export function setPaused(value: boolean): void {
  paused = value;
  document.documentElement.classList.toggle("paused", value);
}

/** Tracks whether `el` is on screen. */
function onScreen(el: Element): () => boolean {
  let visible = false;
  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
  }).observe(el);
  return () => visible;
}

const running = (seen: () => boolean) => () =>
  !paused && !document.hidden && seen();

/** Calls `fn` every `ms` while `el` is on screen and the page is playing. */
export function every(el: Element, ms: number, fn: () => void): void {
  const live = running(onScreen(el));
  setInterval(() => {
    if (live()) fn();
  }, ms);
}

/** Calls `frame` (seconds) at up to `fps` while `el` is on screen and playing. */
export function frameLoop(
  el: Element,
  frame: (seconds: number) => void,
  fps = 30,
): void {
  const live = running(onScreen(el));
  const interval = 1000 / fps;
  let last = 0;
  const tick = (now: number) => {
    requestAnimationFrame(tick);
    if (!live() || now - last < interval) return;
    last = now;
    frame(now / 1000);
  };
  requestAnimationFrame(tick);
}

const NS = "http://www.w3.org/2000/svg";

/** Redraws a DotMatrix svg with `text` (and its accessible label). */
export function setDots(svg: SVGSVGElement, text: string): void {
  const { width, height, dots } = dotMatrixLayout(text);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  if (svg.hasAttribute("aria-label")) svg.setAttribute("aria-label", text);
  svg.replaceChildren(
    ...dots.map(({ x, y }) => {
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("cx", String(x + 0.5));
      c.setAttribute("cy", String(y + 0.5));
      c.setAttribute("r", "0.4");
      return c;
    }),
  );
}

export const fmt = (n: number, digits = 0): string =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
