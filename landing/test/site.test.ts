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
    expect(html).toMatch(/<nav[^>]*aria-label="Main"/);
    expect(html).toMatch(/<main[^>]*id="main"/);
    expect(html).toMatch(/<footer[\s>]/);
  });

  it("renders every section of the product-theatre design", () => {
    expect(html).toMatch(/<h1[^>]*id="hero-title"[^>]*>[\s\S]*Airdrops that/);
    expect(html).toContain("vest.");
    expect(html).toContain("Product screenshot");
    for (const id of [
      "theatre",
      "problem",
      "security",
      "proof",
      "team",
      "launch",
    ]) {
      expect(html).toContain(`id="${id}"`);
    }
    for (const stat of ["65.8%", "58.7%", "41%", "88%"]) {
      expect(html).toContain(`aria-label="${stat}"`);
    }
    expect(html).toContain("0.5%");
    expect(html).toContain("512 B");
    expect(html).toContain("not yet audited");
    expect(html).toContain("Give a position, not a dump button.");
  });

  it("has the epoch-rail header: section nav, docs, epoch rail, menu", () => {
    const header = html.match(/<header[\s\S]*?<\/header>/)?.[0] ?? "";
    expect(header).not.toContain("Story chapters");
    const nav = header.match(
      /<nav[^>]*aria-label="Main"[^>]*>([\s\S]*?)<\/nav>/,
    );
    expect(nav).not.toBeNull();
    const targets = [...(nav?.[1] ?? "").matchAll(/href="([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(targets).toEqual([
      "#theatre",
      "#problem",
      "#security",
      "#proof",
      "#team",
      "https://github.com/imleticio/epoch-drops#readme",
    ]);
    expect(nav?.[1]).toMatch(
      /<a[^>]*href="https:\/\/github.com\/imleticio\/epoch-drops#readme"[^>]*target="_blank"[^>]*rel="noopener"/,
    );
    // The scroll-progress rails (wide bar, narrow bar): decorative only.
    for (const n of [160, 48]) {
      expect(header).toMatch(
        new RegExp(`data-scroll-rail="${n}"[^>]*aria-hidden="true"`),
      );
    }
    expect(header).not.toMatch(/role="progressbar"/);
    const menu = header.match(/<button[^>]*aria-controls="([^"]+)"[^>]*>/);
    expect(menu?.[0]).toContain('aria-expanded="false"');
    expect(html).toMatch(new RegExp(`id="${menu?.[1]}"[^>]*hidden`));
    expect(header).not.toMatch(/aria-label="Pause animations"/);
  });

  it("keeps one header: the app shot shows window chrome only", () => {
    const shot = html.match(/<figure[^>]*data-shot[\s\S]*?<\/figure>/)?.[0];
    expect(shot).toBeDefined();
    expect(shot).not.toContain("Connect wallet");
    expect(shot).not.toContain("<nav");
  });

  it("has a five-chapter theatre: tabs, panels and a pause control", () => {
    expect(html).toMatch(/role="tablist"/);
    const tabs = [...html.matchAll(/role="tab"[^>]*aria-controls="([^"]+)"/g)];
    expect(tabs).toHaveLength(5);
    for (const [, panel] of tabs) {
      expect(html).toMatch(
        new RegExp(
          `id="${panel}"[^>]*role="tabpanel"|role="tabpanel"[^>]*id="${panel}"`,
        ),
      );
    }
    for (const chapter of [
      "Upload the list",
      "Publish one root",
      "Claim with a proof",
      "Watch it vest",
      "Close and recover",
    ]) {
      expect(html).toContain(chapter);
    }
    const theatre =
      html.match(/<section[^>]*id="theatre"[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(theatre).toMatch(/<button[^>]*aria-label="Pause animations"/);
  });

  it("puts a labelled transition before every section after the hero", () => {
    const order = [
      ["theatre", "01", "The product"],
      ["problem", "02", "The problem"],
      ["live", "03", "On-chain facts"],
      ["security", "04", "Security"],
      ["proof", "05", "Proof"],
      ["team", "06", "Team"],
      ["launch", "07", "Launch"],
    ];
    let previous = html.indexOf('id="hero-title"');
    for (const [id, index, label] of order) {
      const at = html.indexOf(`data-transition="${id}"`);
      expect(at, id).toBeGreaterThan(previous);
      expect(at, id).toBeLessThan(html.indexOf(`id="${id}"`));
      const divider = html.slice(at, html.indexOf(`id="${id}"`));
      // The label is real text; the dot band and marquee are decoration.
      expect(divider).toMatch(new RegExp(`${index}[\\s\\S]*?${label}`));
      for (const deco of divider.matchAll(
        /<div[^>]*data-(band|marquee)[^>]*>/g,
      )) {
        expect(deco[0]).toContain('aria-hidden="true"');
      }
      previous = html.indexOf(`id="${id}"`);
    }
    const marquees = [...html.matchAll(/data-marquee[\s>]/g)];
    expect(marquees).toHaveLength(1);
    expect(html).toContain("0.5% fee enforced on-chain");
    expect(html).toContain("up to 4,096 claims in 512 B");
  });

  it("labels the live counters as simulated", () => {
    expect(html).toContain(
      "Simulated: a 2,000,000-token campaign vesting linearly over 30 days",
    );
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
