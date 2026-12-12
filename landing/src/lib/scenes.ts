// Pure layout helpers for the animated product pictures. The server renders
// each picture's end state with them, and the client scripts reuse them to
// animate, so both always agree.
import { DEMO, type Tone } from "./content";
import { rampColor } from "./rail";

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
 * The problem race: the demo's vesting days, one coin per day, replayed up to
 * `lastDay` so the finished state holds a few beats before it starts over.
 */
export const RACE = {
  coins: 30,
  days: DEMO.vestDays,
  lastDay: DEMO.vestDays + 4,
} as const;

/** The day shown for `day`: the race starts on day 1, never day 0. */
export const raceDayLabel = (day: number): number => Math.max(1, day);

/** How many vest-lane coins have been released by `day`. */
const releasedCoins = (day: number) =>
  Math.round((RACE.coins * Math.min(RACE.days, day)) / RACE.days);

/**
 * Where coin `i` of a lane sits on `day` (left in % of the lane, top in px).
 */
export function raceCoin(
  lane: "dump" | "vest",
  i: number,
  day: number,
): { left: number; top: number } {
  const out = lane === "dump" ? day >= 1 : i < releasedCoins(day);
  if (!out)
    return { left: 4 + (i % 10) * 5, top: 20 + Math.floor(i / 10) * 22 };
  return {
    left: lane === "dump" ? 43 + (i % 10) * 2.3 : 35 + (i % 15) * 2.7,
    top: 168 + (i % 3) * 8,
  };
}

/** The race's readouts on `day`: share liquid (dump) and released (vest). */
export function raceShares(day: number): { dump: number; vest: number } {
  return {
    dump: day >= 1 ? 100 : 0,
    vest: Math.round((Math.min(RACE.days, day) / RACE.days) * 100),
  };
}

export interface BandDot {
  col: number;
  row: number;
  /** A claimed bit: lit in the ramp colour once the band lights up. */
  claimed: boolean;
  color: string;
  /** When the dot lights, in ms after the band comes into view. */
  delay: number;
}

/**
 * A section transition's dot band: a slice of a claim bitmap, `cols` × `rows`
 * row by row, claimed bits coloured along the rail ramp and lighting left to
 * right over `sweepMs`.
 */
export function bandDots(
  cols: number,
  rows: number,
  sweepMs: number,
): BandDot[] {
  const bits = claimBits(cols * rows);
  return bits.map((claimed, k) => {
    const col = k % cols;
    const t = col / Math.max(1, cols - 1);
    return {
      col,
      row: Math.floor(k / cols),
      claimed,
      color: rampColor(t),
      delay: Math.round(t * sweepMs),
    };
  });
}
