import { describe, expect, it } from "vitest";

import { remScale } from "./scale.js";

describe("remScale", () => {
  it("is 1 at the 16px base root font size", () => {
    expect(remScale("16px")).toBe(1);
  });

  it("grows with the root font size on large screens", () => {
    expect(remScale("20px")).toBe(1.25);
    expect(remScale("22px")).toBe(1.375);
  });

  it("falls back to 1 for an unreadable or non-positive size", () => {
    expect(remScale("")).toBe(1);
    expect(remScale("auto")).toBe(1);
    expect(remScale("0px")).toBe(1);
  });
});
