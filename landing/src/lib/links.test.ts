import { describe, expect, it } from "vitest";
import {
  APP_FALLBACK_URL,
  ARZIUM_URL,
  DEV_APP_URL,
  GITHUB_URL,
  resolveAppUrl,
  txUrl,
} from "./links";

describe("resolveAppUrl", () => {
  it("uses PUBLIC_APP_URL when it is set", () => {
    expect(resolveAppUrl("https://app.example.test/", false)).toBe(
      "https://app.example.test/",
    );
    expect(resolveAppUrl(" https://app.example.test/ ", true)).toBe(
      "https://app.example.test/",
    );
  });

  it("falls back to the README section on running the app when blank", () => {
    expect(APP_FALLBACK_URL).toBe(`${GITHUB_URL}#frontend`);
    expect(resolveAppUrl(undefined, false)).toBe(APP_FALLBACK_URL);
    expect(resolveAppUrl("   ", false)).toBe(APP_FALLBACK_URL);
  });

  it("falls back to the local web app in dev", () => {
    expect(DEV_APP_URL).toBe("http://localhost:5173");
    expect(resolveAppUrl("", true)).toBe(DEV_APP_URL);
  });
});

describe("ARZIUM_URL", () => {
  it("points to the Arzium site", () => {
    expect(ARZIUM_URL).toBe("https://arzium.com.ar");
  });
});

describe("txUrl", () => {
  it("links a preprod transaction on Cardanoscan", () => {
    expect(txUrl("ab".repeat(32))).toBe(
      `https://preprod.cardanoscan.io/transaction/${"ab".repeat(32)}`,
    );
  });
});
