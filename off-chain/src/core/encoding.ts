// Byte-level encodings shared with the on-chain validators (spec/epoch-drop.md
// "Golden vectors"). Part of the pure core: no I/O, no chain access. The golden vectors
// in spec/test-vectors.json pin their exact outputs, and the Aiken side (#3)
// checks the same values.

import {
  type VestingDatum,
  vestingDatumToData,
} from "@contracts-library/meshjs";
import { serializeData } from "@meshsdk/core";
import { blake2b } from "@noble/hashes/blake2b";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";

export { bytesToHex, hexToBytes };

/** blake2b-256, the hash used by every encoding in the protocol. */
export function blake2b256(data: Uint8Array): Uint8Array {
  return blake2b(data, { dkLen: 32 });
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/** `x` as an unsigned big-endian integer of exactly `size` bytes. */
export function intBE(value: bigint | number, size: number): Uint8Array {
  if (typeof value === "number" && !Number.isSafeInteger(value)) {
    throw new Error(`Not an integer: ${value}`);
  }
  let x = BigInt(value);
  if (x < 0n || x >= 1n << BigInt(8 * size)) {
    throw new Error(`${value} does not fit in ${size} unsigned bytes`);
  }
  const out = new Uint8Array(size);
  for (let i = size - 1; i >= 0; i--) {
    out[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return out;
}

function bytesOfLength(
  value: Uint8Array | string,
  size: number,
  what: string,
): Uint8Array {
  const bytes = typeof value === "string" ? hexToBytes(value) : value;
  if (bytes.length !== size) {
    throw new Error(`${what} must be ${size} bytes, got ${bytes.length}`);
  }
  return bytes;
}

// --- Campaign NFT name (spec Decision 7) ------------------------------------

/**
 * Asset name of the campaign NFT minted from the seed UTxO
 * `(txId, outputIndex)`: `blake2b_256(tx_id ++ output_index as 2 bytes BE)`.
 */
export function nftName(
  txId: Uint8Array | string,
  outputIndex: number,
): Uint8Array {
  if (
    !Number.isInteger(outputIndex) ||
    outputIndex < 0 ||
    outputIndex > 0xffff
  ) {
    throw new Error(
      `Seed output index must be in 0..65535, got ${outputIndex}`,
    );
  }
  return blake2b256(
    concat(
      bytesOfLength(txId, 32, "Seed transaction id"),
      intBE(outputIndex, 2),
    ),
  );
}

// --- Claimed bitmap, MSB first (spec Datum / Decision 6) --------------------

function assertBitIndex(bm: Uint8Array, i: number): void {
  if (!Number.isInteger(i) || i < 0 || i >= bm.length * 8) {
    throw new Error(`bit index ${i} is outside a ${bm.length}-byte bitmap`);
  }
}

/** A copy of `bm` with bit `i` set: `bm[i >> 3] |= 0x80 >> (i & 7)`. */
export function setBit(bm: Uint8Array, i: number): Uint8Array {
  assertBitIndex(bm, i);
  const out = bm.slice();
  out[i >> 3] |= 0x80 >> (i & 7);
  return out;
}

/** Whether bit `i` of `bm` is set (same layout as Aiken `bytearray.test_bit`). */
export function testBit(bm: Uint8Array, i: number): boolean {
  assertBitIndex(bm, i);
  return (bm[i >> 3] & (0x80 >> (i & 7))) !== 0;
}

// --- Merkle tree (spec Merkle tree format) ----------------------------------

/** `blake2b_256(0x00 ++ int_be(index, 4) ++ pkh(28) ++ int_be(amount, 16))`. */
export function leafHash(
  index: number,
  pkh: Uint8Array | string,
  amount: bigint,
): Uint8Array {
  return blake2b256(
    concat(
      Uint8Array.of(0x00),
      intBE(index, 4),
      bytesOfLength(pkh, 28, "Beneficiary key hash"),
      intBE(amount, 16),
    ),
  );
}

/** `blake2b_256(0x01 ++ left ++ right)`. */
export function nodeHash(left: Uint8Array, right: Uint8Array): Uint8Array {
  return blake2b256(concat(Uint8Array.of(0x01), left, right));
}

export interface MerkleTree {
  /** `levels[0]` are the leaf hashes, the last level is `[root]`. Duplicated nodes are not stored. */
  levels: Uint8Array[][];
  root: Uint8Array;
}

/** Builds the tree level by level, duplicating the last node of odd levels. */
export function buildMerkleTree(leaves: Uint8Array[]): MerkleTree {
  if (leaves.length === 0)
    throw new Error("A Merkle tree needs at least one leaf");
  const levels = [leaves];
  for (let cur = leaves; cur.length > 1; ) {
    const next: Uint8Array[] = [];
    for (let j = 0; j < cur.length; j += 2) {
      next.push(nodeHash(cur[j], cur[j + 1] ?? cur[j]));
    }
    levels.push(next);
    cur = next;
  }
  return { levels, root: levels[levels.length - 1][0] };
}

/** Siblings of leaf `index` from the leaf level up: `ceil(log2(N))` hashes. */
export function merkleProof(
  levels: Uint8Array[][],
  index: number,
): Uint8Array[] {
  if (!Number.isInteger(index) || index < 0 || index >= levels[0].length) {
    throw new Error(
      `Leaf index ${index} is out of range 0..${levels[0].length - 1}`,
    );
  }
  const proof: Uint8Array[] = [];
  let pos = index;
  for (const level of levels.slice(0, -1)) {
    proof.push(level[pos ^ 1] ?? level[pos]);
    pos >>= 1;
  }
  return proof;
}

/** Folds `proof` from `leaf`: bit k of `index` = 1 means the node is the right child at level k. */
export function verifyProof(
  leaf: Uint8Array,
  index: number,
  proof: Uint8Array[],
  root: Uint8Array,
): boolean {
  let node = leaf;
  proof.forEach((sibling, k) => {
    node =
      ((index >> k) & 1) === 0
        ? nodeHash(node, sibling)
        : nodeHash(sibling, node);
  });
  return bytesToHex(node) === bytesToHex(root);
}

// --- VestingDatum (contracts-library v0.2.0) --------------------------------

/** `recovery_time = vesting_end + 30 days`, in POSIX milliseconds. */
export const RECOVERY_DELAY_MS = 30 * 86_400_000;

export interface VestingDatumInput {
  beneficiaryPkh: string;
  policyId: string;
  assetName: string;
  amount: bigint;
  startTime: number;
  endTime: number;
}

/**
 * The VestingDatum a Claim creates: locker = beneficiary =
 * VerificationKey(pkh), one VestedAsset, recovery_time = end_time + 30 days.
 */
export function vestingDatumFor(input: VestingDatumInput): VestingDatum {
  const key = { kind: "key", hash: input.beneficiaryPkh } as const;
  return {
    beneficiary: key,
    locker: key,
    vesting: [
      {
        policyId: input.policyId,
        assetName: input.assetName,
        total: input.amount,
      },
    ],
    startTime: input.startTime,
    endTime: input.endTime,
    recoveryTime: input.endTime + RECOVERY_DELAY_MS,
  };
}

/** CBOR hex of a VestingDatum, using the library's own Data encoder. */
export function vestingDatumCbor(datum: VestingDatum): string {
  return serializeData(vestingDatumToData(datum));
}
