import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { defineConfig } from "vitest/config";

// The only variables the browser bundle may see. Anything else in .env (e.g.
// MNEMONIC) never reaches the client.
const PUBLIC_KEYS = [
  "CARDANO_NETWORK",
  "DEMETER_API_KEY",
  "BLOCKFROST_API_KEY",
] as const;

// nodePolyfills injects `import "vite-plugin-node-polyfills/shims/<name>"`
// into every module, including those under ../off-chain/node_modules (the
// file: dependency), where the plugin is not resolvable. Pin the shims to
// this component's copy.
const shim = (name: string) =>
  fileURLToPath(
    new URL(
      `./node_modules/vite-plugin-node-polyfills/shims/${name}/dist/index.js`,
      import.meta.url,
    ),
  );
const SHIM_ALIASES = Object.fromEntries(
  ["buffer", "global", "process"].map((name) => [
    `vite-plugin-node-polyfills/shims/${name}`,
    shim(name),
  ]),
);

export default defineConfig(({ mode }) => {
  // Precedence: process env > frontend/.env > root ../.env (the shared seam).
  const files = { ...loadEnv(mode, "..", ""), ...loadEnv(mode, ".", "") };
  const env: Record<string, string> = {};
  for (const key of PUBLIC_KEYS) {
    const value = process.env[key] ?? files[key];
    if (value) env[key] = value;
  }

  return {
    plugins: [react(), nodePolyfills({ globals: { Buffer: true } })],
    define: { __APP_ENV__: JSON.stringify(env) },
    // The off-chain package keeps its own node_modules (file: dependency):
    // bundle a single MeshJS copy.
    resolve: { dedupe: ["@meshsdk/core"], alias: SHIM_ALIASES },
    test: { environment: "node", include: ["src/**/*.test.ts"] },
  };
});
