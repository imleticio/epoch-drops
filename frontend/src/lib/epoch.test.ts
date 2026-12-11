import { describe, expect, it } from "vitest";

import { EPOCH_MS, epochAt, epochCountdownText } from "./epoch.js";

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

describe("epochCountdownText", () => {
  it("shows days, hours and minutes, floored", () => {
    expect(epochCountdownText(EPOCH_MS)).toBe("5d 00h 00m");
    expect(epochCountdownText(66 * 3_600_000 + 59_999)).toBe("2d 18h 00m");
    expect(epochCountdownText(3 * 3_600_000 + 7 * 60_000 + 30_000)).toBe(
      "0d 03h 07m",
    );
    expect(epochCountdownText(0)).toBe("0d 00h 00m");
  });
});
