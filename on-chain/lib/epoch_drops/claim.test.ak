//// Tests of the `spend` handler's `Claim`. Every negative test applies a
//// single attack to a valid claim and is named after the threat it covers in
//// `spec/epoch-drop.md` ("Threats and tests").

use aiken/interval
use cardano/address.{Address, VerificationKey}
use cardano/assets.{Assets, add, from_lovelace}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/vesting/types.{VestingDatum} as vesting_types
use epoch_drops/campaign.{validate_claim}
use epoch_drops/encoding.{
  claim_vesting_datum, leaf_hash, node_hash, recovery_delay, root_from_proof,
}
use epoch_drops/types.{CampaignDatum}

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

const attacker = #"ffffffffffffffffffffffffffffffffffffffffffffffffffffffff"

const locked = 10_000

const vesting_start = 1_000

const vesting_end = 2_000

const deadline = 5_000

/// The claimed leaf: index 2 of a 5-leaf tree.
const index = 2

const amount = 300

/// Beneficiary of leaf `i`: 28 bytes, all `0xb0 + i`.
fn beneficiary(i: Int) -> ByteArray {
  when i is {
    0 -> #"b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0"
    1 -> #"b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1"
    2 -> #"b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2"
    3 -> #"b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3"
    _ -> #"b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4"
  }
}

/// Allocation of leaf `i`.
fn allocation(i: Int) -> Int {
  100 * ( i + 1 )
}

// The N = 5 tree, built with the encoding helpers. Odd levels duplicate their
// last node: 5 leaves -> [n01, n23, n44] -> [n0123, n4444] -> root.

fn leaf(i: Int) -> ByteArray {
  leaf_hash(i, beneficiary(i), allocation(i))
}

fn n01() -> ByteArray {
  node_hash(leaf(0), leaf(1))
}

fn n23() -> ByteArray {
  node_hash(leaf(2), leaf(3))
}

fn n44() -> ByteArray {
  node_hash(leaf(4), leaf(4))
}

fn n0123() -> ByteArray {
  node_hash(n01(), n23())
}

fn n4444() -> ByteArray {
  node_hash(n44(), n44())
}

fn root() -> ByteArray {
  node_hash(n0123(), n4444())
}

fn proof_2() -> List<ByteArray> {
  [leaf(3), n01(), n4444()]
}

