// A hero number on a dot-matrix display: every lit dot of the 5x7 glyphs is an
// SVG circle. Assistive tech reads the real value from the image's label.
import type { ReactNode } from "react";

import { DOT_ROWS, dotMatrixLayout } from "../lib/dotmatrix.js";

const HEIGHT = { sm: "h-5", md: "h-8", lg: "h-10 sm:h-12" };
const TONE = {
  fg: "fill-fg",
  green: "fill-green",
  muted: "fill-faint",
  /** On a painted (mesh) panel: white dots, near-white caption. */
  white: "fill-white",
  /** On a pastel stamp: dark ink dots and caption. */
  ink: "fill-ink",
};

interface Props {
  /** The characters to display (see lib/dotmatrix.ts for the glyph set). */
  value: string;
  /** What assistive tech reads; defaults to `value`. */
  label?: string;
  /** Muted unit beside the number ("tokens", "released"). */
  caption?: ReactNode;
  size?: keyof typeof HEIGHT;
  tone?: keyof typeof TONE;
}

export function DotMatrix({
  value,
  label,
  caption,
  size = "md",
  tone = "fg",
}: Props) {
  const { width, dots } = dotMatrixLayout(value);
  return (
    <span className="inline-flex max-w-full flex-wrap items-end gap-x-3 gap-y-1.5">
      <svg
        role="img"
        aria-label={label ?? value}
        viewBox={`0 0 ${width} ${DOT_ROWS}`}
        className={`${HEIGHT[size]} w-auto max-w-full ${TONE[tone]}`}
      >
        {dots.map(({ x, y }) => (
          <circle key={`${x}:${y}`} cx={x + 0.5} cy={y + 0.5} r={0.4} />
        ))}
      </svg>
      {caption && (
        <span
          className={`text-sm leading-none ${tone === "white" ? "text-white/90" : tone === "ink" ? "text-ink" : "text-muted"}`}
        >
          {caption}
        </span>
      )}
    </span>
  );
}
