// The page's scroll choreography (styles in global.css and the components).
//   Reveals — [data-reveal] elements (rise, words, stamp, sign, draw) get .in
//   once, the first time they come into view. Without this script, or under
//   reduced motion, everything is shown (the hidden states are .js-gated).
//   Scrubs — [data-scrub] elements expose their scroll progress as --enter /
//   --exit. CSS scroll timelines drive them where supported; elsewhere this
//   script does, from one passive scroll listener, once per frame.
import {
  entryProgress,
  pageProgress,
  viewRangeProgress,
} from "../lib/scrollfx";
import { reduced } from "./runtime";

const revealed = document.querySelectorAll("[data-reveal]");
if (reduced || !("IntersectionObserver" in window)) {
  for (const el of revealed) el.classList.add("in");
} else {
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      }
    },
    { rootMargin: "0px 0px -8% 0px" },
  );
  for (const el of revealed) io.observe(el);
}

const scrubs = [...document.querySelectorAll<HTMLElement>("[data-scrub]")];
if (!reduced && !CSS.supports("animation-timeline: view()") && scrubs.length) {
  const update = () => {
    frame = 0;
    const page = pageProgress(scrollY, innerHeight);
    for (const el of scrubs) {
      if (el.dataset.scrub === "page") {
        el.style.setProperty("--enter", String(page));
        el.style.setProperty("--exit", String(page));
      } else {
        const { top, height } = el.getBoundingClientRect();
        const progress =
          el.dataset.scrub === "entry" ? entryProgress : viewRangeProgress;
        el.style.setProperty(
          "--enter",
          String(progress(top, height, innerHeight)),
        );
      }
    }
  };
  let frame = 0;
  const schedule = () => {
    if (frame === 0) frame = requestAnimationFrame(update);
  };
  update();
  addEventListener("scroll", schedule, { passive: true });
  addEventListener("resize", schedule, { passive: true });
}
