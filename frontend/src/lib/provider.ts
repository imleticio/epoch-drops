// The Mesh provider for the configured chain endpoint.
import { BlockfrostProvider } from "@meshsdk/core";

import type { ProviderConfig } from "./config.js";

/** A URL selects Mesh's custom-endpoint mode (Demeter); else a project id. */
export function providerOf(config: ProviderConfig): BlockfrostProvider {
  return new BlockfrostProvider(
    config.kind === "demeter" ? config.url : config.projectId,
  );
}
