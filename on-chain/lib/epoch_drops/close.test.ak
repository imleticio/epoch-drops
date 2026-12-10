//// Tests of `spend` — `Close`. Every negative test applies a single change to a
//// valid transaction and is named after the threat it covers in
//// `spec/epoch-drop.md` ("Threats and tests").

use aiken/interval
use cardano/address
use cardano/assets.{add, from_asset, from_lovelace, zero}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, placeholder,
}
use epoch_drops/close.{validate_close}
use epoch_drops/encoding
use epoch_drops/types.{CampaignDatum}

// --- Fixtures ---------------------------------------------------------------

const own_policy = #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

const reward_policy =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const reward_name = "EPOCH"

const owner = #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0"

const deadline = 5_000

fn seed() -> OutputReference {
  OutputReference {
    transaction_id: #"000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    output_index: 1,
  }
}

fn own_ref() -> OutputReference {
  OutputReference {
    transaction_id: #"2020202020202020202020202020202020202020202020202020202020202020",
    output_index: 0,
  }
}

fn nft() -> ByteArray {
  encoding.nft_name(seed())
}

fn datum() -> CampaignDatum {
  CampaignDatum {
    owner,
    reward_token: (reward_policy, reward_name),
    merkle_root: #"1111111111111111111111111111111111111111111111111111111111111111",
    total_leaves: 5,
    claimed: #"a0",
    vesting_start: 1_000,
    vesting_end: 2_000,
    claim_deadline: deadline,
  }
}

fn campaign_input() -> Input {
  Input {
    output_reference: own_ref(),
    output: Output {
      address: address.from_script(own_policy),
      value: from_lovelace(2_000_000)
        |> add(own_policy, nft(), 1)
        |> add(reward_policy, reward_name, 4_000),
      datum: InlineDatum(datum()),
      reference_script: None,
    },
  }
}

/// A valid `Close`: spends the campaign, burns its NFT, is signed by the owner
/// and starts strictly after the deadline. The unclaimed tokens may go
/// anywhere, so no output is required.
fn close_tx() -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [campaign_input()],
    mint: from_asset(own_policy, nft(), -1),
    extra_signatories: [owner],
    validity_range: interval.after(deadline + 1),
  }
}

fn close(tx: Transaction) -> Bool {
  validate_close(datum(), own_ref(), tx)
}

// --- Happy path -------------------------------------------------------------

test close_valid_campaign() {
  close(close_tx())
}

// --- T10: deadline and owner signature --------------------------------------

test t10_close_before_deadline_fails() fail {
  close(
    Transaction { ..close_tx(), validity_range: interval.after(deadline - 1) },
  )
}

test t10_close_with_lower_bound_at_deadline_fails() fail {
  close(Transaction { ..close_tx(), validity_range: interval.after(deadline) })
}

test t10_close_without_owner_signature_fails() fail {
  close(
    Transaction {
      ..close_tx(),
      extra_signatories: [
        #"b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0",
      ],
    },
  )
}

// --- T14: finite validity bound ---------------------------------------------

test t14_close_with_infinite_lower_bound_fails() fail {
  close(Transaction { ..close_tx(), validity_range: interval.everything })
}

// --- NFT burn ---------------------------------------------------------------

test close_without_burning_the_nft_fails() fail {
  close(Transaction { ..close_tx(), mint: zero })
}

test close_burning_a_wrong_quantity_fails() fail {
  close(Transaction { ..close_tx(), mint: from_asset(own_policy, nft(), -2) })
}

test close_burning_another_token_of_the_policy_fails() fail {
  close(Transaction { ..close_tx(), mint: from_asset(own_policy, "other", -1) })
}
