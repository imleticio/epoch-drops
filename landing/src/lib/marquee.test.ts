import { describe, expect, it } from "vitest";
import { approach, marqueeSpeed, wrapOffset } from "./marquee";

describe("approach", () => {
  it("does not move in no time and reaches the target in a long time", () => {
    expect(approach(10, 50, 0, 200)).toBe(10);
    expect(approach(10, 50, 10_000, 200)).toBeCloseTo(50, 6);
  });

  it("closes half the distance after tau · ln 2", () => {
    expect(approach(0, 100, 200 * Math.LN2, 200)).toBeCloseTo(50, 6);
  });

  it("never overshoots", () => {
    for (const dt of [1, 16, 100, 1000]) {
      const v = approach(80, 20, dt, 150);
      expect(v).toBeLessThanOrEqual(80);
      expect(v).toBeGreaterThanOrEqual(20);
    }
  });
});

describe("marqueeSpeed", () => {
  it("drifts at the base speed when the page is still", () => {
    expect(marqueeSpeed(0)).toBe(40);
  });

  it("speeds up with scroll velocity in either direction, up to a cap", () => {
    expect(marqueeSpeed(500)).toBeGreaterThan(40);
    expect(marqueeSpeed(-500)).toBe(marqueeSpeed(500));
    expect(marqueeSpeed(1e6)).toBe(600);
  });
});

describe("wrapOffset", () => {
  it("keeps the offset within one copy of the track", () => {
    expect(wrapOffset(0, 1000)).toBe(0);
    expect(wrapOffset(250, 1000)).toBe(250);
    expect(wrapOffset(1250, 1000)).toBe(250);
    expect(wrapOffset(-250, 1000)).toBe(750);
  });

  it("is 0 for an unmeasured track", () => {
    expect(wrapOffset(250, 0)).toBe(0);
  });
});
