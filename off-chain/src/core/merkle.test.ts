import { readFileSync } from "node:fs";
import {
  pubKeyAddress,
  scriptAddress,
  serializeAddressObj,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { parseCsv } from "./csv.js";
import { bytesToHex, hexToBytes, leafHash, verifyProof } from "./encoding.js";
import {
  buildCampaign,
  type CampaignId,
  campaignToJson,
  parseCampaignJson,
  withCampaignId,
} from "./merkle.js";

// Golden vectors shared with the Aiken side (#3): spec/test-vectors.json is the single source.
const vectors = JSON.parse(
  readFileSync(
    new URL("../../../spec/test-vectors.json", import.meta.url),
    "utf8",
  ),
);
type LeafVector = {
  index: number;
  beneficiary: string;
  amount: number;
  leaf: string;
  proof: string[];
};
type TreeVector = {
  name: string;
  total_leaves: number;
  depth: number;
  leaves: LeafVector[];
  root: string;
};
const trees: TreeVector[] = Object.entries(
  vectors.merkle.trees as Record<string, Omit<TreeVector, "name">>,
).map(([name, t]) => ({ name, ...t }));
const treeNamed = (name: string) => trees.find((t) => t.name === name)!;
const aliasLeaf: {
  tree: string;
  index: number;
  alias_of: number;
  beneficiary: string;
  amount: number;
  leaf: string;
} = vectors.merkle.alias_leaf;

const TESTNET = 0;
const keyAddr = (pkh: string, stake?: string) =>
  serializeAddressObj(pubKeyAddress(pkh, stake), TESTNET);
const pkhOfIndex = (i: number) => i.toString(16).padStart(56, "0");

/** The CSV a creator would upload for a golden-vector tree. */
const csvOf = (tree: TreeVector) =>
  [
    "address,amount",
    ...tree.leaves.map((l) => `${keyAddr(l.beneficiary)},${l.amount}`),
  ].join("\n");

const verifies = (c: ReturnType<typeof buildCampaign>, index: number) => {
  const leaf = c.leaves[index];
  return verifyProof(
    leafHash(index, leaf.pkh, leaf.amount),
    index,
    c.proofFor(index).map(hexToBytes),
    hexToBytes(c.root),
  );
};

describe("buildCampaign from a CSV matches the golden vectors", () => {
  describe.each(trees)("$name", (tree) => {
    const campaign = buildCampaign(parseCsv(csvOf(tree)));

    it("has the golden root, total_leaves and total", () => {
      expect(campaign.root).toBe(tree.root);
      expect(campaign.total_leaves).toBe(tree.total_leaves);
      expect(campaign.depth).toBe(tree.depth);
      expect(campaign.total).toBe(
        tree.leaves.reduce((s, l) => s + BigInt(l.amount), 0n),
      );
    });

    it("t04 has the golden leaf hashes and proofs, of ceil(log2(N)) siblings", () => {
      for (const l of tree.leaves) {
        expect(campaign.leaves[l.index].leafHash).toBe(l.leaf);
        expect(campaign.proofFor(l.index)).toEqual(l.proof);
        expect(campaign.proofFor(l.index)).toHaveLength(tree.depth);
      }
    });
  });

  it("N = 1: empty proof and root = leaf hash", () => {
    const campaign = buildCampaign(parseCsv(csvOf(treeNamed("n1"))));
    expect(campaign.total_leaves).toBe(1);
    expect(campaign.proofFor(0)).toEqual([]);
    expect(campaign.root).toBe(campaign.leaves[0].leafHash);
    expect(campaign.total).toBe(1000n);
  });

  it("N = 5: proofs of 3 siblings, total 15000", () => {
    const campaign = buildCampaign(parseCsv(csvOf(treeNamed("n5"))));
    expect(campaign.total).toBe(15000n);
    for (let i = 0; i < 5; i++) {
      expect(campaign.proofFor(i)).toHaveLength(3);
      expect(verifies(campaign, i)).toBe(true);
    }
  });

  it("t05 alias index does not verify: proofFor(5) with N = 5 is out of range", () => {
    const campaign = buildCampaign(parseCsv(csvOf(treeNamed(aliasLeaf.tree))));
    expect(campaign.total_leaves).toBe(aliasLeaf.index);
    expect(() => campaign.proofFor(aliasLeaf.index)).toThrow(/out of range/);
    expect(() => campaign.proofFor(-1)).toThrow(/out of range/);
    const original = campaign.leaves[aliasLeaf.alias_of];
    expect(original.pkh).toBe(aliasLeaf.beneficiary);
    expect(original.amount).toBe(BigInt(aliasLeaf.amount));
    const alias = leafHash(aliasLeaf.index, original.pkh, original.amount);
    expect(bytesToHex(alias)).toBe(aliasLeaf.leaf);
    expect(
      verifyProof(
        alias,
        aliasLeaf.index,
        campaign.proofFor(aliasLeaf.alias_of).map(hexToBytes),
        hexToBytes(campaign.root),
      ),
    ).toBe(false);
  });
});

describe("N = 4096", () => {
  const csv = [
    "address,amount",
    ...Array.from(
      { length: 4096 },
      (_, i) => `${keyAddr(pkhOfIndex(i))},${i + 1}`,
    ),
  ].join("\n");
  const campaign = buildCampaign(parseCsv(csv));

  it("t04 has depth 12: every proof has 12 siblings and verifies", () => {
    expect(campaign.total_leaves).toBe(4096);
    expect(campaign.depth).toBe(12);
    expect(campaign.total).toBe((4096n * 4097n) / 2n);
    for (const i of [0, 1, 2047, 2048, 4094, 4095]) {
      expect(campaign.proofFor(i)).toHaveLength(12);
      expect(verifies(campaign, i)).toBe(true);
    }
  });

  it("serialises every leaf with its proof and round-trips", () => {
    const back = parseCampaignJson(campaignToJson(campaign));
    expect(back.root).toBe(campaign.root);
    expect(back.proofFor(4095)).toEqual(campaign.proofFor(4095));
  });
});

describe("buildCampaign input checks", () => {
  it("rejects an empty list and more than 4096 leaves", () => {
    expect(() => buildCampaign([])).toThrow(/at least one/);
    const row = {
      address: keyAddr(pkhOfIndex(0)),
      pkh: pkhOfIndex(0),
      amount: 1n,
    };
    expect(() =>
      buildCampaign(Array.from({ length: 4097 }, () => row)),
    ).toThrow(/4096/);
  });

  it("t06 rejects a zero amount", () => {
    expect(() =>
      buildCampaign([
        { address: keyAddr(pkhOfIndex(0)), pkh: pkhOfIndex(0), amount: 0n },
      ]),
    ).toThrow(/> 0/);
  });

  it("rejects duplicate key hashes", () => {
    const row = {
      address: keyAddr(pkhOfIndex(0)),
      pkh: pkhOfIndex(0),
      amount: 1n,
    };
    expect(() => buildCampaign([row, row])).toThrow(/duplicate/);
  });
});

describe("campaign JSON and lookup by address", () => {
  const tree = treeNamed("n4");
  const campaign = buildCampaign(parseCsv(csvOf(tree)));
  const json = campaignToJson(campaign);

  it("serialises leaves and proofs with amounts as decimal strings", () => {
    const parsed = JSON.parse(json);
    expect(parsed).toMatchObject({
      version: 1,
      root: tree.root,
      total_leaves: 4,
      depth: 2,
      total: tree.leaves.reduce((s, l) => s + BigInt(l.amount), 0n).toString(),
    });
    expect(parsed.leaves).toEqual(
      tree.leaves.map((l) => ({
        index: l.index,
        address: keyAddr(l.beneficiary),
        pkh: l.beneficiary,
        amount: String(l.amount),
        leaf_hash: l.leaf,
        proof: l.proof,
      })),
    );
  });

  it("round-trips through parseCampaignJson", () => {
    const back = parseCampaignJson(json);
    expect(back.root).toBe(campaign.root);
    expect(back.total).toBe(campaign.total);
    expect(back.leaves).toEqual(campaign.leaves);
  });

  it("finds a proof by the CSV address", () => {
    const back = parseCampaignJson(json);
    const l = tree.leaves[3];
    expect(back.proofForAddress(keyAddr(l.beneficiary))).toEqual({
      index: 3,
      address: keyAddr(l.beneficiary),
      pkh: l.beneficiary,
      amount: BigInt(l.amount),
      leafHash: l.leaf,
      proof: l.proof,
    });
  });

  it("finds a proof by a wallet address with the same payment key and another stake key", () => {
    const l = tree.leaves[1];
    const wallet = keyAddr(l.beneficiary, "5e".repeat(28));
    expect(campaign.proofForAddress(wallet)?.index).toBe(1);
  });

  it("returns undefined for an address that is not listed", () => {
    expect(campaign.proofForAddress(keyAddr("ee".repeat(28)))).toBeUndefined();
  });

  it("throws for a script address", () => {
    const addr = serializeAddressObj(
      scriptAddress(tree.leaves[0].beneficiary),
      TESTNET,
    );
    expect(() => campaign.proofForAddress(addr)).toThrow(/script address/);
  });

  it("rejects a JSON file whose root does not match its leaves", () => {
    const tampered = JSON.parse(json);
    tampered.leaves[0].amount = "999999";
    expect(() => parseCampaignJson(JSON.stringify(tampered))).toThrow(/root/);
  });

  it("rejects a JSON file whose total does not match its leaves", () => {
    const tampered = JSON.parse(json);
    tampered.total = "1";
    expect(() => parseCampaignJson(JSON.stringify(tampered))).toThrow(/total/);
  });
});

describe("campaign JSON with the campaign id (version 2)", () => {
  const tree = treeNamed("n4");
  const campaign = buildCampaign(parseCsv(csvOf(tree)));
  const v1 = campaignToJson(campaign);
  const POLICY = "a1".repeat(28);
  const NFT = "b2".repeat(32);
  const ID: CampaignId = {
    policyId: POLICY,
    nftName: NFT,
    unit: POLICY + NFT,
    txHash: "c3".repeat(32),
    network: "preprod",
  };
  const v2 = campaignToJson(campaign, ID);

  it("a version 1 file has no campaign id and still parses", () => {
    const parsed = JSON.parse(v1);
    expect(parsed.version).toBe(1);
    expect(parsed).not.toHaveProperty("campaign");
    const back = parseCampaignJson(v1);
    expect(back.root).toBe(campaign.root);
    expect(back.id).toBeUndefined();
  });

  it("writes version 2 with the campaign object and round-trips it", () => {
    const parsed = JSON.parse(v2);
    expect(parsed.version).toBe(2);
    expect(parsed.campaign).toEqual(ID);
    expect(parsed.root).toBe(tree.root);
    const back = parseCampaignJson(v2);
    expect(back.id).toEqual(ID);
    expect(back.root).toBe(campaign.root);
    expect(back.leaves).toEqual(campaign.leaves);
  });

  it("txHash is optional", () => {
    const { txHash: _, ...noTx } = ID;
    expect(parseCampaignJson(campaignToJson(campaign, noTx)).id).toEqual(noTx);
  });

  it("withCampaignId attaches the id to an existing version 1 file", () => {
    const attached = withCampaignId(v1, ID);
    expect(attached).toBe(v2);
    expect(parseCampaignJson(attached).id).toEqual(ID);
  });

  it("withCampaignId rejects a malformed id and a tampered file", () => {
    expect(() => withCampaignId(v1, { ...ID, unit: POLICY })).toThrow(
      "Campaign file: campaign.unit must be policyId ++ nftName",
    );
    const tampered = JSON.parse(v1);
    tampered.total = "1";
    expect(() => withCampaignId(JSON.stringify(tampered), ID)).toThrow(/total/);
  });

  const malformed: [string, (c: Record<string, unknown>) => void, string][] = [
    [
      "short policy id",
      (c) => {
        c.policyId = "a1".repeat(27);
        c.unit = `${c.policyId}${NFT}`;
      },
      "Campaign file: campaign.policyId must be 56 hex characters",
    ],
    [
      "non-hex NFT name",
      (c) => {
        c.nftName = "zz".repeat(32);
        c.unit = `${POLICY}${c.nftName}`;
      },
      "Campaign file: campaign.nftName must be 64 hex characters",
    ],
    [
      "unit that is not policyId ++ nftName",
      (c) => {
        c.unit = POLICY + "00".repeat(32);
      },
      "Campaign file: campaign.unit must be policyId ++ nftName",
    ],
    [
      "malformed txHash",
      (c) => {
        c.txHash = "c3";
      },
      "Campaign file: campaign.txHash must be 64 hex characters",
    ],
    [
      "missing network",
      (c) => {
        delete c.network;
      },
      "Campaign file: campaign.network must be a network name",
    ],
  ];
  it.each(malformed)("rejects a %s", (_, mutate, message) => {
    const file = JSON.parse(v2);
    mutate(file.campaign);
    expect(() => parseCampaignJson(JSON.stringify(file))).toThrow(message);
  });

  it("rejects version 2 without a campaign object and version 1 with one", () => {
    const noId = JSON.parse(v2);
    delete noId.campaign;
    expect(() => parseCampaignJson(JSON.stringify(noId))).toThrow(
      "Campaign file: version 2 needs the campaign object",
    );
    const v1WithId = JSON.parse(v2);
    v1WithId.version = 1;
    expect(() => parseCampaignJson(JSON.stringify(v1WithId))).toThrow(
      "Campaign file: version 1 has no campaign object",
    );
  });

  it("keeps the root integrity check on version 2 files", () => {
    const tampered = JSON.parse(v2);
    tampered.leaves[0].amount = "999999";
    expect(() => parseCampaignJson(JSON.stringify(tampered))).toThrow(/root/);
  });

  it("rejects an unknown version", () => {
    const file = JSON.parse(v1);
    file.version = 3;
    expect(() => parseCampaignJson(JSON.stringify(file))).toThrow(
      "Not an epoch-drops campaign file (version 1 or 2)",
    );
  });
});
