import { readFileSync } from "node:fs";
import {
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  pubKeyAddress,
  serializeAddressObj,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasCampaignValidator } from "../blueprint.js";
import { buildCampaign } from "../core/merkle.js";
import {
  CAMPAIGN_FEE_BPS,
  VESTING_SCRIPT_HASH,
  vestingAddress,
} from "./campaign.js";
import { createTxParts } from "./create.js";
import { deploymentInfo } from "./deploy.js";

// Offline: the Create parts are computed from fabricated inputs, no provider.

const V = JSON.parse(
  readFileSync(new URL("../../../spec/test-vectors.json", import.meta.url), {
    encoding: "utf-8",
  }),
).campaign;

const bundled = hasCampaignValidator();

const PLATFORM =
  "addr_test1qq9nz9rlj4gk5u987q2l8myfzz0yxecmkuvkzx4z2wdwerrhv8e40kct93mkh85vtmyv52ufefpfq3pw7tgsd6he7sfq23v3pt";

const addr = (pkh: string) => serializeAddressObj(pubKeyAddress(pkh), 0);

describe.runIf(bundled)("deploymentInfo", () => {
  it("gives the script hash, policy id and address the Create builder locks to on preprod", () => {
    const info = deploymentInfo(PLATFORM);
    const owner = V.datum.owner as string;
    const seed = {
      txHash: V.mint_action.create.tx_id as string,
      outputIndex: V.mint_action.create.output_index as number,
    };
    const reward = {
      policyId: V.datum.policy as string,
      assetName: "45504f4348",
    };
    const create = createTxParts({
      walletUtxos: [
        {
          input: seed,
          output: {
            address: addr(owner),
            amount: [
              { unit: "lovelace", quantity: "50000000" },
              { unit: reward.policyId + reward.assetName, quantity: "100" },
            ],
          },
        },
      ],
      changeAddress: addr(owner),
      seed,
      campaign: buildCampaign([
        { address: addr("a0".repeat(28)), pkh: "a0".repeat(28), amount: 10n },
      ]),
      owner,
      rewardToken: reward,
      vestingStart: V.datum.vesting_start,
      vestingEnd: V.datum.vesting_end,
      claimDeadline: V.datum.claim_deadline,
      validUntil: 1_767_000_000_000,
      params: {
        platform: PLATFORM,
        feeBps: CAMPAIGN_FEE_BPS,
        vestingHash: VESTING_SCRIPT_HASH,
      },
      network: "preprod",
      protocolParams: DEFAULT_PROTOCOL_PARAMETERS,
      costModels: [
        DEFAULT_V1_COST_MODEL_LIST,
        DEFAULT_V2_COST_MODEL_LIST,
        DEFAULT_V3_COST_MODEL_LIST,
      ],
    });

    expect(info).toEqual({
      network: "preprod",
      platform: PLATFORM,
      feeBps: 200,
      campaignScriptHash: create.policyId,
      policyId: create.policyId,
      campaignAddress: create.address,
      vestingScriptHash: VESTING_SCRIPT_HASH,
      vestingAddress: vestingAddress(VESTING_SCRIPT_HASH, "preprod"),
    });
    expect(info.campaignAddress.startsWith("addr_test1w")).toBe(true);
    expect(info.vestingAddress.startsWith("addr_test1w")).toBe(true);
  });
});

describe("deploymentInfo input checks", () => {
  it("rejects a mainnet address", () => {
    const mainnet = serializeAddressObj(pubKeyAddress("b0".repeat(28)), 1);
    expect(() => deploymentInfo(mainnet)).toThrow(
      `Platform address "${mainnet}" is not a preprod address (addr_test1…).`,
    );
  });

  it("rejects a garbage address", () => {
    expect(() => deploymentInfo("addr_test1garbage")).toThrow(
      'Platform address "addr_test1garbage" is not a preprod address (addr_test1…).',
    );
  });
});
