import { pubKeyAddress, serializeAddressObj } from "@meshsdk/core";
import {
  buildCampaign,
  type CampaignId,
  CLAIM_MAX_RETRIES,
  ClaimError,
  type ClaimLookup,
  campaignToJson,
} from "epoch-drops-off-chain";
import { describe, expect, it, vi } from "vitest";

import {
  campaignPolicyProblem,
  claimBlocker,
  claimErrorText,
  claimLinkParams,
  eligibilityText,
  fetchCampaignJson,
  formatUtc,
  loadCampaignJson,
  parseCampaignId,
  parseJsonUrl,
  resolveCampaignId,
  retryText,
  vestingUtxoText,
} from "./claim.js";
import { resolvePlatformAddress } from "./create.js";

const POLICY = "a1".repeat(28);
const NAME = "b2".repeat(32);
const addr = (pkh: string) => serializeAddressObj(pubKeyAddress(pkh), 0);
const CAMPAIGN = buildCampaign(
  [5n, 1_234_567n].map((amount, i) => {
    const pkh = (0xc0 + i).toString(16).repeat(28);
    return { address: addr(pkh), pkh, amount };
  }),
);
const JSON_TEXT = campaignToJson(CAMPAIGN);
const ID: CampaignId = {
  policyId: POLICY,
  nftName: NAME,
  unit: POLICY + NAME,
  txHash: "c3".repeat(32),
  network: "preprod",
};
const JSON_V2 = campaignToJson(CAMPAIGN, ID);

describe("parseCampaignId", () => {
  it("splits a 60-byte NFT unit into policy id and asset name (trimmed, lower-cased)", () => {
    expect(parseCampaignId(` ${(POLICY + NAME).toUpperCase()} `)).toEqual({
      ok: true,
      policyId: POLICY,
      nftName: NAME,
    });
  });

  it("accepts the policy.name form", () => {
    expect(parseCampaignId(`${POLICY}.${NAME}`)).toEqual({
      ok: true,
      policyId: POLICY,
      nftName: NAME,
    });
  });

  it("asks for a value when empty", () => {
    expect(parseCampaignId("  ")).toEqual({
      ok: false,
      error: "Enter the campaign id (the campaign NFT unit).",
    });
  });

  it.each([POLICY, `${POLICY + NAME}00`, `${POLICY}${"zz".repeat(32)}`])(
    "rejects a malformed id: %s",
    (text) => {
      expect(parseCampaignId(text)).toEqual({
        ok: false,
        error:
          "The campaign id must be the campaign NFT unit: 120 hex characters (56 of policy id, 64 of asset name).",
      });
    },
  );
});

describe("loadCampaignJson", () => {
  it("rebuilds the campaign from a proofs file", () => {
    const result = loadCampaignJson(JSON_TEXT);
    expect(result.ok && result.campaign.root).toBe(CAMPAIGN.root);
  });

  it("explains text that is not JSON", () => {
    const result = loadCampaignJson("address,amount");
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(
      /^This is not a campaign JSON file: /,
    );
  });

  it("explains a file whose root does not match its leaves", () => {
    const file = JSON.parse(JSON_TEXT);
    file.root = "00".repeat(32);
    expect(loadCampaignJson(JSON.stringify(file))).toEqual({
      ok: false,
      error:
        "This is not a valid campaign JSON file: Campaign file: root does not match its leaves",
    });
  });
});

describe("loadCampaignJson with the campaign id (version 2)", () => {
  it("keeps the campaign id of a version 2 file", () => {
    const result = loadCampaignJson(JSON_V2);
    expect(result.ok && result.campaign.root).toBe(CAMPAIGN.root);
    expect(result.ok && result.campaign.id).toEqual(ID);
  });

  it("a version 1 file loads without an id", () => {
    const result = loadCampaignJson(JSON_TEXT);
    expect(result.ok && result.campaign.id).toBeUndefined();
  });

  it("explains a malformed campaign id", () => {
    const file = JSON.parse(JSON_V2);
    file.campaign.unit = POLICY;
    expect(loadCampaignJson(JSON.stringify(file))).toEqual({
      ok: false,
      error:
        "This is not a valid campaign JSON file: Campaign file: campaign.unit must be policyId ++ nftName",
    });
  });
});

