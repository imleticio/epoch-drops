// Pure layout helpers for the animated product pictures. The server renders
// each picture's end state with them, and the client scripts reuse them to
// animate, so both always agree.
import { DEMO, STATS, type Tone } from "./content";

/** The app's dot palette, in order along a row. */
export const PALETTE: Tone[] = ["amber", "danger", "violet", "cyan"];

// The hero's "vest." fills like a vesting position. Its glyphs' ink runs from
// 16% to 78% of the line box (cap height to baseline), so the fill clips the
// top of the gradient copy across that 62% band.
const GLYPH_TOP = 16;
const GLYPH_SPAN = 62;

/** The clip-path top inset (in %) that shows `level`% (0..100) of "vest.". */
export function fillClip(level: number): number {
  return 100 - (GLYPH_TOP + (level * GLYPH_SPAN) / 100);
}

/** The hero shot's schedule preview (22 × 4 dots) after `rows` CSV rows. */
export function shotDot(i: number, rows: number): Tone | null {
  const col = i % 22;
  const row = Math.floor(i / 22);
  const lit =
    col >= 4 && col < 4 + rows * 3.6 && row >= 3 - Math.floor((col - 4) / 5);
  return lit ? PALETTE[1 + Math.min(2, Math.floor((col - 4) / 6))] : null;
}

/** A vesting schedule column (of `cols`) lit up to `share` (0..1). */
export function vestDot(col: number, cols: number, share: number): Tone | null {
  return col < Math.floor(share * cols)
    ? PALETTE[1 + Math.min(2, Math.floor((col / cols) * 3))]
    : null;
}

export interface TreeNode {
  level: number;
  x: number;
  y: number;
}

export interface TreeEdge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** A 5-level binary tree drawn in a 720 × 230 box, leaves at the bottom. */
export function merkleTree(): { nodes: TreeNode[]; edges: TreeEdge[] } {
  const nodes: TreeNode[] = [];
  const edges: TreeEdge[] = [];
  [16, 8, 4, 2, 1].forEach((n, level) => {
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) * 720) / n;
      const y = 210 - level * 48;
      nodes.push({ level, x, y });
      if (level === 0) continue;
      for (const child of [2 * i + 0.5, 2 * i + 1.5]) {
        edges.push({ x1: x, y1: y, x2: (child * 720) / (2 * n), y2: y + 48 });
      }
    }
  });
  return { nodes, edges };
}

/** The close scene's claim bitmap: `count` bits, about 80% claimed. */
export function claimBits(count: number): boolean[] {
  let h = 2463534242;
  return Array.from({ length: count }, () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    h >>>= 0;
    return h % 5 !== 0;
  });
}

/**
 * The problem charts: how much of an airdrop its holders can sell, day by
 * day, over the demo's vesting days. The day cursor sweeps day 1 → `days`,
 * then holds there for `holdDays` steps before it starts over.
 */
export const SELLABLE = {
  days: DEMO.vestDays,
  holdDays: 4,
} as const;

export type SellMode = "dump" | "vest";

/** The day shown for `day`: the charts count from day 1, never day 0. */
export const dayLabel = (day: number): number => Math.max(1, day);

/**
 * The share of the drop sellable on `day` (whole %): all of it from day 1
 * when it lands at once, a linear unlock to 100% over the vesting days.
 */
export function sellableShare(mode: SellMode, day: number): number {
  if (mode === "dump") return day >= 1 ? 100 : 0;
  const d = Math.min(SELLABLE.days, Math.max(0, day));
  return Math.round((d / SELLABLE.days) * 100);
}

/** The curve's corners as [day, share %]: a step, or a ramp. */
export function sellablePoints(mode: SellMode): [number, number][] {
  return mode === "dump"
    ? [
        [0, 0],
        [1, 0],
        [1, 100],
        [SELLABLE.days, 100],
      ]
    : [
        [0, 0],
        [SELLABLE.days, 100],
      ];
}

// Still held by recipients when the drop lands all at once. Only day 1 is
// sourced: Messias, Yaish & Livshits found 65.8% of Lido's airdrop went to an
// exchange as the first action (STATS[0], cited on the page). Past day 1 the
// curve is illustrative: a gentle exponential decay toward HELD_FLOOR,
// reaching HELD_ON_LAST_DAY on the last vesting day.
const SOLD_ON_DAY_1 = Number.parseFloat(STATS[0].figure);
const HELD_ON_DAY_1 = 100 - SOLD_ON_DAY_1;
const HELD_ON_LAST_DAY = 15;
const HELD_FLOOR = 12;
const HELD_DECAY =
  Math.log((HELD_ON_DAY_1 - HELD_FLOOR) / (HELD_ON_LAST_DAY - HELD_FLOOR)) /
  (SELLABLE.days - 1);

/** The share of an all-at-once drop still held by recipients on `day` (%). */
export function stillHeld(day: number): number {
  const d = Math.min(SELLABLE.days, Math.max(0, day));
  if (d <= 1) return 100 - SOLD_ON_DAY_1 * d;
  return (
    HELD_FLOOR + (HELD_ON_DAY_1 - HELD_FLOOR) * Math.exp(-HELD_DECAY * (d - 1))
  );
}

/** The still-held line as [day, share %], one point a day. */
export function stillHeldPoints(): [number, number][] {
  return Array.from({ length: SELLABLE.days + 1 }, (_, d) => [d, stillHeld(d)]);
}

/**
 * The share a card reads out and its cursor dot rides: still held for the
 * all-at-once card, sellable for the vesting one.
 */
export function cardShare(mode: SellMode, day: number): number {
  return mode === "dump" ? stillHeld(day) : sellableShare(mode, day);
}

/** A day and share as % of the plot box (x from the left, y from the top). */
export function chartPos(day: number, share: number): { x: number; y: number } {
  return { x: (day / SELLABLE.days) * 100, y: 100 - share };
}

/** The cursor's day at step `t`: 1 → days, held for holdDays, then over. */
export function cursorDay(t: number): number {
  const step = t % (SELLABLE.days + SELLABLE.holdDays);
  return Math.min(SELLABLE.days, step + 1);
}
