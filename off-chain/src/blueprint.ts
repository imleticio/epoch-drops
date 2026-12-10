// Campaign validator from the blueprint bundled at build time
// (scripts/bundle-blueprint.mjs inlines ../blueprint/plutus.json). The
// blueprint may be absent, or predate the `campaign` validator (golden rule 2):
// these lookups return null then, and only code that needs the script throws.
import { type Blueprint, bundledBlueprint, findValidator } from "./contract.js";

/** Title suffix of the campaign validator: one script, `mint` + `spend`. */
export const CAMPAIGN_VALIDATOR = "campaign.mint";

/**
 * Unparameterised compiled code of the `campaign` validator, or null when the
 * blueprint is missing or does not contain it.
 */
export function campaignCompiledCode(
  blueprint: Blueprint | null = bundledBlueprint,
): string | null {
  if (blueprint === null) return null;
  try {
    return findValidator(blueprint, CAMPAIGN_VALIDATOR);
  } catch {
    return null;
  }
}

/** Whether the bundled blueprint carries the `campaign` validator. */
export function hasCampaignValidator(): boolean {
  return campaignCompiledCode() !== null;
}

/**
 * The bundled `campaign` compiled code. Throws a clear error when it is
 * missing, so a build without the on-chain component still imports fine.
 */
export function requireCampaignCompiledCode(): string {
  const code = campaignCompiledCode();
  if (code === null) {
    throw new Error(
      'The bundled blueprint has no "campaign" validator. Build the on-chain ' +
        "component (its `just build` writes ../blueprint/plutus.json), then " +
        "run the off-chain `just build`.",
    );
  }
  return code;
}
