//// Validation logic of `spend` — `Close`. See `spec/epoch-drop.md`, section
//// "`spend` — `Close`".

use aiken/collection/dict
use aiken/collection/list
use aiken/interval.{Finite}
use cardano/address.{Script}
use cardano/assets
use cardano/transaction.{OutputReference, Transaction}
use epoch_drops/types.{CampaignDatum}

/// `spend` — `Close`. The NFT policy id is the campaign script hash, read from
/// the payment credential of the spent campaign input.
pub fn validate_close(
  datum: CampaignDatum,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  let Transaction { inputs, mint, extra_signatories, validity_range, .. } = tx
  expect Some(own_input) = list.find(
    inputs,
    fn(input) { input.output_reference == own_ref },
  )
  expect Script(policy_id) = own_input.output.address.payment_credential
  // The campaign NFT held by the spent input.
  expect [Pair(nft, 1)] = own_input.output.value
    |> assets.tokens(policy_id)
    |> dict.to_pairs()
  // The lower bound is finite and strictly after the claim deadline (T10, T14).
  expect Finite(lower) = validity_range.lower_bound.bound_type
  and {
    // Signed by the owner (T10).
    list.has(extra_signatories, datum.owner),
    lower > datum.claim_deadline,
    // Exactly this campaign's NFT is burned, nothing else under the policy.
    dict.to_pairs(assets.tokens(mint, policy_id)) == [Pair(nft, -1)],
  }
}
