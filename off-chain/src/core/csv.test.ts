import {
  pubKeyAddress,
  scriptAddress,
  serializeAddressObj,
  serializeRewardAddress,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { CsvError, MAX_ROWS, parseCsv, paymentKeyHash } from "./csv.js";

// Real bech32 testnet (preprod) addresses, built deterministically from fixed
// key hashes with MeshJS.
const TESTNET = 0;
const pkhOf = (byte: number) => byte.toString(16).padStart(2, "0").repeat(28);
const keyAddr = (pkh: string, stake?: string) =>
  serializeAddressObj(pubKeyAddress(pkh, stake), TESTNET);
const scriptAddr = (hash: string) =>
  serializeAddressObj(scriptAddress(hash), TESTNET);

const A = pkhOf(0xa0);
const B = pkhOf(0xa1);
const STAKE = pkhOf(0x5e);

/** Runs `parseCsv` and returns the CsvError it throws (fails if it does not). */
function issuesOf(text: string) {
  try {
    parseCsv(text);
  } catch (err) {
    expect(err).toBeInstanceOf(CsvError);
    return (err as CsvError).issues;
  }
  throw new Error("parseCsv did not reject the CSV");
}

describe("paymentKeyHash", () => {
  it("extracts the 28-byte payment key hash from base and enterprise addresses", () => {
    expect(keyAddr(A, STAKE)).toMatch(/^addr_test1q/);
    expect(keyAddr(A)).toMatch(/^addr_test1v/);
    expect(paymentKeyHash(keyAddr(A, STAKE))).toBe(A);
    expect(paymentKeyHash(keyAddr(A))).toBe(A);
  });

  it("rejects a script address", () => {
    expect(scriptAddr(A)).toMatch(/^addr_test1w/);
    expect(() => paymentKeyHash(scriptAddr(A))).toThrow(/script address/);
  });

  it("rejects a stake (reward) address and malformed text", () => {
    const reward = serializeRewardAddress(STAKE, false, TESTNET);
    expect(reward).toMatch(/^stake_test1/);
    expect(() => paymentKeyHash(reward)).toThrow(/not a payment address/);
    expect(() => paymentKeyHash("not-an-address")).toThrow(
      /not a payment address/,
    );
  });
});

describe("parseCsv", () => {
  it("parses a valid CSV with a header, CRLF, blank lines and spaces", () => {
    const text = `address,amount\r\n${keyAddr(A, STAKE)}, 1000\r\n\r\n ${keyAddr(B)} ,2500\r\n`;
    expect(parseCsv(text)).toEqual([
      { line: 2, address: keyAddr(A, STAKE), pkh: A, amount: 1000n },
      { line: 4, address: keyAddr(B), pkh: B, amount: 2500n },
    ]);
  });

  it("parses a CSV without a header and keeps amounts beyond 2^53 exact", () => {
    const big = (1n << 128n) - 1n;
    expect(parseCsv(`${keyAddr(A)},${big}`)).toEqual([
      { line: 1, address: keyAddr(A), pkh: A, amount: big },
    ]);
  });

  it("rejects a script address and reports its line", () => {
    const issues = issuesOf(
      `address,amount\n${keyAddr(A)},1\n${scriptAddr(B)},2\n`,
    );
    expect(issues).toEqual([
      { line: 3, message: expect.stringMatching(/script address/) },
    ]);
  });

  it("rejects a duplicate payment key hash and reports both lines", () => {
    // Same payment key, different stake part and amount: one beneficiary listed twice.
    const issues = issuesOf(
      `${keyAddr(A)},1\n${keyAddr(B)},2\n${keyAddr(A, STAKE)},3\n`,
    );
    expect(issues).toEqual([
      {
        line: 3,
        message: "duplicate beneficiary: same wallet (payment key) as line 1",
      },
    ]);
  });

  it("names the duplicate in user terms, not by raw key hash", () => {
    const issues = issuesOf(
      `address,amount\n${keyAddr(A)},1\n${keyAddr(A)},1\n`,
    );
    expect(issues).toEqual([
      {
        line: 3,
        message: "duplicate beneficiary: same wallet (payment key) as line 2",
      },
    ]);
    expect(issues[0].message).not.toContain(A);
  });

  it("t06 rejects a zero amount", () => {
    expect(issuesOf(`${keyAddr(A)},1\n${keyAddr(B)},0`)).toEqual([
      { line: 2, message: expect.stringMatching(/must be > 0/) },
    ]);
  });

  it("t06 rejects a negative amount", () => {
    expect(issuesOf(`${keyAddr(A)},-5`)).toEqual([
      { line: 1, message: expect.stringMatching(/must be > 0/) },
    ]);
  });

  it.each(["1.5", "1e3", "abc", "", "0x10", "1 000"])(
    "rejects the non-integer amount %j",
    (amount) => {
      expect(issuesOf(`address,amount\n${keyAddr(A)},${amount}`)).toEqual([
        { line: 2, message: expect.stringMatching(/not an integer/) },
      ]);
    },
  );

  it("rejects an amount that does not fit in 16 bytes", () => {
    expect(issuesOf(`${keyAddr(A)},${1n << 128n}`)).toEqual([
      { line: 1, message: expect.stringMatching(/16 bytes/) },
    ]);
  });

  it("rejects a row without exactly two columns", () => {
    expect(issuesOf(`${keyAddr(A)},1,2\n${keyAddr(B)}`)).toEqual([
      { line: 1, message: expect.stringMatching(/2 columns/) },
      { line: 2, message: expect.stringMatching(/2 columns/) },
    ]);
  });

  it("reports every bad line, not only the first", () => {
    const text = [
      `${keyAddr(A)},1`,
      `${scriptAddr(B)},1`,
      `${keyAddr(B)},0`,
      `${keyAddr(A)},2`,
    ].join("\n");
    expect(issuesOf(text).map((i) => i.line)).toEqual([2, 3, 4]);
  });

  it("rejects an empty CSV", () => {
    expect(issuesOf("address,amount\n\n")).toEqual([
      { line: 1, message: expect.stringMatching(/no rows/) },
    ]);
  });

  it("the error message names the offending line", () => {
    expect(() => parseCsv(`${keyAddr(A)},1\n${keyAddr(B)},0`)).toThrow(
      /line 2/,
    );
  });

  describe("row limit", () => {
    const rows = (n: number) =>
      Array.from(
        { length: n },
        (_, i) => `${keyAddr(i.toString(16).padStart(56, "0"))},1`,
      );

    it(`accepts exactly ${MAX_ROWS} rows`, () => {
      expect(MAX_ROWS).toBe(4096);
      expect(
        parseCsv(["address,amount", ...rows(MAX_ROWS)].join("\n")),
      ).toHaveLength(4096);
    });

    it("t12 rejects more than 4096 rows and reports the first extra line", () => {
      const issues = issuesOf(
        ["address,amount", ...rows(MAX_ROWS + 1)].join("\n"),
      );
      expect(issues).toEqual([
        { line: 4098, message: expect.stringMatching(/more than 4096 rows/) },
      ]);
    });
  });
});
