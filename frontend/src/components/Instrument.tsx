// An instrument panel for a key figure: a near-black inset with faint
// scanlines, a mono uppercase label with a status dot, and one accent (a
// thin top hairline and the dot) that says what the figure means:
// available green, claimable cyan, locked violet, needed amber. `dim` mutes
// the accent for an empty figure. The caller sets the padding.
import type { ReactNode } from "react";

export type Accent = "green" | "cyan" | "violet" | "amber";

const ACCENT: Record<Accent, { fill: string; glow: string }> = {
  green: { fill: "bg-green", glow: "shadow-[0_0_10px_var(--color-green)]" },
  cyan: { fill: "bg-cyan", glow: "shadow-[0_0_10px_var(--color-cyan)]" },
  violet: { fill: "bg-violet", glow: "shadow-[0_0_10px_var(--color-violet)]" },
  amber: { fill: "bg-amber", glow: "shadow-[0_0_10px_var(--color-amber)]" },
};

interface Props {
  label: string;
  accent: Accent;
  dim?: boolean;
  className?: string;
  children: ReactNode;
}

export function Instrument({
  label,
  accent,
  dim = false,
  className = "",
  children,
}: Props) {
  const a = ACCENT[accent];
  return (
    <div
      className={`scanlines relative overflow-hidden rounded-panel bg-well ${className}`}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-x-6 top-0 h-px ${a.fill} ${dim ? "opacity-30" : `opacity-80 ${a.glow}`}`}
      />
      <p className="m-0 mb-2.5 flex items-center gap-2 font-mono text-[0.65rem] tracking-[0.14em] text-muted uppercase">
        <span
          aria-hidden="true"
          className={`size-1.5 shrink-0 rounded-full ${a.fill} ${dim ? "opacity-40" : a.glow}`}
        />
        {label}
      </p>
      {children}
    </div>
  );
}
