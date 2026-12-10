//// Epoch Drops reward campaigns. One validator with a `mint` and a `spend`
//// handler, so the campaign NFT's policy id equals the script hash of the
//// campaign address. See `spec/epoch-drop.md`.

use aiken/crypto.{ScriptHash}
use aiken/interval
use cardano/address.{Address}
use cardano/assets.{PolicyId, add, from_asset, from_lovelace}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, placeholder,
}
use epoch_drops/campaign as logic
use epoch_drops/close.{validate_close}
use epoch_drops/encoding
use epoch_drops/types.{
  Burn, CampaignDatum, Claim, Close, Create, MintAction, SpendAction,
}

validator campaign(platform: Address, fee_bps: Int, vesting_hash: ScriptHash) {
  mint(redeemer: MintAction, policy_id: PolicyId, tx: Transaction) {
    when redeemer is {
      Create { seed } ->
        logic.validate_create(platform, fee_bps, seed, policy_id, tx)
      Burn -> logic.validate_burn(policy_id, tx)
    }
  }

  spend(
    datum: Option<CampaignDatum>,
    redeemer: SpendAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum
    when redeemer is {
      Claim { index, beneficiary, amount, proof } ->
        logic.validate_claim(
          vesting_hash,
          datum,
          index,
          beneficiary,
          amount,
          proof,
          own_ref,
          tx,
        )
      Close -> validate_close(datum, own_ref, tx)
    }
  }

  else(_) {
    fail
  }
}

// --------------------------------- TESTS --------------------------------------
// `spend` — `Close` through the validator handler. The `Close` logic itself is
// tested in `lib/epoch_drops/close.test.ak`.

const test_policy = #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

const test_owner = #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0"

const test_deadline = 5_000

fn test_own_ref() -> OutputReference {
  OutputReference {
    transaction_id: #"2020202020202020202020202020202020202020202020202020202020202020",
    output_index: 0,
  }
}

fn test_nft() -> ByteArray {
  encoding.nft_name(
    OutputReference {
      transaction_id: #"000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
      output_index: 1,
    },
  )
}

fn test_datum() -> CampaignDatum {
  CampaignDatum {
    owner: test_owner,
    reward_token: (
      #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "EPOCH",
    ),
    merkle_root: #"1111111111111111111111111111111111111111111111111111111111111111",
    total_leaves: 5,
    claimed: #"a0",
    vesting_start: 1_000,
    vesting_end: 2_000,
    claim_deadline: test_deadline,
  }
}

fn test_close_tx() -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: test_own_ref(),
        output: Output {
          address: address.from_script(test_policy),
          value: from_lovelace(2_000_000)
            |> add(test_policy, test_nft(), 1)
            |> add(
                #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
                "EPOCH",
                4_000,
              ),
          datum: InlineDatum(test_datum()),
          reference_script: None,
        },
      },
    ],
    mint: from_asset(test_policy, test_nft(), -1),
    extra_signatories: [test_owner],
    validity_range: interval.after(test_deadline + 1),
  }
}

fn run_close(tx: Transaction) -> Bool {
  campaign.spend(
    address.from_verification_key(
      #"b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1",
    ),
    100,
    #"d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0",
    Some(test_datum()),
    Close,
    test_own_ref(),
    tx,
  )
}

test spend_close_valid_campaign() {
  run_close(test_close_tx())
}

test spend_close_without_owner_signature_fails() fail {
  run_close(
    Transaction {
      ..test_close_tx(),
      extra_signatories: [
        #"b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0",
      ],
    },
  )
}

// `spend` — `Claim` through the validator handler: proves the handler forwards
// its `vesting_hash` parameter and every redeemer field to `validate_claim`,
// and rejects a missing datum. The `Claim` logic itself is tested in
// `lib/epoch_drops/claim.test.ak`. Fixture: leaf 1 of a 2-leaf tree.

const claim_vesting_hash =
  #"22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1"

const claim_index = 1

const claim_amount = 200

