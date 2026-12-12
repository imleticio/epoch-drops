import { describe, expect, it } from "vitest";
import { DEMO, STATS } from "./content";
import {
  cardShare,
  chartPos,
  claimBits,
  cursorDay,
  dayLabel,
  fillClip,
  merkleTree,
  PALETTE,
  SELLABLE,
  sellablePoints,
  sellableShare,
  shotDot,
  stillHeld,
  stillHeldPoints,
  vestDot,
} from "./scenes";

describe("fillClip", () => {
  it("maps 0% to the top of the glyphs and 100% to their baseline", () => {
    expect(fillClip(0)).toBe(84);
    expect(fillClip(100)).toBe(22);
    expect(fillClip(50)).toBe(53);
  });
});

describe("sellable share", () => {
  it("runs over the demo's vesting days", () => {
    expect(SELLABLE.days).toBe(DEMO.vestDays);
    expect(SELLABLE.holdDays).toBeGreaterThan(0);
  });

  it("is all sellable from day 1 when the drop lands at once", () => {
    expect(sellableShare("dump", 0)).toBe(0);
    expect(sellableShare("dump", 1)).toBe(100);
    expect(sellableShare("dump", 15)).toBe(100);
    expect(sellableShare("dump", 45)).toBe(100);
  });

  it("unlocks linearly to 100% over the vesting days", () => {
    expect(sellableShare("vest", 0)).toBe(0);
    expect(sellableShare("vest", 1)).toBe(3);
    expect(sellableShare("vest", 15)).toBe(50);
    expect(sellableShare("vest", 30)).toBe(100);
    expect(sellableShare("vest", 45)).toBe(100);
  });

  it("labels day 0 as day 1", () => {
    expect(dayLabel(0)).toBe(1);
    expect(dayLabel(12)).toBe(12);
  });

  it("draws a step for the dump and a ramp for vesting", () => {
    expect(sellablePoints("dump")).toEqual([
      [0, 0],
      [1, 0],
      [1, 100],
      [30, 100],
    ]);
    expect(sellablePoints("vest")).toEqual([
      [0, 0],
      [30, 100],
    ]);
  });
});

describe("stillHeld", () => {
  it("starts with every token held and drops by the sourced 65.8% on day 1", () => {
    expect(stillHeld(0)).toBe(100);
    expect(parseFloat(STATS[0].figure)).toBe(65.8);
    expect(stillHeld(1)).toBeCloseTo(100 - 65.8, 10);
  });

  it("then decays gently to about 15% by day 30", () => {
    expect(stillHeld(30)).toBeCloseTo(15, 10);
    for (let d = 0; d < 30; d += 0.5) {
      expect(stillHeld(d + 0.5), `day ${d + 0.5}`).toBeLessThanOrEqual(
        stillHeld(d),
      );
    }
  });

  it("clamps before day 0 and after day 30", () => {
    expect(stillHeld(-3)).toBe(100);
    expect(stillHeld(45)).toBe(stillHeld(30));
  });

  it("samples one point a day for the line", () => {
    const points = stillHeldPoints();
    expect(points).toHaveLength(31);
    expect(points[0]).toEqual([0, 100]);
    expect(points[30][0]).toBe(30);
    expect(points[30][1]).toBeCloseTo(15, 10);
  });
});

describe("cardShare", () => {
  it("reads still held for the dump card, sellable for the vest card", () => {
    expect(cardShare("dump", 12)).toBe(stillHeld(12));
    expect(cardShare("vest", 12)).toBe(sellableShare("vest", 12));
  });
});

describe("chartPos", () => {
  it("maps day and share to % of the plot, the origin bottom-left", () => {
    expect(chartPos(0, 0)).toEqual({ x: 0, y: 100 });
    expect(chartPos(30, 100)).toEqual({ x: 100, y: 0 });
    expect(chartPos(15, 50)).toEqual({ x: 50, y: 50 });
  });
});

describe("cursorDay", () => {
  it("sweeps day 1 to 30, holds at 30, then starts over", () => {
    const days = Array.from({ length: 30 + SELLABLE.holdDays + 2 }, (_, t) =>
      cursorDay(t),
    );
    expect(days.slice(0, 30)).toEqual(
      Array.from({ length: 30 }, (_, i) => i + 1),
    );
    expect(days.slice(30, 30 + SELLABLE.holdDays)).toEqual(
      Array(SELLABLE.holdDays).fill(30),
    );
    expect(days.slice(30 + SELLABLE.holdDays)).toEqual([1, 2]);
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
