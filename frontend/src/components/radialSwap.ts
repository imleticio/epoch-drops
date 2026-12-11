// The transition of a primary action (Create campaign, Claim, Withdraw) over
// the card that holds the pressed button, and the shared dither wave that
// ResultSwap uses too.
//
// - On press the card's content stays as it is. A thin dither ripple runs out
//   of the press point (then a faint one now and then while pending) under a
//   marching dotted rainbow perimeter, with the status pill in the middle.
// - On the result: ONE sweep. A frozen copy of the old content (a ghost, never
//   re-rendered) is laid over the card and the new content is rendered under
//   it at once. A multicoloured ordered-dither front (amber, red, magenta,
//   violet, cyan from the front back) runs out of the press point across the
//   whole card; the ghost glitches (RGB split, smear, blur) and dissolves
//   behind the front, revealing the new content, sharp. The dither thins out
//   behind the front and the perimeter fades: nothing is left at the end.
// - On an error the ripple and perimeter fade out and nothing swaps.
//
// Plain DOM (no React): an overlay (ghost + canvas + status pill) is inserted
// as the card's first child and removed at the end; every animation is
// cancelled. The card clips its overflow (rounded), so the dots are clipped
// to it. Reduced motion: a plain crossfade, no dots.
import { flushSync } from "react-dom";

import { reducedMotion } from "./frameLoop.js";

/** Where the action was triggered: the card and the point in it (CSS px). */
export interface Origin {
  card: HTMLElement;
  x: number;
  y: number;
}

/** A running action effect. */
export interface ActionFx {
  /** Swaps to the new content (exactly once) and sweeps over it. Resolves after the swap. */
  resolve(swap: () => void): Promise<void>;
  /** The action failed: the effect fades out, no swap. */
  cancel(): void;
}

// --- The wave (shared with ResultSwap) --------------------------------------

/** ms of one sweep across the content. */
export const WAVE_MS = 1100;
const PITCH = 7; // px per dither cell
const MAX_DOT = 5; // px: the biggest dot (at the front)
const MIN_DOT = 2; // px: the smallest (far behind, and the sparse lead)
const TRAIL = 170; // px of thinning dither behind the front
const LEAD = 14; // px of sparse dots ahead of the front
const REVEAL_LAG = 36; // px behind the front where the old content is gone
const SOFT = 30; // px: the soft edge of the reveal
const WOBBLE = 4; // px: the front is not a perfect circle

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** From the front back. */
const HUES = [
  "--color-amber",
  "--color-danger",
  "--color-magenta",
  "--color-violet",
  "--color-cyan",
];
const SPECKS = ["--color-cyan", "--color-green"];
const SPLIT =
  "-3px 0 color-mix(in srgb, var(--color-cyan) 75%, transparent), 3px 0 color-mix(in srgb, var(--color-danger) 75%, transparent)";

const easeOut = (t: number) => 1 - (1 - t) ** 3;
const sineInOut = (t: number) => 0.5 - Math.cos(Math.PI * t) / 2;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The distance from (ox, oy) to the farthest corner of a w×h box. */
export function farthest(w: number, h: number, ox: number, oy: number) {
  return Math.max(
    Math.hypot(ox, oy),
    Math.hypot(w - ox, oy),
    Math.hypot(ox, h - oy),
    Math.hypot(w - ox, h - oy),
  );
}

/**
 * The front's radius at progress p (0..1) for content whose farthest point is
 * `reach` away: 0 at the start, far enough at the end that the whole trail
 * has left the content.
 */
export function waveFront(p: number, reach: number): number {
  return sineInOut(clamp01(p)) * (reach + TRAIL + LEAD + WOBBLE);
}

/**
 * The container's height at progress p while switching from content `from` px
 * tall to new content `target` px tall (measured live: it may still grow).
 * Never below the new content (it is never clipped); a shorter new content is
 * reached smoothly and monotonically; exactly `target` at the end (no snap).
 */
export function sweepHeight(from: number, target: number, p: number): number {
  return Math.max(target, from + (target - from) * sineInOut(clamp01(p)));
}

