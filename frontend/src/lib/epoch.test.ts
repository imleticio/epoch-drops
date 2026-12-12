import { describe, expect, it } from "vitest";

import {
  EPOCH_MS,
  epochAt,
  epochDayText,
  epochDurationText,
  epochEdgeLabels,
  epochEndText,
  epochPercent,
  epochSpokenText,
  epochTrack,
} from "./epoch.js";

// Preprod epoch 330 starts 2026-12-07 00:00 UTC (Shelley epochs: 5 days,
// epoch 4 at 2022-06-21 00:00 UTC).
const E330 = Date.UTC(2026, 11, 7);

describe("epochAt (preprod)", () => {
  it("uses 5-day epochs", () => {
    expect(EPOCH_MS).toBe(432_000_000);
  });

  it("starts an epoch exactly on its boundary", () => {
    expect(epochAt(E330)).toEqual({
      epoch: 330,
      start: E330,
      end: E330 + EPOCH_MS,
      progress: 0,
      remainingMs: EPOCH_MS,
    });
  });

  it("is still the previous epoch 1 ms before the boundary", () => {
    const c = epochAt(E330 - 1);
    expect(c.epoch).toBe(329);
    expect(c.end).toBe(E330);
    expect(c.remainingMs).toBe(1);
  });

  it("gives progress and time to the next epoch mid-epoch", () => {
    // 2 days 6 hours in: 54 of 120 hours.
    const c = epochAt(E330 + 54 * 3_600_000);
    expect(c.epoch).toBe(330);
    expect(c.progress).toBeCloseTo(0.45, 10);
    expect(c.remainingMs).toBe(66 * 3_600_000);
  });

  it("matches the Shelley start of preprod (epoch 4)", () => {
    expect(epochAt(Date.UTC(2022, 5, 21)).epoch).toBe(4);
  });
});

describe("epochDurationText", () => {
  it("shows days and hours while a day or more is", () => {
    expect(epochDurationText(EPOCH_MS)).toBe("5d 00h");
    expect(epochDurationText(4 * 86_400_000 + 23 * 3_600_000 + 59_999)).toBe(
      "4d 23h",
    );
    expect(epochDurationText(86_400_000)).toBe("1d 00h");
  });

  it("shows hours and minutes, floored, under a day", () => {
    expect(epochDurationText(86_400_000 - 1)).toBe("23h 59m");
    expect(epochDurationText(3 * 3_600_000 + 7 * 60_000 + 30_000)).toBe(
      "3h 07m",
    );
    expect(epochDurationText(49 * 60_000)).toBe("0h 49m");
    expect(epochDurationText(0)).toBe("0h 00m");
    expect(epochDurationText(-5)).toBe("0h 00m");
  });
});

describe("epochSpokenText", () => {
  it("spells out the non-zero units, floored to the minute", () => {
    expect(epochSpokenText(49 * 60_000 + 59_999)).toBe("49 minutes");
    expect(epochSpokenText(4 * 86_400_000 + 23 * 3_600_000)).toBe(
      "4 days 23 hours",
    );
    expect(epochSpokenText(86_400_000 + 3_600_000 + 60_000)).toBe(
      "1 day 1 hour 1 minute",
    );
    expect(epochSpokenText(EPOCH_MS)).toBe("5 days");
    expect(epochSpokenText(30_000)).toBe("less than a minute");
  });
});

describe("epochPercent", () => {
  it("floors the elapsed share to a whole percent", () => {
    expect(epochPercent(0)).toBe(0);
    expect(epochPercent(0.45)).toBe(45);
    expect(epochPercent(0.8299)).toBe(82);
    expect(epochPercent(0.99999)).toBe(99);
  });
});

describe("epochEndText", () => {
  it("names the next epoch's start in UTC", () => {
    expect(epochEndText(Date.UTC(2026, 11, 12))).toBe("Dec 12, 00:00 UTC");
    expect(epochEndText(Date.UTC(2027, 0, 1, 9, 5))).toBe("Jan 1, 09:05 UTC");
  });
});

describe("epochDayText", () => {
  it("names a UTC day without the year", () => {
    expect(epochDayText(E330)).toBe("Dec 7");
    expect(epochDayText(E330 + EPOCH_MS)).toBe("Dec 12");
  });
});

describe("epochEdgeLabels", () => {
  it("names the current epoch's start and the next epoch's first day", () => {
    expect(epochEdgeLabels(epochAt(E330 + EPOCH_MS - 66 * 60_000))).toEqual({
      start: "Epoch 330 · started Dec 7",
      end: "331 · Dec 12",
    });
    expect(epochEdgeLabels(epochAt(E330 + EPOCH_MS))).toEqual({
      start: "Epoch 331 · started Dec 12",
      end: "332 · Dec 17",
    });
  });
});

describe("epochTrack", () => {
  const lit = (dots: ReturnType<typeof epochTrack>) =>
    dots.filter((d) => d.tone !== null).length;
  const nowAt = (dots: ReturnType<typeof epochTrack>) =>
    dots.findIndex((d) => d.now);

  it("lights the dots up to the elapsed share and marks the last as now", () => {
    expect(lit(epochTrack(0, 12))).toBe(1);
    expect(nowAt(epochTrack(0, 12))).toBe(0);
    expect(lit(epochTrack(0.5, 12))).toBe(7);
    expect(nowAt(epochTrack(0.5, 12))).toBe(6);
    expect(lit(epochTrack(0.99, 205))).toBe(203);
    expect(nowAt(epochTrack(0.99, 205))).toBe(202);
  });

  it("never marks past the last dot", () => {
    const dots = epochTrack(0.99999, 12);
    expect(dots).toHaveLength(12);
    expect(lit(dots)).toBe(12);
    expect(nowAt(dots)).toBe(11);
  });

  it("has exactly one now dot and leaves the rest unlit", () => {
    const dots = epochTrack(0.3, 10);
    expect(dots.filter((d) => d.now)).toHaveLength(1);
    expect(dots.slice(4).every((d) => d.tone === null && !d.now)).toBe(true);
  });

  it("runs amber → pink → violet → cyan along the line (ordered dither)", () => {
    // Same as the design artboards' track.
    const tones = epochTrack(0.99999, 12).map((d) => d.tone);
    expect(tones).toEqual([0, 0, 1, 1, 2, 1, 2, 2, 3, 2, 3, 3]);
  });

  it("dithers between neighbouring tones across a boundary", () => {
    const tones = epochTrack(0.99999, 40).map((d) => d.tone);
    expect(tones[0]).toBe(0);
    expect(tones[39]).toBe(3);
    // Non-decreasing apart from the ordered dither near each boundary.
    for (let i = 1; i < tones.length; i++) {
      expect(
        Math.abs((tones[i] ?? 0) - (tones[i - 1] ?? 0)),
      ).toBeLessThanOrEqual(1);
    }
  });

  it("handles an empty or one-dot track", () => {
    expect(epochTrack(0.5, 0)).toEqual([]);
    expect(epochTrack(0.5, 1)).toEqual([{ tone: 0, now: true }]);
  });
});
