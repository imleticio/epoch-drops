// Shared building blocks of the dark UI: the card every screen step sits in,
// nested data panels with label/value rows, the pending-status chip with its
// dotted perimeter, the success mark, the brand mark, and the recurring text
// and button styles.
import {
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { middleTruncate } from "../lib/format.js";
import { DotMatrix } from "./DotMatrix.js";

/** Secondary text. */
export const muted = "text-muted";
/** Error text. */
export const danger = "text-danger";
/** A highlighted warning box. */
export const notice = "rounded-panel bg-amber/10 px-5 py-4 text-amber";
/** A wrapping row of inline controls. */
export const row = "my-3 flex flex-wrap items-center gap-2";
/** A text input that takes the rest of its row. */
export const wide = "min-w-0 flex-1 font-mono text-[0.8rem] sm:min-w-80";
/** Small muted label: table headers, field captions. */
export const label = "text-[0.8rem] font-normal text-muted";
/** A form field: its caption stacked over the control. */
export const field = `flex min-w-0 flex-col gap-2 ${label}`;
/**
 * Primary action: a full-width white pill (buttons are secondary by default).
 * Set `aria-busy` while its action runs: it stays white, filled with drifting
 * halftone dots.
 */
export const primary =
  "w-full bg-fg px-6 py-3.5 text-[0.95rem] font-semibold text-bg enabled:hover:bg-white enabled:active:bg-fg/80 disabled:not-aria-busy:bg-white/10 disabled:not-aria-busy:text-muted disabled:opacity-100 aria-busy:cursor-progress aria-busy:halftone aria-busy:animate-halftone motion-reduce:animate-none";
/** A compact white pill, for the action of a row card. */
export const small =
  "shrink-0 rounded-full bg-fg px-4 py-2 text-[0.8rem] font-semibold text-bg transition group-hover:bg-white";
/** A nested panel, one tone step above its card. */
export const panel = "rounded-panel bg-surface-2 p-5 sm:p-6";

interface CardProps {
  /** "001": the card's position on the screen. */
  index: string;
  /** May span two lines (separate them with "\n"). */
  title: string;
  subtitle: string;
  /**
   * The action rail's card: compact, one-line title, and on wide screens
   * sticky beside the main column (beside a second row too, e.g. "How it
   * works"), scrolling on its own if taller than the window.
   */
  rail?: boolean;
  children: ReactNode;
}

export function Card({ index, title, subtitle, rail, children }: CardProps) {
  return (
    <section
      className={`relative mb-4 overflow-hidden rounded-card bg-surface *:last:mb-0 ${rail ? "p-5 desk:sticky desk:top-20 desk:row-span-2 desk:max-h-[calc(100vh-5.5rem)] desk:overflow-y-auto" : "p-6 sm:p-8"}`}
    >
      <header
        className={`flex items-start justify-between gap-6 ${rail ? "mb-3" : "mb-6"}`}
      >
        <div className="max-w-md">
          <h2
            className={
              rail
                ? "text-xl leading-tight"
                : "text-[1.75rem] leading-[1.05] whitespace-pre-line"
            }
          >
            {rail ? title.replace("\n", " ") : title}
          </h2>
          <p
            className={`mb-0 text-muted ${rail ? "mt-1.5 text-xs" : "mt-3 text-sm"}`}
          >
            {subtitle}
          </p>
        </div>
        <span className="font-mono text-sm text-muted" aria-hidden="true">
          {index}
        </span>
      </header>
      {children}
    </section>
  );
}

/** A long id or hash shortened in the middle; the full value in its title. */
export function Short({ value }: { value: string }) {
  return <code title={value}>{middleTruncate(value)}</code>;
}

/** Label/value rows in a nested panel, split by hairlines. */
export function Rows({ children }: { children: ReactNode }) {
  return (
    <dl className="my-4 divide-y divide-line rounded-panel bg-surface-2 px-5 py-1 sm:px-6">
      {children}
    </dl>
  );
}

export function Row({
  label: name,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 py-3.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-8">
      <dt className="shrink-0 text-sm text-muted">{name}</dt>
      <dd className="min-w-0 text-sm font-semibold wrap-anywhere sm:text-right">
        {children}
      </dd>
    </div>
  );
}

const DOT_GAP = 7; // px between perimeter dots (the march keyframe moves 2)

/**
 * A running process: small multicoloured dots marching around the parent's
 * perimeter (the parent is `relative`). Static under reduced motion.
 */
export function DotBorder({ radius }: { radius: number | "full" }) {
  const ref = useRef<SVGSVGElement>(null);
  const id = useId();
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const measure = () => setSize({ w: svg.clientWidth, h: svg.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  const w = Math.max(0, size.w - 2);
  const h = Math.max(0, size.h - 2);
  const r = Math.min(radius === "full" ? h / 2 : radius, h / 2, w / 2);
  return (
    <svg
      ref={ref}
      className="pointer-events-none absolute inset-0 size-full"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: "var(--color-amber)" }} />
          <stop offset="0.35" style={{ stopColor: "var(--color-danger)" }} />
          <stop offset="0.7" style={{ stopColor: "var(--color-violet)" }} />
          <stop offset="1" style={{ stopColor: "var(--color-cyan)" }} />
        </linearGradient>
      </defs>
      {w > 0 && (
        <rect
          x="1"
          y="1"
          width={w}
          height={h}
          rx={r}
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeDasharray={`0 ${DOT_GAP}`}
          className="animate-march motion-reduce:animate-none"
        />
      )}
    </svg>
  );
}

/** A pending transaction or loading state: a pill with a spinner, ringed by
 *  marching dots. */
export function StatusChip({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="relative my-4 flex w-fit max-w-full items-center gap-2.5 rounded-full bg-surface-2 py-2.5 pr-5 pl-3.5 text-sm"
    >
      <DotBorder radius="full" />
      <span
        className="size-4 shrink-0 animate-spin rounded-full border-2 border-white/20 border-t-fg motion-reduce:animate-none"
        aria-hidden="true"
      />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** A finished step: a green dot-matrix check badge beside its title. */
export function Done({ children }: { children: ReactNode }) {
  return (
    <p className="my-4 flex items-center gap-3 font-semibold">
      <CheckMark />
      {children}
    </p>
  );
}

/** The green dot-matrix check badge (decorative: its text says what's done). */
export function CheckMark() {
  return (
    <span
      className="grid size-10 shrink-0 place-items-center rounded-full bg-green/12"
      aria-hidden="true"
    >
      <DotMatrix value="✓" size="sm" tone="green" />
    </span>
  );
}

const RING = Array.from({ length: 12 }, (_, i) => (i / 12) * Math.PI * 2);

/** The brand mark: a dotted ring. */
export function Logo() {
  return (
    <svg
      viewBox="-12 -12 24 24"
      className="size-5 shrink-0 fill-current"
      aria-hidden="true"
    >
      {RING.map((a, i) => (
        <circle
          key={a}
          cx={Math.cos(a) * 9}
          cy={Math.sin(a) * 9}
          r={i % 3 === 0 ? 1.9 : 1.3}
        />
      ))}
      <circle r="2.4" />
    </svg>
  );
}
