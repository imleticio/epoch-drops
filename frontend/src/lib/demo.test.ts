import { describe, expect, it } from "vitest";

import { resolveCampaignId } from "./claim.js";
import { feePreview, walletTokens } from "./create.js";
import {
  DEMO_CSV,
  DEMO_DELAY_MS,
  DEMO_TOKEN,
  DEMO_WALLET_ADDRESS,
  demoCampaign,
  demoClaimResult,
  demoCreateResult,
  demoLookup,
  demoPositions,
  demoWallet,
  demoWithdraw,
  fakeHex,
  isDemo,
  withDemoToken,
} from "./demo.js";
import { addressNetworkError } from "./network.js";
import { reviewCsv } from "./review.js";
import { releasedPercent } from "./vesting.js";

const NOW = Date.UTC(2026, 11, 11, 12, 0);
const HEX = /^[0-9a-f]+$/;

describe("isDemo", () => {
  it("is on when the search string has a demo key", () => {
    expect(isDemo("?demo")).toBe(true);
    expect(isDemo("?demo=1")).toBe(true);
    expect(isDemo("?campaign=ab&demo")).toBe(true);
    expect(isDemo("demo")).toBe(true);
  });

  it("is off otherwise", () => {
    expect(isDemo("")).toBe(false);
    expect(isDemo("?")).toBe(false);
    expect(isDemo("?campaign=ab")).toBe(false);
    expect(isDemo("?demonstration")).toBe(false);
  });
});

describe("fakeHex", () => {
  it("is deterministic hex of the requested byte length", () => {
    expect(fakeHex("a", 32)).toMatch(HEX);
    expect(fakeHex("a", 32)).toHaveLength(64);
    expect(fakeHex("a", 28)).toHaveLength(56);
    expect(fakeHex("a", 32)).toBe(fakeHex("a", 32));
    expect(fakeHex("a", 32)).not.toBe(fakeHex("b", 32));
  });
});

describe("demo wallet and token", () => {
  it("is a preprod wallet that answers the network guard", async () => {
    const wallet = demoWallet();
    expect(wallet.address).toBe(DEMO_WALLET_ADDRESS);
    expect(addressNetworkError(wallet.address)).toBeUndefined();
    expect(await wallet.api.getNetworkId()).toBe(0);
    expect(await wallet.api.getChangeAddress()).toBe(DEMO_WALLET_ADDRESS);
    expect(await wallet.api.getUtxos()).toEqual([]);
  });

  it("adds the demo reward token once", () => {
    expect(withDemoToken([])).toEqual([DEMO_TOKEN]);
    expect(withDemoToken([DEMO_TOKEN])).toEqual([DEMO_TOKEN]);
    expect(DEMO_TOKEN.unit).toBe(DEMO_TOKEN.policyId + DEMO_TOKEN.assetName);
    expect(DEMO_TOKEN.quantity).toBeGreaterThan(1_000_000n);
    const [real] = walletTokens([
      {
        input: { txHash: "00".repeat(32), outputIndex: 0 },
        output: {
          address: DEMO_WALLET_ADDRESS,
          amount: [{ unit: `${"a1".repeat(28)}41`, quantity: "5" }],
        },
      },
    ]);
    expect(withDemoToken([real])).toEqual([real, DEMO_TOKEN]);
  });
});

describe("demoCreateResult", () => {
  it("is a plausible Create result for the campaign", () => {
    const r = demoCreateResult({ root: "ab".repeat(32), total: 10_000n }, NOW);
    expect(r.txHash).toMatch(HEX);
    expect(r.txHash).toHaveLength(64);
    expect(r.policyId).toHaveLength(56);
    expect(r.nftName).toHaveLength(64);
    expect(r.unit).toBe(r.policyId + r.nftName);
    expect(r.campaignAddress).toMatch(/^addr_test1/);
    expect(r.fee).toBe(feePreview(10_000n).fee);
    expect(r.validUntil).toBeGreaterThan(NOW);
  });
});

describe("demo claim", () => {
  it("offers a sample preprod campaign with a campaign id", () => {
    const c = demoCampaign();
    expect(c.total_leaves).toBeGreaterThan(1);
    expect(c.id?.network).toBe("preprod");
    expect(c.id?.unit).toBe(`${c.id?.policyId}${c.id?.nftName}`);
    expect(resolveCampaignId(c, "", "preprod").ok).toBe(true);
    expect(c.proofForAddress(DEMO_WALLET_ADDRESS)).toBeDefined();
  });

  it("finds any claimer eligible, then claims the leaf amount", () => {
    const c = demoCampaign();
    const lookup = demoLookup(c, NOW);
    expect(lookup.status).toBe("eligible");
    if (lookup.status === "not-listed") throw new Error("unreachable");
    expect(lookup.leaf.amount).toBeGreaterThan(0n);
    expect(lookup.vestingStart).toBeLessThan(lookup.vestingEnd);
    expect(lookup.rewardToken).toEqual({
      policyId: DEMO_TOKEN.policyId,
      assetName: DEMO_TOKEN.assetName,
    });

    const r = demoClaimResult(lookup, NOW);
    expect(r.txHash).toHaveLength(64);
    expect(r.amount).toBe(lookup.leaf.amount);
    expect(r.index).toBe(lookup.leaf.index);
    expect(r.vestingAddress).toMatch(/^addr_test1/);
    expect(r.vestingStart).toBe(lookup.vestingStart);
    expect(r.vestingEnd).toBe(lookup.vestingEnd);
    expect(r.retries).toBe(0);
  });
});

describe("demo vesting", () => {
  it("lists a part-released position with something to withdraw", () => {
    const [p] = demoPositions(NOW);
    expect(p.now).toBe(NOW);
    expect(p.startTime).toBeLessThan(NOW);
    expect(p.endTime).toBeGreaterThan(NOW);
    expect(p.ref).toBe(`${p.utxo.input.txHash}#${p.utxo.input.outputIndex}`);
    expect(p.unit).toBe(DEMO_TOKEN.unit);
    expect(p.locked).toBe(p.total - p.withdrawn);
    expect(p.withdrawable).toBe(p.vested - p.withdrawn);
    expect(p.withdrawable).toBeGreaterThan(0n);
    expect(releasedPercent(p)).toBeGreaterThan(0);
    expect(releasedPercent(p)).toBeLessThan(100);
  });

  it("withdraws what was released and leaves the rest locked", () => {
    const [p] = demoPositions(NOW);
    const { result, position } = demoWithdraw(p);
    expect(result.txHash).toHaveLength(64);
    expect(result.unit).toBe(p.unit);
    expect(result.withdrawn).toBe(p.withdrawable);
    expect(result.remaining).toBe(p.locked - p.withdrawable);
    expect(result.position).toBe(p);
    expect(position.ref).toBe(`${result.txHash}#0`);
    expect(position.withdrawn).toBe(p.withdrawn + p.withdrawable);
    expect(position.locked).toBe(result.remaining);
    expect(position.withdrawable).toBe(0n);
  });

  it("waits long enough to see the busy state", () => {
    expect(DEMO_DELAY_MS).toBeGreaterThanOrEqual(2000);
  });
});

describe("DEMO_CSV", () => {
  it("is a valid 10-row preprod campaign", () => {
    const review = reviewCsv(DEMO_CSV);
    if (!review.ok) throw new Error(JSON.stringify(review.issues));
    expect(review.rows).toHaveLength(10);
    expect(review.campaign.total_leaves).toBe(10);
    expect(review.campaign.total).toBe(22_900n);
    expect(DEMO_CSV.startsWith("address,amount\n")).toBe(true);
  });
});
