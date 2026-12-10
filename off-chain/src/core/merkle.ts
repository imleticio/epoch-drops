// Campaign Merkle tree (spec "Merkle tree format", "Proof distribution",
// issue #4). Pure: builds the tree from parsed CSV rows with the byte-level
// encodings of encoding.ts (pinned by the golden vectors), and serialises it
// to / from the JSON the frontend serves. No file or network access.
import { MAX_AMOUNT, MAX_ROWS, paymentKeyHash } from "./csv.js";
import {
  buildMerkleTree,
  bytesToHex,
  hexToBytes,
  leafHash,
  merkleProof,
} from "./encoding.js";

/** One beneficiary: what `buildCampaign` needs from a parsed CSV row. */
export interface CampaignEntry {
  address: string;
  /** 28-byte payment key hash, hex. */
  pkh: string;
  amount: bigint;
}

export interface CampaignLeaf extends CampaignEntry {
  index: number;
  /** `blake2b_256(0x00 ++ int_be(index, 4) ++ pkh ++ int_be(amount, 16))`, hex. */
  leafHash: string;
}

/** Everything a Claim needs for one beneficiary. */
export interface ClaimProof extends CampaignLeaf {
  /** Siblings from the leaf level up, hex. */
  proof: string[];
}

export interface MerkleCampaign {
  /** Merkle root, hex (the datum's `merkle_root`). */
  root: string;
  total_leaves: number;
  /** Sum of every amount: what Create locks. */
  total: bigint;
  /** `ceil(log2(total_leaves))`: the length of every proof. */
  depth: number;
  leaves: CampaignLeaf[];
  /** Proof (hex siblings) of leaf `index`; throws when out of `0..total_leaves - 1`. */
  proofFor(index: number): string[];
  /** The leaf and proof of the beneficiary whose payment key hash `address` carries, if listed. */
  proofForAddress(address: string): ClaimProof | undefined;
}

/** The published proofs file (spec "Proof distribution"). Amounts are decimal strings. */
export interface CampaignJson {
  version: 1;
  root: string;
  total_leaves: number;
  depth: number;
  total: string;
  leaves: {
    index: number;
    address: string;
    pkh: string;
    amount: string;
    leaf_hash: string;
    proof: string[];
  }[];
}

/**
 * Builds the campaign tree; the entry order is the leaf index order. Enforces
 * the same rules as `parseCsv` (1..4096 entries, amounts in 1..2^128 - 1,
 * key addresses, unique payment key hashes), so a tree is never built from
 * rows the CSV parser would reject.
 */
export function buildCampaign(
  entries: readonly CampaignEntry[],
): MerkleCampaign {
  if (entries.length === 0)
    throw new Error("A campaign needs at least one beneficiary");
  if (entries.length > MAX_ROWS) {
    throw new Error(
      `A campaign has at most ${MAX_ROWS} beneficiaries, got ${entries.length}`,
    );
  }

  const seen = new Map<string, number>();
  const leaves: CampaignLeaf[] = entries.map(
    ({ address, pkh, amount }, index) => {
      if (amount <= 0n || amount > MAX_AMOUNT) {
        throw new Error(
          `Leaf ${index}: amount ${amount} must be > 0 and fit in 16 bytes`,
        );
      }
      if (paymentKeyHash(address) !== pkh) {
        throw new Error(
          `Leaf ${index}: ${address} does not carry payment key hash ${pkh}`,
        );
      }
      const first = seen.get(pkh);
      if (first !== undefined) {
        throw new Error(
          `Leaf ${index}: duplicate beneficiary ${pkh} (also leaf ${first})`,
        );
      }
      seen.set(pkh, index);
      return {
        index,
        address,
        pkh,
        amount,
        leafHash: bytesToHex(leafHash(index, pkh, amount)),
      };
    },
  );

  const { levels, root } = buildMerkleTree(
    leaves.map((l) => hexToBytes(l.leafHash)),
  );
  const proofFor = (index: number) =>
    merkleProof(levels, index).map(bytesToHex);

  return {
    root: bytesToHex(root),
    total_leaves: leaves.length,
    total: leaves.reduce((sum, l) => sum + l.amount, 0n),
    depth: levels.length - 1,
    leaves,
    proofFor,
    proofForAddress(address: string) {
      const index = seen.get(paymentKeyHash(address));
      return index === undefined
        ? undefined
        : { ...leaves[index], proof: proofFor(index) };
    },
  };
}

/** The proofs file: every leaf with its proof, plus root, total_leaves, depth and total. */
export function campaignToJson(campaign: MerkleCampaign): string {
  const file: CampaignJson = {
    version: 1,
    root: campaign.root,
    total_leaves: campaign.total_leaves,
    depth: campaign.depth,
    total: campaign.total.toString(),
    leaves: campaign.leaves.map((l) => ({
      index: l.index,
      address: l.address,
      pkh: l.pkh,
      amount: l.amount.toString(),
      leaf_hash: l.leafHash,
      proof: campaign.proofFor(l.index),
    })),
  };
  return JSON.stringify(file, null, 2);
}

/**
 * Reads a proofs file by rebuilding the tree from its leaves, and rejects it
 * when the published root, total_leaves or total disagree with them.
 */
export function parseCampaignJson(text: string): MerkleCampaign {
  const file = JSON.parse(text) as CampaignJson;
  if (file.version !== 1 || !Array.isArray(file.leaves)) {
    throw new Error("Not an epoch-drops campaign file (version 1)");
  }
  const leaves = [...file.leaves].sort((a, b) => a.index - b.index);
  leaves.forEach((l, i) => {
    if (l.index !== i)
      throw new Error(
        `Campaign file: leaf indices are not 0..${leaves.length - 1}`,
      );
    if (!/^\d+$/.test(l.amount))
      throw new Error(`Campaign file: leaf ${i} amount is not an integer`);
  });
  const campaign = buildCampaign(
    leaves.map((l) => ({
      address: l.address,
      pkh: l.pkh,
      amount: BigInt(l.amount),
    })),
  );
  if (campaign.root !== file.root)
    throw new Error("Campaign file: root does not match its leaves");
  if (campaign.total_leaves !== file.total_leaves) {
    throw new Error("Campaign file: total_leaves does not match its leaves");
  }
  if (campaign.total.toString() !== file.total) {
    throw new Error("Campaign file: total does not match its leaves");
  }
  return campaign;
}
