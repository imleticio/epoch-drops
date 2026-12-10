//// Validation logic of the `campaign` validator. `validators/campaign.ak` is a
//// thin wrapper over these predicates. See `spec/epoch-drop.md`, section
//// "`campaign` (one validator, `mint` + `spend` handlers)".

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/address.{Address, Script}
use cardano/assets.{Assets, PolicyId}
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}
use contracts_library/vesting/types.{VestingDatum} as vesting_types
use epoch_drops/encoding
use epoch_drops/types.{CampaignDatum, max_leaves}

/// Fee owed to the platform for a campaign locking `total` reward tokens:
/// `ceil(total * fee_bps / 10000)`.
pub fn fee_for(total: Int, fee_bps: Int) -> Int {
  ( total * fee_bps + 9999 ) / 10000
}

/// `mint` — `Create { seed }`. `policy_id` is this script's hash, which is also
/// the payment credential of every campaign address.
pub fn validate_create(
  platform: Address,
  fee_bps: Int,
  seed: OutputReference,
  policy_id: PolicyId,
  tx: Transaction,
) -> Bool {
  let Transaction { inputs, outputs, mint, validity_range, .. } = tx
  let nft = encoding.nft_name(seed)
  // Exactly one token of this policy, named after the seed (T2).
  expect [Pair(minted_name, 1)] = mint
    |> assets.tokens(policy_id)
    |> dict.to_pairs()
  expect minted_name == nft
  // The seed is spent, so the NFT name can never be minted again.
  expect list.any(inputs, fn(input) { input.output_reference == seed })
  // Exactly one output at a campaign address (any stake credential).
  expect [campaign_output] = list.filter(
    outputs,
    fn(output) { is_campaign_address(output, policy_id) },
  )
  expect InlineDatum(raw_datum) = campaign_output.datum
  expect datum: CampaignDatum = raw_datum
  let (reward_policy, reward_name) = datum.reward_token
  let total = assets.quantity_of(
    campaign_output.value,
    reward_policy,
    reward_name,
  )
  // The upper bound is finite and strictly before the claim deadline (T3, T14).
  expect Finite(upper) = validity_range.upper_bound.bound_type
  and {
    upper < datum.claim_deadline,
    datum_is_valid(datum, policy_id),
    total > 0,
    // Only ADA, the NFT and the reward token; no reference script (T13).
    assets.quantity_of(campaign_output.value, policy_id, nft) == 1,
    holds_only(campaign_output.value, [(policy_id, nft), datum.reward_token]),
    campaign_output.reference_script == None,
    // The fee is paid on top of `total` (T1).
    pays_fee(outputs, platform, datum, fee_for(total, fee_bps)),
  }
}

/// `mint` — `Burn`: exactly `-1` of this policy and nothing else under it.
pub fn validate_burn(policy_id: PolicyId, tx: Transaction) -> Bool {
  when tx.mint |> assets.tokens(policy_id) |> dict.to_pairs() is {
    [Pair(_, -1)] -> True
    _ -> False
  }
}

/// `spend` — `Claim { index, beneficiary, amount, proof }`. `datum` is the
/// datum of the spent campaign UTxO `own_ref`.
pub fn validate_claim(
  vesting_hash: ScriptHash,
  datum: CampaignDatum,
  index: Int,
  beneficiary: VerificationKeyHash,
  amount: Int,
  proof: List<ByteArray>,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  let Transaction { inputs, outputs, validity_range, .. } = tx
  expect Some(own_input) = transaction.find_input(inputs, own_ref)
  let own_address = own_input.output.address
  // Exactly one campaign input (T8).
  expect [_] = list.filter(
    inputs,
    fn(input) {
      input.output.address.payment_credential == own_address.payment_credential
    },
  )
  let (reward_policy, reward_name) = datum.reward_token
  // The upper bound is finite and not after the claim deadline (T9, T14).
  expect Finite(upper) = validity_range.upper_bound.bound_type
  and {
    upper <= datum.claim_deadline,
    // The leaf exists, is unclaimed and is proven against the root (T4, T5,
    // T6).
    index >= 0,
    index < datum.total_leaves,
    !encoding.is_claimed(datum.claimed, index),
    amount > 0,
    list.length(proof) == encoding.tree_depth(datum.total_leaves),
    encoding.root_from_proof(
      index,
      encoding.leaf_hash(index, beneficiary, amount),
      proof,
    ) == datum.merkle_root,
    pays_continuation(
      outputs,
      own_input.output,
      CampaignDatum {
        ..datum,
        claimed: encoding.set_claimed(datum.claimed, index),
      },
      assets.from_asset(reward_policy, reward_name, amount),
    ),
    pays_vesting(
      outputs,
      vesting_hash,
      encoding.claim_vesting_datum(
        beneficiary,
        reward_policy,
        reward_name,
        amount,
        datum.vesting_start,
        datum.vesting_end,
      ),
      assets.from_asset(reward_policy, reward_name, amount),
    ),
  }
}