fn claim_beneficiary(i: Int) -> ByteArray {
  if i == 0 {
    #"b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0"
  } else {
    #"b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1"
  }
}

fn claim_leaf(i: Int) -> ByteArray {
  encoding.leaf_hash(i, claim_beneficiary(i), 100 * ( i + 1 ))
}

fn claim_datum() -> CampaignDatum {
  CampaignDatum {
    ..test_datum(),
    merkle_root: encoding.node_hash(claim_leaf(0), claim_leaf(1)),
    total_leaves: 2,
    claimed: #"00",
  }
}

fn claim_campaign_output(tokens: Int, claimed: ByteArray) -> Output {
  Output {
    address: address.from_script(test_policy),
    value: from_lovelace(2_000_000)
      |> add(test_policy, test_nft(), 1)
      |> add(
          #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
          "EPOCH",
          tokens,
        ),
    datum: InlineDatum(CampaignDatum { ..claim_datum(), claimed }),
    reference_script: None,
  }
}

/// A valid `Claim` of leaf 1: the campaign input, the continuation with bit 1
/// set and 200 tokens less, and the vesting output.
fn test_claim_tx() -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: test_own_ref(),
        output: claim_campaign_output(4_000, #"00"),
      },
    ],
    outputs: [
      claim_campaign_output(4_000 - claim_amount, #"40"),
      Output {
        address: address.from_script(claim_vesting_hash),
        value: from_lovelace(1_500_000)
          |> add(
              #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
              "EPOCH",
              claim_amount,
            ),
        datum: InlineDatum(
          encoding.claim_vesting_datum(
            claim_beneficiary(claim_index),
            #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
            "EPOCH",
            claim_amount,
            1_000,
            2_000,
          ),
        ),
        reference_script: None,
      },
    ],
    validity_range: interval.before(test_deadline),
  }
}

/// The valid redeemer of leaf 1.
fn test_claim() -> SpendAction {
  Claim {
    index: claim_index,
    beneficiary: claim_beneficiary(claim_index),
    amount: claim_amount,
    proof: [claim_leaf(0)],
  }
}

fn run_claim(
  vesting_hash: ScriptHash,
  datum: Option<CampaignDatum>,
  redeemer: SpendAction,
) -> Bool {
  campaign.spend(
    address.from_verification_key(
      #"b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1",
    ),
    100,
    vesting_hash,
    datum,
    redeemer,
    test_own_ref(),
    test_claim_tx(),
  )
}

test spend_claim_valid_leaf() {
  run_claim(claim_vesting_hash, Some(claim_datum()), test_claim())
}

test spend_claim_with_another_vesting_hash_fails() fail {
  run_claim(
    #"d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0",
    Some(claim_datum()),
    test_claim(),
  )
}

test spend_claim_with_another_index_fails() fail {
  expect Claim { beneficiary, amount, proof, .. } = test_claim()
  run_claim(
    claim_vesting_hash,
    Some(claim_datum()),
    Claim { index: 0, beneficiary, amount, proof },
  )
}

test spend_claim_with_another_beneficiary_fails() fail {
  expect Claim { index, amount, proof, .. } = test_claim()
  run_claim(
    claim_vesting_hash,
    Some(claim_datum()),
    Claim { index, beneficiary: claim_beneficiary(0), amount, proof },
  )
}

test spend_claim_with_another_amount_fails() fail {
  expect Claim { index, beneficiary, proof, .. } = test_claim()
  run_claim(
    claim_vesting_hash,
    Some(claim_datum()),
    Claim { index, beneficiary, amount: claim_amount + 1, proof },
  )
}

test spend_claim_with_another_proof_fails() fail {
  expect Claim { index, beneficiary, amount, .. } = test_claim()
  run_claim(
    claim_vesting_hash,
    Some(claim_datum()),
    Claim { index, beneficiary, amount, proof: [claim_leaf(1)] },
  )
}

test spend_with_no_datum_fails() fail {
  run_claim(claim_vesting_hash, None, test_claim())
}
