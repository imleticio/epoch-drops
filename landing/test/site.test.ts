// Builds the site into a fresh temp directory and checks the page a visitor
// gets: every section of the design, real links only (no "#" placeholders),
// the GitHub repository, and a Cardanoscan link for every preprod transaction
// listed in the README's "Deployment (preprod)" section.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const APP_URL = "https://app.example.test/";
let outDir = "";
let html = "";

/** The preprod transaction hashes linked from the README deployment section. */
function readmeTxHashes(): string[] {
  const readme = readFileSync(join(root, "..", "README.md"), "utf-8");
  const start = readme.indexOf("## Deployment (preprod)");
  const end = readme.indexOf("\n## ", start + 1);
  const section = readme.slice(start, end === -1 ? undefined : end);
  const hashes = [
    ...section.matchAll(
      /https:\/\/preprod\.cardanoscan\.io\/transaction\/([0-9a-f]{64})/g,
    ),
  ].map((m) => m[1]);
  return [...new Set(hashes)];
}

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), "epoch-drops-landing-"));
  execFileSync(
    process.execPath,
    [
      join(root, "node_modules/astro/bin/astro.mjs"),
      "build",
      "--outDir",
      outDir,
    ],
    {
      cwd: root,
      env: { ...process.env, PUBLIC_APP_URL: APP_URL },
      stdio: "pipe",
    },
  );
  html = readFileSync(join(outDir, "index.html"), "utf-8");
}, 180_000);

afterAll(() => {
  if (outDir) rmSync(outDir, { recursive: true, force: true });
});

describe("built landing page", () => {
  it("has the page landmarks and a skip link to main", () => {
    expect(html).toMatch(/<html[^>]*lang="en"/);
    expect(html).toMatch(/<a[^>]*href="#main"[^>]*>Skip to content<\/a>/);
    expect(html).toMatch(/<header[\s>]/);
    expect(html).toMatch(/<nav[^>]*aria-label="Sections"/);
    expect(html).toMatch(/<main[^>]*id="main"/);
    expect(html).toMatch(/<footer[\s>]/);
  });

  it("renders every section of the stamp-sheet design", () => {
    expect(html).toContain("Rewards that arrive over time.");
    expect(html).toContain("Demo data");
    for (const id of [
      "problem",
      "how",
      "product",
      "trust",
      "proof",
      "fee",
      "team",
    ]) {
      expect(html).toContain(`id="${id}"`);
    }
    for (const stat of ["65.8%", "58.7%", "41%", "88%"]) {
      expect(html).toContain(`aria-label="${stat}"`);
    }
    for (const step of ["Create", "Claim", "Vesting", "Close"]) {
      expect(html).toContain(`>${step}</h3>`);
    }
    expect(html).toContain("Create a campaign");
    expect(html).toContain("Vesting position");
    expect(html).toContain('aria-label="16"');
    expect(html).toContain("0.5%");
    expect(html).toContain("Run a reward campaign your community keeps.");
  });

  it("links the GitHub repository and both team members", () => {
    expect(html).toContain('href="https://github.com/imleticio/epoch-drops"');
    expect(html).toContain('href="https://github.com/imleticio"');
    expect(html).toContain('href="https://github.com/senkuch4n"');
  });

  it("links every README preprod transaction on Cardanoscan", () => {
    const hashes = readmeTxHashes();
    expect(hashes.length).toBeGreaterThanOrEqual(6);
    for (const hash of hashes) {
      expect(html).toContain(
        `href="https://preprod.cardanoscan.io/transaction/${hash}"`,
      );
    }
  });

  it("points Launch app at PUBLIC_APP_URL", () => {
    const launch = [
      ...html.matchAll(/<a[^>]*href="([^"]*)"[^>]*>\s*Launch app/g),
    ];
    expect(launch.length).toBeGreaterThanOrEqual(2);
    for (const m of launch) expect(m[1]).toBe(APP_URL);
  });

  it("has no placeholder links and every in-page link has a target", () => {
    expect(html).not.toMatch(/href="#"/);
    expect(html).not.toMatch(/href=""/);
    const anchors = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    expect(anchors.length).toBeGreaterThan(0);
    for (const id of anchors) expect(html).toContain(`id="${id}"`);
  });
});
