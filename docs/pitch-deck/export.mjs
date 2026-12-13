// Export the pitch deck (index.html) to docs/pitch.pdf with headless Chromium.
//
//   node docs/pitch-deck/export.mjs [out.pdf]
//
// Playwright is resolved from PLAYWRIGHT_ROOT when set (a directory
// that contains node_modules/playwright), otherwise from the usual Node
// module resolution.
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[2] ?? join(here, "..", "pitch.pdf"));
const base = process.env.PLAYWRIGHT_ROOT
  ? join(resolve(process.env.PLAYWRIGHT_ROOT), "noop.js")
  : import.meta.url;
const { chromium } = createRequire(base)("playwright");

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(pathToFileURL(join(here, "index.html")).href, { waitUntil: "load" });
  await page.waitForFunction(() => document.documentElement.dataset.ready === "1");
  await page.evaluate(() => document.fonts.ready);
  await page.emulateMedia({ media: "print" });
  await page.pdf({ path: out, width: "1920px", height: "1080px", printBackground: true, preferCSSPageSize: true });
  console.log(`wrote ${out}`);
} finally {
  await browser.close();
}