describe("resolveCampaignId", () => {
  const v2 = loadCampaignJson(JSON_V2);
  const v1 = loadCampaignJson(JSON_TEXT);
  if (!v2.ok || !v1.ok) throw new Error("fixtures must load");

  it("takes the id from a version 2 file and ignores the typed id", () => {
    expect(resolveCampaignId(v2.campaign, "", "preprod")).toEqual({
      ok: true,
      policyId: POLICY,
      nftName: NAME,
      fromFile: true,
    });
    expect(
      resolveCampaignId(v2.campaign, "00".repeat(60), "preprod"),
    ).toMatchObject({ ok: true, policyId: POLICY, fromFile: true });
  });

  it("asks for the id when the file is version 1", () => {
    expect(resolveCampaignId(v1.campaign, "", "preprod")).toEqual({
      ok: false,
      error: "Enter the campaign id (the campaign NFT unit).",
    });
    expect(resolveCampaignId(v1.campaign, POLICY + NAME, "preprod")).toEqual({
      ok: true,
      policyId: POLICY,
      nftName: NAME,
      fromFile: false,
    });
  });

  it("asks for the id when no file is loaded yet", () => {
    expect(resolveCampaignId(null, POLICY + NAME, "preprod")).toMatchObject({
      ok: true,
      fromFile: false,
    });
  });

  it("rejects a file for another network", () => {
    const other = loadCampaignJson(
      campaignToJson(CAMPAIGN, { ...ID, network: "mainnet" }),
    );
    if (!other.ok) throw new Error("fixture must load");
    expect(resolveCampaignId(other.campaign, "", "preprod")).toEqual({
      ok: false,
      error: "This campaign JSON is for mainnet, but this app runs on preprod.",
    });
  });
});

describe("campaignPolicyProblem", () => {
  it("is null when the id's policy is the platform's", () => {
    expect(campaignPolicyProblem(POLICY, POLICY)).toBeNull();
  });

  it("explains a policy the platform parameters do not derive", () => {
    const derived = "d4".repeat(28);
    expect(campaignPolicyProblem(POLICY, derived)).toBe(
      `This campaign (policy ${POLICY}) was not created with this platform: PLATFORM_ADDRESS gives policy ${derived}. Check the campaign id and PLATFORM_ADDRESS in .env.`,
    );
  });
});

describe("parseJsonUrl", () => {
  it("accepts an http(s) URL", () => {
    expect(parseJsonUrl(" https://example.com/c.json ")).toEqual({
      ok: true,
      url: "https://example.com/c.json",
    });
  });

  it.each(["", "example.com/c.json", "ftp://example.com/c.json"])(
    "rejects %j",
    (text) => {
      expect(parseJsonUrl(text)).toEqual({
        ok: false,
        error: "Enter an http(s) URL of the campaign JSON file.",
      });
    },
  );
});

describe("fetchCampaignJson", () => {
  it("returns the body of a successful response", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON_TEXT));
    expect(await fetchCampaignJson("https://x/c.json", fetchFn)).toEqual({
      ok: true,
      text: JSON_TEXT,
    });
    expect(fetchFn).toHaveBeenCalledWith("https://x/c.json");
  });

  it("reports an HTTP error status", async () => {
    const fetchFn = async () => new Response("nope", { status: 404 });
    expect(await fetchCampaignJson("https://x/c.json", fetchFn)).toEqual({
      ok: false,
      error: "Could not download https://x/c.json: HTTP 404",
    });
  });

  it("reports a network or CORS failure", async () => {
    const fetchFn = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await fetchCampaignJson("https://x/c.json", fetchFn)).toEqual({
      ok: false,
      error:
        "Could not download https://x/c.json: Failed to fetch (the server must allow cross-origin requests)",
    });
  });
});

describe("claimLinkParams", () => {
  it("reads the campaign id and JSON URL of a claim link", () => {
    expect(
      claimLinkParams(
        `?campaign=${POLICY}${NAME}&json=https%3A%2F%2Fx%2Fc.json`,
      ),
    ).toEqual({ campaignId: POLICY + NAME, jsonUrl: "https://x/c.json" });
  });

  it("gives empty strings when absent", () => {
    expect(claimLinkParams("")).toEqual({ campaignId: "", jsonUrl: "" });
  });
});

