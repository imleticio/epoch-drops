// Scroll reveals: sections fade up, stamps land and transition bands light up
// as they come into view.
// Without this script the page is complete; under prefers-reduced-motion
// everything is shown at once (the reveals are CSS-gated).
import { reduced } from "./runtime";

const revealed = document.querySelectorAll(".reveal, .land, .light");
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
