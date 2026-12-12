import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

// Static output (dist/). Tailwind v4 runs as a Vite plugin.
export default defineConfig({
  output: "static",
  vite: { plugins: [tailwindcss()] },
});
