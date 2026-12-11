// Which env values the browser bundle may see (vite.config.ts defines them as
// __APP_ENV__). Pure, so the precedence and the allowlist are unit-tested.

/** The only variables the bundle may see; anything else (e.g. MNEMONIC) never reaches it. */
export const PUBLIC_KEYS = [
  "CARDANO_NETWORK",
  "DEMETER_API_KEY",
  "BLOCKFROST_API_KEY",
  // Not a secret: the address that receives the 0.5% campaign fee.
  "PLATFORM_ADDRESS",
] as const;

export type PublicKey = (typeof PUBLIC_KEYS)[number];

/**
 * For each public key, the first non-blank value across `layers`, highest
 * precedence first (process env, frontend/.env, root .env). A blank value
 * means unset (the .env seam convention) and falls through to the next layer.
 */
export function resolvePublicEnv(
  layers: ReadonlyArray<Readonly<Record<string, string | undefined>>>,
): Partial<Record<PublicKey, string>> {
  const env: Partial<Record<PublicKey, string>> = {};
  for (const key of PUBLIC_KEYS) {
    const value = layers
      .map((layer) => layer[key])
      .find((v) => v !== undefined && v.trim() !== "");
    if (value !== undefined) env[key] = value;
  }
  return env;
}
