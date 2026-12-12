// The page's only script: the dotted epoch rows and the scroll reveals.
// Without it the page is complete; under prefers-reduced-motion nothing moves
// (the reveals are CSS-gated, the "now" dot does not pulse).

const NS = "http://www.w3.org/2000/svg";
// The app's dot palette, in order along a row.
const TONES = ["amber", "danger", "violet", "cyan"];
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Preprod epochs: epoch 4 started 2022-06-21 00:00 UTC, each lasts 5 days.
const ZERO = Date.UTC(2022, 5, 21);
const EPOCH_MS = 5 * 864e5;
const elapsed = Date.now() - ZERO;
const epochIndex = Math.floor(elapsed / EPOCH_MS);
const epoch = 4 + epochIndex;
const progress = (elapsed - epochIndex * EPOCH_MS) / EPOCH_MS;

function dot(cx: number, r: number, tone: string, opacity = 1): SVGElement {
  const c = document.createElementNS(NS, "circle");
  c.setAttribute("cx", String(cx));
  c.setAttribute("cy", "7");
  c.setAttribute("r", String(r));
  c.setAttribute("opacity", String(opacity));
  c.style.fill = `var(--color-${tone})`;
  return c;
}

/** A row of dots lit up to `lit` (0..1), with a marker at that point. */
function drawRow(svg: SVGSVGElement, lit: number): void {
  const gap = Number(svg.dataset.gap);
  const r = Number(svg.dataset.r);
  const n = Math.max(1, Math.floor(svg.clientWidth / gap));
  const tone = (p: number) => TONES[Math.min(3, Math.floor(p * 4))];
  svg.setAttribute("viewBox", `0 0 ${n * gap} 14`);
  svg.replaceChildren();
  for (let k = 0; k < n; k++) {
    const p = k / n;
    svg.append(dot(k * gap + gap / 2, r, p <= lit ? tone(p) : "surface-3"));
  }
  const cx = Math.floor(lit * n) * gap + gap / 2;
  const halo = dot(cx, 4.5, tone(lit), 0.3);
  if (!reduced) halo.setAttribute("class", "animate-glow");
  svg.append(halo, dot(cx, 2.6, tone(lit)));
}

const edge = document.querySelector<HTMLElement>("[data-epoch-edge]");
if (edge) {
  const pct = Math.floor(progress * 100);
  edge.setAttribute("role", "progressbar");
  edge.setAttribute("aria-label", `Cardano preprod epoch ${epoch}`);
  edge.setAttribute("aria-valuemin", "0");
  edge.setAttribute("aria-valuemax", "100");
  edge.setAttribute("aria-valuenow", String(pct));
  edge.setAttribute("aria-valuetext", `${pct}% of epoch ${epoch} elapsed`);
}

const rows = [...document.querySelectorAll<SVGSVGElement>("[data-dot-row]")];
const draw = () => {
  for (const svg of rows) {
    drawRow(svg, svg.dataset.lit ? Number(svg.dataset.lit) : progress);
  }
};
draw();
addEventListener("resize", draw);

// Reveal sections, and land the stamps, as they scroll into view.
const revealed = document.querySelectorAll(".reveal, .land");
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
