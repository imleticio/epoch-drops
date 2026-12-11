// A vesting position as a dot-matrix timeline: columns from the vesting
// start to its end, each withdrawn, available or still locked (the amounts
// are linear in time, so `blockStates` already orders them by time), and
// where "now" falls on that axis.
import type { VestingPosition } from "epoch-drops-off-chain";

import { type BlockState, blockStates } from "./vesting.js";

export interface Timeline {
  /** One state per column, start to end. */
  states: BlockState[];
  /** Share of the schedule elapsed at the position's `now`, 0..1. */
  now: number;
}

export function positionTimeline(p: VestingPosition, cols = 48): Timeline {
  const span = p.endTime - p.startTime;
  const elapsed = span > 0 ? (p.now - p.startTime) / span : 1;
  return {
    states: blockStates(p, cols),
    now: Math.min(1, Math.max(0, elapsed)),
  };
}
