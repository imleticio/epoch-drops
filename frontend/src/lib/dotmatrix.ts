// Dot-matrix numerals, kept free of React so they are unit-tested: the 7-row
// bitmaps of the characters the app shows as hero numbers (amounts,
// percentages, countdowns), the success check, and their layout as lit dots.

/** Rows of every glyph. */
export const DOT_ROWS = 7;

const BLANK = Array<string>(DOT_ROWS).fill(".....");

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
  ":": [".", ".", "#", ".", "#", ".", "."],
  ",": ["..", "..", "..", "..", "##", ".#", "#."],
  "%": ["##..#", "##..#", "...#.", "..#..", ".#...", "#..##", "#..##"],
  "/": ["....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."],
  "-": ["...", "...", "...", "###", "...", "...", "..."],
  " ": ["..", "..", "..", "..", "..", "..", ".."],
  d: ["....#", "....#", ".##.#", "#..##", "#...#", "#...#", ".####"],
  h: ["#....", "#....", "#.##.", "##..#", "#...#", "#...#", "#...#"],
  m: [".....", ".....", "##.#.", "#.#.#", "#.#.#", "#...#", "#...#"],
  "✓": [".....", "....#", "...##", "#.##.", "###..", ".#...", "....."],
};

/** The bitmap of `char`, top row first; a blank cell when it has none. */
export function glyph(char: string): readonly string[] {
  return GLYPHS[char] ?? BLANK;
}

export interface DotMatrixLayout {
  /** Columns the text takes, glyphs one blank column apart. */
  width: number;
  /** The lit dots, by column and row. */
  dots: { x: number; y: number }[];
}

/** `text` as lit dots on a grid `DOT_ROWS` high. */
export function dotMatrixLayout(text: string): DotMatrixLayout {
  const dots: { x: number; y: number }[] = [];
  let width = 0;
  for (const char of text) {
    if (width > 0) width += 1;
    const rows = glyph(char);
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] === "#") dots.push({ x: width + x, y });
      }
    });
    width += rows[0].length;
  }
  return { width, dots };
}
