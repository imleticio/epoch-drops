// The team identicons: the web app's wallet-chip identicon
// (frontend/src/lib/identicon.ts), copied because components do not import
// each other. 5x5 dots hashed from a name (FNV-1a, then xorshift), mirrored.

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function fnv1a(text: string): number {
  let h = FNV_OFFSET;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), FNV_PRIME);
  }
  return h >>> 0;
}

/**
 * `seed` as 5 rows of 5 cells, top first: "." is an unlit dot, a digit the
 * palette tone of a lit one (0 amber, 1 pink, 2 violet, 3 cyan).
 */
export function identicon(seed: string): string[] {
  let h = fnv1a(seed);
  const main = h % 4;
  const accent = (h >>> 3) % 4 === main ? (main + 2) % 4 : (h >>> 3) % 4;
  const rows: string[][] = [];
  for (let y = 0; y < 5; y++) {
    const row = Array<string>(5).fill(".");
    for (let x = 0; x < 3; x++) {
      h ^= h << 13;
      h ^= h >>> 17;
      h ^= h << 5;
      h >>>= 0;
      const cell =
        h % 3 === 0 ? "." : String((h >>> 8) % 5 === 0 ? accent : main);
      row[x] = cell;
      row[4 - x] = cell;
    }
    rows.push(row);
  }
  return rows.map((row) => row.join(""));
}