/** Within this radius the old content is gone (the new one shows). */
export function revealRadius(r: number): number {
  return r - REVEAL_LAG;
}

/**
 * The dot (px, 0 for none) of a cell `depth` px behind the front (negative:
 * ahead of it) with dither threshold t (0..1): sparse just ahead, dense and
 * big at the front, thinning and shrinking behind, none past the trail.
 */
export function waveDot(depth: number, t: number, trail = TRAIL): number {
  if (depth < -LEAD || depth > trail) return 0;
  if (depth < 0) return t < 0.25 * (1 + depth / LEAD) ? MIN_DOT : 0;
  const u = depth / trail;
  if (t >= 0.95 * (1 - u) ** 0.9) return 0;
  return Math.round(MIN_DOT + (MAX_DOT - MIN_DOT) * (1 - u) ** 0.8);
}

// Nothing is revealed until the front is REVEAL_LAG - SOFT px out.
const SOLID = "linear-gradient(#000, #000)";
const CLEAR = "linear-gradient(transparent, transparent)";

/** The ghost's mask: visible ahead of the reveal radius only. */
export function ghostMask(ox: number, oy: number, r: number): string {
  const a = revealRadius(r) - SOFT;
  if (a + SOFT <= 0) return SOLID;
  return `radial-gradient(circle at ${ox}px ${oy}px, transparent ${a}px, #000 ${a + SOFT}px)`;
}

/** The new content's mask: visible behind the reveal radius only. */
export function incomingMask(ox: number, oy: number, r: number): string {
  const a = revealRadius(r) - SOFT;
  if (a + SOFT <= 0) return CLEAR;
  return `radial-gradient(circle at ${ox}px ${oy}px, #000 ${a}px, transparent ${a + SOFT}px)`;
}

export function applyMask(el: HTMLElement, mask: string) {
  el.style.maskImage = mask;
  el.style.setProperty("-webkit-mask-image", mask);
}

/** The wave's colours, read from the theme. */
export interface WaveColors {
  hues: string[];
  specks: string[];
}

export function waveColors(el: Element): WaveColors {
  const style = getComputedStyle(el);
  const read = (t: string) => style.getPropertyValue(t).trim();
  return { hues: HUES.map(read), specks: SPECKS.map(read) };
}

/** The region of the content the canvas covers (content px). */
export interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Paints the wave front at radius r around (ox, oy) into `view`; the caller's
 * transform maps content px to the canvas.
 */
export function paintWave(
  ctx: CanvasRenderingContext2D,
  view: View,
  ox: number,
  oy: number,
  r: number,
  colors: WaveColors,
  alpha: number,
  now: number,
  trail = TRAIL,
) {
  if (alpha <= 0) return;
  const { hues, specks } = colors;
  const near = r - trail - WOBBLE;
  const far = r + LEAD + WOBBLE;
  for (
    let gy = Math.floor(view.y / PITCH);
    gy * PITCH < view.y + view.h;
    gy++
  ) {
    for (
      let gx = Math.floor(view.x / PITCH);
      gx * PITCH < view.x + view.w;
      gx++
    ) {
      const cx = gx * PITCH + PITCH / 2;
      const cy = gy * PITCH + PITCH / 2;
      const dx = cx - ox;
      const dy = cy - oy;
      const dist = Math.hypot(dx, dy);
      if (dist < near || dist > far) continue;
      const wob = WOBBLE * Math.sin(Math.atan2(dy, dx) * 7 + now / 160);
      const depth = r - dist + wob;
      const t = (BAYER[(gy & 3) * 4 + (gx & 3)] + 0.5) / 16;
      const dot = waveDot(depth, t, trail);
      if (!dot) continue;
      const hash = ((gx * 73856093) ^ (gy * 19349663)) >>> 0;
      const u = Math.max(0, depth) / trail;
      const band = Math.floor(
        u * hues.length + 0.35 * Math.sin(now / 260 + (hash % 628) / 100),
      );
      ctx.globalAlpha = alpha * (0.6 + 0.4 * (1 - u));
      ctx.fillStyle =
        hash % 31 === 0
          ? specks[hash % specks.length]
          : hues[Math.min(hues.length - 1, Math.max(0, band))];
      ctx.fillRect(cx - dot / 2, cy - dot / 2, dot, dot);
    }
  }
  ctx.globalAlpha = 1;
}

