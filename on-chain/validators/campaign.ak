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
