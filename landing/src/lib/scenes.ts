// Pure layout helpers for the animated product pictures. The server renders
// each picture's end state with them, and the client scripts reuse them to
// animate, so both always agree.
import type { Tone } from "./content";

/** The app's dot palette, in order along a row. */
export const PALETTE: Tone[] = ["amber", "danger", "violet", "cyan"];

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
 * The problem race: where coin `i` of a 30-coin lane sits on `day` (left in %
 * of the lane, top in px).
 */
export function raceCoin(
  lane: "dump" | "vest",
  i: number,
  day: number,
): { left: number; top: number } {
  const out = lane === "dump" ? day >= 1 : i < Math.min(30, day);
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
    vest: Math.round((Math.min(30, day) / 30) * 100),
  };
}
