import { describe, expect, it } from "vitest";
import { litCount, rampColor, scrollProgress } from "./rail";

describe("scrollProgress", () => {
  it("is 0 at the top and 1 exactly at the bottom of the page", () => {
    expect(scrollProgress(0, 2000, 800)).toBe(0);
    expect(scrollProgress(600, 2000, 800)).toBe(0.5);
    expect(scrollProgress(1200, 2000, 800)).toBe(1);
  });

  it("clamps overscroll at either end", () => {
    expect(scrollProgress(-40, 2000, 800)).toBe(0);
    expect(scrollProgress(1300, 2000, 800)).toBe(1);
  });

  it("is 0 when the page does not scroll", () => {
    expect(scrollProgress(0, 800, 800)).toBe(0);
    expect(scrollProgress(0, 600, 800)).toBe(0);
  });
});

describe("litCount", () => {
  it("lights none at 0 and every dot at 1", () => {
    expect(litCount(160, 0)).toBe(0);
    expect(litCount(160, 1)).toBe(160);
    expect(litCount(48, 1)).toBe(48);
  });

  it("rounds mid values to the nearest dot", () => {
    expect(litCount(160, 0.5)).toBe(80);
    expect(litCount(10, 0.34)).toBe(3);
    expect(litCount(10, 0.35)).toBe(4);
  });

  it("clamps progress below 0 and above 1", () => {
    expect(litCount(10, -0.2)).toBe(0);
    expect(litCount(10, 1.5)).toBe(10);
  });
});

describe("rampColor", () => {
  it("runs amber → danger → violet → cyan", () => {
    expect(rampColor(0)).toBe(
      "color-mix(in srgb, var(--color-amber) 100%, var(--color-danger))",
    );
    expect(rampColor(1)).toBe(
      "color-mix(in srgb, var(--color-violet) 0%, var(--color-cyan))",
    );
  });
});
