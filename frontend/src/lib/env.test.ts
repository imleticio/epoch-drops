import { describe, expect, it } from "vitest";

import { PUBLIC_KEYS, resolvePublicEnv } from "./env.js";

describe("resolvePublicEnv", () => {
  it("takes the first non-blank value: process env > frontend/.env > root .env", () => {
    expect(
      resolvePublicEnv([
        { DEMETER_API_KEY: "from-process" },
        { DEMETER_API_KEY: "from-frontend", CARDANO_NETWORK: "preprod" },
        { DEMETER_API_KEY: "from-root", BLOCKFROST_API_KEY: "bf" },
      ]),
    ).toEqual({
      DEMETER_API_KEY: "from-process",
      CARDANO_NETWORK: "preprod",
      BLOCKFROST_API_KEY: "bf",
    });
  });

  it("treats an empty or whitespace-only value as unset and falls through", () => {
    expect(
      resolvePublicEnv([
        { DEMETER_API_KEY: "", CARDANO_NETWORK: "  " },
        { DEMETER_API_KEY: undefined },
        { DEMETER_API_KEY: "root-key", CARDANO_NETWORK: "preprod" },
      ]),
    ).toEqual({ DEMETER_API_KEY: "root-key", CARDANO_NETWORK: "preprod" });
  });

  it("passes the public PLATFORM_ADDRESS through", () => {
    expect(
      resolvePublicEnv([{}, { PLATFORM_ADDRESS: "addr_test1qplatform" }]),
    ).toEqual({ PLATFORM_ADDRESS: "addr_test1qplatform" });
  });

  it("omits keys that are blank everywhere", () => {
    expect(resolvePublicEnv([{ DEMETER_API_KEY: "" }, {}])).toEqual({});
  });

  it("never lets a variable outside the allowlist (e.g. MNEMONIC) reach the define payload", () => {
    const env = resolvePublicEnv([
      { MNEMONIC: "abandon abandon art", DEMETER_API_KEY: "k" },
      { MNEMONIC: "file mnemonic", PRIVATE_KEY: "ed25519_sk1" },
    ]);
    expect(
      Object.keys(env).every((k) => PUBLIC_KEYS.includes(k as never)),
    ).toBe(true);
    expect(env).toEqual({ DEMETER_API_KEY: "k" });
    expect(JSON.stringify(env)).not.toMatch(/MNEMONIC|abandon|PRIVATE_KEY/);
  });
});
