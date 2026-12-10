import { describe, expect, it } from "vitest";

import { resolveConfig } from "./config.js";

describe("resolveConfig", () => {
  it("uses Demeter on preprod when DEMETER_API_KEY is set", () => {
    expect(
      resolveConfig({ CARDANO_NETWORK: "preprod", DEMETER_API_KEY: "k1" }),
    ).toEqual({
      network: "preprod",
      provider: {
        kind: "demeter",
        url: "https://k1.cardano-preprod.blockfrost-m1.demeter.run/api/v0",
      },
      problems: [],
    });
  });

  it("prefers Demeter over Blockfrost and defaults the network to preprod", () => {
    const config = resolveConfig({
      DEMETER_API_KEY: "k1",
      BLOCKFROST_API_KEY: "b",
    });
    expect(config.provider?.kind).toBe("demeter");
    expect(config.problems).toEqual([]);
  });

  it("falls back to Blockfrost when DEMETER_API_KEY is blank", () => {
    expect(
      resolveConfig({ DEMETER_API_KEY: " ", BLOCKFROST_API_KEY: "preprodX" })
        .provider,
    ).toEqual({ kind: "blockfrost", projectId: "preprodX" });
  });

  it("reports a missing provider key and a non-preprod network", () => {
    expect(resolveConfig({ CARDANO_NETWORK: "preview" })).toEqual({
      network: "preprod",
      provider: null,
      problems: [
        'CARDANO_NETWORK is "preview" but this app runs on preprod only; set CARDANO_NETWORK=preprod in .env.',
        "No provider key: set DEMETER_API_KEY (or BLOCKFROST_API_KEY) in .env to submit transactions.",
      ],
    });
  });
});
