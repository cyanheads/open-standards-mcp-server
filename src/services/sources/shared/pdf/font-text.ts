/**
 * @fileoverview Corrects the text of fonts whose own character table is wrong or private: U+F0C5 in `Symbol` is ⊕, and a formula letter that comes out twice can't be trusted at all.
 * @module src/services/sources/shared/pdf/font-text
 */

import type { TextRun } from './text-lines.js';

/** Adobe's Symbol encoding from 0x20 to 0x7E, a character for each code. */
const LOW =
  ' !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼';
/** From 0xA0 to 0xEF. The encoding has nothing between the two, and nothing at 0xF0. */
const MIDDLE = '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪';
/** From 0xF1 to 0xFE. */
const HIGH = '〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭';
/** U+F8E5 to U+F8FE: the pieces of tall brackets, which have one meaning in every font. */
const PIECES = '‾⏐⎯®©™⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪⎮⎞⎟⎠⎤⎥⎦⎫⎬⎭';

const range = (from: number, to: number) =>
  `[${String.fromCodePoint(from)}-${String.fromCodePoint(to)}]`;

/** Characters that mean something only in their font. */
const IN_FONT = new RegExp(range(0xf020, 0xf0fe), 'g');
const IN_ANY_FONT = new RegExp(range(0xf8e5, 0xf8fe), 'g');

/** Whether text holds a character whose meaning depends on the name of its font. */
export const needsFontName = (text: string): boolean => text.search(IN_FONT) !== -1;

function inSymbol(code: number): string | undefined {
  if (code < 0x7f) return LOW[code - 0x20];
  if (code < 0xf0) return MIDDLE[code - 0xa0];
  return HIGH[code - 0xf1];
}

/**
 * Text with its Symbol characters written as Unicode has them. A character of any other font stays private-use, so that a reader can be told it was not understood.
 *
 * @param font The font's name in the file, with or without the prefix of a subset: `ABCDEE+Symbol`.
 */
export function readSymbols(text: string, font: string | undefined): string {
  const pieces = text.replace(
    IN_ANY_FONT,
    (character) => PIECES[character.charCodeAt(0) - 0xf8e5] ?? character,
  );
  if (font === undefined || !/^(?:[A-Z]{6}\+)?Symbol(?:MT)?(?:,|$)/.test(font)) return pieces;
  return pieces.replace(
    IN_FONT,
    (character) => inSymbol(character.charCodeAt(0) - 0xf000) ?? character,
  );
}

/** The slanted, bold, and script letters of formulas. */
const FORMULA_LETTERS = new RegExp(range(0x1d400, 0x1d7ff), 'gu');
const DOUBLED = new RegExp(`(${range(0x1d400, 0x1d7ff)})\\1`, 'gu');
const UNREADABLE = String.fromCodePoint(0xfffd);

/**
 * Replaces the formula letters of a font that gives every one of them twice with U+FFFD, on one page.
 *
 * Word writes such a table for Cambria Math, and many of its letters are the wrong ones: the k of FIPS 186-5's `0 < k < n` reads as two d's.
 */
export function markDoubledLetters(runs: readonly TextRun[]): TextRun[] {
  const isDoubled = new Map<string, boolean>();
  for (const { font, text } of runs) {
    const letters = text.match(FORMULA_LETTERS)?.length ?? 0;
    if (letters === 0) continue;
    const inPairs = 2 * (text.match(DOUBLED)?.length ?? 0);
    isDoubled.set(font, (isDoubled.get(font) ?? true) && letters === inPairs);
  }
  return runs.map((run) =>
    isDoubled.get(run.font) ? { ...run, text: run.text.replace(DOUBLED, UNREADABLE) } : run,
  );
}
