import {
  pubKeyAddress,
  serializeAddressObj,
  stringToHex,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  assetLabel,
  CLAIM_WINDOW_MS,
  DAY_MS,
  defaultSchedule,
  explorerTxUrl,
  feePreview,
  feePreviewText,
  fromDateTimeLocal,
  type RewardTokenOption,
  resolvePlatformAddress,
  toDateTimeLocal,
  VESTING_DEFAULT_MS,
  validateCreateForm,
  walletTokens,
} from "./create.js";

const POLICY_A = "a1".repeat(28);
const POLICY_B = "b2".repeat(28);
const EPOCH = stringToHex("EPOCH");
const PREPROD = serializeAddressObj(pubKeyAddress("c3".repeat(28)), 0);
const MAINNET = serializeAddressObj(pubKeyAddress("c3".repeat(28)), 1);

function utxo(i: number, amount: [string, string][]): UTxO {
  return {
    input: { txHash: "11".repeat(32), outputIndex: i },
    output: {
      address: PREPROD,
      amount: amount.map(([unit, quantity]) => ({ unit, quantity })),
    },
  };
}

const NOW = Date.UTC(2026, 0, 10, 12, 0);

describe("defaultSchedule", () => {
  it("starts now, ends 30 days later, and closes claims 7 days after the end", () => {
    expect(VESTING_DEFAULT_MS).toBe(30 * DAY_MS);
    expect(CLAIM_WINDOW_MS).toBe(7 * DAY_MS);
    expect(defaultSchedule(NOW)).toEqual({
      vestingStart: NOW,
      vestingEnd: NOW + 30 * DAY_MS,
      claimDeadline: NOW + 37 * DAY_MS,
    });
  });
});

describe("date-time inputs", () => {
  it("round-trips a time through the datetime-local format (minute precision)", () => {
    const text = toDateTimeLocal(NOW + 59_999);
    expect(text).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(fromDateTimeLocal(text)).toBe(NOW);
  });

  it("reads an empty or malformed value as NaN", () => {
    expect(fromDateTimeLocal("")).toBeNaN();
    expect(fromDateTimeLocal("tomorrow")).toBeNaN();
  });
});

describe("walletTokens", () => {
  it("sums each native asset across UTxOs, excludes ADA and sorts by label", () => {
    const tokens = walletTokens([
      utxo(0, [
        ["lovelace", "5000000"],
        [POLICY_B + EPOCH, "7"],
      ]),
      utxo(1, [
        ["lovelace", "1000000"],
        [POLICY_B + EPOCH, "3"],
        [POLICY_A, "1"],
      ]),
    ]);
    expect(tokens).toEqual([
      {
        unit: POLICY_A,
        policyId: POLICY_A,
        assetName: "",
        quantity: 1n,
        label: `(no name) · ${POLICY_A.slice(0, 8)}…`,
      },
      {
        unit: POLICY_B + EPOCH,
        policyId: POLICY_B,
        assetName: EPOCH,
        quantity: 10n,
        label: `EPOCH · ${POLICY_B.slice(0, 8)}…`,
      },
    ]);
  });

  it("returns no options for an ADA-only wallet", () => {
    expect(walletTokens([utxo(0, [["lovelace", "5000000"]])])).toEqual([]);
  });
});

describe("assetLabel", () => {
  it("shows a printable ASCII name as text and anything else as hex", () => {
    expect(assetLabel(EPOCH)).toBe("EPOCH");
    expect(assetLabel("00ff")).toBe("00ff");
    expect(assetLabel("")).toBe("(no name)");
  });
});

describe("feePreview", () => {
  it("charges ceil(0.5%) on top of the locked total", () => {
    expect(feePreview(1006n)).toEqual({
      fee: 6n,
      locked: 1006n,
      needed: 1012n,
    });
    expect(feePreview(1000n)).toEqual({
      fee: 5n,
      locked: 1000n,
      needed: 1005n,
    });
  });

  it("reads as 0.5% fee: X tokens to the platform, total locked Y", () => {
    expect(feePreviewText(1006n)).toBe(
      "0.5% fee: 6 tokens to the platform, total locked 1,006",
    );
  });
});

const TOKEN: RewardTokenOption = {
  unit: POLICY_B + EPOCH,
  policyId: POLICY_B,
  assetName: EPOCH,
  quantity: 1012n,
  label: "EPOCH · b2b2b2b2…",
};

function form(over: Partial<Parameters<typeof validateCreateForm>[0]> = {}) {
  return {
    total: 1006n,
    token: TOKEN,
    ...defaultSchedule(NOW),
    now: NOW,
    ...over,
  };
}

describe("validateCreateForm", () => {
  it("accepts the defaults with exactly total + fee in the wallet", () => {
    expect(validateCreateForm(form())).toEqual([]);
  });

  it("requires a reward token", () => {
    expect(validateCreateForm(form({ token: null }))).toEqual([
      "Choose the reward token.",
    ]);
  });

  it("rejects missing dates", () => {
    expect(
      validateCreateForm(
        form({
          vestingStart: Number.NaN,
          vestingEnd: Number.NaN,
          claimDeadline: Number.NaN,
        }),
      ),
    ).toEqual([
      "Set the vesting start.",
      "Set the vesting end.",
      "Set the claim deadline.",
    ]);
  });

  it("rejects a vesting start that is not before the end", () => {
    expect(
      validateCreateForm(form({ vestingStart: NOW + 30 * DAY_MS })),
    ).toEqual(["Vesting start must be before vesting end."]);
  });

  it("rejects a claim deadline that is not after the vesting end", () => {
    expect(
      validateCreateForm(form({ claimDeadline: NOW + 30 * DAY_MS })),
    ).toEqual(["Claim deadline must be after vesting end."]);
  });

  it("rejects a claim deadline in the past", () => {
    expect(
      validateCreateForm(
        form({
          vestingStart: NOW - 3 * DAY_MS,
          vestingEnd: NOW - 2 * DAY_MS,
          claimDeadline: NOW - DAY_MS,
        }),
      ),
    ).toEqual(["Claim deadline must be in the future."]);
  });

  it("rejects a wallet holding less than total + fee of the token", () => {
    expect(
      validateCreateForm(form({ token: { ...TOKEN, quantity: 1011n } })),
    ).toEqual([
      "Your wallet holds 1,011 EPOCH; the campaign needs total + fee = 1,006 + 6 = 1,012.",
    ]);
  });
});

describe("resolvePlatformAddress", () => {
  it("accepts a preprod address (trimmed)", () => {
    expect(resolvePlatformAddress(` ${PREPROD} `)).toEqual({
      ok: true,
      address: PREPROD,
    });
  });

  it("explains a missing value", () => {
    for (const raw of [undefined, "", "  "]) {
      expect(resolvePlatformAddress(raw)).toEqual({
        ok: false,
        error:
          "Create campaign is disabled: PLATFORM_ADDRESS is not set. Add the platform's preprod address (addr_test1…) to .env.",
      });
    }
  });

  it("rejects a mainnet or malformed address", () => {
    for (const raw of [MAINNET, "addr_test1notbech32"]) {
      expect(resolvePlatformAddress(raw)).toEqual({
        ok: false,
        error: `Create campaign is disabled: PLATFORM_ADDRESS "${raw}" is not a preprod address (addr_test1…).`,
      });
    }
  });
});

describe("explorerTxUrl", () => {
  it("links the transaction on Cardanoscan preprod", () => {
    expect(explorerTxUrl("ab".repeat(32))).toBe(
      `https://preprod.cardanoscan.io/transaction/${"ab".repeat(32)}`,
    );
  });
});
