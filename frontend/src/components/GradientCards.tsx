// Three step cards painted in grainy mesh gradients (teal → maroon → amber,
// peach/coral, electric blue → violet), each with a static white dotted
// motif in the page's dot language: a dot sphere, concentric rainbow-dot
// rings, a waveform under the current epoch number. White title and text sit
// on a dark wash at the top-left. Three across from `sm`, stacked on phones.
import { epochAt } from "../lib/epoch.js";
import { DotMatrix } from "./DotMatrix.js";

export interface Step {
  title: string;
  text: string;
}

const PALETTES = ["mesh-teal", "mesh-peach", "mesh-blue"];

// --- Motifs (viewBox 0 0 100 100) ------------------------------------------

/** A dot sphere: a disc of grid dots, larger towards the centre. */
const SPHERE = (() => {
  const out: { id: string; x: number; y: number; r: number }[] = [];
  const n = 11;
  const step = 8.4;
  const radius = (n - 1) / 2;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const dx = (i - radius) / (radius + 0.5);
      const dy = (j - radius) / (radius + 0.5);
      const d2 = dx * dx + dy * dy;
      if (d2 > 1) continue;
      out.push({
        id: `${i}:${j}`,
        x: 50 + (i - radius) * step,
        y: 50 + (j - radius) * step,
        r: 1.1 + 2.2 * Math.sqrt(1 - d2),
      });
    }
  }
  return out;
})();

const RAINBOW = [
  "fill-danger",
  "fill-amber",
  "fill-green",
  "fill-cyan",
  "fill-violet",
];

/** Concentric rings of dots, coloured around the circle. */
const RINGS = [11, 22, 33, 44].flatMap((r) => {
  const n = Math.round((2 * Math.PI * r) / 7);
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return {
      id: `${r}:${i}`,
      x: 50 + Math.cos(a) * r,
      y: 50 + Math.sin(a) * r,
      tone: RAINBOW[Math.floor((i / n) * RAINBOW.length)],
    };
  });
});

/** A thin waveform across the card and its crest. */
const WAVE = Array.from({ length: 41 }, (_, i) => {
  const x = 4 + i * 2.3;
  const y = 64 - Math.sin(i / 4.2) * 9 * (0.55 + i / 80);
  return [x, y] as const;
});
const CREST = WAVE.reduce((a, b) => (b[1] < a[1] ? b : a));

function Motif({ index }: { index: number }) {
  if (index === 0) {
    return (
      <svg viewBox="0 0 100 100" className="size-20" aria-hidden="true">
        {SPHERE.map(({ id, x, y, r }) => (
          <circle key={id} cx={x} cy={y} r={r} className="fill-white" />
        ))}
      </svg>
    );
  }
  if (index === 1) {
    return (
      <svg viewBox="0 0 100 100" className="size-20" aria-hidden="true">
        {RINGS.map(({ id, x, y, tone }) => (
          <circle key={id} cx={x} cy={y} r={2.2} className={tone} />
        ))}
        <circle cx={50} cy={50} r={3.4} className="fill-white" />
      </svg>
    );
  }
  return (
    <div className="flex w-full flex-col items-center gap-1 px-6">
      <DotMatrix
        value={String(epochAt(Date.now()).epoch)}
        size="sm"
        tone="white"
      />
      <svg viewBox="0 40 100 40" className="h-10 w-full" aria-hidden="true">
        <polyline
          points={WAVE.map(([x, y]) => `${x},${y}`).join(" ")}
          fill="none"
          className="stroke-white/85"
          strokeWidth={0.7}
          strokeLinecap="round"
        />
        <circle cx={CREST[0]} cy={CREST[1]} r={2} className="fill-white" />
      </svg>
    </div>
  );
}

interface Props {
  /** Names the region ("How it works"). */
  label: string;
  steps: readonly [Step, Step, Step];
}

export function GradientCards({ label, steps }: Props) {
  return (
    <section
      aria-label={label}
      className="mb-4 grid gap-3 sm:grid-cols-3 desk:col-start-1"
    >
      {steps.map((step, i) => (
        <article
          key={step.title}
          className={`grain relative h-46 overflow-hidden rounded-card p-5 ${PALETTES[i]}`}
        >
          <div
            className="mesh-scrim pointer-events-none absolute inset-0"
            aria-hidden="true"
          />
          <div className="pointer-events-none absolute inset-x-0 top-24 bottom-2 grid place-items-center">
            <Motif index={i} />
          </div>
          <div className="relative z-10 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[0.95rem] leading-snug font-semibold tracking-normal text-white">
                {step.title}
              </h3>
              <p className="mt-1 mb-0 text-xs leading-snug text-white/85">
                {step.text}
              </p>
            </div>
            <span className="font-mono text-xs text-white/85">
              {String(i + 1).padStart(2, "0")}
            </span>
          </div>
        </article>
      ))}
    </section>
  );
}
