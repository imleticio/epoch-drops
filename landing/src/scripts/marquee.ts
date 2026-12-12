// Drifting tracks (the hero sign, the crossed tapes): a slow drift, in the
// track's data-drift direction (1 = left, -1 = right), that speeds up with the
// page's scroll velocity and eases back when it stops. Each runs on the shared
// clock (stops off screen, in a hidden tab and while paused) and stands still
// under reduced motion. A track holds two equal copies, so one copy's width
// loops seamlessly.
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

for (const track of document.querySelectorAll<HTMLElement>("[data-drift]")) {
  const group = track.firstElementChild as HTMLElement | null;
  const clip = track.parentElement;
  if (reduced || !group || !clip) continue;
  const direction = Number(track.dataset.drift) < 0 ? -1 : 1;
  let width = group.offsetWidth;
  new ResizeObserver(() => {
    width = group.offsetWidth;
  }).observe(group);
  let offset = 0;
  let speed = marqueeSpeed(0);
  let previous = -1;
  frameLoop(
    clip,
    (seconds) => {
      const now = seconds * 1000;
      const dt = previous < 0 ? 0 : Math.min(MAX_STEP, now - previous);
      previous = now;
      velocity = approach(velocity, 0, dt, VELOCITY_TAU);
      speed = approach(speed, marqueeSpeed(velocity), dt, SPEED_TAU);
      offset = wrapOffset(offset + (direction * speed * dt) / 1000, width);
      track.style.transform = `translate3d(${-offset}px, 0, 0)`;
    },
    60,
  );
}
