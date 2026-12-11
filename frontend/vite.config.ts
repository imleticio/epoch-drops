import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { defineConfig } from "vitest/config";

import { resolvePublicEnv } from "./src/lib/env.js";

// The .env files of `dir`, in Vite's order (later files override earlier).
// Read directly rather than with Vite's loadEnv, which merges process.env in
// and would let a blank process variable mask a value set in a file.
function readEnvFiles(dir: string, mode: string): Record<string, string> {
  const names = [".env", ".env.local", `.env.${mode}`, `.env.${mode}.local`];
  const env: Record<string, string> = {};
  for (const name of names) {
    const path = join(dir, name);
    if (existsSync(path)) {
      for (const [key, value] of Object.entries(
        parseEnv(readFileSync(path, "utf-8")),
      )) {
        if (value !== undefined) env[key] = value;
      }
    }
  }
  return env;
}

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
  // Precedence: process env > frontend/.env > root ../.env (the shared seam);
  // a blank value means unset. Only the allowlisted keys (src/lib/env.ts)
  // reach the client; anything else (e.g. MNEMONIC) never does.
  const here = fileURLToPath(new URL(".", import.meta.url));
  const env = resolvePublicEnv([
    process.env,
    readEnvFiles(here, mode),
    readEnvFiles(join(here, ".."), mode),
  ]);

  return {
    plugins: [
      tailwindcss(),
      react(),
      nodePolyfills({ globals: { Buffer: true } }),
    ],
    define: { __APP_ENV__: JSON.stringify(env) },
    // The off-chain package keeps its own node_modules (file: dependency):
    // bundle a single MeshJS copy.
    resolve: { dedupe: ["@meshsdk/core"], alias: SHIM_ALIASES },
    test: { environment: "node", include: ["src/**/*.test.ts"] },
  };
});
