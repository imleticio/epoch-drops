//// Golden-vector tests for `epoch_drops/encoding`. Every expected value is
//// copied from `spec/test-vectors.json`, the single source shared with the
//// TypeScript implementation. Threat tests are named after the spec (T#).

use aiken/cbor
use aiken/primitive/bytearray
use cardano/transaction.{OutputReference}
use epoch_drops/encoding.{
  claim_vesting_datum, is_claimed, leaf_hash, nft_name, root_from_proof,
  set_claimed, tree_depth,
}
use epoch_drops/types.{
  Burn, CampaignDatum, Claim, Close, Create, MintAction, SpendAction,
}

// --- NFT name -----------------------------------------------------------

test nft_name_output_index_0() {
  nft_name(
    OutputReference {
      transaction_id: #"000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
      output_index: 0,
    },
  ) == #"5ca91e5dd42543849872dbaa4b0ef4c928c3936e3a1c09a0a03e1bb6bab38976"
}

test nft_name_output_index_1() {
  nft_name(
    OutputReference {
      transaction_id: #"000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
      output_index: 1,
    },
  ) == #"b6307dd5706a47e6e151fceb0b1e4d82b6d3f0e9717e0a05c5d22bf950279218"
}

test nft_name_output_index_258() {
  nft_name(
    OutputReference {
      transaction_id: #"000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
      output_index: 258,
    },
  ) == #"f8f6b4898566ccbffd6fc0cf2d714cc411d3bd64ca4ca6d775e9269028e6fab0"
}

test nft_name_output_index_65535() {
  nft_name(
    OutputReference {
      transaction_id: #"000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
      output_index: 65535,
    },
  ) == #"ecd2c79574b15a5941563ab642e85ffe1c7fd1ef8ac89ef0e5ea6ad14c50222a"
}

// --- Bitmap (MSB first) -------------------------------------------------

fn golden_bitmap() -> ByteArray {
  bytearray.replicate(512, 0)
    |> set_claimed(0)
    |> set_claimed(7)
    |> set_claimed(8)
    |> set_claimed(4095)
}

test bitmap_sets_expected_bytes() {
  let bm = golden_bitmap()
  and {
    bytearray.length(bm) == 512,
    bytearray.at(bm, 0) == 0x81,
    bytearray.at(bm, 1) == 0x80,
    bytearray.at(bm, 511) == 0x1,
    bytearray.foldl(bm, 0, fn(byte, acc) { acc + byte }) == 258,
  }
}

test bitmap_reads_only_set_indices() {
  let bm = golden_bitmap()
  and {
    is_claimed(bm, 0),
    is_claimed(bm, 7),
    is_claimed(bm, 8),
    is_claimed(bm, 4095),
    !is_claimed(bm, 1),
    !is_claimed(bm, 6),
    !is_claimed(bm, 9),
    !is_claimed(bm, 4094),
  }
}

