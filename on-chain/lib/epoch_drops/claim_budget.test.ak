//// Budget of the `spend` handler's `Claim` at the MVP limit (spec "MVP
//// limit"): N = 4096 leaves, so a 512-byte `claimed` bitmap and 12-sibling
//// proofs. The claimed leaf is the last one, index 4095.
////
//// The proof is valid by construction: the Merkle root is folded from the
//// leaf and 12 arbitrary sibling hashes with `root_from_proof`, so no
//// 4096-leaf tree is materialised.
////
//// `claim_4096_budget` builds its fixtures at run time, so its units include
//// fixture construction. `claim_4096_validator_budget` uses module constants,
//// which the compiler evaluates ahead of time, so its units are those of
//// `validate_claim` alone (plus applying it to constant arguments).

use aiken/collection/list
use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Address}
use cardano/assets.{Assets, add, from_lovelace}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use epoch_drops/campaign.{validate_claim}
use epoch_drops/encoding.{claim_vesting_datum, leaf_hash, root_from_proof}
use epoch_drops/types.{CampaignDatum, max_leaves}

// --- Fixtures ---------------------------------------------------------------

const own_policy = #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

/// The contracts-library v0.2.0 linear vesting script hash.
const vesting_hash = #"22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1"

const reward_policy =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const reward_name = "EPOCH"

const nft = #"b6307dd5706a47e6e151fceb0b1e4d82b6d3f0e9717e0a05c5d22bf950279218"

const owner = #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0"

const creator_stake =
  #"d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0"

const payer = #"ffffffffffffffffffffffffffffffffffffffffffffffffffffffff"

const beneficiary = #"b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4"

const locked = 10_000_000

const amount = 300

const vesting_start = 1_000

const vesting_end = 2_000

const deadline = 5_000

/// The last leaf of a full tree.
const index = max_leaves - 1

/// Sibling `k` (leaf level first): 32 bytes, all `0x10 + k`.
fn sibling(k: Int) -> ByteArray {
  bytearray.replicate(32, 16 + k)
}

/// The first `depth` siblings of the proof.
fn proof(depth: Int) -> List<ByteArray> {
  list.map(list.range(0, depth - 1), sibling)
}

/// Root reached by `proof(depth)` from the claimed leaf.
fn root(depth: Int) -> ByteArray {
  root_from_proof(index, leaf_hash(index, beneficiary, amount), proof(depth))
}

/// 512-byte bitmap, every bit clear.
fn empty_bitmap() -> ByteArray {
  bytearray.replicate(max_leaves / 8, 0)
}

/// 512-byte bitmap, only bit 4095 (the last bit of the last byte) set.
fn last_bit_set() -> ByteArray {
  bytearray.concat(bytearray.replicate(max_leaves / 8 - 1, 0), #"01")
}

fn input_datum(depth: Int) -> CampaignDatum {
  CampaignDatum {
    owner,
    reward_token: (reward_policy, reward_name),
    merkle_root: root(depth),
    total_leaves: max_leaves,
    claimed: empty_bitmap(),
    vesting_start,
    vesting_end,
    claim_deadline: deadline,
  }
}

fn own_ref() -> OutputReference {
  OutputReference {
    transaction_id: #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    output_index: 0,
  }
}

fn campaign_address() -> Address {
  address.from_script(own_policy)
    |> address.with_delegation_key(creator_stake)
}

fn campaign_value(tokens: Int) -> Assets {
  from_lovelace(2_000_000)
    |> add(own_policy, nft, 1)
    |> add(reward_policy, reward_name, tokens)
}

/// A valid `Claim` of leaf 4095 over the campaign whose datum is `datum`: one
/// campaign input, the continuation with bit 4095 set and `amount` tokens
/// less, the vesting output, and an upper bound at the deadline.
fn claim_tx(datum: CampaignDatum) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: own_ref(),
        output: Output {
          address: campaign_address(),
          value: campaign_value(locked),
          datum: InlineDatum(datum),
          reference_script: None,
        },
      },
      Input {
        output_reference: OutputReference {
          transaction_id: #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          output_index: 3,
        },
        output: Output {
          address: address.from_verification_key(payer),
          value: from_lovelace(20_000_000),
          datum: NoDatum,
          reference_script: None,
        },
      },
    ],
    outputs: [
      Output {
        address: campaign_address(),
        value: campaign_value(locked - amount),
        datum: InlineDatum(CampaignDatum { ..datum, claimed: last_bit_set() }),
        reference_script: None,
      },
      Output {
        address: address.from_script(vesting_hash),
        value: from_lovelace(1_500_000)
          |> add(reward_policy, reward_name, amount),
        datum: InlineDatum(
          claim_vesting_datum(
            beneficiary,
            reward_policy,
            reward_name,
            amount,
            vesting_start,
            vesting_end,
          ),
        ),
        reference_script: None,
      },
    ],
    validity_range: interval.before(deadline),
  }
}

/// `Claim` of leaf 4095 with a `depth`-sibling proof over a tree whose root
/// that proof reaches.
fn claim_4096(depth: Int) -> Bool {
  let datum = input_datum(depth)
  validate_claim(
    vesting_hash,
    datum,
    index,
    beneficiary,
    amount,
    proof(depth),
    own_ref(),
    claim_tx(datum),
  )
}

// Compile-time fixtures of `claim_4096_validator_budget`.

const const_datum: CampaignDatum = input_datum(12)

const const_proof: List<ByteArray> = proof(12)

const const_own_ref: OutputReference = own_ref()

const const_tx: Transaction = claim_tx(input_datum(12))

// --- Budget -----------------------------------------------------------------

// Units include building the fixtures (root, bitmaps, transaction).
test claim_4096_budget() {
  claim_4096(12)
}

// Units are those of `validate_claim` on constant arguments.
test claim_4096_validator_budget() {
  validate_claim(
    vesting_hash,
    const_datum,
    index,
    beneficiary,
    amount,
    const_proof,
    const_own_ref,
    const_tx,
  )
}

// The fixtures are tight: the same claim with an 11-sibling proof (whose root
// is valid for 11 levels) fails on the proof length alone.
test claim_4096_eleven_siblings_fails() fail {
  claim_4096(11)
}

// --- Fixture sanity ---------------------------------------------------------

test claim_4096_bitmaps() {
  and {
    bytearray.length(empty_bitmap()) == 512,
    bytearray.length(last_bit_set()) == 512,
    !encoding.is_claimed(empty_bitmap(), index),
    encoding.set_claimed(empty_bitmap(), index) == last_bit_set(),
    list.length(proof(12)) == encoding.tree_depth(max_leaves),
  }
}
