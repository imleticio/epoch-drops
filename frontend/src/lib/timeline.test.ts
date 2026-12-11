import type { VestingPosition } from "epoch-drops-off-chain";
import { describe, expect, it } from "vitest";

import { positionTimeline } from "./timeline.js";

const START = Date.UTC(2026, 11, 1);
const END = Date.UTC(2026, 11, 31);

const position = (over: Partial<VestingPosition>): VestingPosition =>
  ({
    total: 1_000n,
    startTime: START,
    endTime: END,
    now: START + (END - START) / 2,
    vested: 500n,
    withdrawn: 100n,
    locked: 900n,
    withdrawable: 400n,
    ...over,
  }) as VestingPosition;

const count = (states: string[], s: string) =>
  states.filter((x) => x === s).length;

describe("positionTimeline", () => {
  it("splits the columns by withdrawn, available and locked, and marks now", () => {
    const t = positionTimeline(position({}), 10);
    expect(t.states).toEqual([
      "withdrawn",
      "available",
      "available",
      "available",
      "available",
      "locked",
      "locked",
      "locked",
      "locked",
      "locked",
    ]);
    expect(t.now).toBe(0.5);
  });

  it("is all locked with now at 0 before the start", () => {
    const t = positionTimeline(
      position({ now: START - 60_000, vested: 0n, withdrawn: 0n }),
      8,
    );
    expect(t.states).toEqual(Array(8).fill("locked"));
    expect(t.now).toBe(0);
  });

  it("has nothing locked with now at 1 after the end", () => {
    const t = positionTimeline(
      position({ now: END + 60_000, vested: 1_000n, withdrawn: 250n }),
      8,
    );
    expect(count(t.states, "locked")).toBe(0);
    expect(count(t.states, "withdrawn")).toBe(2);
    expect(count(t.states, "available")).toBe(6);
    expect(t.now).toBe(1);
  });

  it("is all withdrawn once everything was withdrawn", () => {
    const t = positionTimeline(
      position({ now: END, vested: 1_000n, withdrawn: 1_000n }),
      8,
    );
    expect(t.states).toEqual(Array(8).fill("withdrawn"));
    expect(t.now).toBe(1);
  });
});
