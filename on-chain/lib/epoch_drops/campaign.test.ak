//// Tests of the `mint` handler (`Create`, `Burn`). Every negative test applies
//// a single change to a valid transaction and is named after the threat it
//// covers in `spec/epoch-drop.md` ("Threats and tests").

use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Address}
use cardano/assets.{add, from_asset, from_lovelace, zero}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use epoch_drops/campaign.{fee_for, validate_burn, validate_create}
use epoch_drops/encoding
use epoch_drops/types.{CampaignDatum}

// --- Fixtures ---------------------------------------------------------------

const own_policy = #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

const reward_policy =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const reward_name = "EPOCH"

const fee_bps = 200

const total = 10_000

const deadline = 5_000

fn platform() -> Address {
  address.from_verification_key(
    #"f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0",
  )
}

fn creator() -> Address {
  address.from_verification_key(
    #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0",
  )
}

fn seed() -> OutputReference {
  OutputReference {
    transaction_id: #"000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    output_index: 1,
  }
}

fn nft() -> ByteArray {
  encoding.nft_name(seed())
}

fn valid_datum() -> CampaignDatum {
  CampaignDatum {
    owner: #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0",
    reward_token: (reward_policy, reward_name),
    merkle_root: #"1111111111111111111111111111111111111111111111111111111111111111",
    total_leaves: 5,
    claimed: #"00",
    vesting_start: 1_000,
    vesting_end: 2_000,
    claim_deadline: deadline,
  }
}

