// Builds the site into a fresh temp directory and checks the page a visitor
// gets: every section of the design, real links only (no "#" placeholders),
// the GitHub repository, and a Cardanoscan link for every preprod transaction
// listed in the README's "Evidence" and "Deployment (preprod)" sections.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const APP_URL = "https://app.example.test/";
let outDir = "";
let html = "";

/** A README section body, from its heading to the next "## " heading. */
function readmeSection(readme: string, heading: string): string {
  const start = readme.indexOf(`\n${heading}\n`);
  if (start === -1) return "";
  const end = readme.indexOf("\n## ", start + 1);
  return readme.slice(start, end === -1 ? undefined : end);
}

/**
 * The preprod transaction hashes linked from the README "Evidence" section,
 * plus any still listed under "Deployment (preprod)", deduplicated.
 */
function readmeTxHashes(): string[] {
  const readme = readFileSync(join(root, "..", "README.md"), "utf-8");
  const sections = ["## Evidence", "## Deployment (preprod)"]
    .map((heading) => readmeSection(readme, heading))
    .join("\n");
  const hashes = [
    ...sections.matchAll(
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

  it("varies the transitions: a sign, a code sign, crossed tapes, a stat", () => {
    const order = [
      ["theatre", "sign"],
      ["problem", "code"],
      ["live", "tapes"],
      ["proof", "stat"],
    ];
    const between: Record<string, string> = {};
    let previous = html.indexOf('id="hero-title"');
    for (const [id, kind] of order) {
      const at = html.indexOf(`data-transition="${id}"`);
      expect(at, id).toBeGreaterThan(previous);
      expect(at, id).toBeLessThan(html.indexOf(`id="${id}"`));
      between[id] = html.slice(at, html.indexOf(`id="${id}"`));
      expect(between[id], id).toMatch(
        new RegExp(`^data-transition="${id}"[^>]*data-kind="${kind}"`),
      );
      previous = html.indexOf(`id="${id}"`);
    }
    const kinds = [...html.matchAll(/data-kind="([a-z]+)"/g)].map((m) => m[1]);
    expect(kinds).toEqual(["sign", "code", "tapes", "stat"]);
    // No quiet hairline indices, no dot bands.
    for (const gone of ["( 03 )", "( 04 )", "( 06 )", "( 07 )", "data-band"]) {
      expect(html).not.toContain(gone);
    }

    // The sign marquee: real text once, its loop copy hidden.
    expect(between.theatre).toMatch(/data-copy[^>]*aria-hidden="true"/);
    expect(between.theatre).toContain("Airdrops that");

    // The code sign: decorative code, a real index and section name.
    expect(between.problem).toMatch(/<pre[^>]*aria-hidden="true"/);
    expect(between.problem).toContain("epochDrops");
    expect(between.problem).toMatch(/\( 02 \)[\s\S]*The problem/);

    // Crossed tapes: both tapes are decoration; the facts are read once, as
    // a list of value + label.
    const tapes = [
      ...between.live.matchAll(/<div[^>]*data-tape="[a-z]+"[^>]*>/g),
    ];
    expect(tapes).toHaveLength(2);
    for (const [tag] of tapes) expect(tag).toContain('aria-hidden="true"');
    const list = between.live.match(/<ul[^>]*>([\s\S]*?)<\/ul>/);
    expect(list?.[0]).not.toContain("aria-hidden");
    const items = [
      ...(list?.[1] ?? "").matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g),
    ].map((m) =>
      m[1]
        .replace(/<[^>]+>/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    );
    expect(items).toEqual([
      "0.5% fee enforced on-chain",
      "4,096 claims in 512 B",
      "1 root one proof per holder",
      "Preprod live on Cardano",
      "Linear vesting via IOG contracts-library",
    ]);

    // The stat sign.
    expect(between.proof).toContain("512 B");
    expect(between.proof).toContain("hold every claim of 4,096 holders");
  });

  it("shows each section's eyebrow unless the code sign names it", () => {
    const section = (id: string) =>
      html.match(
        new RegExp(`<section[^>]*id="${id}"[\\s\\S]*?</section>`),
      )?.[0] ?? "";
    expect(section("problem")).not.toContain("data-eyebrow");
    for (const id of ["theatre", "security", "proof", "team"]) {
      expect(section(id), id).toContain("data-eyebrow");
    }
  });

  it("explains the problem with two labelled sellable-share charts", () => {
    const problem =
      html.match(/<section[^>]*id="problem"[\s\S]*?<\/section>/)?.[0] ?? "";
    const charts = [
      ...problem.matchAll(/<div[^>]*data-chart="(dump|vest)"[^>]*>/g),
    ];
    expect(charts.map((m) => m[1])).toEqual(["dump", "vest"]);
    for (const [tag] of charts) expect(tag).toContain('aria-hidden="true"');
    expect(problem).toContain("Share of the drop");
    expect(problem).toContain("Sellable share of the drop");
    for (const label of [
      "Days after the airdrop",
      "Day 0",
      "Day 15",
      "Day 30",
      "0%",
      "50%",
      "100%",
    ]) {
      expect(problem.split(label).length - 1, label).toBeGreaterThanOrEqual(2);
    }
    // The all-at-once chart: a legend for both lines, the sourced drop.
    const dump =
      problem.match(
        /<div[^>]*data-chart="dump"[\s\S]*?data-chart="vest"/,
      )?.[0] ?? "";
    expect(dump).toMatch(/data-legend[\s\S]*Still held by recipients/);
    expect(dump).toMatch(/data-legend[\s\S]*Sellable/);
    expect(dump).toContain("65.8% sent to an exchange on day 1");
    expect(problem).toMatch(
      /of the drop still held by recipients,[\s\S]*?day <span data-day/,
    );
    expect(problem).toContain("Unlocks a little every day");
    // Text alternatives for the decorative charts.
    expect(problem).toMatch(
      /class="sr-only"[^>]*>\s*All tokens sellable from day 1; about two thirds leave recipients’ wallets on day 1\./,
    );
    expect(problem).toMatch(
      /class="sr-only"[^>]*>\s*Tokens unlock linearly over 30 days/,
    );
    // A sourced note from the stats already cited on the page.
    expect(problem).toContain(
      "65.8% of airdrop tokens went to an exchange as the first action.",
    );
    expect(problem.split("Illustrative").length - 1).toBe(2);
    // The coin race is gone.
    for (const gone of ["data-coins", "exchange · sell", "holder · vesting"]) {
      expect(problem).not.toContain(gone);
    }
  });

  it("marks the scroll choreography in the markup", () => {
    const text = (h: string) =>
      h
        .replace(/<[^>]+>/g, "")
        .replace(/\s+/g, " ")
        .trim();
    // Section headings reveal word by word and still read as one title.
    const headings = [
      ...html.matchAll(/<h2[^>]*data-reveal="words"[^>]*>([\s\S]*?)<\/h2>/g),
    ].map((m) => text(m[1]));
    for (const title of [
      "From a spreadsheet to a vesting position.",
      "Airdrop, then dump.",
      "No operator to trust.",
      "Already ran, end to end.",
      "Built by two.",
    ]) {
      expect(headings).toContain(title);
    }
    // Cards and groups rise in, staggered; stamps land.
    const section = (id: string) =>
      html.match(
        new RegExp(`<section[^>]*id="${id}"[\\s\\S]*?</section>`),
      )?.[0] ?? "";
    const count = (h: string, re: RegExp) => [...h.matchAll(re)].length;
    const rise = /data-reveal="rise"[^>]*style="--i:\d+"/g;
    expect(count(section("problem"), rise)).toBeGreaterThanOrEqual(2);
    expect(count(section("security"), rise)).toBeGreaterThanOrEqual(3);
    expect(count(section("team"), rise)).toBeGreaterThanOrEqual(2);
    expect(count(section("proof"), rise)).toBeGreaterThanOrEqual(5);
    expect(count(section("problem"), /data-reveal="stamp"/g)).toBe(4);
    expect(section("live")).toMatch(/data-reveal="rise"/);
    expect(section("problem")).toMatch(
      /data-chart="dump"[^>]*data-reveal="draw"|data-reveal="draw"[^>]*data-chart="dump"/,
    );
    // Scroll-scrubbed pieces.
    expect(html).toMatch(
      /<figure[^>]*data-shot[^>]*data-scrub="page"|<figure[^>]*data-scrub="page"[^>]*data-shot/,
    );
    expect(section("proof")).toMatch(/data-scrub="view"/);
    expect(section("launch")).toMatch(/data-scrub="entry"/);
    // The old reveal classes are gone.
    expect(html).not.toMatch(/class="[^"]*\b(reveal|land|enter)\b/);
  });

  it("only hides reveal content behind the .js root class", () => {
    const css = readdirSync(join(outDir, "_astro"))
      .filter((f) => f.endsWith(".css"))
      .map((f) => readFileSync(join(outDir, "_astro", f), "utf-8"))
      .join("\n");
    const hiding = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(
      ([, selector, body]) =>
        /data-reveal/.test(selector) &&
        /opacity:0(?![.\d])|clip-path:inset\(0 100%/.test(body),
    );
    expect(hiding.length).toBeGreaterThan(0);
    // Each selector in the list (commas inside :is() don't separate).
    const parts = (list: string) => {
      const out = [""];
      let depth = 0;
      for (const ch of list) {
        if (ch === "(") depth++;
        if (ch === ")") depth--;
        if (ch === "," && depth === 0) out.push("");
        else out[out.length - 1] += ch;
      }
      return out;
    };
    for (const [, selector] of hiding) {
      for (const part of parts(selector)) {
        expect(part, part).toContain(".js");
      }
    }
  });

  it("draws every window's chrome dots as macOS traffic lights", () => {
    const trios = [
      ...html.matchAll(/<span[^>]*data-traffic[^>]*>([\s\S]*?)<\/span>/g),
    ];
    // The app shot and the theatre window.
    expect(trios).toHaveLength(2);
    for (const [trio, dots] of trios) {
      expect(trio).toContain('aria-hidden="true"');
      const kinds = [...dots.matchAll(/<i[^>]*class="([a-z]+)"/g)].map(
        (m) => m[1],
      );
      expect(kinds).toEqual(["close", "min", "zoom"]);
    }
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
