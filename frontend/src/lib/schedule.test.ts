import { describe, expect, it } from "vitest";

import { scheduleChart } from "./schedule.js";

const DAY = 86_400_000;
const START = Date.UTC(2026, 11, 11);

describe("scheduleChart", () => {
  it("samples the linear unlock up to the claim deadline", () => {
    // Columns end at 50, 100, 150 and 200 ms: half, then fully released.
    expect(
      scheduleChart(
        { vestingStart: 0, vestingEnd: 100, claimDeadline: 200 },
        4,
        8,
      ),
    ).toEqual({ columns: [4, 8, 8, 8], endColumn: 1, deadlineColumn: 3 });
  });

  it("rises steadily to full height on the default 30 + 7 day schedule", () => {
    const chart = scheduleChart({
      vestingStart: START,
      vestingEnd: START + 30 * DAY,
      claimDeadline: START + 37 * DAY,
    });
    if (!chart) throw new Error("expected a chart");
    expect(chart.columns).toHaveLength(24);
    expect(chart.columns.every((h, i) => i === 0 || h >= chart.columns[i - 1]));
    expect(chart.columns.every((h) => h >= 0 && h <= 8)).toBe(true);
    // Day 30 falls in column 19 (each column is 37/24 days).
    expect(chart.endColumn).toBe(19);
    expect(chart.columns[19]).toBe(8);
    expect(chart.columns[18]).toBeLessThan(8);
    expect(chart.deadlineColumn).toBe(23);
  });

  it("is null for dates that do not make a schedule", () => {
    const ok = { vestingStart: 0, vestingEnd: 100, claimDeadline: 200 };
    expect(scheduleChart({ ...ok, vestingStart: Number.NaN })).toBeNull();
    expect(scheduleChart({ ...ok, vestingEnd: 0 })).toBeNull();
    expect(scheduleChart({ ...ok, claimDeadline: 100 })).toBeNull();
  });
});
