import { describe, expect, it } from "vitest";

import {
  farthest,
  revealRadius,
  sweepHeight,
  waveDot,
  waveFront,
} from "./radialSwap.js";

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const thresholds = BAYER.map((b) => (b + 0.5) / 16);
const dotsAt = (depth: number) =>
  thresholds.filter((t) => waveDot(depth, t) > 0).length;

// A rail card, the press point on its Create button.
const W = 340;
const H = 520;
const OX = 260;
const OY = 420;
const reach = farthest(W, H, OX, OY);

/** Share of the card's 9 px cells carrying a dot when the front is at r. */
function covered(r: number): number {
  let on = 0;
  let all = 0;
  for (let gy = 0; gy * 9 < H; gy++) {
    for (let gx = 0; gx * 9 < W; gx++) {
      const depth = r - Math.hypot(gx * 9 + 4.5 - OX, gy * 9 + 4.5 - OY);
      const t = thresholds[(gy & 3) * 4 + (gx & 3)];
      all++;
      if (waveDot(depth, t) > 0) on++;
    }
  }
  return on / all;
}

describe("the container height under the sweep", () => {
  const steps = Array.from({ length: 21 }, (_, i) => i / 20);

  it("never clips the new content and ends exactly on it (no snap)", () => {
    for (const [from, target] of [
      [800, 300],
      [300, 900],
      [500, 500],
    ]) {
      for (const p of steps) {
        const h = sweepHeight(from, target, p);
        expect(h).toBeGreaterThanOrEqual(target);
        expect(h).toBeGreaterThanOrEqual(Math.min(from, target));
      }
      expect(sweepHeight(from, target, 1)).toBe(target);
    }
  });

  it("shrinks smoothly and monotonically from the old height", () => {
    expect(sweepHeight(800, 300, 0)).toBe(800);
    let last = Infinity;
    for (const p of steps) {
      const h = sweepHeight(800, 300, p);
      expect(h).toBeLessThanOrEqual(last);
      last = h;
    }
    expect(sweepHeight(800, 300, 0.5)).toBeGreaterThan(300);
    expect(sweepHeight(800, 300, 0.5)).toBeLessThan(800);
  });

  it("follows new content that grows (late data) at once, never below it", () => {
    // Measured short first, then the content loads mid-sweep.
    expect(sweepHeight(600, 250, 0.2)).toBeLessThan(600);
    expect(sweepHeight(600, 900, 0.3)).toBe(900);
    expect(sweepHeight(600, 900, 1)).toBe(900);
  });
});

describe("the wave sweep", () => {
  it("reaches the farthest corner of the card", () => {
    expect(farthest(W, H, OX, OY)).toBeCloseTo(Math.hypot(OX, OY));
    expect(farthest(100, 50, 0, 0)).toBeCloseTo(Math.hypot(100, 50));
  });

  it("starts at the press point and only moves outward", () => {
    expect(waveFront(0, reach)).toBe(0);
    let last = -1;
    for (let p = 0; p <= 1.0001; p += 0.05) {
      const r = waveFront(p, reach);
      expect(r).toBeGreaterThanOrEqual(last);
      last = r;
    }
  });

  it("ends clean: the old content is gone and no dither is left anywhere", () => {
    const r = waveFront(1, reach);
    expect(revealRadius(r)).toBeGreaterThanOrEqual(reach);
    expect(covered(r)).toBe(0);
    // Past the end it stays clean.
    expect(waveFront(1.5, reach)).toBe(r);
  });

  it("is a moving band, never an opaque wall", () => {
    for (let p = 0; p <= 1.0001; p += 0.05) {
      expect(covered(waveFront(p, reach))).toBeLessThan(0.5);
    }
    // Mid-sweep part of the card is behind the front and part ahead of it.
    const mid = waveFront(0.5, reach);
    expect(mid).toBeGreaterThan(0);
    expect(revealRadius(mid)).toBeLessThan(reach);
  });

  it("is dense at the front and thins out behind it", () => {
    expect(dotsAt(-200)).toBe(0); // ahead of the front: nothing yet
    expect(dotsAt(4)).toBeGreaterThan(dotsAt(60));
    expect(dotsAt(60)).toBeGreaterThan(dotsAt(140));
    expect(dotsAt(1000)).toBe(0); // far behind: gone
    expect(waveDot(4, 0)).toBeGreaterThan(waveDot(120, 0));
  });
});
