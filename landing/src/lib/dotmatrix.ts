// Dot-matrix figures for the stamps. A copy of the glyphs this page needs from
// the web app (frontend/src/lib/dotmatrix.ts): components do not import each
// other (AGENTS.md, golden rule 5).

const ROWS = 7;
const BLANK = Array<string>(ROWS).fill(".....");

// "#" is a lit dot. Digits are 5 columns wide; punctuation is narrower.
const GLYPHS: Record<string, readonly string[]> = {
  "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
  ".": [".", ".", ".", ".", ".", ".", "#"],
  ",": ["..", "..", "..", "..", "##", ".#", "#."],
  "%": ["##..#", "##..#", "...#.", "..#..", ".#...", "#..##", "#..##"],
};

export interface DotMatrixLayout {
  width: number;
  height: number;
  dots: { x: number; y: number }[];
}

/** `text` as lit dots on a 7-row grid, glyphs one blank column apart. */
export function dotMatrixLayout(text: string): DotMatrixLayout {
  const dots: { x: number; y: number }[] = [];
  let width = 0;
  for (const char of text) {
    if (width > 0) width += 1;
    const rows = GLYPHS[char] ?? BLANK;
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] === "#") dots.push({ x: width + x, y });
      }
    });
    width += rows[0].length;
  }
  return { width, height: ROWS, dots };
}