/// Exactly one output at the spent input's full address holding the input's
/// native tokens minus `claimed` and at least its ADA, with `next` as its
/// inline datum and no reference script (T11, T12, T13, T15).
fn pays_continuation(
  outputs: List<Output>,
  spent: Output,
  next: CampaignDatum,
  claimed: Assets,
) -> Bool {
  expect [continuation] = list.filter(
    outputs,
    fn(output) { output.address == spent.address },
  )
  expect InlineDatum(raw_datum) = continuation.datum
  let expected_datum: Data = next
  and {
    assets.without_lovelace(continuation.value) == assets.without_lovelace(
      assets.merge(spent.value, assets.negate(claimed)),
    ),
    assets.lovelace_of(continuation.value) >= assets.lovelace_of(spent.value),
    raw_datum == expected_datum,
    continuation.reference_script == None,
  }
}

/// Some output at `Script(vesting_hash)` with no stake credential, holding only
/// ADA and `vested`, with exactly `vesting` as its inline datum and no
/// reference script (T7, T13, T15, T16).
fn pays_vesting(
  outputs: List<Output>,
  vesting_hash: ScriptHash,
  vesting: VestingDatum,
  vested: Assets,
) -> Bool {
  let vesting_address = address.from_script(vesting_hash)
  let expected_datum: Data = vesting
  list.any(
    outputs,
    fn(output) {
      and {
        output.address == vesting_address,
        assets.without_lovelace(output.value) == vested,
        output.datum == InlineDatum(expected_datum),
        output.reference_script == None,
      }
    },
  )
}

/// Initial datum checks of `Create` (T3).
fn datum_is_valid(datum: CampaignDatum, policy_id: PolicyId) -> Bool {
  let (reward_policy, _) = datum.reward_token
  and {
    reward_policy != assets.ada_policy_id,
    reward_policy != policy_id,
    bytearray.length(datum.merkle_root) == 32,
    datum.total_leaves > 0,
    datum.total_leaves <= max_leaves,
    datum.claimed == bytearray.replicate(( datum.total_leaves + 7 ) / 8, 0),
    datum.vesting_start < datum.vesting_end,
  }
}

/// Whether `output` sits at a campaign address: payment credential
/// `Script(policy_id)`, any stake credential.
pub fn is_campaign_address(output: Output, policy_id: PolicyId) -> Bool {
  output.address.payment_credential == Script(policy_id)
}

/// Whether `value` holds nothing but ADA and the listed `(policy, name)`
/// assets.
pub fn holds_only(value: Assets, allowed: List<(PolicyId, ByteArray)>) -> Bool {
  list.all(
    assets.flatten(value),
    fn(entry) {
      let (policy, name, _) = entry
      policy == assets.ada_policy_id || list.has(allowed, (policy, name))
    },
  )
}

/// Whether some output pays at least `fee` of the reward token to `platform`.
fn pays_fee(
  outputs: List<Output>,
  platform: Address,
  datum: CampaignDatum,
  fee: Int,
) -> Bool {
  let (reward_policy, reward_name) = datum.reward_token
  list.any(
    outputs,
    fn(output) {
      output.address == platform && assets.quantity_of(
        output.value,
        reward_policy,
        reward_name,
      ) >= fee
    },
  )
}
