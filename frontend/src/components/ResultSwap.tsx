// A one-shot state transition (~1.1 s) for content that switches: ONE dither
// wave (radialSwap.ts) rises from the bottom of the content in view and sweeps
// across it. Ahead of the front the old content stays visible and glitches;
// behind it the new content is revealed, sharp; the dither thins out behind
// the front and is gone at the end.
//
// - The old content is a frozen DOM copy taken just before React commits the
//   change: it is never re-rendered, so no effects run again (a screen that
//   reads the chain on mount is not mounted twice).
// - Children stay mounted throughout (never remounted).
// - Dots are drawn only over the part in the viewport (and, with `cards`,
//   only over the cards); off-screen content just switches at the end.
// - A change mid-transition never restarts it: the new content under the
//   wave is live, so the latest content is what gets revealed.
// - Reduced motion: a plain crossfade.
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";

import { reducedMotion } from "./frameLoop.js";
import {
  applyMask,
  farthest,
  ghostMask,
  glitch,
  incomingMask,
  paintWave,
  snapshot,
  sweepHeight,
  WAVE_MS,
  waveColors,
  waveFront,
} from "./radialSwap.js";

interface Props {
  /** Identifies what is shown; a change plays the transition. */
  state: string;
  /** The dots stay on the direct children (cards), not the gaps. */
  cards?: boolean;
  /** Layout of the content (the frozen copy keeps it). */
  className?: string;
  children: ReactNode;
}

export function ResultSwap({
  state,
  cards = false,
  className,
  children,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const outgoing = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const committed = useRef(state);
  const snap = useRef<{ state: string; node: HTMLElement | null } | null>(null);
  const run = useRef<(() => void) | null>(null);

  // Render phase, before the commit: the DOM still shows the old content.
  // Not while a transition runs: the new content is already on its way in.
  if (state !== committed.current && !run.current && snap.current === null) {
    const el = content.current;
    snap.current = {
      state,
      node: el && el.offsetHeight > 0 ? snapshot(el) : null,
    };
  }

  useEffect(() => () => run.current?.(), []);

  // Before paint, so the new content never flashes ahead of the effect.
  useLayoutEffect(() => {
    if (committed.current === state) {
      snap.current = null; // a render that changed `state` was discarded
      return;
    }
    committed.current = state;
    const old = snap.current?.node ?? null;
    snap.current = null;
    const root = host.current;
    const body = content.current;
    const out = outgoing.current;
    const dots = layer.current;
    if (run.current || !old || !root || !body || !out || !dots) return;

    out.replaceChildren(old);
    out.hidden = false;
    const animations: Animation[] = [];
    let frame = 0;
    const finish = () => {
      cancelAnimationFrame(frame);
      for (const a of animations) a.cancel();
      dots.replaceChildren();
      out.replaceChildren();
      out.hidden = true;
      out.style.maskImage = "";
      out.style.removeProperty("-webkit-mask-image");
      body.style.maskImage = "";
      body.style.removeProperty("-webkit-mask-image");
      root.style.overflow = "";
      root.style.height = "";
      run.current = null;
    };
    run.current = finish;

    if (reducedMotion()) {
      const fade = out.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 240,
        easing: "ease-out",
        fill: "forwards",
      });
      animations.push(
        fade,
        body.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 240,
          easing: "ease-out",
        }),
      );
      fade.finished.then(finish, () => {});
      return;
    }

    // The height goes from the old content to the new one under the wave.
    // The new content is measured every frame (it may still be loading or
    // growing): it is never clipped and the height ends exactly on it.
    const h0 = out.offsetHeight;
    root.style.overflow = "clip";
    root.style.height = `${sweepHeight(h0, body.offsetHeight, 0)}px`;

    /** The part of the content in view (content px) at height `h`. */
    const viewOf = (h: number) => {
      const rect = root.getBoundingClientRect();
      const top = Math.max(0, -rect.top);
      const bottom = Math.min(h, window.innerHeight - rect.top);
      return { rect, view: { x: 0, y: top, w: rect.width, h: bottom - top } };
    };
    const first = viewOf(root.offsetHeight).view;
    if (first.h <= 0 || first.w <= 0) {
      finish();
      return;
    }
    // The wave rises from the bottom of the part in view.
    const ox = first.w / 2;
    const oy = first.y + first.h;
    let reach = 0;

    /** With `cards`, the dots are clipped to the old and the new cards. */
    const clipsOf = (rect: DOMRect) => {
      const clips: [number, number, number, number, number][] = [];
      if (!cards) return clips;
      for (const el of [
        ...(old.children as Iterable<Element>),
        ...body.children,
      ]) {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const radius =
          Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
        clips.push([
          r.left - rect.left,
          r.top - rect.top,
          r.width,
          r.height,
          radius,
        ]);
      }
      return clips;
    };

    const dpr = window.devicePixelRatio || 1;
    const canvas = document.createElement("canvas");
    canvas.dataset.dotOverlay = "";
    canvas.className = "pointer-events-none absolute left-0 z-20";
    dots.append(canvas);
    const ctx = canvas.getContext("2d");
    const colors = waveColors(dots);
    animations.push(glitch(out));

    const start = performance.now();
    const paint = (now: number) => {
      const p = Math.min(1, (now - start) / WAVE_MS);
      const height = sweepHeight(h0, body.offsetHeight, p);
      root.style.height = `${height}px`;
      const { rect, view } = viewOf(height);
      // Covers what comes into view as the content grows (never slows down).
      if (view.h > 0) {
        reach = Math.max(
          reach,
          farthest(view.w, view.h, ox - view.x, oy - view.y),
        );
      }
      const r = waveFront(p, reach);
      applyMask(out, ghostMask(ox, oy, r));
      applyMask(body, incomingMask(ox, oy, r));
      if (!ctx || view.h <= 0) return p;
      const cw = Math.round(view.w * dpr);
      const ch = Math.round(view.h * dpr);
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
      Object.assign(canvas.style, {
        top: `${view.y}px`,
        width: `${view.w}px`,
        height: `${view.h}px`,
      });
      ctx.setTransform(dpr, 0, 0, dpr, 0, -view.y * dpr);
      ctx.clearRect(0, view.y, view.w, view.h);
      const clips = clipsOf(rect);
      if (clips.length > 0) {
        ctx.save();
        ctx.beginPath();
        for (const [x, y, w, h, cr] of clips) ctx.roundRect(x, y, w, h, cr);
        ctx.clip();
      }
      paintWave(ctx, view, ox, oy, r, colors, 1, now);
      if (clips.length > 0) ctx.restore();
      return p;
    };
    const tick = (now: number) => {
      if (paint(now) >= 1) {
        finish();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    paint(start);
    frame = requestAnimationFrame(tick);
  });

  return (
    <div ref={host} className="relative">
      <div
        ref={outgoing}
        hidden
        inert
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-10"
      />
      <div ref={content} className={className}>
        {children}
      </div>
      <div ref={layer} aria-hidden="true" />
    </div>
  );
}
