import { describe, expect, it } from "vitest";
import { rampColor } from "./rail";
import { bandDots } from "./scenes";

describe("bandDots", () => {
  const dots = bandDots(96, 4, 900);

  it("lays the band out row by row, one dot per column and row", () => {
    expect(dots).toHaveLength(96 * 4);
    expect(dots[0]).toMatchObject({ col: 0, row: 0 });
    expect(dots[96]).toMatchObject({ col: 0, row: 1 });
    expect(dots[95]).toMatchObject({ col: 95, row: 0 });
  });

  it("lights left to right across the sweep", () => {
    expect(dots[0].delay).toBe(0);
    expect(dots[95].delay).toBe(900);
    for (let k = 1; k < 96; k++) {
      expect(dots[k].delay).toBeGreaterThanOrEqual(dots[k - 1].delay);
    }
  });

  it("colours claimed bits along the rail ramp", () => {
    expect(dots[0].color).toBe(rampColor(0));
    expect(dots[95].color).toBe(rampColor(1));
  });

  it("is deterministic and about 80% claimed, like the claim bitmap", () => {
    expect(bandDots(96, 4, 900)).toEqual(dots);
    const claimed = dots.filter((d) => d.claimed).length / dots.length;
    expect(claimed).toBeGreaterThan(0.7);
    expect(claimed).toBeLessThan(0.9);
  });
});
