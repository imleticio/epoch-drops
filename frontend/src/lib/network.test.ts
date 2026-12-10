import {
  pubKeyAddress,
  serializeAddressObj,
  serializeRewardAddress,
} from "@meshsdk/core";
import { CsvError, parseCsv } from "epoch-drops-off-chain";
import { describe, expect, it } from "vitest";

import {
  addressNetworkError,
  csvNetworkIssues,
  walletNetworkError,
} from "./network.js";

const PKH = "a0".repeat(28);
const testnet = serializeAddressObj(pubKeyAddress(PKH), 0);
const mainnet = serializeAddressObj(pubKeyAddress(PKH), 1);

describe("addressNetworkError", () => {
  it("accepts a testnet (preprod) address", () => {
    expect(testnet).toMatch(/^addr_test1/);
    expect(addressNetworkError(testnet)).toBeUndefined();
  });

  it("rejects a mainnet payment or stake address with a clear message", () => {
    expect(addressNetworkError(mainnet)).toBe(
      `${mainnet} is a mainnet address; this app runs on preprod (addresses start with addr_test1)`,
    );
    const stake = serializeRewardAddress(PKH, false, 1);
    expect(addressNetworkError(stake)).toMatch(/is a mainnet address/);
  });

  it("rejects an uppercase (bech32 all-caps) mainnet address", () => {
    const upper = mainnet.toUpperCase();
    expect(addressNetworkError(upper)).toBe(
      `${upper} is a mainnet address; this app runs on preprod (addresses start with addr_test1)`,
    );
    expect(addressNetworkError(testnet.toUpperCase())).toBeUndefined();
  });

  it("leaves other malformed text to the CSV parser", () => {
    expect(addressNetworkError("not-an-address")).toBeUndefined();
    expect(addressNetworkError("")).toBeUndefined();
  });
});

describe("csvNetworkIssues", () => {
  it("reports every mainnet line with its 1-based line number", () => {
    const text = `address,amount\r\n${testnet},1\n\n ${mainnet} ,2\n${mainnet},3`;
    expect(csvNetworkIssues(text)).toEqual([
      { line: 4, message: expect.stringMatching(/mainnet address/) },
      { line: 5, message: expect.stringMatching(/mainnet address/) },
    ]);
  });

  it("numbers lines exactly like the core parseCsv (header, blank lines, CRLF)", () => {
    // An all-caps mainnet address is flagged here and rejected by the core,
    // so both report the same row: their line numbers must agree.
    const upper = mainnet.toUpperCase();
    const text = `\r\naddress,amount\r\n\r\n${testnet},1\n\n  \n${upper},2\r\n`;
    const ours = csvNetworkIssues(text).map((i) => i.line);
    let core: number[] = [];
    try {
      parseCsv(text);
    } catch (err) {
      if (!(err instanceof CsvError)) throw err;
      core = err.issues.map((i) => i.line);
    }
    expect(ours).toEqual([7]);
    expect(core).toEqual([7]);
  });

  it("returns nothing for a preprod-only CSV", () => {
    expect(csvNetworkIssues(`address,amount\n${testnet},1\n`)).toEqual([]);
  });
});

describe("walletNetworkError", () => {
  it("accepts a testnet wallet (network id 0)", () => {
    expect(walletNetworkError(0)).toBeUndefined();
  });

  it("rejects a mainnet wallet", () => {
    expect(walletNetworkError(1)).toBe(
      "Your wallet is on mainnet (network id 1). Switch it to preprod and connect again.",
    );
  });
});
