import {
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  type Provider,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { fetchChainParams } from "./chain.js";

// A fake provider: only the two reads `TxBuilder.chain()` makes. No network.
describe("fetchChainParams", () => {
  it("returns the provider's protocol parameters and cost models", async () => {
    const costModels = [
      DEFAULT_V1_COST_MODEL_LIST,
      DEFAULT_V2_COST_MODEL_LIST,
      DEFAULT_V3_COST_MODEL_LIST,
    ];
    const provider = {
      fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
      fetchCostModels: async () => costModels,
    } as unknown as Provider;
    const chain = await fetchChainParams(provider, "preprod");
    expect(chain.protocolParams.minFeeA).toBe(
      DEFAULT_PROTOCOL_PARAMETERS.minFeeA,
    );
    expect(chain.costModels).toEqual(costModels);
  });
});
