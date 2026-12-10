//// On-chain types of the Epoch Drops `campaign` validator.
//// See `spec/epoch-drop.md`, sections "Datum" and "Redeemers".

use aiken/crypto.{VerificationKeyHash}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}

/// State of a campaign, stored inline in its single UTxO.
pub type CampaignDatum {
  /// The creator; signs `Close`.
  owner: VerificationKeyHash,
  /// The native token being distributed. Never ADA.
  reward_token: (PolicyId, AssetName),
  /// Root of the Merkle tree of `(index, beneficiary, amount)` leaves.
  merkle_root: ByteArray,
  /// Number of leaves (beneficiaries), `0 < total_leaves <= max_leaves`.
  total_leaves: Int,
  /// Bitmap of claimed indices, most significant bit first.
  claimed: ByteArray,
  /// Start of the linear vesting created by each claim (POSIX ms).
  vesting_start: Int,
  /// End of the linear vesting created by each claim (POSIX ms).
  vesting_end: Int,
  /// Last moment a claim is accepted (POSIX ms).
  claim_deadline: Int,
}

/// Redeemer of the `mint` handler.
pub type MintAction {
  /// Create a campaign; `seed` is the one-shot UTxO spent by the transaction.
  Create { seed: OutputReference }
  /// Burn the campaign NFT (together with `Close`).
  Burn
}

/// Redeemer of the `spend` handler.
pub type SpendAction {
  Claim {
    index: Int,
    beneficiary: VerificationKeyHash,
    amount: Int,
    proof: List<ByteArray>,
  }
  Close
}

/// Maximum number of beneficiaries per campaign (spec "MVP limit").
pub const max_leaves: Int = 4096
