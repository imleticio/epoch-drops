// The one key figure of a screen, as a postage stamp: off-white perforated
// paper (styles.css `stamp`) around soft pastel iridescent art (`stamp-*`)
// with a fine halftone of sweeping arcs, a thin chromatic light streak and
// grain. Dark ink on top: a mono label and serial top-right, the dot-matrix
// figure (pass `tone="ink"`) at the left with its caption under it, and a
// footer of tiny boxed mono segments. `empty` greys the art ("unissued").
// Compact on short windows (smaller figure, no footer) so the sticky action
// rail still fits.
import { type ReactNode, useId } from "react";

import { epochAt } from "../lib/epoch.js";

export type Palette = "lilac" | "violet" | "lime";

const ART: Record<Palette, string> = {
  lilac: "stamp-lilac",
  violet: "stamp-violet",
  lime: "stamp-lime",
};

// The DotMatrix inside: figure at the left, caption under it; the svg a fixed
// height that shrinks (never overflows) when the value is too wide.
const FIGURE = [
  "min-w-0 flex-1",
  "[&>span]:flex [&>span]:flex-col [&>span]:items-start [&>span]:gap-y-1.5",
  "[&_svg]:h-9 [&_svg]:w-auto [&_svg]:max-w-full",
  "[@media(min-height:52.5rem)]:[&_svg]:h-13",
].join(" ");

const SHORT_HIDDEN = "[@media(max-height:52.49rem)]:hidden";

/** The halftone arcs and the light streak (bottom-right, clear of the
 * text), over the art. */
function Art({ empty }: { empty: boolean }) {
  const dots = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 320 160"
      preserveAspectRatio="xMidYMid slice"
      className={`absolute inset-0 size-full ${empty ? "opacity-50" : ""}`}
    >
      <defs>
        <pattern
          id={dots}
          width="4.5"
          height="4.5"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="2.25" cy="2.25" r="0.95" className="fill-white" />
        </pattern>
      </defs>
      <g fill="none" stroke={`url(#${dots})`} opacity="0.7">
        <circle cx="330" cy="190" r="70" strokeWidth="22" />
        <circle cx="330" cy="190" r="125" strokeWidth="16" />
        <circle cx="330" cy="190" r="175" strokeWidth="10" />
      </g>
      <g fill="none" strokeWidth="0.9" strokeLinecap="round">
        <path d="M 110 172 Q 220 96 334 72" className="stroke-cyan/50" />
        <path d="M 113 172 Q 223 99 334 75" className="stroke-danger/50" />
        <path d="M 111.5 172 Q 221.5 97.5 334 73.5" className="stroke-white" />
      </g>
    </svg>
  );
}

interface Props {
  palette: Palette;
  /** The mono label top-right ("Needed"); also names the stamp. */
  label: string;
  /** "001": the stamp's serial, beside the label. */
  serial: string;
  /** The last footer segment ("Create"). */
  tag: string;
  empty?: boolean;
  className?: string;
  children: ReactNode;
}

export function PaintedPanel({
  palette,
  label,
  serial,
  tag,
  empty = false,
  className = "",
  children,
}: Props) {
  const footer = [`Epoch ${epochAt(Date.now()).epoch}`, "Preprod", tag];
  return (
    <div
      className={`drop-shadow-[0_6px_14px_rgb(0_0_0/0.35)] ${className}`}
      data-painted=""
    >
      <div className="stamp">
        <div
          className={`grain relative isolate overflow-hidden rounded-[3px] px-4 py-3 text-ink [@media(max-height:52.49rem)]:py-2 ${ART[palette]} ${empty ? "grayscale" : ""}`}
        >
          <Art empty={empty} />
          <div className="relative flex items-start justify-between gap-3">
            <div className={FIGURE}>{children}</div>
            <span
              data-stamp-label=""
              className="shrink-0 font-mono text-[0.62rem] tracking-[0.12em] uppercase"
            >
              {label}/ {serial}
            </span>
          </div>
          <div
            aria-hidden="true"
            className={`relative mt-2.5 flex flex-wrap gap-1 font-mono text-[0.55rem] tracking-[0.1em] uppercase ${SHORT_HIDDEN}`}
          >
            {footer.map((segment) => (
              <span
                key={segment}
                className="border border-ink/30 bg-white/55 px-1.5 py-0.5"
              >
                {segment}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
