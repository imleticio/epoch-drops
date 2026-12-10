//// Epoch Drops reward campaigns. One validator with a `mint` and a `spend`
//// handler, so the campaign NFT's policy id equals the script hash of the
//// campaign address. See `spec/epoch-drop.md`.

use aiken/crypto.{ScriptHash}
use cardano/address.{Address}
use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use epoch_drops/campaign as logic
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
      // `Close` is implemented in #7; until then it always fails.
      Close -> fail @"Close is not implemented yet"
    }
  }

  else(_) {
    fail
  }
}