// `bitmap.test_bit_example`: the indices in 0..23 set in #"8b765f".
test bitmap_matches_stdlib_test_bit_example() {
  let set_indices = [0, 4, 6, 7, 9, 10, 11, 13, 14, 17, 19, 20, 21, 22, 23]
  claimed_indices(#"8b765f", 0, 24) == set_indices
}

test t05_setting_a_claimed_index_again_fails() fail {
  bytearray.length(set_claimed(golden_bitmap(), 8)) > 0
}

// --- Merkle tree --------------------------------------------------------

test merkle_n1_leaf_0() {
  let leaf = leaf_hash(
    0,
    #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0",
    1000,
  )
  let proof = []
  and {
    leaf == #"d70eb9a83d9129df810cec529ccfba345e3bfd0d2fa49c57adbe1da4edb1aee3",
    list_length(proof) == tree_depth(1),
    root_from_proof(0, leaf, proof) == #"d70eb9a83d9129df810cec529ccfba345e3bfd0d2fa49c57adbe1da4edb1aee3",
  }
}

test merkle_n4_leaf_0() {
  let leaf = leaf_hash(
    0,
    #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0",
    1000,
  )
  let proof = [
    #"56266329b22cc0c2b05f03fcb5f23fa61c32c4df75415af22329344b11ddb6ab",
    #"37dd51b401d530df83b1f4a28525125ac031b46cf6b1857e4173a328b50b73fb",
  ]
  and {
    leaf == #"d70eb9a83d9129df810cec529ccfba345e3bfd0d2fa49c57adbe1da4edb1aee3",
    list_length(proof) == tree_depth(4),
    root_from_proof(0, leaf, proof) == #"8f30f1e4582a98d115207c9d3b8311416b88a721f94dca7ac7144d6e59043045",
  }
}

test merkle_n4_leaf_1() {
  let leaf = leaf_hash(
    1,
    #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1",
    2000,
  )
  let proof = [
    #"d70eb9a83d9129df810cec529ccfba345e3bfd0d2fa49c57adbe1da4edb1aee3",
    #"37dd51b401d530df83b1f4a28525125ac031b46cf6b1857e4173a328b50b73fb",
  ]
  and {
    leaf == #"56266329b22cc0c2b05f03fcb5f23fa61c32c4df75415af22329344b11ddb6ab",
    list_length(proof) == tree_depth(4),
    root_from_proof(1, leaf, proof) == #"8f30f1e4582a98d115207c9d3b8311416b88a721f94dca7ac7144d6e59043045",
  }
}

test merkle_n4_leaf_2() {
  let leaf = leaf_hash(
    2,
    #"a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2",
    3000,
  )
  let proof = [
    #"220154278dda602dde2287b225bb57e68ad98dacd76d70dacb466b7abb1a38d9",
    #"3d6c143ed390bb4fa315667f2b4b787409f71dc297a328c2145994ee8876f497",
  ]
  and {
    leaf == #"c7a821672215bba06c03b6b6e0854ca28f0f4dd16e05de41ee596ae190d81044",
    list_length(proof) == tree_depth(4),
    root_from_proof(2, leaf, proof) == #"8f30f1e4582a98d115207c9d3b8311416b88a721f94dca7ac7144d6e59043045",
  }
}

test merkle_n4_leaf_3() {
  let leaf = leaf_hash(
    3,
    #"a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3",
    4000,
  )
  let proof = [
    #"c7a821672215bba06c03b6b6e0854ca28f0f4dd16e05de41ee596ae190d81044",
    #"3d6c143ed390bb4fa315667f2b4b787409f71dc297a328c2145994ee8876f497",
  ]
  and {
    leaf == #"220154278dda602dde2287b225bb57e68ad98dacd76d70dacb466b7abb1a38d9",
    list_length(proof) == tree_depth(4),
    root_from_proof(3, leaf, proof) == #"8f30f1e4582a98d115207c9d3b8311416b88a721f94dca7ac7144d6e59043045",
  }
}

test merkle_n5_leaf_0() {
  let leaf = leaf_hash(
    0,
    #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0",
    1000,
  )
  let proof = [
    #"56266329b22cc0c2b05f03fcb5f23fa61c32c4df75415af22329344b11ddb6ab",
    #"37dd51b401d530df83b1f4a28525125ac031b46cf6b1857e4173a328b50b73fb",
    #"2377f907c76acaf8247cad3ce5d46f449fbd61a114b8ea875efc5729de18c75e",
  ]
  and {
    leaf == #"d70eb9a83d9129df810cec529ccfba345e3bfd0d2fa49c57adbe1da4edb1aee3",
    list_length(proof) == tree_depth(5),
    root_from_proof(0, leaf, proof) == #"be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e8",
  }
}

test merkle_n5_leaf_1() {
  let leaf = leaf_hash(
    1,
    #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1",
    2000,
  )
  let proof = [
    #"d70eb9a83d9129df810cec529ccfba345e3bfd0d2fa49c57adbe1da4edb1aee3",
    #"37dd51b401d530df83b1f4a28525125ac031b46cf6b1857e4173a328b50b73fb",
    #"2377f907c76acaf8247cad3ce5d46f449fbd61a114b8ea875efc5729de18c75e",
  ]
  and {
    leaf == #"56266329b22cc0c2b05f03fcb5f23fa61c32c4df75415af22329344b11ddb6ab",
    list_length(proof) == tree_depth(5),
    root_from_proof(1, leaf, proof) == #"be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e8",
  }
}

test merkle_n5_leaf_2() {
  let leaf = leaf_hash(
    2,
    #"a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2",
    3000,
  )
  let proof = [
    #"220154278dda602dde2287b225bb57e68ad98dacd76d70dacb466b7abb1a38d9",
    #"3d6c143ed390bb4fa315667f2b4b787409f71dc297a328c2145994ee8876f497",
    #"2377f907c76acaf8247cad3ce5d46f449fbd61a114b8ea875efc5729de18c75e",
  ]
  and {
    leaf == #"c7a821672215bba06c03b6b6e0854ca28f0f4dd16e05de41ee596ae190d81044",
    list_length(proof) == tree_depth(5),
    root_from_proof(2, leaf, proof) == #"be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e8",
  }
}

test merkle_n5_leaf_3() {
  let leaf = leaf_hash(
    3,
    #"a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3",
    4000,
  )
  let proof = [
    #"c7a821672215bba06c03b6b6e0854ca28f0f4dd16e05de41ee596ae190d81044",
    #"3d6c143ed390bb4fa315667f2b4b787409f71dc297a328c2145994ee8876f497",
    #"2377f907c76acaf8247cad3ce5d46f449fbd61a114b8ea875efc5729de18c75e",
  ]
  and {
    leaf == #"220154278dda602dde2287b225bb57e68ad98dacd76d70dacb466b7abb1a38d9",
    list_length(proof) == tree_depth(5),
    root_from_proof(3, leaf, proof) == #"be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e8",
  }
}

test merkle_n5_leaf_4() {
  let leaf = leaf_hash(
    4,
    #"a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4",
    5000,
  )
  let proof = [
    #"551e2726ee7e4ffebbf1dc200f9460ad427bd99443b8e3e90935528cb22c9394",
    #"3444c27d22b97421de06cc88cf8d8fbfec01a6f9666a4d585dfebe4a76495cff",
    #"8f30f1e4582a98d115207c9d3b8311416b88a721f94dca7ac7144d6e59043045",
  ]
  and {
    leaf == #"551e2726ee7e4ffebbf1dc200f9460ad427bd99443b8e3e90935528cb22c9394",
    list_length(proof) == tree_depth(5),
    root_from_proof(4, leaf, proof) == #"be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e8",
  }
}

// `merkle.leaf_cases`: the 16-byte maximum amount 2^128 - 1.
test merkle_leaf_max_amount() {
  leaf_hash(
    3,
    #"a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3",
    340282366920938463463374607431768211455,
  ) == #"4c222d89dd0445f1286a378afaadbee2aba3aa5c668e934fb50c3d01bf29e750"
}

test tree_depth_matches_spec() {
  and {
    tree_depth(1) == 0,
    tree_depth(2) == 1,
    tree_depth(4) == 2,
    tree_depth(5) == 3,
    tree_depth(4096) == 12,
    tree_depth(4097) == 13,
  }
}

test t04_forged_amount_does_not_reach_root() {
  let forged = leaf_hash(
    3,
    #"a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3",
    4001,
  )
  root_from_proof(
    3,
    forged,
    [
      #"c7a821672215bba06c03b6b6e0854ca28f0f4dd16e05de41ee596ae190d81044",
      #"3d6c143ed390bb4fa315667f2b4b787409f71dc297a328c2145994ee8876f497",
      #"2377f907c76acaf8247cad3ce5d46f449fbd61a114b8ea875efc5729de18c75e",
    ],
  ) != #"be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e8"
}

test t04_forged_beneficiary_does_not_reach_root() {
  let forged = leaf_hash(
    3,
    #"a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4",
    4000,
  )
  root_from_proof(
    3,
    forged,
    [
      #"c7a821672215bba06c03b6b6e0854ca28f0f4dd16e05de41ee596ae190d81044",
      #"3d6c143ed390bb4fa315667f2b4b787409f71dc297a328c2145994ee8876f497",
      #"2377f907c76acaf8247cad3ce5d46f449fbd61a114b8ea875efc5729de18c75e",
    ],
  ) != #"be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e8"
}

// With N = 5 the last leaf is duplicated, so index 5 is an alias of leaf 4 at
// the tree level: the bare leaf hash reaches the root from either index. The
// leaf hash commits to its index, so recomputing it for index 5 breaks the
// alias; the validator also requires index < total_leaves.
test t05_alias_index_needs_the_index_in_the_leaf() {
  let leaf_4 = leaf_hash(
    4,
    #"a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4",
    5000,
  )
  let leaf_5 = leaf_hash(
    5,
    #"a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4",
    5000,
  )
  // `merkle.alias_leaf.leaf`
  let alias_leaf = #"2bfaf5719bc419cb91dcf4fc9684e6425f5b5ad8f2146a5a0e02aff275a7f5a3"
  let proof = [
    #"551e2726ee7e4ffebbf1dc200f9460ad427bd99443b8e3e90935528cb22c9394",
    #"3444c27d22b97421de06cc88cf8d8fbfec01a6f9666a4d585dfebe4a76495cff",
    #"8f30f1e4582a98d115207c9d3b8311416b88a721f94dca7ac7144d6e59043045",
  ]
  and {
    leaf_5 == alias_leaf,
    leaf_5 != leaf_4,
    root_from_proof(5, leaf_4, proof) == #"be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e8",
    root_from_proof(5, leaf_5, proof) != #"be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e8",
  }
}

// --- VestingDatum -------------------------------------------------------

test vesting_datum_cbor_matches_golden_vector() {
  let datum = claim_vesting_datum(
    #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0",
    #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
    #"45504f4348",
    1000,
    1765400000000,
    1773176000000,
  )
  and {
    datum.recovery_time == 1775768000000,
    cbor.serialise(datum) == #"d8799fd8799f581ca0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0ffd8799f581ca0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0ff9fd8799f581ccccccccccccccccccccccccccccccccccccccccccccccccccccccccc4545504f43481903e8ffff1b0000019b0a0a36001b0000019cd9868e001b0000019d74055600ff",
  }
}

// --- Campaign datum and redeemers ---------------------------------------
// Expected CBOR copied from `campaign` in spec/test-vectors.json; the
// off-chain encoders (off-chain/src/core/datums.ts) read the same file.

test campaign_datum_cbor_matches_golden_vector() {
  let datum = CampaignDatum {
    owner: #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0",
    reward_token: (
      #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      #"45504f4348",
    ),
    merkle_root: #"be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e8",
    total_leaves: 5,
    claimed: #"00",
    vesting_start: 1765400000000,
    vesting_end: 1773176000000,
    claim_deadline: 1767992000000,
  }
  cbor.serialise(datum) == #"d8799f581ca0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a09f581ccccccccccccccccccccccccccccccccccccccccccccccccccccccccc4545504f4348ff5820be2955d6fe1edf75d519a46360138f4936f06f652efbfac170654c25a91c36e80541001b0000019b0a0a36001b0000019cd9868e001b0000019ba488fe00ff"
}

test mint_create_cbor_matches_golden_vector() {
  let redeemer: MintAction = Create {
    seed: OutputReference {
      transaction_id: #"000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
      output_index: 1,
    },
  }
  cbor.serialise(redeemer) == #"d8799fd8799f5820000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f01ffff"
}

test mint_burn_cbor_matches_golden_vector() {
  let redeemer: MintAction = Burn
  cbor.serialise(redeemer) == #"d87a80"
}

test spend_claim_cbor_matches_golden_vector() {
  let redeemer: SpendAction = Claim {
    index: 1,
    beneficiary: #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1",
    amount: 2000,
    proof: [
      #"d70eb9a83d9129df810cec529ccfba345e3bfd0d2fa49c57adbe1da4edb1aee3",
      #"37dd51b401d530df83b1f4a28525125ac031b46cf6b1857e4173a328b50b73fb",
      #"2377f907c76acaf8247cad3ce5d46f449fbd61a114b8ea875efc5729de18c75e",
    ],
  }
  cbor.serialise(redeemer) == #"d8799f01581ca1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a11907d09f5820d70eb9a83d9129df810cec529ccfba345e3bfd0d2fa49c57adbe1da4edb1aee3582037dd51b401d530df83b1f4a28525125ac031b46cf6b1857e4173a328b50b73fb58202377f907c76acaf8247cad3ce5d46f449fbd61a114b8ea875efc5729de18c75effff"
}

test spend_claim_empty_proof_cbor_matches_golden_vector() {
  let redeemer: SpendAction = Claim {
    index: 0,
    beneficiary: #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0",
    amount: 1000,
    proof: [],
  }
  cbor.serialise(redeemer) == #"d8799f00581ca0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a01903e880ff"
}

test spend_close_cbor_matches_golden_vector() {
  let redeemer: SpendAction = Close
  cbor.serialise(redeemer) == #"d87a80"
}

fn claimed_indices(bitmap: ByteArray, from: Int, to: Int) -> List<Int> {
  if from >= to {
    []
  } else if is_claimed(bitmap, from) {
    [from, ..claimed_indices(bitmap, from + 1, to)]
  } else {
    claimed_indices(bitmap, from + 1, to)
  }
}

fn list_length(xs: List<a>) -> Int {
  when xs is {
    [] -> 0
    [_, ..rest] -> 1 + list_length(rest)
  }
}
