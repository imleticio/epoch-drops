import { describe, expect, it } from "vitest";
import {
  entryProgress,
  headingWords,
  pageProgress,
  VIEW_RANGE,
  viewRangeProgress,
} from "./scrollfx";

describe("pageProgress", () => {
  it("runs 0 → 1 over the first viewport of scroll, clamped", () => {
    expect(pageProgress(0, 900)).toBe(0);
    expect(pageProgress(450, 900)).toBe(0.5);
    expect(pageProgress(900, 900)).toBe(1);
    expect(pageProgress(5000, 900)).toBe(1);
    expect(pageProgress(-20, 900)).toBe(0);
  });
});

describe("viewRangeProgress", () => {
  // Mirrors CSS `animation-range: entry 10% cover 45%` on a view() timeline.
  const vh = 900;
  const h = 300;

  it("matches the CSS range constants", () => {
    expect(VIEW_RANGE).toEqual({ entry: 0.1, cover: 0.45 });
  });

  it("is 0 until the element is 10% into view", () => {
    expect(viewRangeProgress(vh + 50, h, vh)).toBe(0);
    expect(viewRangeProgress(vh - 0.1 * h, h, vh)).toBe(0);
  });

  it("is 1 once 45% of the way through covering the viewport, clamped", () => {
    const end = 0.45 * (vh + h);
    expect(viewRangeProgress(vh - end, h, vh)).toBe(1);
    expect(viewRangeProgress(-h, h, vh)).toBe(1);
  });

  it("rises linearly in between", () => {
    const start = 0.1 * h;
    const end = 0.45 * (vh + h);
    const mid = (start + end) / 2;
    expect(viewRangeProgress(vh - mid, h, vh)).toBeCloseTo(0.5, 10);
  });
});

describe("entryProgress", () => {
  // Mirrors CSS `animation-range: entry 0% entry 100%`: done once the element
  // has fully come into view, so the page's last card still completes.
  it("runs 0 → 1 while the element enters from the bottom, clamped", () => {
    expect(entryProgress(950, 400, 900)).toBe(0);
    expect(entryProgress(900, 400, 900)).toBe(0);
    expect(entryProgress(700, 400, 900)).toBe(0.5);
    expect(entryProgress(500, 400, 900)).toBe(1);
    expect(entryProgress(-100, 400, 900)).toBe(1);
  });
});

describe("headingWords", () => {
  it("splits the title then the accent, the accent landing last", () => {
    expect(headingWords("Airdrop, then", "dump.")).toEqual([
      { text: "Airdrop,", accent: false, i: 0 },
      { text: "then", accent: false, i: 1 },
      { text: "dump.", accent: true, i: 2 },
    ]);
  });

  it("handles a multi-word accent and no accent", () => {
    expect(headingWords("No operator", "to trust.").map((w) => w.i)).toEqual([
      0, 1, 2, 3,
    ]);
    expect(headingWords("Built by").map((w) => w.accent)).toEqual([
      false,
      false,
    ]);
  });
});