/** The ghost's glitch while the front crosses it (RGB split, smear, blur). */
export function glitch(el: HTMLElement, duration = WAVE_MS * 0.7): Animation {
  return el.animate(
    [
      { transform: "none", textShadow: "none", filter: "none" },
      {
        transform: "translateX(-2px)",
        textShadow: SPLIT,
        filter: "blur(0.3px)",
        offset: 0.3,
      },
      {
        transform: "translate(3px, 1px) scaleY(1.02)",
        textShadow: SPLIT,
        filter: "blur(0.8px)",
        offset: 0.6,
      },
      {
        transform: "translate(-1px, 3px) scaleY(1.05)",
        textShadow: SPLIT,
        filter: "blur(1.6px)",
      },
    ],
    { duration, easing: "steps(10, end)", fill: "forwards" },
  );
}

/** A static copy of `el` (canvas pixels and form values included). */
export function snapshot(el: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement;
  const from = el.querySelectorAll("canvas, input, textarea, select");
  const to = copy.querySelectorAll("canvas, input, textarea, select");
  from.forEach((src, i) => {
    const dst = to[i];
    if (src instanceof HTMLCanvasElement && dst instanceof HTMLCanvasElement) {
      if (src.width > 0 && src.height > 0) {
        dst.getContext("2d")?.drawImage(src, 0, 0);
      }
    } else if ("value" in src && "value" in dst) {
      (dst as HTMLInputElement).value = (src as HTMLInputElement).value;
    }
  });
  for (const overlay of copy.querySelectorAll(
    "[data-dot-overlay], [data-radial-overlay]",
  )) {
    overlay.remove();
  }
  return copy;
}

// --- The action effect ------------------------------------------------------

const RIPPLE_MS = 900; // the press ripple
const PULSE_MS = 1800; // the faint ripples while pending
const RIPPLE_TRAIL = 36;
const FADE_MS = 320; // the effect fading out on an error

/** The card holding the pressed button and the press point inside it. */
export function originOf(event: {
  currentTarget: Element;
  clientX: number;
  clientY: number;
}): Origin | null {
  const button = event.currentTarget;
  const card = button.closest("section");
  if (!(card instanceof HTMLElement)) return null;
  const c = card.getBoundingClientRect();
  const b = button.getBoundingClientRect();
  // Keyboard activation has no pointer position: use the button's centre.
  const pointer = event.clientX !== 0 || event.clientY !== 0;
  // Content px: the overlay scrolls with the content of a scrolled card.
  return {
    card,
    x: (pointer ? event.clientX : b.left + b.width / 2) - c.left,
    y:
      (pointer ? event.clientY : b.top + b.height / 2) - c.top + card.scrollTop,
  };
}

/** No effect: the swap runs at once (no origin). */
const NONE: ActionFx = {
  resolve(swap) {
    swap();
    return Promise.resolve();
  },
  cancel() {},
};

const running = new WeakMap<HTMLElement, () => void>();

/** The card's old content as a ghost over it (its own padding and fill). */
function ghostOf(card: HTMLElement, skip: Element): HTMLElement {
  const style = getComputedStyle(card);
  const ghost = document.createElement("div");
  ghost.className = "absolute inset-x-0 top-0 min-h-full *:last:mb-0";
  Object.assign(ghost.style, {
    padding: style.padding,
    backgroundColor: style.backgroundColor,
    backgroundImage: style.backgroundImage,
  });
  for (const child of card.children) {
    if (child !== skip && child instanceof HTMLElement) {
      ghost.append(snapshot(child));
    }
  }
  return ghost;
}

/** Reduced motion: the old content fades over the new one. */
function crossfadeFx(card: HTMLElement): ActionFx {
  return {
    resolve(swap) {
      const layer = document.createElement("div");
      layer.setAttribute("aria-hidden", "true");
      layer.className =
        "pointer-events-none absolute inset-0 z-20 overflow-hidden";
      layer.append(ghostOf(card, layer));
      card.prepend(layer);
      flushSync(swap);
      layer
        .animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 240,
          easing: "ease-out",
        })
        .finished.finally(() => layer.remove())
        .catch(() => layer.remove());
      return Promise.resolve();
    },
    cancel() {},
  };
}

