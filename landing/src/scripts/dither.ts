// Dither waves (like the app's DitherWaves): sine bands in the cyan, green,
// violet and amber palette through a 4×4 Bayer matrix, 4 CSS px per dither
// pixel, upscaled with image-rendering: pixelated. One still frame under
// reduced motion. The backing size follows the canvas on resize (one rAF
// later, so a drag redraws once per frame) and after the fonts load.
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
  let w = 0;
  let h = 0;
  let img = ctx.createImageData(1, 1);
  let last = 2;
  const frame = (t: number) => {
    last = t;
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
  const size = () => {
    const nw = Math.max(1, Math.ceil(canvas.clientWidth / PIXEL));
    const nh = Math.max(1, Math.ceil(canvas.clientHeight / PIXEL));
    if (nw === w && nh === h) return;
    w = nw;
    h = nh;
    canvas.width = w;
    canvas.height = h;
    img = ctx.createImageData(w, h);
    frame(last);
  };
  size();
  let pending = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(size);
  }).observe(canvas);
  document.fonts?.ready.then(size);
  if (!reduced) frameLoop(canvas, frame, 20);
}

for (const canvas of document.querySelectorAll<HTMLCanvasElement>(
  "canvas[data-dither]",
)) {
  start(canvas);
}