describe("formatUtc", () => {
  it("formats POSIX ms as a UTC date and time", () => {
    expect(formatUtc(Date.UTC(2026, 0, 5, 9, 7))).toBe("2026-01-05 09:07 UTC");
  });
});

const START = Date.UTC(2026, 0, 1, 0, 0);
const END = Date.UTC(2026, 0, 31, 0, 0);
const lookup = (status: "eligible" | "claimed"): ClaimLookup => ({
  status,
  leaf: { ...CAMPAIGN.leaves[1], proof: CAMPAIGN.proofFor(1) },
  vestingStart: START,
  vestingEnd: END,
  claimDeadline: END + 1,
  rewardToken: { policyId: POLICY, assetName: "45504f4348" },
  campaignAddress: "addr_test1x",
  policyId: POLICY,
});

describe("eligibilityText", () => {
  it("states the allocation and the vesting schedule", () => {
    expect(eligibilityText(lookup("eligible"))).toBe(
      "You are eligible for 1,234,567 EPOCH tokens, vesting from 2026-01-01 00:00 UTC to 2026-01-31 00:00 UTC.",
    );
  });

  it("says when the wallet is not in the campaign", () => {
    expect(eligibilityText({ status: "not-listed" })).toBe(
      "This wallet is not in the campaign.",
    );
  });

  it("says when the allocation was already claimed", () => {
    expect(eligibilityText(lookup("claimed"))).toBe(
      "Already claimed: this wallet's 1,234,567 EPOCH tokens were claimed before.",
    );
  });
});

describe("retryText", () => {
  it("shows Retrying… with the retry count", () => {
    expect(retryText({ retry: 2, maxRetries: CLAIM_MAX_RETRIES })).toBe(
      "Retrying… (2 of 3): another claim spent the campaign UTxO first. Sign again when your wallet asks.",
    );
  });
});

describe("claimErrorText", () => {
  it("shows a ClaimError as is", () => {
    expect(
      claimErrorText(
        new ClaimError("not-listed", "This wallet is not in the campaign."),
      ),
    ).toBe("This wallet is not in the campaign.");
  });

  it("prefixes other failures", () => {
    expect(claimErrorText(new Error("boom"))).toBe("Claim failed: boom");
    expect(claimErrorText({ code: 2, info: "declined" })).toBe(
      'Claim failed: {"code":2,"info":"declined"}',
    );
  });
});

describe("vestingUtxoText", () => {
  it("is the output reference txHash#index", () => {
    expect(vestingUtxoText("ab".repeat(32), 1)).toBe(`${"ab".repeat(32)}#1`);
  });
});

describe("claimBlocker", () => {
  const ok = {
    wallet: true,
    provider: true,
    platform: resolvePlatformAddress(addr("b0".repeat(28)), "Claim"),
    campaignId: parseCampaignId(POLICY + NAME),
    campaign: true,
  };

  it("is null when everything needed is present", () => {
    expect(claimBlocker(ok)).toBeNull();
  });

  it.each([
    [{ campaign: false }, "Load the campaign JSON file first."],
    [
      { campaignId: parseCampaignId("") },
      "Enter the campaign id (the campaign NFT unit).",
    ],
    [{ wallet: false }, "Connect a preprod wallet first."],
    [
      { provider: false },
      "Set DEMETER_API_KEY (or BLOCKFROST_API_KEY) in .env to read the chain and submit.",
    ],
    [
      { platform: resolvePlatformAddress("", "Claim") },
      "Claim is disabled: PLATFORM_ADDRESS is not set. Add the platform's preprod address (addr_test1…) to .env.",
    ],
  ])("explains what is missing: %j", (over, message) => {
    expect(claimBlocker({ ...ok, ...over })).toBe(message);
  });
});

describe("resolvePlatformAddress for Claim", () => {
  it("names the disabled feature", () => {
    expect(resolvePlatformAddress("addr1xyz", "Claim")).toEqual({
      ok: false,
      error:
        'Claim is disabled: PLATFORM_ADDRESS "addr1xyz" is not a preprod address (addr_test1…).',
    });
  });
});
