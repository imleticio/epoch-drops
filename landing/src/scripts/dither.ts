// Dither waves (like the app's DitherWaves): sine bands in the cyan, green,
// violet and amber palette through a 4×4 Bayer matrix, 4 CSS px per dither
// pixel, upscaled with image-rendering: pixelated. One still frame under
// reduced motion.
import { frameLoop, reduced } from "./runtime";

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const PALETTE = [
  [56, 232, 255],
  [61, 255, 160],
  [154, 108, 255],
  [255, 184, 77],
];
const PIXEL = 4;

function start(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = Math.max(1, Math.ceil(canvas.clientWidth / PIXEL));
  const h = Math.max(1, Math.ceil(canvas.clientHeight / PIXEL));
  canvas.width = w;
  canvas.height = h;
  const img = ctx.createImageData(w, h);
  const frame = (t: number) => {
    const d = img.data;
    for (let y = 0; y < h; y++) {
      const ny = y / h;
      for (let x = 0; x < w; x++) {
        const nx = x / w;
        let best = 0;
        let band = 0;
        for (let k = 0; k < 3; k++) {
          const c =
            0.45 +
            0.22 * Math.sin(nx * (5 + k * 2) + t * (0.6 + k * 0.25) + k * 2) +
            0.08 * Math.sin(nx * 17 - t * 1.3 + k);
          const v = Math.max(0, 1 - Math.abs(ny - c) * (3.2 + k));
          if (v > best) {
            best = v;
            band = k;
          }
        }
        const o = (y * w + x) * 4;
        const col = PALETTE[(band + (nx > 0.66 ? 1 : 0)) % 4];
        d[o] = col[0];
        d[o + 1] = col[1];
        d[o + 2] = col[2];
        d[o + 3] = best * 16 > BAYER[(y & 3) * 4 + (x & 3)] ? 255 : 0;
      }
    }
    ctx.putImageData(img, 0, 0);
  };
  frame(2);
  if (!reduced) frameLoop(canvas, frame, 20);
}

for (const canvas of document.querySelectorAll<HTMLCanvasElement>(
  "canvas[data-dither]",
)) {
  start(canvas);
}
