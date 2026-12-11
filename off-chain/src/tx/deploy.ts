// The preprod deployment identifiers for one platform address: the values
// every real campaign gets, derived exactly as the Create builder derives
// them (campaignScript) and the Claim builder pays (vestingAddress). Pure and
// offline: only the bundled blueprint.
import {
  addressToData,
  CAMPAIGN_FEE_BPS,
  campaignScript,
  VESTING_SCRIPT_HASH,
  vestingAddress,
} from "./campaign.js";

export interface DeploymentInfo {
  network: "preprod";
  platform: string;
  feeBps: number;
  /** Applied `campaign` script hash. */
  campaignScriptHash: string;
  /** Campaign NFT policy id: the same value as `campaignScriptHash`. */
  policyId: string;
  /** `Script(campaignScriptHash)`, no stake credential. */
  campaignAddress: string;
  vestingScriptHash: string;
  vestingAddress: string;
}

/** The deployment for `platform`, which must be a preprod (addr_test1) address. */
export function deploymentInfo(platform: string): DeploymentInfo {
  let valid = platform.startsWith("addr_test1");
  if (valid) {
    try {
      addressToData(platform);
    } catch {
      valid = false;
    }
  }
  if (!valid) {
    throw new Error(
      `Platform address "${platform}" is not a preprod address (addr_test1…).`,
    );
  }
  const network = "preprod";
  const { policyId, address } = campaignScript(
    { platform, feeBps: CAMPAIGN_FEE_BPS, vestingHash: VESTING_SCRIPT_HASH },
    network,
  );
  return {
    network,
    platform,
    feeBps: CAMPAIGN_FEE_BPS,
    campaignScriptHash: policyId,
    policyId,
    campaignAddress: address,
    vestingScriptHash: VESTING_SCRIPT_HASH,
    vestingAddress: vestingAddress(VESTING_SCRIPT_HASH, network),
  };
}
