// Decorative card motif: an organic shape drawn entirely with small green,
// cyan and white dots, bleeding off the card's corner. One still frame under
// reduced motion; paused while off screen or in a hidden tab.
import { useEffect, useRef } from "react";

import { frameLoop, reducedMotion } from "./frameLoop.js";

export type Motif = "rings" | "tree" | "spiral" | "wave" | "drop" | "sphere";

/** Draws one dot: position and radius in CSS px, colour 0..2, alpha 0..1. */
type Dot = (x: number, y: number, r: number, color: number, a: number) => void;
type Draw = (dot: Dot, w: number, h: number, t: number) => void;

const TAU = Math.PI * 2;
const GOLDEN = 2.39996; // golden angle, radians
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

// Tilted concentric dotted rings, counter-rotating.
const rings: Draw = (dot, w, h, t) => {
  const u = Math.min(w, h);
  for (let k = 0; k < 7; k++) {
    const radius = u * (0.1 + 0.075 * k);
    const count = 12 + 9 * k;
    const spin = t * (0.22 - 0.02 * k) * (k % 2 ? 1 : -1);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + spin;
      const x = radius * Math.cos(a);
      const y = radius * Math.sin(a) * 0.42;
      const near = (Math.sin(a) + 1) / 2;
      dot(
        w * 0.62 + x * 0.94 + y * 0.34,
        h * 0.36 - x * 0.34 + y * 0.94,
        1 + 1.1 * near,
        k % 3,
        0.35 + 0.65 * near,
      );
    }
  }
};

interface Twig {
  x: number;
  y: number;
  depth: number;
  tip: boolean;
}

// A branching stem (a Merkle tree, loosely) growing in from the right edge.
// Built once: positions in units of the canvas' short side.
const TWIGS: Twig[] = (() => {
  const twigs: Twig[] = [];
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const grow = (
    x: number,
    y: number,
    angle: number,
    length: number,
    depth: number,
  ) => {
    const steps = Math.max(3, Math.round(length / 0.022));
    const bend = (random() - 0.5) * 0.5;
    let a = angle;
    for (let i = 0; i < steps; i++) {
      a += bend / steps;
      x += (Math.cos(a) * length) / steps;
      y += (Math.sin(a) * length) / steps;
      twigs.push({ x, y, depth, tip: false });
    }
    if (depth === 6) {
      for (let i = 0; i < 5; i++) {
        const leaf = random() * TAU;
        twigs.push({
          x: x + Math.cos(leaf) * 0.02,
          y: y + Math.sin(leaf) * 0.02,
          depth,
          tip: true,
        });
      }
      return;
    }
    const spread = 0.32 + random() * 0.3;
    grow(x, y, a - spread, length * 0.76, depth + 1);
    grow(x, y, a + spread * 0.9, length * 0.72, depth + 1);
  };
  grow(1.16, 0.86, -Math.PI * 0.8, 0.3, 0);
  return twigs;
})();

const tree: Draw = (dot, w, h, t) => {
  const u = Math.min(w, h);
  const left = w - u;
  for (const { x, y, depth, tip } of TWIGS) {
    const sway =
      Math.sin(t * 0.7 + depth * 0.8 + y * 5) * depth ** 1.5 * 0.0016;
    dot(
      left + (x + sway) * u,
      y * u,
      tip ? 1.5 : 1.9 - depth * 0.14,
      tip ? 2 : depth < 3 ? 0 : 1,
      tip ? 0.6 + 0.4 * Math.sin(t * 1.4 + x * 40) : 0.9 - depth * 0.07,
    );
  }
};

// A phyllotaxis seed head with a pulse radiating outwards.
const spiral: Draw = (dot, w, h, t) => {
  const u = Math.min(w, h);
  const count = 520;
  for (let i = 0; i < count; i++) {
    const a = i * GOLDEN + t * 0.06;
    const radius = u * 0.02 * Math.sqrt(i);
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.1 - i * 0.03);
    dot(
      w * 0.68 + Math.cos(a) * radius,
      h * 0.3 + Math.sin(a) * radius,
      0.7 + (i / count) * 1.3,
      i < 90 ? 2 : i < 300 ? 1 : 0,
      0.3 + 0.7 * pulse,
    );
  }
};

