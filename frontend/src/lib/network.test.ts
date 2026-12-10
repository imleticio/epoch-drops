import {
  pubKeyAddress,
  serializeAddressObj,
  serializeRewardAddress,
} from "@meshsdk/core";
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
