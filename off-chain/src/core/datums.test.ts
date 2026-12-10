import { readFileSync } from "node:fs";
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

// Golden vectors shared with the Aiken side: `campaign` in
// spec/test-vectors.json holds the inputs and the CBOR that Aiken v1.1.24
// (`cbor.serialise` on epoch_drops/types) produces for them;
// on-chain/lib/epoch_drops/encoding.test.ak asserts the same constants.
type ClaimVector = {
  index: number;
  beneficiary: string;
  amount: number;
  proof: string[];
  cbor: string;
};
type CampaignVectors = {
  datum: {
    owner: string;
    policy: string;
    name: string;
    merkle_root: string;
    total_leaves: number;
    claimed: string;
    vesting_start: number;
    vesting_end: number;
    claim_deadline: number;
    cbor: string;
  };
  mint_action: {
    create: { tx_id: string; output_index: number; cbor: string };
    burn: { cbor: string };
  };
  spend_action: {
    claim: ClaimVector;
    claim_empty_proof: ClaimVector;
    close: { cbor: string };
  };
};
const vectors: CampaignVectors = JSON.parse(
  readFileSync(
    new URL("../../../spec/test-vectors.json", import.meta.url),
    "utf8",
  ),
).campaign;

const v = vectors.datum;
const NAME = v.name;
const TX_ID = vectors.mint_action.create.tx_id;

const terms: CampaignTerms = {
  owner: v.owner,
  rewardToken: { policyId: v.policy, assetName: v.name },
  merkleRoot: v.merkle_root,
  totalLeaves: v.total_leaves,
  vestingStart: v.vesting_start,
  vestingEnd: v.vesting_end,
  claimDeadline: v.claim_deadline,
};
const DATUM_CBOR = v.cbor;

const create: MintAction = {
  kind: "Create",
  seed: { txHash: TX_ID, outputIndex: vectors.mint_action.create.output_index },
};
const CREATE_CBOR = vectors.mint_action.create.cbor;
const BURN_CBOR = vectors.mint_action.burn.cbor;

function claimFrom(c: ClaimVector): SpendAction {
  return {
    kind: "Claim",
    index: c.index,
    beneficiary: c.beneficiary,
    amount: BigInt(c.amount),
    proof: c.proof,
  };
}
const claim = claimFrom(vectors.spend_action.claim);
const CLAIM_CBOR = vectors.spend_action.claim.cbor;
const claimEmptyProof = claimFrom(vectors.spend_action.claim_empty_proof);
const CLAIM_EMPTY_PROOF_CBOR = vectors.spend_action.claim_empty_proof.cbor;
const CLOSE_CBOR = vectors.spend_action.close.cbor;

describe("CampaignDatum encoding", () => {
  const datum = initialCampaignDatum(terms);

  it("matches the Aiken CBOR byte for byte (field order of the spec, tuple as list)", () => {
    expect(datum.claimed).toBe(v.claimed);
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
    expect(mintActionCbor({ kind: "Burn" })).toBe(BURN_CBOR);
  });

  it("round-trips Create and Burn", () => {
    expect(mintActionFromCbor(CREATE_CBOR)).toEqual(create);
    expect(mintActionFromCbor(BURN_CBOR)).toEqual({ kind: "Burn" });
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
    expect(spendActionCbor({ kind: "Close" })).toBe(CLOSE_CBOR);
  });

  it("round-trips Claim (with and without proof) and Close", () => {
    expect(spendActionFromCbor(CLAIM_CBOR)).toEqual(claim);
    expect(spendActionFromCbor(CLAIM_EMPTY_PROOF_CBOR)).toEqual(
      claimEmptyProof,
    );
    expect(spendActionFromCbor(CLOSE_CBOR)).toEqual({ kind: "Close" });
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