// A dotted terrain rolling towards the viewer.
const wave: Draw = (dot, w, h, t) => {
  const u = Math.min(w, h);
  const cols = 36;
  const rows = 15;
  for (let j = 0; j < rows; j++) {
    const near = j / (rows - 1);
    for (let i = 0; i < cols; i++) {
      const lift =
        Math.sin(i * 0.42 + t * 0.8 + j * 0.5) * Math.cos(j * 0.4 - t * 0.35);
      dot(
        w * 0.62 + (i / (cols - 1) - 0.5) * w * (0.75 + near * 0.9),
        h * (0.1 + near * near * 0.36 + near * 0.1) - lift * u * 0.035,
        0.6 + near * 1.3,
        lift > 0.4 ? 2 : lift > -0.2 ? 1 : 0,
        0.2 + 0.8 * near,
      );
    }
  }
};

// A halftone droplet over the ripples it makes.
const drop: Draw = (dot, w, h, t) => {
  const u = Math.min(w, h);
  const cx = w * 0.66;
  const top = h * 0.04;
  const height = u * 0.5;
  const radius = u * 0.18;
  const step = 7;
  for (let row = 0; row * step < height; row++) {
    const y = row * step;
    const v = y / height;
    const half = radius * Math.sin(Math.PI * v ** 1.8) ** 0.6;
    const shift = row % 2 ? step / 2 : 0;
    for (let x = shift; x <= half; x += step) {
      for (const side of x === 0 ? [1] : [1, -1]) {
        const light = clamp01(
          0.5 -
            (0.45 * side * x) / radius -
            0.5 * (v - 0.68) +
            0.14 * Math.sin(t * 1.3 + y * 0.06),
        );
        dot(
          cx + side * x,
          top + y,
          0.6 + 1.9 * light,
          light > 0.72 ? 2 : light > 0.4 ? 1 : 0,
          0.35 + 0.65 * light,
        );
      }
    }
  }
  for (let k = 0; k < 3; k++) {
    const p = (t * 0.22 + k / 3) % 1;
    const rx = radius * (0.5 + 2.3 * p);
    const count = 26 + k * 8;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU;
      dot(
        cx + Math.cos(a) * rx,
        top + height + u * 0.06 + Math.sin(a) * rx * 0.26,
        1.1,
        k % 2,
        (1 - p) * 0.75,
      );
    }
  }
};

// A slowly turning sphere of evenly spread dots.
const sphere: Draw = (dot, w, h, t) => {
  const u = Math.min(w, h);
  const count = 460;
  const tilt = 0.45;
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const ring = Math.sqrt(1 - y * y);
    const a = i * GOLDEN + t * 0.22;
    const z = Math.sin(a) * ring;
    const near = (y * Math.sin(tilt) + z * Math.cos(tilt) + 1) / 2;
    dot(
      w * 0.66 + Math.cos(a) * ring * u * 0.36,
      h * 0.34 + (y * Math.cos(tilt) - z * Math.sin(tilt)) * u * 0.36,
      0.6 + 1.5 * near,
      Math.abs(y) < 0.3 ? 2 : y > 0 ? 1 : 0,
      0.12 + 0.88 * near * near,
    );
  }
};

const MOTIFS: Record<Motif, Draw> = {
  rings,
  tree,
  spiral,
  wave,
  drop,
  sphere,
};

const STILL_AT = 3; // seconds: the frame shown under reduced motion

export function DotField({ motif }: { motif: Motif }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const style = getComputedStyle(canvas);
    const colors = ["--color-green", "--color-cyan", "--color-fg"].map(
      (token) => style.getPropertyValue(token),
    );
    const dot: Dot = (x, y, r, color, a) => {
      ctx.globalAlpha = clamp01(a);
      ctx.fillStyle = colors[color];
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    };
    const still = reducedMotion();
    let w = 0;
    let h = 0;
    const paint = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      MOTIFS[motif](dot, w, h, t);
    };
    const resize = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(w * ratio));
      canvas.height = Math.max(1, Math.round(h * ratio));
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      paint(still ? STILL_AT : performance.now() / 1000);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const stop = still ? null : frameLoop(canvas, paint, 24);
    return () => {
      observer.disconnect();
      stop?.();
    };
  }, [motif]);

  return (
    <div
      className="pointer-events-none absolute -top-6 -right-14 -z-10 size-64 mask-b-from-35% mask-b-to-70% mask-l-from-45% mask-l-to-95% opacity-60 sm:-top-10 sm:-right-10 sm:size-104 sm:opacity-100"
      aria-hidden="true"
    >
      <canvas ref={ref} className="block size-full" />
    </div>
  );
}
