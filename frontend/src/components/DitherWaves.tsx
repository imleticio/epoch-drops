// Decorative header background: multicolor sine waves rendered through a 4x4
// ordered (Bayer) dither at a coarse pixel size, then upscaled with
// `image-rendering: pixelated`. Draws a single still frame when the user
// prefers reduced motion; paused while off screen or in a hidden tab.
import { useEffect, useRef } from "react";

import { frameLoop, reducedMotion } from "./frameLoop.js";

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const PIXEL = 4; // CSS px per dither pixel

// cyan, green, violet, amber
const PALETTE: [number, number, number][] = [
  [56, 232, 255],
  [61, 255, 160],
  [154, 108, 255],
  [255, 184, 77],
];

function draw(ctx: CanvasRenderingContext2D, img: ImageData, t: number) {
  const { width: w, height: h, data } = img;
  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      let intensity = 0;
      let band = 0;
      let best = 0;
      for (let k = 0; k < 3; k++) {
        const center =
          0.86 +
          0.1 * Math.sin(nx * (4 + k * 1.3) + t * (0.5 + k * 0.17) + k * 2.1) +
          0.05 * Math.sin(nx * 13 - t * 0.9 + k);
        const d = (ny - center) / (0.045 + 0.02 * k);
        const v = Math.exp(-d * d);
        intensity += v;
        if (v > best) {
          best = v;
          band = k;
        }
      }
      const threshold = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
      const i = (y * w + x) * 4;
      if (intensity * 0.7 > threshold) {
        const hue = nx * 1.2 + band * 0.35 + 0.15 * Math.sin(t * 0.3 + ny * 4);
        const c =
          PALETTE[
            ((Math.floor(hue * PALETTE.length) % PALETTE.length) +
              PALETTE.length) %
              PALETTE.length
          ];
        data[i] = c[0];
        data[i + 1] = c[1];
        data[i + 2] = c[2];
        data[i + 3] = 255;
      } else {
        data[i + 3] = 0;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function DitherWaves() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = reducedMotion();

    let img: ImageData | null = null;
    const resize = () => {
      const w = Math.max(1, Math.ceil(canvas.clientWidth / PIXEL));
      const h = Math.max(1, Math.ceil(canvas.clientHeight / PIXEL));
      canvas.width = w;
      canvas.height = h;
      img = ctx.createImageData(w, h);
      draw(ctx, img, still ? 2 : performance.now() / 1000);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const stop = still
      ? null
      : frameLoop(
          canvas,
          (t) => {
            if (img) draw(ctx, img, t);
          },
          30,
        );
    return () => {
      observer.disconnect();
      stop?.();
    };
  }, []);

  return (
    <div
      className="pointer-events-none absolute inset-0 -z-10 opacity-70 mask-[linear-gradient(to_bottom,black_55%,transparent)]"
      aria-hidden="true"
    >
      <canvas
        ref={ref}
        className="block size-full [image-rendering:pixelated]"
      />
    </div>
  );
}
