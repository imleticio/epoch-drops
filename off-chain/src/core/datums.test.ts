import { serializeData } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  type CampaignDatum,
  type CampaignTerms,
  campaignDatumCbor,
  campaignDatumFromCbor,
  campaignDatumToData,
  claimedDatum,
  initialCampaignDatum,
  type MintAction,
  mintActionCbor,
  mintActionFromCbor,
  mintActionToData,
  type SpendAction,
  spendActionCbor,
  spendActionFromCbor,
  spendActionToData,
} from "./datums.js";

// Expected CBOR below was produced independently by Aiken v1.1.24 (stdlib
// v4.0.0, Plutus v3) with `builtin.serialise_data` on the same types as
// spec/epoch-drop.md: CampaignDatum, MintAction, SpendAction. Sample values
// reuse spec/test-vectors.json (VestingDatum key/token/times, n5 tree, seed).
const OWNER = "a0".repeat(28);
const POLICY = "cc".repeat(28);
const NAME = "45504f4348";
const ROOT_N5 =
  "be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e8";
const TX_ID =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";

const terms: CampaignTerms = {
  owner: OWNER,
  rewardToken: { policyId: POLICY, assetName: NAME },
  merkleRoot: ROOT_N5,
  totalLeaves: 5,
  vestingStart: 1765400000000,
  vestingEnd: 1773176000000,
  claimDeadline: 1767992000000,
};

const DATUM_CBOR =
  "d8799f581ca0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0" +
  "9f581ccccccccccccccccccccccccccccccccccccccccccccccccccccccccc4545504f4348ff" +
  "5820be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e8" +
  "054100" +
  "1b0000019b0a0a3600" +
  "1b0000019cd9868e00" +
  "1b0000019ba488fe00ff";

const create: MintAction = {
  kind: "Create",
  seed: { txHash: TX_ID, outputIndex: 1 },
};
const CREATE_CBOR = `d8799fd8799f5820${TX_ID}01ffff`;

const claim: SpendAction = {
  kind: "Claim",
  index: 1,
  beneficiary: "a1".repeat(28),
  amount: 2000n,
  proof: [
    "d70eb9a83d9129df810cec529ccfba345e3bfd0d2fa49c57adbe1da4edb1aee3",
    "37dd51b401d530df83b1f4a28525125ac031b46cf6b1857e4173a328b50b73fb",
    "2377f907c76acaf8247cad3ce5d46f449fbd61a114b8ea875efc5729de18c75e",
  ],
};
const CLAIM_CBOR =
  "d8799f01581ca1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1" +
  "1907d09f" +
  "5820d70eb9a83d9129df810cec529ccfba345e3bfd0d2fa49c57adbe1da4edb1aee3" +
  "582037dd51b401d530df83b1f4a28525125ac031b46cf6b1857e4173a328b50b73fb" +
  "58202377f907c76acaf8247cad3ce5d46f449fbd61a114b8ea875efc5729de18c75e" +
  "ffff";
const claimEmptyProof: SpendAction = {
  kind: "Claim",
  index: 0,
  beneficiary: OWNER,
  amount: 1000n,
  proof: [],
};
const CLAIM_EMPTY_PROOF_CBOR = `d8799f00581c${OWNER}1903e880ff`;

describe("CampaignDatum encoding", () => {
  const datum = initialCampaignDatum(terms);

  it("matches the Aiken CBOR byte for byte (field order of the spec, tuple as list)", () => {
    expect(campaignDatumCbor(datum)).toBe(DATUM_CBOR);
    expect(serializeData(campaignDatumToData(datum))).toBe(DATUM_CBOR);
  });

  it("round-trips encode -> CBOR -> decode", () => {
    expect(campaignDatumFromCbor(campaignDatumCbor(datum))).toEqual(datum);
    const claimed = claimedDatum(claimedDatum(datum, 0), 4);
    expect(campaignDatumFromCbor(campaignDatumCbor(claimed))).toEqual(claimed);
  });

  it("rejects CBOR that is not a CampaignDatum", () => {
    expect(() => campaignDatumFromCbor(CREATE_CBOR)).toThrow(/CampaignDatum/);
    expect(() =>
      campaignDatumFromCbor(mintActionCbor({ kind: "Burn" })),
    ).toThrow(/CampaignDatum/);
    expect(() => campaignDatumFromCbor("4100")).toThrow(
      "Not a CampaignDatum: expected a constructor",
    );
    expect(() => spendActionFromCbor("05")).toThrow(
      "Not a SpendAction: expected a constructor",
    );
  });
});

describe("MintAction encoding", () => {
  it("Create { seed } is Constr 0 [OutputReference = Constr 0 [tx_id, output_index]]", () => {
    expect(mintActionCbor(create)).toBe(CREATE_CBOR);
    expect(serializeData(mintActionToData(create))).toBe(CREATE_CBOR);
  });

  it("Burn is Constr 1 []", () => {
    expect(mintActionCbor({ kind: "Burn" })).toBe("d87a80");
  });

  it("round-trips Create and Burn", () => {
    expect(mintActionFromCbor(CREATE_CBOR)).toEqual(create);
    expect(mintActionFromCbor("d87a80")).toEqual({ kind: "Burn" });
  });

  it("rejects a seed whose output index has no 2-byte NFT name", () => {
    expect(() =>
      mintActionToData({
        kind: "Create",
        seed: { txHash: TX_ID, outputIndex: 65536 },
      }),
    ).toThrow(/output index/);
    expect(() =>
      mintActionToData({
        kind: "Create",
        seed: { txHash: "00", outputIndex: 0 },
      }),
    ).toThrow(/32 bytes/);
  });
});

