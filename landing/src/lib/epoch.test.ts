import { describe, expect, it } from "vitest";
import { formatLeft, preprodEpoch, railDots } from "./epoch";

const DAY = 864e5;
const EPOCH_4 = Date.UTC(2022, 5, 21);

describe("preprodEpoch", () => {
  it("starts epoch 4 on 2022-06-21 UTC with the whole epoch left", () => {
    expect(preprodEpoch(EPOCH_4)).toEqual({
      epoch: 4,
      progress: 0,
      leftMs: 5 * DAY,
    });
  });

  it("moves to the next epoch every 5 days", () => {
    const now = EPOCH_4 + 5 * DAY + DAY / 2;
    expect(preprodEpoch(now)).toEqual({
      epoch: 5,
      progress: 0.1,
      leftMs: 4.5 * DAY,
    });
  });
});

describe("formatLeft", () => {
  it("shows days, hours and zero-padded minutes", () => {
    expect(formatLeft(4 * DAY + 12 * 36e5 + 6 * 6e4)).toBe("4d 12h 06m");
    expect(formatLeft(59 * 6e4 + 59e3)).toBe("0d 0h 59m");
  });
});

describe("railDots", () => {
  it("lights the dots before the epoch's progress and marks the next one", () => {
    const dots = railDots(10, 0.35);
    expect(dots.map((d) => d.state)).toEqual([
      "lit",
      "lit",
      "lit",
      "now",
      "off",
      "off",
      "off",
      "off",
      "off",
      "off",
    ]);
    expect(dots[9].color).toBeUndefined();
  });

  it("ramps amber → danger → violet → cyan along the rail", () => {
    const dots = railDots(4, 1);
    expect(dots[0].color).toBe(
      "color-mix(in srgb, var(--color-amber) 100%, var(--color-danger))",
    );
    expect(dots[3].color).toBe(
      "color-mix(in srgb, var(--color-violet) 0%, var(--color-cyan))",
    );
  });

  it("marks the first dot at the start of an epoch", () => {
    expect(railDots(3, 0).map((d) => d.state)).toEqual(["now", "off", "off"]);
  });
});
