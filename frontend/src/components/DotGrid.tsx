// The page backdrop: a fixed grid of small dots, calm but visible, softly
// fading toward the viewport edges and a little dimmer behind the content
// column. With a fine pointer the dots near it brighten and grow, following
// the pointer with a slight trailing ease (frames only run while it moves or
// settles, never while the tab is hidden). Static on touch screens and under
// reduced motion. Drawn at the device pixel ratio so dots stay crisp.
// Purely decorative: behind everything, never interactive.
import { useEffect, useRef } from "react";

import { uiScale } from "../lib/scale.js";

// Sizes in px at the base scale; all grow with the UI (lib/scale).
const GAP = 21; // px between dots
const DOT = 1; // dot radius, px (2px dots)
const BASE = 0.18; // dot opacity in the open margins and the hero
const COLUMN = 960; // the content column (max-w-240), px
const COLUMN_DIM = 0.7; // strength behind the column
const EDGE_FLOOR = 0.7; // strength left in the far corners
const REACH = 160; // pointer radius, px
const PEAK = 0.5; // dot opacity right at the pointer
const GROW = 0.3; // extra radius right at the pointer, px (2.6px dots)
const EASE = 0.22; // share of the way to the pointer per frame
const FADE = 0.12; // highlight fade in/out per frame

export function DotGrid() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const color = getComputedStyle(canvas).getPropertyValue("--color-fg");
    const base = document.createElement("canvas");
    const baseCtx = base.getContext("2d");
    if (!baseCtx) return;

    let w = 0;
    let h = 0;
    let dpr = 1;
    // The scaled sizes, set on every redraw.
    let gap = GAP;
    let dot = DOT;
    let column = COLUMN;
    let reach = REACH;
    let grow = GROW;
    // Strength (0..1) of the dot at x, y: a soft edge fade, the column dim.
    const strength = (x: number, y: number) => {
      const nx = (x - w / 2) / (w / 2);
      const ny = (y - h * 0.4) / h;
      const d2 = (nx * 0.8) ** 2 + (ny * 1.1) ** 2;
      const edge = Math.max(EDGE_FLOOR, 1 - 0.3 * d2);
      const inColumn = Math.abs(x - w / 2) < column / 2;
      return edge * (inColumn ? COLUMN_DIM : 1);
    };

    const drawBase = () => {
      dpr = window.devicePixelRatio || 1;
      const s = uiScale();
      gap = GAP * s;
      dot = DOT * s;
      column = COLUMN * s;
      reach = REACH * s;
      grow = GROW * s;
      w = window.innerWidth;
      h = window.innerHeight;
      for (const c of [canvas, base]) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      baseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      baseCtx.clearRect(0, 0, w, h);
      baseCtx.fillStyle = color;
      for (let y = gap / 2; y < h; y += gap) {
        for (let x = gap / 2; x < w; x += gap) {
          baseCtx.globalAlpha = BASE * strength(x, y);
          baseCtx.beginPath();
          baseCtx.arc(x, y, dot, 0, Math.PI * 2);
          baseCtx.fill();
        }
      }
      baseCtx.globalAlpha = 1;
    };

    // The eased highlight: where it is drawn and how strong (0..1).
    const glow = { x: 0, y: 0, on: 0 };
    let pointer: { x: number; y: number } | null = null;

    const draw = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(base, 0, 0);
      if (glow.on <= 0.001) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = color;
      const { x: gx, y: gy } = glow;
      const x0 = Math.ceil((gx - reach - gap / 2) / gap) * gap + gap / 2;
      const y0 = Math.ceil((gy - reach - gap / 2) / gap) * gap + gap / 2;
      for (let y = y0; y <= gy + reach; y += gap) {
        for (let x = x0; x <= gx + reach; x += gap) {
          const d = Math.hypot(x - gx, y - gy);
          if (d >= reach) continue;
          const t = 1 - d / reach;
          const near = t * t * (3 - 2 * t) * glow.on; // smoothstep falloff
          const under = BASE * strength(x, y);
          // Painted over the base dot: together they reach `PEAK`.
          ctx.globalAlpha = ((PEAK - under) / (1 - under)) * near;
          ctx.beginPath();
          ctx.arc(x, y, dot + grow * near, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };

    drawBase();
    draw();

    let frame = 0;
    const step = () => {
      frame = 0;
      let moving = false;
      if (pointer) {
        const dx = pointer.x - glow.x;
        const dy = pointer.y - glow.y;
        glow.x += dx * EASE;
        glow.y += dy * EASE;
        glow.on = Math.min(1, glow.on + FADE);
        moving = Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 || glow.on < 1;
      } else {
        glow.on = Math.max(0, glow.on - FADE);
        moving = glow.on > 0;
      }
      draw();
      if (moving) schedule();
    };
    function schedule() {
      if (!frame && !document.hidden) frame = requestAnimationFrame(step);
    }

    const redraw = () => {
      drawBase();
      draw();
    };
    window.addEventListener("resize", redraw);
    // The device pixel ratio changes (zoom, another screen) without a resize.
    let dprQuery: MediaQueryList | null = null;
    const watchDpr = () => {
      dprQuery?.removeEventListener("change", onDpr);
      dprQuery = window.matchMedia(
        `(resolution: ${window.devicePixelRatio || 1}dppx)`,
      );
      dprQuery.addEventListener("change", onDpr);
    };
    function onDpr() {
      redraw();
      watchDpr();
    }
    watchDpr();

    const interactive =
      window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (!pointer && glow.on === 0) {
        glow.x = e.clientX;
        glow.y = e.clientY;
      }
      pointer = { x: e.clientX, y: e.clientY };
      schedule();
    };
    const onLeave = () => {
      pointer = null;
      schedule();
    };
    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else {
        schedule();
      }
    };
    if (interactive) {
      window.addEventListener("pointermove", onMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
      document.addEventListener("visibilitychange", onVisibility);
    }
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", redraw);
      dprQuery?.removeEventListener("change", onDpr);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <canvas
      ref={ref}
      data-dot-grid=""
      className="pointer-events-none fixed inset-0 -z-10 size-full"
    />
  );
}
