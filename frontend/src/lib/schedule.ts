// The vesting schedule preview of the Create screen, as a dot-matrix chart:
// the timeline from the vesting start to the claim deadline split into
// columns, each as tall as the share released by the column's end (linear
// unlock between the vesting start and end).
import type { Schedule } from "./create.js";

export interface ScheduleChart {
  /** Lit dots per column, 0..rows (floored), left to right. */
  columns: number[];
  /** The first column that reaches the vesting end (fully released). */
  endColumn: number;
  /** The column of the claim deadline (the last one). */
  deadlineColumn: number;
}

/** The chart of `s`, or null when its dates do not make a schedule. */
export function scheduleChart(
  s: Schedule,
  cols = 24,
  rows = 8,
): ScheduleChart | null {
  const { vestingStart: start, vestingEnd: end, claimDeadline: deadline } = s;
  if (![start, end, deadline].every(Number.isFinite)) return null;
  if (!(start < end && end < deadline)) return null;
  const span = deadline - start;
  const columns = Array.from({ length: cols }, (_, i) => {
    const t = start + ((i + 1) / cols) * span;
    return Math.floor(Math.min(1, (t - start) / (end - start)) * rows);
  });
  // Only columns ending at or after the vesting end are fully released.
  const endColumn = columns.indexOf(rows);
  return { columns, endColumn, deadlineColumn: cols - 1 };
}
