import { describe, expect, it } from "vitest";
import { DEMO } from "./content";
import {
  claimBits,
  fillClip,
  merkleTree,
  PALETTE,
  RACE,
  raceCoin,
  raceDayLabel,
  raceShares,
  shotDot,
  vestDot,
} from "./scenes";

describe("fillClip", () => {
  it("maps 0% to the top of the glyphs and 100% to their baseline", () => {
    expect(fillClip(0)).toBe(84);
    expect(fillClip(100)).toBe(22);
    expect(fillClip(50)).toBe(53);
  });
});

describe("race", () => {
  it("runs over the demo's vesting days with one coin per day", () => {
    expect(RACE.days).toBe(DEMO.vestDays);
    expect(RACE.coins).toBe(30);
    expect(RACE.lastDay).toBeGreaterThan(RACE.days);
  });

  it("dumps everything on day 1 and vests linearly to 100% at the end", () => {
    expect(raceShares(0)).toEqual({ dump: 0, vest: 0 });
    expect(raceShares(1)).toEqual({ dump: 100, vest: 3 });
    expect(raceShares(RACE.days)).toEqual({ dump: 100, vest: 100 });
    expect(raceShares(RACE.lastDay)).toEqual({ dump: 100, vest: 100 });
  });

  it("labels day 0 as day 1", () => {
    expect(raceDayLabel(0)).toBe(1);
    expect(raceDayLabel(12)).toBe(12);
  });

  it("moves dump coins out on day 1 and vest coins out one per day", () => {
    const outOf = (lane: "dump" | "vest", day: number) =>
      Array.from(
        { length: RACE.coins },
        (_, i) => raceCoin(lane, i, day).top,
      ).filter((top) => top >= 168).length;
    expect(outOf("dump", 0)).toBe(0);
    expect(outOf("dump", 1)).toBe(RACE.coins);
    expect(outOf("vest", 0)).toBe(0);
    expect(outOf("vest", 1)).toBe(1);
    expect(outOf("vest", RACE.days)).toBe(RACE.coins);
    expect(outOf("vest", RACE.lastDay)).toBe(RACE.coins);
  });

  it("keeps coins inside the lane", () => {
    for (const lane of ["dump", "vest"] as const) {
      for (let i = 0; i < RACE.coins; i++) {
        for (const day of [0, RACE.lastDay]) {
          const { left } = raceCoin(lane, i, day);
          expect(left).toBeGreaterThanOrEqual(0);
          expect(left).toBeLessThan(100);
        }
      }
    }
  });
});

describe("claimBits", () => {
  it("is deterministic and about 80% claimed", () => {
    const bits = claimBits(256);
    expect(bits).toEqual(claimBits(256));
    expect(bits).toHaveLength(256);
    const claimed = bits.filter(Boolean).length / 256;
    expect(claimed).toBeGreaterThan(0.7);
    expect(claimed).toBeLessThan(0.9);
  });
});

describe("shotDot", () => {
  it("lights nothing before the first row and only palette tones after", () => {
    for (let i = 0; i < 88; i++) expect(shotDot(i, 0)).toBeNull();
    const lit = Array.from({ length: 88 }, (_, i) => shotDot(i, 5));
    expect(lit.some(Boolean)).toBe(true);
    for (const tone of lit) if (tone) expect(PALETTE).toContain(tone);
  });
});

describe("vestDot", () => {
  it("lights columns up to the share, none at 0 and all at 1", () => {
    expect(vestDot(0, 40, 0)).toBeNull();
    expect(vestDot(39, 40, 1)).toBe("cyan");
    expect(vestDot(0, 40, 1)).toBe("danger");
    expect(vestDot(21, 40, 0.56)).toBe("violet");
    expect(vestDot(22, 40, 0.56)).toBeNull();
  });
});

describe("merkleTree", () => {
  it("has 31 nodes, 30 edges and one root on top", () => {
    const { nodes, edges } = merkleTree();
    expect(nodes).toHaveLength(31);
    expect(edges).toHaveLength(30);
    expect(nodes.filter((n) => n.level === 4)).toHaveLength(1);
  });
});