fn campaign_output(datum: CampaignDatum) -> Output {
  Output {
    address: address.from_script(own_policy),
    value: from_lovelace(2_000_000)
      |> add(own_policy, nft(), 1)
      |> add(reward_policy, reward_name, total),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn fee_output(amount: Int) -> Output {
  Output {
    address: platform(),
    value: from_lovelace(1_500_000) |> add(reward_policy, reward_name, amount),
    datum: NoDatum,
    reference_script: None,
  }
}

fn seed_input() -> Input {
  Input {
    output_reference: seed(),
    output: Output {
      address: creator(),
      value: from_lovelace(10_000_000)
        |> add(reward_policy, reward_name, total + fee_for(total, fee_bps)),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

/// A valid `Create`: spends the seed, mints the NFT, locks `total`, pays the
/// 2% fee and closes the validity range before the deadline.
fn create_tx() -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [seed_input()],
    outputs: [campaign_output(valid_datum()), fee_output(200)],
    mint: from_asset(own_policy, nft(), 1),
    validity_range: interval.before(deadline - 1),
  }
}

fn create(tx: Transaction) -> Bool {
  validate_create(platform(), fee_bps, seed(), own_policy, tx)
}

fn with_datum(datum: CampaignDatum) -> Transaction {
  Transaction {
    ..create_tx(),
    outputs: [campaign_output(datum), fee_output(200)],
  }
}

// --- Happy paths ------------------------------------------------------------

test create_valid_campaign() {
  create(create_tx())
}

test create_accepts_campaign_output_with_any_stake_credential() {
  let output = campaign_output(valid_datum())
  let staked = Output {
    ..output,
    address: address.from_script(own_policy)
      |> address.with_delegation_key(
          #"d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0",
        ),
  }
  create(Transaction { ..create_tx(), outputs: [staked, fee_output(200)] })
}

test fee_is_rounded_up() {
  and {
    fee_for(10_000, 200) == 200,
    fee_for(10_001, 200) == 201,
    fee_for(1, 200) == 1,
  }
}

// --- T1: fee --------------------------------------------------------------

test t01_create_without_fee_output_fails() fail {
  create(
    Transaction { ..create_tx(), outputs: [campaign_output(valid_datum())] },
  )
}

test t01_create_with_underpaid_fee_fails() fail {
  create(
    Transaction {
      ..create_tx(),
      outputs: [campaign_output(valid_datum()), fee_output(199)],
    },
  )
}

test t01_fee_paid_to_another_address_fails() fail {
  let misdirected = Output { ..fee_output(200), address: creator() }
  create(
    Transaction {
      ..create_tx(),
      outputs: [campaign_output(valid_datum()), misdirected],
    },
  )
}

// --- T2: one campaign per transaction -------------------------------------

test t02_minting_a_second_token_fails() fail {
  create(
    Transaction {
      ..create_tx(),
      mint: from_asset(own_policy, nft(), 1) |> add(own_policy, "other", 1),
    },
  )
}

test t02_minting_two_nfts_fails() fail {
  create(Transaction { ..create_tx(), mint: from_asset(own_policy, nft(), 2) })
}

test t02_two_campaign_outputs_fail() fail {
  create(
    Transaction {
      ..create_tx(),
      outputs: [
        campaign_output(valid_datum()),
        campaign_output(valid_datum()),
        fee_output(200),
      ],
    },
  )
}

// --- Uniqueness -----------------------------------------------------------

test create_without_spending_the_seed_fails() fail {
  create(Transaction { ..create_tx(), inputs: [] })
}

test create_with_an_nft_name_not_derived_from_the_seed_fails() fail {
  create(
    Transaction { ..create_tx(), mint: from_asset(own_policy, "not-seed", 1) },
  )
}

// --- T3: initial datum ----------------------------------------------------

test t03_dirty_bitmap_fails() fail {
  create(with_datum(CampaignDatum { ..valid_datum(), claimed: #"80" }))
}

test t03_bitmap_of_wrong_length_fails() fail {
  create(with_datum(CampaignDatum { ..valid_datum(), claimed: #"0000" }))
}

test t03_reversed_vesting_dates_fail() fail {
  create(
    with_datum(
      CampaignDatum {
        ..valid_datum(),
        vesting_start: 2_000,
        vesting_end: 2_000,
      },
    ),
  )
}

test t03_short_merkle_root_fails() fail {
  create(
    with_datum(
      CampaignDatum {
        ..valid_datum(),
        merkle_root: #"11111111111111111111111111111111111111111111111111111111111111",
      },
    ),
  )
}

test t03_zero_leaves_fails() fail {
  create(
    with_datum(CampaignDatum { ..valid_datum(), total_leaves: 0, claimed: "" }),
  )
}

test t03_more_than_max_leaves_fails() fail {
  create(
    with_datum(
      CampaignDatum {
        ..valid_datum(),
        total_leaves: 4097,
        claimed: bytearray.replicate(513, 0),
      },
    ),
  )
}

test t03_max_leaves_is_accepted() {
  create(
    with_datum(
      CampaignDatum {
        ..valid_datum(),
        total_leaves: 4096,
        claimed: bytearray.replicate(512, 0),
      },
    ),
  )
}

test t03_ada_as_reward_token_fails() fail {
  create(with_datum(CampaignDatum { ..valid_datum(), reward_token: ("", "") }))
}

// Defence in depth: besides the explicit `reward_policy != policy_id` rule, the
// fee check also rejects this case, since the single NFT cannot also be paid
// to the platform.
test t03_campaign_nft_as_reward_token_fails() fail {
  create(
    with_datum(
      CampaignDatum { ..valid_datum(), reward_token: (own_policy, nft()) },
    ),
  )
}

test t03_deadline_already_reached_fails() fail {
  create(
    Transaction { ..create_tx(), validity_range: interval.before(deadline) },
  )
}

test t03_empty_campaign_fails() fail {
  let output = campaign_output(valid_datum())
  let empty = Output {
    ..output,
    value: from_lovelace(2_000_000) |> add(own_policy, nft(), 1),
  }
  create(Transaction { ..create_tx(), outputs: [empty, fee_output(200)] })
}

test create_with_non_inline_datum_fails() fail {
  let output = Output { ..campaign_output(valid_datum()), datum: NoDatum }
  create(Transaction { ..create_tx(), outputs: [output, fee_output(200)] })
}

// --- T13: no foreign tokens or reference script ---------------------------

test t13_foreign_token_in_campaign_output_fails() fail {
  let output = campaign_output(valid_datum())
  let dirty = Output { ..output, value: output.value |> add(#"dd", "junk", 1) }
  create(Transaction { ..create_tx(), outputs: [dirty, fee_output(200)] })
}

test t13_reference_script_on_campaign_output_fails() fail {
  let output = Output {
    ..campaign_output(valid_datum()),
    reference_script: Some(
      #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
    ),
  }
  create(Transaction { ..create_tx(), outputs: [output, fee_output(200)] })
}

// --- T14: finite validity bound -------------------------------------------

test t14_create_with_infinite_upper_bound_fails() fail {
  create(Transaction { ..create_tx(), validity_range: interval.everything })
}

// --- Burn -----------------------------------------------------------------

test burn_one_nft() {
  validate_burn(
    own_policy,
    Transaction { ..placeholder, mint: from_asset(own_policy, nft(), -1) },
  )
}

test burn_two_tokens_fails() fail {
  validate_burn(
    own_policy,
    Transaction { ..placeholder, mint: from_asset(own_policy, nft(), -2) },
  )
}

test burn_while_minting_under_the_policy_fails() fail {
  validate_burn(
    own_policy,
    Transaction {
      ..placeholder,
      mint: from_asset(own_policy, nft(), -1) |> add(own_policy, "other", 1),
    },
  )
}

test burn_with_a_positive_quantity_fails() fail {
  validate_burn(
    own_policy,
    Transaction { ..placeholder, mint: from_asset(own_policy, nft(), 1) },
  )
}

test burn_with_nothing_under_the_policy_fails() fail {
  validate_burn(own_policy, Transaction { ..placeholder, mint: zero })
}
