/**
 * @fileoverview Pieces of text that go over the border between two cells: two that PDF.js joined, and one that is too long for its cell.
 * @module tests/services/sources/shared/pdf/divided-run.test
 */

import { describe, expect, it } from 'vitest';
import { divideAt } from '../../../../../src/services/sources/shared/pdf/divided-run.js';
import { run } from '../../../../helpers/pdf-blocks.js';

/** Every letter is half as wide as its size, and a blank a quarter. */
const WIDTHS = Array.from({ length: 128 }, (_, code) => (code === 32 ? 250 : 500));
const FONT = { widths: WIDTHS };

/** "color yes" in 10 points, with 6 points between the words: they stand from 100 to 125 and from 131 to 146. */
const JOINED = run('color yes', 100, 400, { size: 10, width: 46 });

const parts = (border: number, given = JOINED, font: Parameters<typeof divideAt>[2] = FONT) =>
  divideAt(given, border, font)?.map(({ start, text, width }) => [text, start, width]);

describe('divideAt', () => {
  it('divides a piece where the border goes through the gap between two words', () => {
    const divided = [
      ['color', 100, 25],
      ['yes', 131, 15],
    ];
    for (const border of [124.5, 128, 131.5]) expect(parts(border)).toEqual(divided);
    expect(divideAt(JOINED, 128, FONT)?.[1]).toMatchObject({ baseline: 400, font: 'f1', size: 10 });
  });

  it('leaves a text whole that has a letter there', () => {
    for (const border of [110, 124.4, 131.6, 140]) expect(parts(border)).toBeUndefined();
    expect(parts(120, run('background', 100, 400, { size: 10, width: 50 }))).toBeUndefined();
  });

  it('finds the right gap of several', () => {
    // The words begin at 100, 112.5, and 125, and each is 10 wide.
    const three = run('ab cd ef', 100, 400, { size: 10, width: 35 });
    expect(parts(111, three)?.map(([text]) => text)).toEqual(['ab', 'cd ef']);
    expect(parts(123.5, three)?.map(([text]) => text)).toEqual(['ab cd', 'ef']);
  });

  it('is no blank at the end of a text', () => {
    expect(parts(127, run('color ', 100, 400, { size: 10, width: 27.5 }))).toBeUndefined();
  });

  it('says nothing when the letters don’t make up the width of the text', () => {
    // Up to the size of the text apart: the gap that joins two pieces is smaller.
    expect(parts(128, { ...JOINED, width: 52.5 })).toBeDefined();
    expect(parts(128, { ...JOINED, width: 52.6 })).toBeUndefined();
    expect(parts(110, { ...JOINED, width: 32.4 })).toBeUndefined();
    // A font without widths, and one that lacks a letter.
    expect(parts(128, JOINED, {})).toBeUndefined();
    expect(parts(128, JOINED, undefined)).toBeDefined();
    expect(divideAt(JOINED, 128)).toBeUndefined();
    expect(parts(128, run('colör yes', 100, 400, { size: 10, width: 46 }))).toBeUndefined();
  });
});
