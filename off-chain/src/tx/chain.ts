// Chain parameters for the offline builders, read through any Mesh provider.
// Browser-safe: only @meshsdk/core, no node modules.
import {
  type NetworkInput,
  type Protocol,
  type Provider,
  TxBuilder,
} from "@meshsdk/core";

/** What the offline campaign builders take from the chain. */
export interface ChainParams {
  protocolParams: Protocol;
  /** Cost models by Plutus language, V1 first. */
  costModels: number[][];
}

/**
 * The protocol parameters and cost models the chain builds on now, read
 * through the provider (and its shared cache) exactly as a provider-backed
 * TxBuilder reads them.
 */
export async function fetchChainParams(
  provider: Provider,
  network: NetworkInput,
): Promise<ChainParams> {
  const { params, costModels } = await new TxBuilder({
    network,
    provider,
  }).chain();
  return { protocolParams: params, costModels: [...costModels] };
}
