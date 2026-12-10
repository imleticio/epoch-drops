import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  buildMerkleTree,
  bytesToHex,
  hexToBytes,
  leafHash,
  merkleProof,
  nftName,
  nodeHash,
  RECOVERY_DELAY_MS,
  setBit,
  testBit,
  verifyProof,
  vestingDatumCbor,
  vestingDatumFor,
} from "./encoding.js";

// Golden vectors shared with the Aiken side (#3). Every expected value is read
// from off-chain/test-vectors/*.json and recomputed here.
const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../test-vectors/${name}`, import.meta.url), "utf8"));

const nftVectors = load("nft-name.json");
const bitmapVectors = load("bitmap.json");
const merkleVectors = load("merkle.json");
const vestingVectors = load("vesting-datum.json");

type LeafVector = {
  index: number;
  pkh: string;
  amount: string;
  leaf_preimage: string;
  leaf_hash: string;
  proof: string[];
};
type TreeVector = {
  name: string;
  total_leaves: number;
  depth: number;
  leaves: LeafVector[];
  levels: string[][];
  root: string;
};
const trees: TreeVector[] = merkleVectors.trees;
const treeNamed = (name: string) => trees.find((t) => t.name === name)!;
const leafOf = (l: LeafVector) => leafHash(l.index, hexToBytes(l.pkh), BigInt(l.amount));
const hexList = (xs: Uint8Array[]) => xs.map(bytesToHex);

describe("golden vector: NFT name", () => {
  it.each(nftVectors.cases as { tx_id: string; output_index: number; asset_name: string }[])(
    "derives the asset name of seed #$output_index",
    ({ tx_id, output_index, asset_name }) => {
      expect(bytesToHex(nftName(tx_id, output_index))).toBe(asset_name);
    },
  );

  it.each([-1, 65536, 1.5])("rejects output index %s", (oi) => {
    expect(() => nftName(nftVectors.cases[0].tx_id, oi)).toThrow(/output index/);
  });

  it("rejects a transaction id that is not 32 bytes", () => {
    expect(() => nftName("00".repeat(31), 0)).toThrow(/32 bytes/);
  });
});

describe("golden vector: bitmap", () => {
  it("sets each index under the expected byte and mask", () => {
    let bm = new Uint8Array(bitmapVectors.size_bytes);
    for (const step of bitmapVectors.steps) {
      const before = bm;
      bm = setBit(bm, step.set_index);
      expect(bytesToHex(bm.slice(step.byte_index, step.byte_index + 1))).toBe(step.byte_after);
      expect(before[step.byte_index] | parseInt(step.mask, 16)).toBe(bm[step.byte_index]);
    }
    expect(bytesToHex(bm)).toBe(bitmapVectors.final_bitmap);
    for (const [byte, value] of Object.entries(bitmapVectors.final_nonzero_bytes)) {
      expect(bytesToHex(bm.slice(Number(byte), Number(byte) + 1))).toBe(value);
    }
  });

  it("does not mutate the input bitmap", () => {
    const bm = new Uint8Array(512);
    setBit(bm, 0);
    expect(bm.every((b) => b === 0)).toBe(true);
  });

  it("tests set and unset bits", () => {
    const bm = hexToBytes(bitmapVectors.final_bitmap);
    for (const { index, expected } of bitmapVectors.tests) {
      expect(testBit(bm, index)).toBe(expected);
    }
  });

  it("matches the Aiken stdlib test_bit documented example", () => {
    const { bitmap, tests } = bitmapVectors.stdlib_example;
    for (const { index, expected } of tests) {
      expect(testBit(hexToBytes(bitmap), index)).toBe(expected);
    }
  });

  it.each([-1, 4096])("rejects index %s outside a 512-byte bitmap", (i) => {
    const bm = new Uint8Array(512);
    expect(() => setBit(bm, i)).toThrow(/bit index/);
    expect(() => testBit(bm, i)).toThrow(/bit index/);
  });
});

describe("golden vector: Merkle tree", () => {
  describe.each(trees)("$name", (tree) => {
    const leaves = tree.leaves.map(leafOf);
    const built = buildMerkleTree(leaves);

    it("recomputes every leaf hash", () => {
      expect(hexList(leaves)).toEqual(tree.leaves.map((l) => l.leaf_hash));
    });

    it("recomputes every level and the root", () => {
      expect(built.levels.map(hexList)).toEqual(tree.levels);
      expect(bytesToHex(built.root)).toBe(tree.root);
    });

    it("recomputes every proof, of depth ceil(log2(N)), and each verifies", () => {
      expect(tree.depth).toBe(Math.ceil(Math.log2(tree.total_leaves)));
      for (const l of tree.leaves) {
        const proof = merkleProof(built.levels, l.index);
        expect(hexList(proof)).toEqual(l.proof);
        expect(proof).toHaveLength(tree.depth);
        expect(verifyProof(leaves[l.index], l.index, proof, built.root)).toBe(true);
      }
    });

    it("rejects a tampered proof, a wrong index and a wrong amount", () => {
      const root = hexToBytes(tree.root);
      for (const l of tree.leaves) {
        const proof = l.proof.map(hexToBytes);
        if (proof.length > 0) {
          const tampered = proof.map((p) => p.slice());
          tampered[0][0] ^= 0x01;
          expect(verifyProof(leaves[l.index], l.index, tampered, root)).toBe(false);
        }
        const other = leafHash(l.index, hexToBytes(l.pkh), BigInt(l.amount) ^ 1n);
        expect(verifyProof(other, l.index, proof, root)).toBe(false);
      }
      if (tree.total_leaves > 1) {
        const l = tree.leaves[0];
        expect(verifyProof(leaves[0], 1, l.proof.map(hexToBytes), root)).toBe(false);
      }
    });
  });

  it("N = 1: the proof is empty and the root is the leaf hash", () => {
    const tree = treeNamed("n1");
    expect(tree.leaves[0].proof).toEqual([]);
    expect(tree.root).toBe(tree.leaves[0].leaf_hash);
  });

  it("N = 5: every proof has 3 siblings and the last node is duplicated", () => {
    const tree = treeNamed("n5");
    expect(tree.leaves.every((l) => l.proof.length === 3)).toBe(true);
    // Leaf 4 has no right sibling: its first sibling is itself.
    expect(tree.leaves[4].proof[0]).toBe(tree.leaves[4].leaf_hash);
    expect(tree.levels[1][2]).toBe(
      bytesToHex(nodeHash(hexToBytes(tree.leaves[4].leaf_hash), hexToBytes(tree.leaves[4].leaf_hash))),
    );
  });

  it("alias (T5): index 5 with N = 5 does not verify against the root", () => {
    const { alias } = merkleVectors;
    const tree = treeNamed(alias.tree);
    const aliasLeaf = leafHash(alias.index, hexToBytes(alias.pkh), BigInt(alias.amount));
    expect(bytesToHex(aliasLeaf)).toBe(alias.leaf_hash);
    expect(
      verifyProof(aliasLeaf, alias.index, alias.proof.map(hexToBytes), hexToBytes(tree.root)),
    ).toBe(alias.expected_verifies);
    // Why the leaf must commit to its index: leaf 4's own hash does reach the
    // root at position 5 through the duplicated sibling.
    expect(
      verifyProof(
        hexToBytes(tree.leaves[4].leaf_hash),
        5,
        alias.proof.map(hexToBytes),
        hexToBytes(tree.root),
      ),
    ).toBe(true);
  });

  it("rejects malformed leaf inputs and an empty tree", () => {
    const pkh = new Uint8Array(28);
    expect(() => leafHash(-1, pkh, 1n)).toThrow();
    expect(() => leafHash(2 ** 32, pkh, 1n)).toThrow();
    expect(() => leafHash(0, new Uint8Array(27), 1n)).toThrow(/28 bytes/);
    expect(() => leafHash(0, pkh, -1n)).toThrow();
    expect(() => leafHash(0, pkh, 1n << 128n)).toThrow();
    expect(() => buildMerkleTree([])).toThrow(/at least one leaf/);
    const built = buildMerkleTree([leafHash(0, pkh, 1n)]);
    expect(() => merkleProof(built.levels, 1)).toThrow(/out of range/);
  });
});

describe("golden vector: VestingDatum", () => {
  const { inputs, expected } = vestingVectors;
  const datum = vestingDatumFor({
    beneficiaryPkh: inputs.beneficiary_pkh,
    policyId: inputs.reward_policy_id,
    assetName: inputs.reward_asset_name,
    amount: BigInt(inputs.amount),
    startTime: inputs.start_time,
    endTime: inputs.end_time,
  });

  it("uses VerificationKey(pkh) for both beneficiary and locker and end + 30 days", () => {
    expect(RECOVERY_DELAY_MS).toBe(inputs.recovery_delay_ms);
    expect(datum.beneficiary).toEqual({ kind: "key", hash: expected.beneficiary.VerificationKey });
    expect(datum.locker).toEqual({ kind: "key", hash: expected.locker.VerificationKey });
    expect(datum.recoveryTime).toBe(expected.recovery_time);
    expect(datum.vesting).toEqual([
      { policyId: inputs.reward_policy_id, assetName: inputs.reward_asset_name, total: BigInt(inputs.amount) },
    ]);
  });

  it("serialises to the expected CBOR with MeshJS", () => {
    expect(vestingDatumCbor(datum)).toBe(expected.cbor);
  });
});
