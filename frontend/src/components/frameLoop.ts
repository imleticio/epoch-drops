// Shared animation loop of the decorative canvases: frames only run while the
// element is on screen and the tab is visible.

/** Whether the user asked for reduced motion (canvases draw one still frame). */
export const reducedMotion = (): boolean =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Calls `frame` (time in seconds) at up to `fps` while `el` intersects the
 * viewport and the document is visible. Returns the stop function.
 */
export function frameLoop(
  el: Element,
  frame: (seconds: number) => void,
  fps = 30,
): () => void {
  const interval = 1000 / fps;
  let raf = 0;
  let last = 0;
  let onScreen = false;

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    if (now - last < interval) return;
    last = now;
    frame(now / 1000);
  };
  const sync = () => {
    const run = onScreen && !document.hidden;
    if (run && raf === 0) {
      raf = requestAnimationFrame(tick);
    } else if (!run && raf !== 0) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };

  const observer = new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    sync();
  });
  observer.observe(el);
  document.addEventListener("visibilitychange", sync);
  return () => {
    observer.disconnect();
    document.removeEventListener("visibilitychange", sync);
    cancelAnimationFrame(raf);
  };
}
