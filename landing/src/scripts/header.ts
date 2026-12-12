// The header: the live preprod epoch (chip, menu card, dot rails), the
// condensed state once the page scrolls, the narrow-screen menu and the
// current-section highlight.
import { formatLeft, preprodEpoch, railDots } from "../lib/epoch";

const header = document.querySelector<HTMLElement>("[data-header]");

const setText = (selector: string, text: string) => {
  for (const el of document.querySelectorAll(selector)) el.textContent = text;
};

function tickEpoch(): void {
  const { epoch, progress, leftMs } = preprodEpoch(Date.now());
  const left = formatLeft(leftMs);
  const pct = `${Math.round(progress * 100)}%`;
  setText("[data-epoch]", String(epoch));
  setText("[data-left]", left);
  setText("[data-left-short]", left.replace(/ \d+m$/, ""));
  setText("[data-pct]", pct);
  for (const el of document.querySelectorAll<HTMLElement>(
    "[data-epoch-live]",
  )) {
    el.hidden = false;
  }
  for (const el of document.querySelectorAll<HTMLElement>(
    "[data-epoch-fallback]",
  )) {
    el.hidden = true;
  }
  document
    .querySelector("[data-epoch-chip]")
    ?.setAttribute(
      "aria-label",
      `Cardano Preprod, epoch ${epoch}, ${pct} elapsed, ${left} left`,
    );
  for (const rail of document.querySelectorAll<HTMLElement>("[data-rail]")) {
    const dots = railDots(rail.children.length, progress);
    [...rail.children].forEach((el, k) => {
      const dot = el as HTMLElement;
      dot.classList.toggle("now", dots[k].state === "now");
      dot.style.background = dots[k].color ?? "";
    });
  }
}
tickEpoch();
setInterval(tickEpoch, 15_000);

// Condense once the page leaves the top.
if (header) {
  const condense = () =>
    header.classList.toggle("is-scrolled", window.scrollY > 8);
  condense();
  addEventListener("scroll", condense, { passive: true });
}

// The narrow-screen menu: a sheet under the bar. Opening focuses its first
// link; Escape (focus back on the button), a link, focus leaving the header
// or a wide screen close it.
const button = document.querySelector<HTMLButtonElement>("[data-menu]");
const sheet = document.getElementById("site-menu");
if (header && button && sheet) {
  const icon = (name: string, shown: boolean) =>
    button
      .querySelector(`[data-menu-icon=${name}]`)
      ?.setAttribute("display", shown ? "inline" : "none");
  const isOpen = () => button.getAttribute("aria-expanded") === "true";
  const setOpen = (open: boolean, returnFocus = false) => {
    button.setAttribute("aria-expanded", String(open));
    sheet.hidden = !open;
    icon("open", !open);
    icon("close", open);
    if (open) sheet.querySelector("a")?.focus();
    else if (returnFocus) button.focus();
  };
  button.addEventListener("click", () => setOpen(!isOpen()));
  document.addEventListener("keydown", (event) => {
    if (event.code === "Escape" && isOpen()) setOpen(false, true);
  });
  for (const link of sheet.querySelectorAll("a")) {
    link.addEventListener("click", () => setOpen(false));
  }
  header.addEventListener("focusout", (event) => {
    if (isOpen() && !header.contains(event.relatedTarget as Node | null)) {
      setOpen(false);
    }
  });
  matchMedia("(min-width: 64rem)").addEventListener("change", (event) => {
    if (event.matches && isOpen()) setOpen(false);
  });
}

// Mark the section in view (a band across the middle of the screen) in both
// navs.
const links = [
  ...document.querySelectorAll<HTMLAnchorElement>("[data-section-link]"),
];
const ids = [...new Set(links.map((a) => a.dataset.sectionLink ?? ""))];
const sections = ids.flatMap((id) => document.getElementById(id) ?? []);
if ("IntersectionObserver" in window) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        for (const a of links) {
          if (a.dataset.sectionLink !== entry.target.id) continue;
          if (entry.isIntersecting) a.setAttribute("aria-current", "location");
          else a.removeAttribute("aria-current");
        }
      }
    },
    { rootMargin: "-45% 0px -50% 0px" },
  );
  for (const section of sections) io.observe(section);
}
