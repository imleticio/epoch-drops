//// Byte-level encodings shared by the `campaign` validator and the off-chain
//// code: the campaign NFT name, the `claimed` bitmap, the Merkle tree and the
//// `VestingDatum` created by each claim. See `spec/epoch-drop.md`, sections
//// "Datum", "Merkle tree format" and "Golden vectors". Every function here is
//// checked against `spec/test-vectors.json`.

use aiken/crypto.{blake2b_256}
use aiken/math
use aiken/primitive/bytearray
use cardano/address.{VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}
use contracts_library/vesting/types.{VestedAsset, VestingDatum}

/// Delay between the end of the vesting schedule and the moment its `locker`
/// may cancel it: 30 days, in POSIX milliseconds (spec Decision 1).
pub const recovery_delay: Int = 2_592_000_000

/// Asset name of a campaign NFT, derived from the one-shot seed UTxO spent at
/// creation: `blake2b_256(transaction_id ++ int_be(output_index, 2))`.
pub fn nft_name(seed: OutputReference) -> AssetName {
  blake2b_256(
    bytearray.concat(
      seed.transaction_id,
      bytearray.from_int_big_endian(seed.output_index, 2),
    ),
  )
}

/// Whether index `i` is marked as claimed. Bit `i` lives in byte `i / 8` under
/// the mask `0x80 >> (i % 8)` (most significant bit first), which is the
/// layout of the stdlib's `test_bit`.
pub fn is_claimed(bitmap: ByteArray, i: Int) -> Bool {
  bytearray.test_bit(bitmap, i)
}

/// Marks index `i` as claimed. Fails if it is already set, so a caller cannot
/// silently "set" a bit twice.
pub fn set_claimed(bitmap: ByteArray, i: Int) -> ByteArray {
  expect !is_claimed(bitmap, i)
  let byte_index = i / 8
  let byte = bytearray.at(bitmap, byte_index)
  bytearray.concat(
    bytearray.take(bitmap, byte_index),
    bytearray.push(
      bytearray.drop(bitmap, byte_index + 1),
      byte + math.pow2(7 - i % 8),
    ),
  )
}

/// Hash of a Merkle leaf:
/// `blake2b_256(0x00 ++ int_be(index, 4) ++ beneficiary ++ int_be(amount, 16))`.
/// The `0x00` prefix keeps leaf hashes apart from node hashes.
pub fn leaf_hash(index: Int, beneficiary: ByteArray, amount: Int) -> ByteArray {
  blake2b_256(
    bytearray.concat(
      #"00",
      bytearray.concat(
        bytearray.from_int_big_endian(index, 4),
        bytearray.concat(beneficiary, bytearray.from_int_big_endian(amount, 16)),
      ),
    ),
  )
}

/// Hash of an inner Merkle node: `blake2b_256(0x01 ++ left ++ right)`.
pub fn node_hash(left: ByteArray, right: ByteArray) -> ByteArray {
  blake2b_256(bytearray.concat(#"01", bytearray.concat(left, right)))
}

/// Root reached by folding `proof` (siblings from the leaf level up) onto
/// `leaf`. At each level the bit of `index` says whether the current node is
/// the left (`0`) or the right (`1`) child.
pub fn root_from_proof(
  index: Int,
  leaf: ByteArray,
  proof: List<ByteArray>,
) -> ByteArray {
  when proof is {
    [] -> leaf
    [sibling, ..rest] -> {
      let parent = if index % 2 == 0 {
        node_hash(leaf, sibling)
      } else {
        node_hash(sibling, leaf)
      }
      root_from_proof(index / 2, parent, rest)
    }
  }
}

/// Number of levels above the leaves, `ceil(log2(total_leaves))`, which is the
/// exact length of every proof. Each level halves the node count, rounding up
/// because the last node of an odd level is duplicated.
pub fn tree_depth(total_leaves: Int) -> Int {
  if total_leaves <= 1 {
    0
  } else {
    1 + tree_depth(( total_leaves + 1 ) / 2)
  }
}

/// The exact `VestingDatum` a claim must create (spec "spend — Claim"): the
/// leaf's beneficiary is both beneficiary and locker, one vested asset, and
/// recovery 30 days after the end of the schedule.
pub fn claim_vesting_datum(
  beneficiary: ByteArray,
  policy: PolicyId,
  name: AssetName,
  amount: Int,
  vesting_start: Int,
  vesting_end: Int,
) -> VestingDatum {
  VestingDatum {
    beneficiary: VerificationKey(beneficiary),
    locker: VerificationKey(beneficiary),
    vesting: [VestedAsset { policy, name, total: amount }],
    start_time: vesting_start,
    end_time: vesting_end,
    recovery_time: vesting_end + recovery_delay,
  }
}
