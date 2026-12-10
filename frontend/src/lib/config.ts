// App configuration from the env keys vite.config.ts exposes (__APP_ENV__).
// The frontend runs on preprod only and reaches the chain through Demeter
// (DEMETER_API_KEY, preferred) or Blockfrost (BLOCKFROST_API_KEY).

export interface PublicEnv {
  CARDANO_NETWORK?: string;
  DEMETER_API_KEY?: string;
  BLOCKFROST_API_KEY?: string;
  PLATFORM_ADDRESS?: string;
}

export type ProviderConfig =
  | { kind: "demeter"; url: string }
  | { kind: "blockfrost"; projectId: string };

export interface AppConfig {
  network: "preprod";
  /** Null when no provider key is set: the app can preview, not submit. */
  provider: ProviderConfig | null;
  /** Configuration problems to show to the user. */
  problems: string[];
}

// Same endpoint as the off-chain node helpers (src/node.ts).
const demeterUrl = (apiKey: string) =>
  `https://${apiKey}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`;

export function resolveConfig(env: PublicEnv): AppConfig {
  const problems: string[] = [];
  const network = env.CARDANO_NETWORK?.trim() || "preprod";
  if (network !== "preprod") {
    problems.push(
      `CARDANO_NETWORK is "${network}" but this app runs on preprod only; set CARDANO_NETWORK=preprod in .env.`,
    );
  }

  const demeter = env.DEMETER_API_KEY?.trim();
  const blockfrost = env.BLOCKFROST_API_KEY?.trim();
  let provider: ProviderConfig | null = null;
  if (demeter) provider = { kind: "demeter", url: demeterUrl(demeter) };
  else if (blockfrost) provider = { kind: "blockfrost", projectId: blockfrost };
  else {
    problems.push(
      "No provider key: set DEMETER_API_KEY (or BLOCKFROST_API_KEY) in .env to submit transactions.",
    );
  }

  return { network: "preprod", provider, problems };
}
