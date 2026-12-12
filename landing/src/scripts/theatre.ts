// The product theatre: tabs (arrow keys, Home, End), autoplay through the five
// chapters, and each scene replayed from its start. Autoplay and the scenes
// run on one clock that stops off screen, in a hidden tab, while paused, and
// (for autoplay only) while keyboard focus is inside the theatre. Under reduced motion
// the tabs switch between the server-rendered end states and nothing plays.
import { CHAPTERS, DEMO, DEMO_ROOT } from "../lib/content";
import { claimBits, vestDot } from "../lib/scenes";
import { every, fmt, reduced, setDots, setPaused } from "./runtime";

/** How long each chapter plays before autoplay moves on (ms). */
const DURATION = 7000;
/** The clock's step (ms): scene cues and the vesting counter advance by it. */
const TICK = 50;
/**
 * The vest scene's counter runs this many times faster than the position
 * really vests (500 tokens over 30 days ≈ 0.000193/s), so it visibly ticks.
 */
const VEST_SPEEDUP = 1000;
const VEST_PER_TICK =
  ((DEMO.allocation / (DEMO.vestDays * 86_400)) * VEST_SPEEDUP * TICK) / 1000;

const root = document.querySelector<HTMLElement>("[data-theatre]");
const $ = <T extends Element = HTMLElement>(sel: string) =>
  root?.querySelector<T>(sel) as T;
const $$ = <T extends Element = HTMLElement>(sel: string) => [
  ...(root?.querySelectorAll<T>(sel) ?? []),
];

