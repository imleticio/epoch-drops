import { describe, expect, it } from "vitest";

import { identicon } from "./identicon.js";

const A =
  "addr_test1qr7fy2wc9h0kmcq3n5d8xg4l6t5u2wazs0j9rekv3p8yh4q6l2tmnc3xj7dl5gq0ur4s8mz6c9nhv2e5kw0fq3swp4lsmwnz";
const B =
  "addr_test1qpm5n66ljgxhywvr2eu4wgtumahtde3uwkmpt2waeu6rmvly26kjqvust2zgv8e64s4eyahsenqffvsfwkugc89g94gqp7qga4";

describe("identicon", () => {
  it("hashes an address to 5x5 dots in palette tones (as the design artboards)", () => {
    expect(identicon(A)).toEqual([".111.", ".111.", "..0..", "10101", ".1.1."]);
    expect(identicon(B)).toEqual(["10101", "..1..", "1...1", ".010.", "11111"]);
  });

  it("is mirrored left to right", () => {
    for (const row of identicon(B)) {
      expect(row).toBe([...row].reverse().join(""));
    }
  });

  it("is deterministic and only uses tones 0-3", () => {
    expect(identicon(A)).toEqual(identicon(A));
    expect(identicon("").join("")).toMatch(/^[.0-3]{25}$/);
  });
});