/** Starts the effect on press; `status` is shown in the middle while pending. */
export function startActionFx(origin: Origin | null, status: string): ActionFx {
  if (!origin?.card.isConnected) return NONE;
  if (reducedMotion()) return crossfadeFx(origin.card);
  const { card, x: ox, y: oy } = origin;
  running.get(card)?.();

  // --- Overlay ------------------------------------------------------------
  const dpr = window.devicePixelRatio || 1;
  const layer = document.createElement("div");
  layer.dataset.radialOverlay = "";
  layer.dataset.originX = String(Math.round(ox));
  layer.dataset.originY = String(Math.round(oy));
  layer.setAttribute("aria-hidden", "true");
  layer.className =
    "pointer-events-none absolute inset-0 z-20 grid place-items-center";
  const canvas = document.createElement("canvas");
  canvas.className = "absolute top-0 left-0 w-full";
  const pill = document.createElement("span");
  pill.className =
    "relative rounded-full bg-bg/80 px-4 py-2 font-mono text-xs tracking-[0.08em] text-fg uppercase opacity-0 transition-opacity duration-300";
  pill.textContent = status;
  layer.append(canvas, pill);
  // First child: the card's last-child spacing rules stay as they are.
  card.prepend(layer);
  const ctx = canvas.getContext("2d");

  const colors = waveColors(card);
  const radius =
    Number.parseFloat(getComputedStyle(card).borderTopLeftRadius) || 24;

  // The canvas covers the card, or the taller of old/new while sweeping.
  let minH = 0;
  let w = 0;
  let h = 0;
  const size = () => {
    const cw = card.offsetWidth;
    const ch = Math.max(card.offsetHeight, minH);
    if (cw === w && ch === h) return;
    w = cw;
    h = ch;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.height = `${h}px`;
  };
  size();
  let reach = farthest(w, h, ox, oy);

  // --- Lifecycle ----------------------------------------------------------
  type Phase = "pending" | "wave" | "fade";
  let phase: Phase = "pending";
  const born = performance.now();
  let phaseStart = born;
  const setPhase = (p: Phase) => {
    phase = p;
    phaseStart = performance.now();
    layer.dataset.phase = p;
  };
  layer.dataset.phase = phase;

  let frame = 0;
  let disposed = false;
  let ghost: HTMLElement | null = null;
  const animations: Animation[] = [];

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    for (const a of animations) a.cancel();
    layer.remove();
    if (running.get(card) === dispose) running.delete(card);
  };
  running.set(card, dispose);

  /** Ripples from the press point while pending (`alpha` fades them all). */
  const ripples = (now: number, alpha: number) => {
    if (!ctx) return;
    const view = { x: 0, y: 0, w, h };
    const age = now - born;
    if (age < RIPPLE_MS) {
      const p = age / RIPPLE_MS;
      const r = easeOut(p) * (reach + RIPPLE_TRAIL);
      paintWave(
        ctx,
        view,
        ox,
        oy,
        r,
        colors,
        alpha * (1 - p) * 0.9,
        now,
        RIPPLE_TRAIL,
      );
    }
    if (age > RIPPLE_MS * 0.6) {
      const p = ((age - RIPPLE_MS * 0.6) % PULSE_MS) / PULSE_MS;
      const r = easeOut(p) * (reach + RIPPLE_TRAIL);
      paintWave(
        ctx,
        view,
        ox,
        oy,
        r,
        colors,
        alpha * (1 - p) * 0.35,
        now,
        RIPPLE_TRAIL,
      );
    }
  };

  const perimeter = (now: number, alpha: number) => {
    if (!ctx || alpha <= 0) return;
    const inset = 4;
    const rr = Math.max(0, radius - inset);
    const ph = card.offsetHeight; // the card's own edge, not the canvas
    const len = 2 * (w + ph - 4 * inset) - (8 - 2 * Math.PI) * rr;
    const step = 8;
    const shift = ((now / 1000) * 30) % step;
    ctx.globalAlpha = alpha;
    for (let s = shift; s < len; s += step) {
      const [px, py] = perimeterPoint(s, w, ph, inset, rr);
      ctx.fillStyle =
        colors.hues[
          Math.floor((s / len) * colors.hues.length) % colors.hues.length
        ];
      ctx.fillRect(px - 1.25, py - 1.25, 2.5, 2.5);
    }
    ctx.globalAlpha = 1;
  };

  const tick = (now: number) => {
    if (!ctx) return;
    size();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const t = now - phaseStart;
    switch (phase) {
      case "pending": {
        ripples(now, 1);
        perimeter(now, clamp01((now - born) / 300));
        if (now - born > 250) pill.style.opacity = "1";
        break;
      }
      case "wave": {
        const p = clamp01(t / WAVE_MS);
        const r = waveFront(p, reach);
        if (ghost) applyMask(ghost, ghostMask(ox, oy, r));
        paintWave(ctx, { x: 0, y: 0, w, h }, ox, oy, r, colors, 1, now);
        // The last residue: the dotted border, fading out.
        perimeter(now, 1 - clamp01((p - 0.45) / 0.55));
        if (p >= 1) {
          dispose();
          return;
        }
        break;
      }
      case "fade": {
        const p = clamp01(t / FADE_MS);
        ripples(now, 1 - p);
        perimeter(now, 1 - p);
        if (p >= 1) {
          dispose();
          return;
        }
        break;
      }
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  return {
    resolve(swap) {
      if (disposed || phase !== "pending") {
        swap();
        return Promise.resolve();
      }
      pill.style.opacity = "0";
      // The old content stays on top as a ghost; the new one renders under it.
      const h0 = card.offsetHeight;
      ghost = ghostOf(card, layer);
      applyMask(ghost, ghostMask(ox, oy, 0));
      layer.prepend(ghost);
      flushSync(swap);
      const h1 = card.offsetHeight;
      if (h1 !== h0) {
        animations.push(
          card.animate([{ height: `${h0}px` }, { height: `${h1}px` }], {
            duration: WAVE_MS,
            easing: "ease-in-out",
          }),
        );
      }
      animations.push(glitch(ghost));
      minH = Math.max(h0, h1);
      size();
      reach = farthest(w, minH, ox, oy);
      setPhase("wave");
      return Promise.resolve();
    },
    cancel() {
      if (disposed || phase !== "pending") return;
      pill.style.opacity = "0";
      setPhase("fade");
    },
  };
}

/** Runs the effect's sweep (or just `swap` without an effect). */
export function revealFx(fx: ActionFx | null, swap: () => void): Promise<void> {
  return (fx ?? NONE).resolve(swap);
}

/** The point `s` px along a rounded rectangle's perimeter (clockwise). */
function perimeterPoint(
  s: number,
  w: number,
  h: number,
  inset: number,
  r: number,
): [number, number] {
  const x0 = inset;
  const y0 = inset;
  const x1 = w - inset;
  const y1 = h - inset;
  const top = x1 - x0 - 2 * r;
  const side = y1 - y0 - 2 * r;
  const arc = (Math.PI / 2) * r;
  const segs: [number, (u: number) => [number, number]][] = [
    [top, (u) => [x0 + r + u, y0]],
    [arc, (u) => corner(x1 - r, y0 + r, -Math.PI / 2 + u / r, r)],
    [side, (u) => [x1, y0 + r + u]],
    [arc, (u) => corner(x1 - r, y1 - r, u / r, r)],
    [top, (u) => [x1 - r - u, y1]],
    [arc, (u) => corner(x0 + r, y1 - r, Math.PI / 2 + u / r, r)],
    [side, (u) => [x0, y1 - r - u]],
    [arc, (u) => corner(x0 + r, y0 + r, Math.PI + u / r, r)],
  ];
  let rest = s;
  for (const [length, at] of segs) {
    if (rest <= length) return at(rest);
    rest -= length;
  }
  return [x0 + r, y0];
}

const corner = (
  cx: number,
  cy: number,
  angle: number,
  r: number,
): [number, number] => [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