describe("SpendAction encoding", () => {
  it("Claim { index, beneficiary, amount, proof } is Constr 0 [int, bytes, int, list]", () => {
    expect(spendActionCbor(claim)).toBe(CLAIM_CBOR);
    expect(serializeData(spendActionToData(claim))).toBe(CLAIM_CBOR);
    expect(spendActionCbor(claimEmptyProof)).toBe(CLAIM_EMPTY_PROOF_CBOR);
  });

  it("Close is Constr 1 []", () => {
    expect(spendActionCbor({ kind: "Close" })).toBe("d87a80");
  });

  it("round-trips Claim (with and without proof) and Close", () => {
    expect(spendActionFromCbor(CLAIM_CBOR)).toEqual(claim);
    expect(spendActionFromCbor(CLAIM_EMPTY_PROOF_CBOR)).toEqual(
      claimEmptyProof,
    );
    expect(spendActionFromCbor("d87a80")).toEqual({ kind: "Close" });
  });

  it("rejects an unknown constructor", () => {
    expect(() => spendActionFromCbor("d87b80")).toThrow(/SpendAction/);
    expect(() => mintActionFromCbor("d87b80")).toThrow(/MintAction/);
  });
});

describe("initialCampaignDatum", () => {
  it("builds an all-zero bitmap of ceil(total_leaves / 8) bytes", () => {
    expect(initialCampaignDatum(terms).claimed).toBe("00");
    expect(initialCampaignDatum({ ...terms, totalLeaves: 1 }).claimed).toBe(
      "00",
    );
    expect(initialCampaignDatum({ ...terms, totalLeaves: 8 }).claimed).toBe(
      "00",
    );
    expect(initialCampaignDatum({ ...terms, totalLeaves: 9 }).claimed).toBe(
      "0000",
    );
    expect(initialCampaignDatum({ ...terms, totalLeaves: 4096 }).claimed).toBe(
      "00".repeat(512),
    );
  });

  it("keeps every term unchanged", () => {
    expect(initialCampaignDatum(terms)).toEqual({ ...terms, claimed: "00" });
  });

  describe("t03 invalid initial datum is rejected", () => {
    it("total_leaves outside 1..4096", () => {
      for (const totalLeaves of [0, -1, 4097, 1.5]) {
        expect(() => initialCampaignDatum({ ...terms, totalLeaves })).toThrow(
          `total_leaves must be an integer in 1..4096, got ${totalLeaves}`,
        );
      }
    });

    it("merkle_root not 32 bytes", () => {
      expect(() =>
        initialCampaignDatum({ ...terms, merkleRoot: "ab".repeat(31) }),
      ).toThrow("merkle_root must be 32 bytes, got 31");
    });

    it("reversed or equal vesting dates", () => {
      for (const vestingEnd of [terms.vestingStart, terms.vestingStart - 1]) {
        expect(() => initialCampaignDatum({ ...terms, vestingEnd })).toThrow(
          `vesting_start (${terms.vestingStart}) must be before vesting_end (${vestingEnd})`,
        );
      }
    });

    it("ADA as reward token", () => {
      expect(() =>
        initialCampaignDatum({
          ...terms,
          rewardToken: { policyId: "", assetName: "" },
        }),
      ).toThrow("reward_token must not be ADA");
    });

    it("malformed owner or reward policy", () => {
      expect(() => initialCampaignDatum({ ...terms, owner: "a0" })).toThrow(
        "owner must be 28 bytes, got 1",
      );
      expect(() =>
        initialCampaignDatum({
          ...terms,
          rewardToken: { policyId: "cc", assetName: NAME },
        }),
      ).toThrow("reward_token policy id must be 28 bytes, got 1");
    });
  });
});

describe("claimedDatum", () => {
  const datum: CampaignDatum = initialCampaignDatum({
    ...terms,
    totalLeaves: 12,
  });

  it("t11 continuation datum is identical except one bit", () => {
    const next = claimedDatum(datum, 9);
    expect(next.claimed).toBe("0040");
    expect({ ...next, claimed: datum.claimed }).toEqual(datum);
    expect(claimedDatum(next, 0).claimed).toBe("8040");
    expect(claimedDatum(next, 11).claimed).toBe("0050");
    expect(datum.claimed).toBe("0000");
  });

  it("t05 double claim: an already set bit is rejected", () => {
    const next = claimedDatum(datum, 3);
    expect(() => claimedDatum(next, 3)).toThrow("index 3 has already claimed");
  });

  it("t05 out-of-range index: negative, padding bits and alias positions are rejected", () => {
    for (const index of [-1, 12, 15, 16, 1.5]) {
      expect(() => claimedDatum(datum, index)).toThrow(
        `index ${index} is out of range 0..11`,
      );
    }
  });

  it("rejects a bitmap whose length does not match total_leaves", () => {
    expect(() => claimedDatum({ ...datum, claimed: "00" }, 0)).toThrow(
      "claimed bitmap must be 2 bytes for 12 leaves, got 1",
    );
  });
});
