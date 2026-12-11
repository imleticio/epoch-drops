import { pubKeyAddress, serializeAddressObj } from "@meshsdk/core";
import { bytesToHex, leafHash, parseCampaignJson } from "epoch-drops-off-chain";
import { describe, expect, it } from "vitest";

import {
  campaignDownload,
  formatIssue,
  issueKeys,
  reviewCsv,
  reviewCsvInput,
} from "./review.js";

const pkhOf = (byte: number) => byte.toString(16).padStart(2, "0").repeat(28);
const addr = (pkh: string, networkId = 0) =>
  serializeAddressObj(pubKeyAddress(pkh), networkId);
const A = pkhOf(0xa0);
const B = pkhOf(0xa1);

describe("reviewCsv", () => {
  it("previews a valid CSV: rows, total, total_leaves and root", () => {
    const review = reviewCsv(
      `address,amount\n${addr(A)},1000\n${addr(B)},2500\n`,
    );
    if (!review.ok) throw new Error(`unexpected issues: ${review.issues}`);
    expect(review.rows.map((r) => [r.line, r.pkh, r.amount])).toEqual([
      [2, A, 1000n],
      [3, B, 2500n],
    ]);
    expect(review.campaign.total).toBe(3500n);
    expect(review.campaign.total_leaves).toBe(2);
    expect(review.campaign.root).toMatch(/^[0-9a-f]{64}$/);
  });

  it("uses the core Merkle format: N = 1 root is the leaf hash", () => {
    const review = reviewCsv(`${addr(A)},7`);
    if (!review.ok) throw new Error("unexpected issues");
    expect(review.campaign.root).toBe(bytesToHex(leafHash(0, A, 7n)));
  });

  it("reports every core CSV error with its line", () => {
    const review = reviewCsv(`address,amount\n${addr(A)},0\n${addr(B)},1.5\n`);
    expect(review).toEqual({
      ok: false,
      issues: [
        { line: 2, message: "amount 0 must be > 0" },
        { line: 3, message: 'amount "1.5" is not an integer' },
      ],
    });
  });

  it("rejects mainnet addresses and merges them with core errors by line", () => {
    const text = `address,amount\n${addr(A, 1)},5\n${addr(B)},-1\n`;
    const review = reviewCsv(text);
    expect(review).toEqual({
      ok: false,
      issues: [
        {
          line: 2,
          message: `${addr(A, 1)} is a mainnet address; this app runs on preprod (addresses start with addr_test1)`,
        },
        { line: 3, message: "amount -1 must be > 0" },
      ],
    });
  });

  it("rejects an empty CSV", () => {
    expect(reviewCsv("")).toEqual({
      ok: false,
      issues: [{ line: 1, message: "the CSV has no rows" }],
    });
  });
});

describe("reviewCsvInput", () => {
  it("is null (empty state, no errors) for empty or whitespace-only input", () => {
    expect(reviewCsvInput("")).toBeNull();
    expect(reviewCsvInput("  \n\t\r\n ")).toBeNull();
  });

  it("reviews any non-blank input like reviewCsv", () => {
    const text = `address,amount\n${addr(A)},0\n`;
    expect(reviewCsvInput(text)).toEqual(reviewCsv(text));
  });
});

describe("issueKeys", () => {
  it("gives identical issues distinct React keys", () => {
    const issue = { line: 2, message: "same" };
    const keys = issueKeys([issue, issue, { message: "same" }]);
    expect(new Set(keys).size).toBe(3);
  });
});

describe("formatIssue", () => {
  it("prefixes the line when there is one", () => {
    expect(formatIssue({ line: 3, message: "bad" })).toBe("line 3: bad");
    expect(formatIssue({ message: "bad" })).toBe("bad");
  });
});

describe("campaignDownload", () => {
  it("names the file after the root and round-trips through the core", () => {
    const review = reviewCsv(`${addr(A)},1\n${addr(B)},2`);
    if (!review.ok) throw new Error("unexpected issues");
    const { fileName, json } = campaignDownload(review.campaign);
    expect(fileName).toBe(
      `epoch-drops-campaign-${review.campaign.root.slice(0, 16)}.json`,
    );
    expect(parseCampaignJson(json).root).toBe(review.campaign.root);
    expect(JSON.parse(json).version).toBe(1);
  });

  it("with the campaign id, is a version 2 file named after the NFT", () => {
    const review = reviewCsv(`${addr(A)},1\n${addr(B)},2`);
    if (!review.ok) throw new Error("unexpected issues");
    const id = {
      policyId: "a1".repeat(28),
      nftName: "b2".repeat(32),
      unit: "a1".repeat(28) + "b2".repeat(32),
      txHash: "c3".repeat(32),
      network: "preprod",
    };
    const { fileName, json } = campaignDownload(review.campaign, id);
    expect(fileName).toBe(`epoch-drops-campaign-${"b2".repeat(8)}.json`);
    const back = parseCampaignJson(json);
    expect(back.root).toBe(review.campaign.root);
    expect(back.id).toEqual(id);
  });
});
