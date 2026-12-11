// A card's entrance: its content dissolves in through a coarse ordered
// (Bayer) dither, the dissolve front tinted with a saturated gradient. Plays
// once, when the card first scrolls into view, then removes itself; never
// plays under reduced motion.
import { useEffect, useRef, useState } from "react";

import { reducedMotion } from "./frameLoop.js";

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const CELL = 10; // CSS px per dither cell
const DOT = 8; // a front cell is a square dot, smaller than its cell
const DURATION_MS = 650;

/** The gradient of the dissolve front, as theme colour tokens. */
export type DitherTone = "violet" | "ember" | "teal";

const TONES: Record<DitherTone, string[]> = {
  violet: ["--color-violet", "--color-cyan"],
  ember: ["--color-danger", "--color-amber"],
  teal: ["--color-green", "--color-cyan"],
};

export function DitherReveal({ tone }: { tone: DitherTone }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [done, setDone] = useState(reducedMotion);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = w;
    canvas.height = h;
    const cols = Math.ceil(w / CELL);
    const rows = Math.ceil(h / CELL);
    const style = getComputedStyle(canvas);
    const cover = style.getPropertyValue("--color-bg");
    const front = ctx.createLinearGradient(0, 0, w, h);
    TONES[tone].forEach((token, i, all) => {
      front.addColorStop(i / (all.length - 1), style.getPropertyValue(token));
    });

    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      const p = (now - start) / DURATION_MS;
      if (p >= 1) {
        setDone(true);
        return;
      }
      frame = requestAnimationFrame(tick);
      ctx.clearRect(0, 0, w, h);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const threshold = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
          // < 0: still covered; a narrow band above 0: the tinted front.
          const v = p * 2.4 - (x / cols) * 0.6 - (y / rows) * 0.4 - threshold;
          if (v < 0) {
            ctx.fillStyle = cover;
            ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
          } else if (v < 0.3) {
            ctx.fillStyle = front;
            ctx.fillRect(x * CELL, y * CELL, DOT, DOT);
          }
        }
      }
    };
    // Covered until it is on screen, so the content never flashes.
    ctx.fillStyle = cover;
    ctx.fillRect(0, 0, w, h);
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      frame = requestAnimationFrame(tick);
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [tone]);

  if (done) return null;
  return (
    <div
      className="pointer-events-none absolute inset-0 z-10"
      aria-hidden="true"
    >
      <canvas ref={ref} className="block size-full" />
    </div>
  );
}