fn proof_4() -> List<ByteArray> {
  [leaf(4), n44(), n0123()]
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

/// Input datum: index 0 has already claimed.
fn input_datum() -> CampaignDatum {
  CampaignDatum {
    owner,
    reward_token: (reward_policy, reward_name),
    merkle_root: root(),
    total_leaves: 5,
    claimed: #"80",
    vesting_start,
    vesting_end,
    claim_deadline: deadline,
  }
}

/// Continuation datum: the input datum with bit 2 set as well.
fn output_datum() -> CampaignDatum {
  CampaignDatum { ..input_datum(), claimed: #"a0" }
}

fn campaign_value(tokens: Int) -> Assets {
  from_lovelace(2_000_000)
    |> add(own_policy, nft, 1)
    |> add(reward_policy, reward_name, tokens)
}

fn campaign_input(datum: CampaignDatum) -> Input {
  Input {
    output_reference: own_ref(),
    output: Output {
      address: campaign_address(),
      value: campaign_value(locked),
      datum: InlineDatum(datum),
      reference_script: None,
    },
  }
}

fn wallet_input() -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      output_index: 3,
    },
    output: Output {
      address: address.from_verification_key(attacker),
      value: from_lovelace(20_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

fn continuation(datum: CampaignDatum) -> Output {
  Output {
    address: campaign_address(),
    value: campaign_value(locked - amount),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn vesting_datum() -> VestingDatum {
  claim_vesting_datum(
    beneficiary(index),
    reward_policy,
    reward_name,
    amount,
    vesting_start,
    vesting_end,
  )
}

fn vesting_output(datum: VestingDatum) -> Output {
  Output {
    address: address.from_script(vesting_hash),
    value: from_lovelace(1_500_000) |> add(reward_policy, reward_name, amount),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

/// A valid `Claim` of leaf 2: one campaign input, the continuation with bit 2
/// set and 300 tokens less, the vesting output, and an upper bound at the
/// deadline.
fn claim_tx() -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [campaign_input(input_datum()), wallet_input()],
    outputs: [continuation(output_datum()), vesting_output(vesting_datum())],
    validity_range: interval.before(deadline),
  }
}

fn claim(tx: Transaction) -> Bool {
  validate_claim(
    vesting_hash,
    input_datum(),
    index,
    beneficiary(index),
    amount,
    proof_2(),
    own_ref(),
    tx,
  )
}

/// `claim_tx` with the vesting output replaced.
fn with_vesting(output: Output) -> Transaction {
  Transaction { ..claim_tx(), outputs: [continuation(output_datum()), output] }
}

/// `claim_tx` with the continuation replaced.
fn with_continuation(output: Output) -> Transaction {
  Transaction {
    ..claim_tx(),
    outputs: [output, vesting_output(vesting_datum())],
  }
}

/// `claim_tx` and the redeemer of leaf 2, over a campaign whose input datum is
/// `datum` and whose continuation datum is `next`.
fn claim_over(
  datum: CampaignDatum,
  next: CampaignDatum,
  proof: List<ByteArray>,
) -> Bool {
  validate_claim(
    vesting_hash,
    datum,
    index,
    beneficiary(index),
    amount,
    proof,
    own_ref(),
    Transaction {
      ..claim_tx(),
      inputs: [campaign_input(datum), wallet_input()],
      outputs: [continuation(next), vesting_output(vesting_datum())],
    },
  )
}

// --- Happy paths ------------------------------------------------------------

test claim_valid_leaf() {
  claim(claim_tx())
}

test claim_last_leaf_of_odd_tree() {
  let datum = CampaignDatum { ..input_datum(), claimed: #"88" }
  validate_claim(
    vesting_hash,
    input_datum(),
    4,
    beneficiary(4),
    allocation(4),
    proof_4(),
    own_ref(),
    Transaction {
      ..claim_tx(),
      outputs: [
        Output {
          ..continuation(datum),
          value: campaign_value(locked - allocation(4)),
        },
        Output {
          ..vesting_output(
            claim_vesting_datum(
              beneficiary(4),
              reward_policy,
              reward_name,
              allocation(4),
              vesting_start,
              vesting_end,
            ),
          ),
          value: from_lovelace(1_500_000)
            |> add(reward_policy, reward_name, allocation(4)),
        },
      ],
    },
  )
}

test claim_continuation_may_hold_more_ada() {
  let output = continuation(output_datum())
  claim(
    with_continuation(
      Output { ..output, value: output.value |> add("", "", 1_000_000) },
    ),
  )
}

test claim_continuation_losing_ada_fails() fail {
  let output = continuation(output_datum())
  claim(
    with_continuation(
      Output { ..output, value: output.value |> add("", "", -1) },
    ),
  )
}

// --- T4: Merkle proof -------------------------------------------------------

test t04_forged_proof_fails() fail {
  validate_claim(
    vesting_hash,
    input_datum(),
    index,
    beneficiary(index),
    amount,
    [leaf(3), n01(), n0123()],
    own_ref(),
    claim_tx(),
  )
}

// The root is computed from the extra sibling, so only the length is wrong.
test t04_proof_too_long_fails() fail {
  let proof = [leaf(3), n01(), n4444(), n4444()]
  let forged_root = root_from_proof(index, leaf(index), proof)
  let datum = CampaignDatum { ..input_datum(), merkle_root: forged_root }
  claim_over(datum, CampaignDatum { ..datum, claimed: #"a0" }, proof)
}

test t04_proof_too_short_fails() fail {
  let proof = [leaf(3), n01()]
  let forged_root = root_from_proof(index, leaf(index), proof)
  let datum = CampaignDatum { ..input_datum(), merkle_root: forged_root }
  claim_over(datum, CampaignDatum { ..datum, claimed: #"a0" }, proof)
}

// --- T5: each leaf at most once ---------------------------------------------

test t05_same_index_twice_fails() fail {
  let datum = CampaignDatum { ..input_datum(), claimed: #"a0" }
  claim_over(datum, datum, proof_2())
}

// Index 5 with N = 5 reuses leaf 4's data and proof (leaf 4 is its sibling).
test t05_alias_index_of_duplicated_leaf_fails() fail {
  validate_claim(
    vesting_hash,
    input_datum(),
    5,
    beneficiary(4),
    allocation(4),
    proof_4(),
    own_ref(),
    Transaction {
      ..claim_tx(),
      outputs: [
        Output {
          ..continuation(CampaignDatum { ..input_datum(), claimed: #"84" }),
          value: campaign_value(locked - allocation(4)),
        },
        Output {
          ..vesting_output(
            claim_vesting_datum(
              beneficiary(4),
              reward_policy,
              reward_name,
              allocation(4),
              vesting_start,
              vesting_end,
            ),
          ),
          value: from_lovelace(1_500_000)
            |> add(reward_policy, reward_name, allocation(4)),
        },
      ],
    },
  )
}

// The root is built so that a proof for index 5 reaches it: only the bound
// `index < total_leaves` rejects the claim.
test t05_alias_index_rejected_by_bound_fails() fail {
  let forged_root = root_from_proof(
    5,
    leaf_hash(5, beneficiary(index), amount),
    proof_2(),
  )
  let datum = CampaignDatum { ..input_datum(), merkle_root: forged_root }
  validate_claim(
    vesting_hash,
    datum,
    5,
    beneficiary(index),
    amount,
    proof_2(),
    own_ref(),
    Transaction {
      ..claim_tx(),
      inputs: [campaign_input(datum), wallet_input()],
      outputs: [
        continuation(CampaignDatum { ..datum, claimed: #"84" }),
        vesting_output(vesting_datum()),
      ],
    },
  )
}

test t05_negative_index_fails() fail {
  validate_claim(
    vesting_hash,
    input_datum(),
    -1,
    beneficiary(index),
    amount,
    proof_2(),
    own_ref(),
    claim_tx(),
  )
}

// --- T6: amount -------------------------------------------------------------

test t06_more_than_allocated_fails() fail {
  validate_claim(
    vesting_hash,
    input_datum(),
    index,
    beneficiary(index),
    amount + 100,
    proof_2(),
    own_ref(),
    Transaction {
      ..claim_tx(),
      outputs: [
        Output {
          ..continuation(output_datum()),
          value: campaign_value(locked - amount - 100),
        },
        Output {
          ..vesting_output(
            claim_vesting_datum(
              beneficiary(index),
              reward_policy,
              reward_name,
              amount + 100,
              vesting_start,
              vesting_end,
            ),
          ),
          value: from_lovelace(1_500_000)
            |> add(reward_policy, reward_name, amount + 100),
        },
      ],
    },
  )
}

// The root commits to a zero-amount leaf, so only `amount > 0` is violated.
test t06_zero_amount_fails() fail {
  let forged_root = root_from_proof(
    index,
    leaf_hash(index, beneficiary(index), 0),
    proof_2(),
  )
  let datum = CampaignDatum { ..input_datum(), merkle_root: forged_root }
  validate_claim(
    vesting_hash,
    datum,
    index,
    beneficiary(index),
    0,
    proof_2(),
    own_ref(),
    Transaction {
      ..claim_tx(),
      inputs: [campaign_input(datum), wallet_input()],
      outputs: [
        Output {
          ..continuation(CampaignDatum { ..datum, claimed: #"a0" }),
          value: campaign_value(locked),
        },
        Output {
          ..vesting_output(
            claim_vesting_datum(
              beneficiary(index),
              reward_policy,
              reward_name,
              0,
              vesting_start,
              vesting_end,
            ),
          ),
          value: from_lovelace(1_500_000),
        },
      ],
    },
  )
}

// --- T7: tokens go to the beneficiary's vesting ------------------------------

test t07_no_vesting_output_fails() fail {
  claim(Transaction { ..claim_tx(), outputs: [continuation(output_datum())] })
}

test t07_vesting_for_someone_else_fails() fail {
  claim(
    with_vesting(
      vesting_output(
        claim_vesting_datum(
          attacker,
          reward_policy,
          reward_name,
          amount,
          vesting_start,
          vesting_end,
        ),
      ),
    ),
  )
}

// --- T8: one campaign input -------------------------------------------------

// A second campaign (no stake credential) claims too and both share the one
// vesting output.
test t08_two_campaign_inputs_fail() fail {
  let other_address = address.from_script(own_policy)
  let other_input = Input {
    output_reference: OutputReference {
      transaction_id: #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      output_index: 0,
    },
    output: Output {
      ..campaign_input(input_datum()).output,
      address: other_address,
    },
  }
  claim(
    Transaction {
      ..claim_tx(),
      inputs: [campaign_input(input_datum()), other_input, wallet_input()],
      outputs: [
        continuation(output_datum()),
        Output { ..continuation(output_datum()), address: other_address },
        vesting_output(vesting_datum()),
      ],
    },
  )
}

// --- T9: deadline -----------------------------------------------------------

test t09_claim_after_deadline_fails() fail {
  claim(
    Transaction { ..claim_tx(), validity_range: interval.before(deadline + 1) },
  )
}

// --- T11: NFT and datum stay -------------------------------------------------

test t11_nft_removed_fails() fail {
  let output = continuation(output_datum())
  claim(
    Transaction {
      ..claim_tx(),
      outputs: [
        Output { ..output, value: output.value |> add(own_policy, nft, -1) },
        vesting_output(vesting_datum()),
        Output {
          address: address.from_verification_key(attacker),
          value: from_lovelace(1_500_000) |> add(own_policy, nft, 1),
          datum: NoDatum,
          reference_script: None,
        },
      ],
    },
  )
}

test t11_merkle_root_changed_fails() fail {
  claim(
    with_continuation(
      continuation(
        CampaignDatum {
          ..output_datum(),
          merkle_root: #"1111111111111111111111111111111111111111111111111111111111111111",
        },
      ),
    ),
  )
}

test t11_claim_deadline_changed_fails() fail {
  claim(
    with_continuation(
      continuation(CampaignDatum { ..output_datum(), claim_deadline: 9_000 }),
    ),
  )
}

test t11_another_bit_set_fails() fail {
  claim(
    with_continuation(
      continuation(CampaignDatum { ..output_datum(), claimed: #"a8" }),
    ),
  )
}

// --- T12: the datum never grows ----------------------------------------------

test t12_bitmap_grows_fails() fail {
  claim(
    with_continuation(
      continuation(CampaignDatum { ..output_datum(), claimed: #"a000" }),
    ),
  )
}

// --- T13: no foreign tokens or reference script -----------------------------

test t13_foreign_token_on_continuation_fails() fail {
  let output = continuation(output_datum())
  claim(
    with_continuation(
      Output { ..output, value: output.value |> add(#"dd", "junk", 1) },
    ),
  )
}

test t13_reference_script_on_continuation_fails() fail {
  claim(
    with_continuation(
      Output {
        ..continuation(output_datum()),
        reference_script: Some(
          #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        ),
      },
    ),
  )
}

test t13_foreign_token_on_vesting_output_fails() fail {
  let output = vesting_output(vesting_datum())
  claim(
    with_vesting(
      Output { ..output, value: output.value |> add(#"dd", "junk", 1) },
    ),
  )
}

test t13_reference_script_on_vesting_output_fails() fail {
  claim(
    with_vesting(
      Output {
        ..vesting_output(vesting_datum()),
        reference_script: Some(
          #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        ),
      },
    ),
  )
}

// --- T14: finite validity bound ---------------------------------------------

test t14_infinite_upper_bound_fails() fail {
  claim(Transaction { ..claim_tx(), validity_range: interval.after(0) })
}

// --- T15: no foreign stake credential ---------------------------------------

test t15_vesting_output_with_stake_credential_fails() fail {
  claim(
    with_vesting(
      Output {
        ..vesting_output(vesting_datum()),
        address: address.from_script(vesting_hash)
          |> address.with_delegation_key(attacker),
      },
    ),
  )
}

test t15_continuation_at_another_stake_credential_fails() fail {
  claim(
    with_continuation(
      Output {
        ..continuation(output_datum()),
        address: address.from_script(own_policy)
          |> address.with_delegation_key(attacker),
      },
    ),
  )
}

// --- T16: exact vesting schedule and locker ---------------------------------

test t16_wrong_start_time_fails() fail {
  claim(
    with_vesting(
      vesting_output(VestingDatum { ..vesting_datum(), start_time: 1_500 }),
    ),
  )
}

test t16_wrong_end_time_fails() fail {
  claim(
    with_vesting(
      vesting_output(VestingDatum { ..vesting_datum(), end_time: 3_000 }),
    ),
  )
}

test t16_recovery_not_after_end_fails() fail {
  claim(
    with_vesting(
      vesting_output(
        VestingDatum { ..vesting_datum(), recovery_time: vesting_end },
      ),
    ),
  )
}

test t16_recovery_other_than_30_days_fails() fail {
  claim(
    with_vesting(
      vesting_output(
        VestingDatum {
          ..vesting_datum(),
          recovery_time: vesting_end + recovery_delay + 1,
        },
      ),
    ),
  )
}

test t16_locker_other_than_beneficiary_fails() fail {
  claim(
    with_vesting(
      vesting_output(
        VestingDatum { ..vesting_datum(), locker: VerificationKey(attacker) },
      ),
    ),
  )
}
