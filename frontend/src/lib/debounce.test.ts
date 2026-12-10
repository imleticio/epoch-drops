import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { debounce } from "./debounce.js";

describe("debounce", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("calls once with the last value after the quiet period", () => {
    const fn = vi.fn();
    const d = debounce(fn, 250);
    d.call("a");
    vi.advanceTimersByTime(200);
    d.call("ab");
    vi.advanceTimersByTime(249);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith("ab");
  });

  it("cancel drops the pending call", () => {
    const fn = vi.fn();
    const d = debounce(fn, 250);
    d.call("a");
    d.cancel();
    vi.runAllTimers();
    expect(fn).not.toHaveBeenCalled();
  });
});
