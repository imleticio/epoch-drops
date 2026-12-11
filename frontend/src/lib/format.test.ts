import { describe, expect, it } from "vitest";

import { middleTruncate } from "./format.js";

const HASH = "4930631c8aee6e9c77545b31dd00f5446fa80ee6e52f95d5be94016517f498e0";

describe("middleTruncate", () => {
  it("keeps the head and tail around an ellipsis", () => {
    expect(middleTruncate(HASH)).toBe("4930631c8a…17f498e0");
    expect(middleTruncate(HASH, 6, 4)).toBe("493063…98e0");
  });

  it("leaves text that would not get shorter as it is", () => {
    expect(middleTruncate("addr_test1")).toBe("addr_test1");
    // head + ellipsis + tail is as long as the text itself.
    expect(middleTruncate("abcdefghij", 4, 5)).toBe("abcdefghij");
    expect(middleTruncate("abcdefghijk", 4, 5)).toBe("abcd…ghijk");
    expect(middleTruncate("")).toBe("");
  });
});
