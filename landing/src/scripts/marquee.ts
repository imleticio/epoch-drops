// The hero sign: a slow drift that speeds up with the page's scroll velocity
// and eases back when it stops. It runs on the shared clock (stops off screen,
// in a hidden tab and while paused) and stands still under reduced motion.
import { approach, marqueeSpeed, wrapOffset } from "../lib/marquee";
import { frameLoop, reduced } from "./runtime";

/** How fast a burst of scroll velocity fades (ms). */
const VELOCITY_TAU = 300;
/** How fast the drift follows the target speed (ms). */
const SPEED_TAU = 200;
/** The longest frame step counted, so a resumed loop does not jump (ms). */
const MAX_STEP = 100;

let velocity = 0;
let lastY = scrollY;
let lastT = performance.now();
addEventListener(
  "scroll",
  () => {
    const now = performance.now();
    const dt = now - lastT;
    if (dt > 0) velocity = ((scrollY - lastY) / dt) * 1000;
    lastY = scrollY;
    lastT = now;
  },
  { passive: true },
);

for (const sign of document.querySelectorAll<HTMLElement>("[data-sign]")) {
  const track = sign.querySelector<HTMLElement>("[data-track]");
  const group = track?.firstElementChild as HTMLElement | null;
  if (reduced || !track || !group) continue;
  let width = group.offsetWidth;
  new ResizeObserver(() => {
    width = group.offsetWidth;
  }).observe(group);
  let offset = 0;
  let speed = marqueeSpeed(0);
  let previous = -1;
  frameLoop(
    sign,
    (seconds) => {
      const now = seconds * 1000;
      const dt = previous < 0 ? 0 : Math.min(MAX_STEP, now - previous);
      previous = now;
      velocity = approach(velocity, 0, dt, VELOCITY_TAU);
      speed = approach(speed, marqueeSpeed(velocity), dt, SPEED_TAU);
      offset = wrapOffset(offset + (speed * dt) / 1000, width);
      track.style.transform = `translate3d(${-offset}px, 0, 0)`;
    },
    60,
  );
}
