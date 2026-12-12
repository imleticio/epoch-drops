import { pubKeyAddress, serializeAddressObj } from "@meshsdk/core";
import {
  buildCampaign,
  type CampaignId,
  CloseError,
  type CloseLookup,
  campaignToJson,
} from "epoch-drops-off-chain";
import { describe, expect, it } from "vitest";

import { loadCampaignJson } from "./claim.js";
import {
  CLOSE_DEMO_TEXT,
  closeBlocker,
  closeErrorText,
  closeState,
  deadlineText,
  formatAda,
  remainingText,
  resolveCloseCampaignId,
} from "./close.js";
import { resolvePlatformAddress } from "./create.js";

const POLICY = "a1".repeat(28);
const NAME = "b2".repeat(32);
const addr = (pkh: string) => serializeAddressObj(pubKeyAddress(pkh), 0);
const CAMPAIGN = buildCampaign([
  { address: addr("c0".repeat(28)), pkh: "c0".repeat(28), amount: 5n },
]);
const ID: CampaignId = {
  policyId: POLICY,
  nftName: NAME,
  unit: POLICY + NAME,
  txHash: "c3".repeat(32),
  network: "preprod",
};
const DEADLINE = Date.UTC(2026, 0, 5, 9, 7);
const HOUR = 3_600_000;

type Found = Extract<CloseLookup, { status: "found" }>;
const found = (over: Partial<Found> = {}): Found => ({
  status: "found",
  owner: "0f".repeat(28),
  isOwner: true,
  remaining: 1_234_567n,
  lovelace: 3_500_000n,
  rewardToken: { policyId: POLICY, assetName: "45504f4348" },
  claimDeadline: DEADLINE,
  campaignAddress: "addr_test1x",
  policyId: POLICY,
  utxoRef: `${"44".repeat(32)}#0`,
  ...over,
});

describe("resolveCloseCampaignId", () => {
  it("takes the id from a version 2 campaign JSON", () => {
    const v2 = loadCampaignJson(campaignToJson(CAMPAIGN, ID));
    if (!v2.ok) throw new Error("fixture must load");
    expect(resolveCloseCampaignId(v2.campaign, "", "preprod")).toEqual({
      ok: true,
      policyId: POLICY,
      nftName: NAME,
      fromFile: true,
    });
  });

  it("takes a typed id when no file is loaded", () => {
    expect(resolveCloseCampaignId(null, POLICY + NAME, "preprod")).toEqual({
      ok: true,
      policyId: POLICY,
      nftName: NAME,
      fromFile: false,
    });
  });

  it("asks for the JSON or the id when neither is given", () => {
    expect(resolveCloseCampaignId(null, " ", "preprod")).toEqual({
      ok: false,
      error:
        "Load the campaign JSON (saved after Create) or enter the campaign id.",
    });
  });

  it("explains a malformed id", () => {
    expect(resolveCloseCampaignId(null, POLICY, "preprod")).toEqual({
      ok: false,
      error:
        "The campaign id must be the campaign NFT unit: 120 hex characters (56 of policy id, 64 of asset name).",
    });
  });
});

describe("closeBlocker", () => {
  const ok = {
    demo: false,
    wallet: true,
    provider: true,
    platform: resolvePlatformAddress(addr("b0".repeat(28)), "Close"),
    campaignId: resolveCloseCampaignId(null, POLICY + NAME, "preprod"),
  };

  it("is null when everything needed is present", () => {
    expect(closeBlocker(ok)).toBeNull();
  });

  it.each([
    [{ demo: true }, CLOSE_DEMO_TEXT],
    [
      { campaignId: resolveCloseCampaignId(null, "", "preprod") },
      "Load the campaign JSON (saved after Create) or enter the campaign id.",
    ],
    [{ wallet: false }, "Connect the owner's preprod wallet first."],
    [
      { provider: false },
      "Set DEMETER_API_KEY (or BLOCKFROST_API_KEY) in .env to read the chain and submit.",
    ],
    [
      { platform: resolvePlatformAddress("", "Close") },
      "Close is disabled: PLATFORM_ADDRESS is not set. Add the platform's preprod address (addr_test1…) to .env.",
    ],
  ])("explains what is missing: %j", (over, message) => {
    expect(closeBlocker({ ...ok, ...over })).toBe(message);
  });

  it("says demo mode does not simulate Close", () => {
    expect(CLOSE_DEMO_TEXT).toBe(
      "Close is not simulated in demo mode: open the app without ?demo to close a campaign on preprod.",
    );
  });
});

describe("deadlineText", () => {
  it("counts down before the deadline and says when it can close", () => {
    expect(deadlineText(DEADLINE, DEADLINE - (26 * HOUR + 5 * 60_000))).toBe(
      "Claims stay open for 1d 02h more: the campaign can be closed after 2026-01-05 09:07 UTC.",
    );
  });

  it("is still open at the deadline itself", () => {
    expect(deadlineText(DEADLINE, DEADLINE)).toBe(
      "Claims stay open for 0h 00m more: the campaign can be closed after 2026-01-05 09:07 UTC.",
    );
  });

  it("says the campaign can be closed after the deadline", () => {
    expect(deadlineText(DEADLINE, DEADLINE + 1)).toBe(
      "The claim deadline passed on 2026-01-05 09:07 UTC: the campaign can be closed.",
    );
  });
});

describe("formatAda", () => {
  it.each([
    [3_500_000n, "3.5"],
    [2_000_000n, "2"],
    [1_234_567_891n, "1,234.567891"],
    [1n, "0.000001"],
  ])("formats %s lovelace as %s ADA", (lovelace, text) => {
    expect(formatAda(lovelace)).toBe(text);
  });
});

describe("remainingText", () => {
  it("states what a Close returns", () => {
    expect(remainingText(found())).toBe(
      "1,234,567 EPOCH tokens and 3.5 ADA go back to the owner.",
    );
  });
});

describe("closeState", () => {
  it("allows the owner to close after the deadline", () => {
    expect(closeState(found(), DEADLINE + 1)).toEqual({
      canClose: true,
      message:
        "The claim deadline passed on 2026-01-05 09:07 UTC: the campaign can be closed.",
    });
  });

  it("says when a campaign is not found (already closed or wrong id)", () => {
    expect(closeState({ status: "not-found" }, DEADLINE + 1)).toEqual({
      canClose: false,
      message:
        "Campaign not found: no UTxO at the campaign address holds its NFT. It is already closed, or the campaign id is wrong.",
    });
  });

  it("refuses a wallet that is not the owner", () => {
    expect(closeState(found({ isOwner: false }), DEADLINE + 1)).toEqual({
      canClose: false,
      message:
        "This wallet is not the campaign owner: only the wallet that created the campaign can close it.",
    });
  });

  it("refuses before the deadline with the countdown", () => {
    expect(closeState(found(), DEADLINE - HOUR)).toEqual({
      canClose: false,
      message:
        "Claims stay open for 1h 00m more: the campaign can be closed after 2026-01-05 09:07 UTC.",
    });
  });
});

describe("closeErrorText", () => {
  it("shows a CloseError as is", () => {
    expect(closeErrorText(new CloseError("not-owner", "Only the owner."))).toBe(
      "Only the owner.",
    );
  });

  it("prefixes other failures", () => {
    expect(closeErrorText(new Error("boom"))).toBe("Close failed: boom");
    expect(closeErrorText({ code: 2, info: "declined" })).toBe(
      'Close failed: {"code":2,"info":"declined"}',
    );
  });
});
