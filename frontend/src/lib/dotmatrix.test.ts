import { describe, expect, it } from "vitest";

import { DOT_ROWS, dotMatrixLayout, glyph } from "./dotmatrix.js";

describe("glyph", () => {
  it("has a 7-row bitmap of equal-width rows for every character the app shows", () => {
    for (const char of "0123456789.:,%/- dhm") {
      const rows = glyph(char);
      expect(rows, char).toHaveLength(DOT_ROWS);
      expect(new Set(rows.map((r) => r.length)).size, char).toBe(1);
      expect(rows[0].length, char).toBeGreaterThan(0);
    }
  });

  it("draws digits on a 5x7 grid", () => {
    expect(glyph("1")).toEqual([
      "..#..",
      ".##..",
      "..#..",
      "..#..",
      "..#..",
      "..#..",
      ".###.",
    ]);
    for (const digit of "0123456789") {
      expect(glyph(digit)[0], digit).toHaveLength(5);
    }
  });

  it("gives every digit a distinct bitmap", () => {
    const bitmaps = [..."0123456789"].map((d) => glyph(d).join("\n"));
    expect(new Set(bitmaps).size).toBe(10);
  });

  it("draws the success check as a bold dotted tick", () => {
    expect(glyph("✓")).toEqual([
      ".....",
      "....#",
      "...##",
      "#.##.",
      "###..",
      ".#...",
      ".....",
    ]);
  });

  it("is a blank 5-column cell for a character without a bitmap", () => {
    expect(glyph("é")).toEqual(Array(7).fill("....."));
  });
});

describe("dotMatrixLayout", () => {
  it("is empty for an empty text", () => {
    expect(dotMatrixLayout("")).toEqual({ width: 0, dots: [] });
  });

  it("lists the lit dots of one glyph by column and row", () => {
    expect(dotMatrixLayout(".")).toEqual({
      width: 1,
      dots: [{ x: 0, y: 6 }],
    });
    expect(dotMatrixLayout(":")).toEqual({
      width: 1,
      dots: [
        { x: 0, y: 2 },
        { x: 0, y: 4 },
      ],
    });
  });

  it("places glyphs left to right, one blank column apart", () => {
    const one = dotMatrixLayout("1");
    expect(one.width).toBe(5);
    expect(one.dots).toHaveLength(10);

    const text = dotMatrixLayout("1.1");
    expect(text.width).toBe(5 + 1 + 1 + 1 + 5);
    expect(text.dots).toHaveLength(21);
    expect(text.dots).toContainEqual({ x: 6, y: 6 });
    // The second "1" is the first one shifted by 8 columns.
    expect(text.dots.slice(11)).toEqual(
      one.dots.map(({ x, y }) => ({ x: x + 8, y })),
    );
  });

  it("lights nothing for a space", () => {
    expect(dotMatrixLayout(" ").dots).toEqual([]);
    expect(dotMatrixLayout(" ").width).toBeGreaterThan(0);
  });
});