if (root) {
  const tabs = $$<HTMLButtonElement>("[role=tab]");
  const scenes = $$(".scene");
  const backdrops = $$("[data-bg]");
  const appTabs = $$("[data-wtabs] span");
  const counter = $("[data-count]");

  // The scene clock: cues fire as scene time passes.
  let cues: { at: number; fn: () => void }[] = [];
  let sceneTime = 0;
  let played = 0;
  let current = 0;
  let holding = false;
  const at = (ms: number, fn: () => void) => cues.push({ at: ms, fn });

  const progress = (p: number) => {
    const bar = tabs[current].querySelector<HTMLElement>(".prog i");
    if (bar) bar.style.width = `${p * 100}%`;
  };

  // ── 1 · upload: the CSV drops in and its rows parse ──
  const drop = $("[data-drop]");
  const file = $("[data-file]");
  const dropText = $("[data-drop-text]");
  const rows = $$("[data-tbl] .r");
  const rCount = $("[data-rcount]");
  const rSum = $("[data-rsum]");
  function upload() {
    for (const r of rows) r.classList.remove("in");
    file.style.transition = "none";
    file.style.top = "-120px";
    file.style.opacity = "1";
    drop.classList.remove("hot");
    dropText.textContent = "Drop rewards.csv here";
    rCount.textContent = "0";
    rSum.textContent = "0";
    at(300, () => {
      file.style.transition = "";
      file.style.top = "30px";
      drop.classList.add("hot");
    });
    at(1300, () => {
      file.style.opacity = "0";
      dropText.textContent = "rewards.csv · parsed";
    });
    rows.forEach((r, k) => {
      at(1500 + k * 260, () => r.classList.add("in"));
    });
    for (let n = 0; n <= 40; n++) {
      at(1500 + n * 50, () => {
        rCount.textContent = fmt(Math.round((DEMO.beneficiaries * n) / 40));
        rSum.textContent = fmt(Math.round((DEMO.total * n) / 40));
      });
    }
  }

  // ── 2 · root: the tree hashes up, the root settles, the fee stamp lands ──
  const nodes = $$<SVGCircleElement>("[data-tree] circle");
  const rootCode = $("[data-root]");
  const pop = $("[data-pop]");
  function publish() {
    for (const c of nodes) c.setAttribute("class", "");
    rootCode.textContent = "—";
    pop.classList.remove("in");
    for (let level = 0; level < 5; level++) {
      at(300 + level * 420, () => {
        for (const c of nodes) {
          if (Number(c.dataset.level) === level) {
            c.setAttribute("class", level === 4 ? "top" : "lit");
          }
        }
      });
    }
    for (let f = 0; f < 18; f++) {
      at(2300 + f * 50, () => {
        rootCode.textContent = Array.from(
          { length: 64 },
          () => "0123456789abcdef"[Math.floor(Math.random() * 16)],
        ).join("");
      });
    }
    at(2300 + 18 * 50, () => {
      rootCode.textContent = DEMO_ROOT;
    });
    at(3600, () => pop.classList.add("in"));
  }

  // ── 3 · claim: the proof verifies and the tokens move into vesting ──
  const button = $("[data-cbtn]");
  const status = $("#claim-status");
  const sibs = $$("[data-sibs] i");
  const sibCount = $("[data-sibn]");
  const vault = $("[data-vault]");
  const coin = $("[data-coin]");
  function claim() {
    button.className = "fbtn";
    button.textContent = "Claim into vesting";
    status.textContent = "Not claimed yet";
    vault.textContent = "Waiting for a claim";
    for (const s of sibs) s.className = "";
    sibCount.textContent = "0";
    coin.style.transition = "none";
    coin.style.left = "-60px";
    coin.style.opacity = "0";
    at(700, () => {
      button.style.scale = "0.97";
    });
    at(850, () => {
      button.style.scale = "";
      button.className = "fbtn halftone-busy";
      button.textContent = "Verifying proof…";
    });
    sibs.forEach((s, k) => {
      at(1000 + k * 130, () => {
        s.className = "ok";
        sibCount.textContent = String(k + 1);
      });
    });
    at(2700, () => {
      button.className = "fbtn done";
      button.textContent = "✓ Claimed";
      status.textContent = "In vesting";
      coin.style.transition = "";
      coin.style.opacity = "1";
    });
    at(2800, () => {
      coin.style.left = "";
    });
    at(3800, () => {
      vault.textContent = `${DEMO.allocation} ${DEMO.token}, vesting to ${DEMO.vestTo}`;
    });
  }

  // ── 4 · vest: the released amount ticks up ──
  const big = $<SVGSVGElement>("[data-vdm] svg");
  const vdots = $$("[data-vsched] i");
  const vpct = $("[data-vpct]");
  const vrel = $("[data-vrel]");
  const vlock = $("[data-vlock]");
  let released: number = DEMO.released;
  function paintVest() {
    const share = released / DEMO.allocation;
    setDots(big, released.toFixed(4));
    vrel.textContent = fmt(released, 2);
    vlock.textContent = fmt(DEMO.allocation - released, 2);
    vpct.textContent = `${(share * 100).toFixed(1)}%`;
    vdots.forEach((dot, i) => {
      const tone = vestDot(i % 40, 40, share);
      dot.style.background = tone ? `var(--color-${tone})` : "";
    });
  }
  function vest() {
    released = DEMO.released;
    paintVest();
  }

  // ── 5 · close: the deadline passes, unclaimed bits leave, the NFT burns ──
  const bits = claimBits(256);
  const cells = $$("[data-bm] i");
  const countdown = $("[data-cd]");
  const burn = $("[data-burn]");
  const burnText = $("[data-burn-text]");
  const recovered = $("[data-rec]");
  const recoveredText = recovered.textContent;
  function close() {
    cells.forEach((cell, i) => {
      cell.className = bits[i] ? "c" : "";
    });
    burn.classList.remove("burned");
    burnText.textContent = "Names the campaign";
    recovered.textContent = "0";
    for (let t = 3; t >= 0; t--) {
      at((3 - t) * 700, () => {
        countdown.textContent = `00:0${t}`;
      });
    }
    at(2100, () => {
      cells.forEach((cell, i) => {
        if (!bits[i]) cell.className = "gone";
      });
    });
    at(2800, () => {
      recovered.textContent = recoveredText;
    });
    at(3300, () => {
      burn.classList.add("burned");
      burnText.textContent = "Burned · campaign closed";
    });
  }

  const PLAY = [upload, publish, claim, vest, close];
  // Which backdrop and app tab each chapter shows.
  const BACKDROP = CHAPTERS.map((c) => c.mesh);

  function show(index: number, focus = false) {
    cues = [];
    sceneTime = 0;
    played = 0;
    current = index;
    tabs.forEach((tab, k) => {
      tab.setAttribute("aria-selected", String(k === index));
      tab.tabIndex = k === index ? 0 : -1;
      const bar = tab.querySelector<HTMLElement>(".prog i");
      if (bar) bar.style.width = "0";
    });
    scenes.forEach((scene, k) => {
      scene.classList.toggle("on", k === index);
    });
    for (const bg of backdrops) {
      bg.style.opacity = bg.dataset.bg === BACKDROP[index] ? "1" : "0";
    }
    appTabs.forEach((tab, k) => {
      tab.classList.toggle("on", k === CHAPTERS[index].appTab);
    });
    counter.textContent = String(index + 1).padStart(2, "0");
    progress(0);
    if (focus) tabs[index].focus();
    if (!reduced) PLAY[index]();
  }

  tabs.forEach((tab, k) => {
    tab.addEventListener("click", () => show(k));
    tab.addEventListener("keydown", (event) => {
      const n = tabs.length;
      const next: Record<string, number> = {
        ArrowDown: (k + 1) % n,
        ArrowRight: (k + 1) % n,
        ArrowUp: (k - 1 + n) % n,
        ArrowLeft: (k - 1 + n) % n,
        Home: 0,
        End: n - 1,
      };
      if (event.key in next) {
        event.preventDefault();
        show(next[event.key], true);
      }
    });
  });

  // Autoplay holds while someone moves through the theatre with the keyboard
  // (focus-visible). A mouse click only picks the chapter; autoplay goes on
  // from it. focusout always clears; the next focusin decides again.
  root.addEventListener("focusin", (event) => {
    holding = (event.target as Element).matches(":focus-visible");
  });
  root.addEventListener("focusout", () => {
    holding = false;
  });

  // Pause / play every animation on the page (hidden when nothing moves).
  const pause = $<HTMLButtonElement>("[data-pause]");
  if (!reduced) {
    pause.hidden = false;
    pause.addEventListener("click", () => {
      const now = pause.getAttribute("aria-pressed") !== "true";
      setPaused(now);
      pause.setAttribute("aria-pressed", String(now));
      pause.setAttribute(
        "aria-label",
        now ? "Play animations" : "Pause animations",
      );
      $("[data-icon=pause]").setAttribute("display", now ? "none" : "inline");
      $("[data-icon=play]").setAttribute("display", now ? "inline" : "none");
    });
  }

  show(0);
  if (!reduced) {
    every(root, TICK, () => {
      sceneTime += TICK;
      const due = cues.filter((cue) => cue.at <= sceneTime);
      cues = cues.filter((cue) => cue.at > sceneTime);
      for (const cue of due) cue.fn();
      if (current === 3) {
        // Once fully vested, the position starts over from its shown amount.
        released =
          released + VEST_PER_TICK >= DEMO.allocation
            ? DEMO.released
            : released + VEST_PER_TICK;
        paintVest();
      }
      if (holding) return;
      played += TICK;
      progress(Math.min(1, played / DURATION));
      if (played >= DURATION) show((current + 1) % tabs.length);
    });
  }
}
