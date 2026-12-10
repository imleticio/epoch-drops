//// Epoch Drops reward campaigns. One validator with a `mint` and a `spend`
//// handler, so the campaign NFT's policy id equals the script hash of the
//// campaign address. See `spec/epoch-drop.md`.

use aiken/crypto.{ScriptHash}
use cardano/address.{Address}
use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use epoch_drops/campaign as logic
use epoch_drops/types.{Burn, CampaignDatum, Create, MintAction, SpendAction}

validator campaign(platform: Address, fee_bps: Int, _vesting_hash: ScriptHash) {
  mint(redeemer: MintAction, policy_id: PolicyId, tx: Transaction) {
    when redeemer is {
      Create { seed } ->
        logic.validate_create(platform, fee_bps, seed, policy_id, tx)
      Burn -> logic.validate_burn(policy_id, tx)
    }
  }

  // `Claim` and `Close` are implemented in #6 and #7; until then no campaign
  // UTxO can be spent.
  spend(
    _datum: Option<CampaignDatum>,
    _redeemer: SpendAction,
    _own_ref: OutputReference,
    _tx: Transaction,
  ) {
    fail @"spend is not implemented yet"
  }

  else(_) {
    fail
  }
}
