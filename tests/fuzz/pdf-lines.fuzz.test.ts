/**
 * @fileoverview Lines of a PDF page whose pieces are drawn in any order: each line has to come out from left to right, no character is lost, and a page of many pieces costs no more for each of them than a page of few.
 * @module tests/fuzz/pdf-lines
 */

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  linesOf,
  placeOnLines,
  type TextRun,
} from '../../src/services/sources/shared/pdf/text-lines.js';
import { expectCostRatio } from '../helpers/cpu-cost.js';
import { run } from '../helpers/pdf-blocks.js';

const WORDS = ['the', 'key', 'of', 'modulo', 'n', '=', '≤', '(x', 'y)', '⊕', '17', 'A', 'B.', '∧'];
const words = fc.array(fc.constantFrom(...WORDS), { minLength: 1, maxLength: 12 });
/** A line's words, and a number for each that says when it is drawn. */
const typedLine = words.chain((text) =>
  fc.record({
    order: fc.array(fc.nat(), { minLength: text.length, maxLength: text.length }),
    text: fc.constant(text),
  }),
);

/** Sets words side by side, one space of 6 points between them. */
function set(text: readonly string[], baseline: number): TextRun[] {
  let start = 72;
  return text.map((word) => {
    const piece = run(word, start, baseline);
    start += piece.width + 6;
    return piece;
  });
}

const visible = (texts: readonly string[]) =>
  [...texts.join('').replace(/[\s^()]/g, '')].sort().join('');

describe('the lines of a block', () => {
  it('are in their order on the page, in whatever order their pieces are drawn', async () => {
    let moved = 0;
    await fc.assert(
      fc.property(fc.array(typedLine, { minLength: 1, maxLength: 8 }), (typed) => {
        const drawn = typed.flatMap(({ order, text }, i) => {
          const pieces = set(text, 700 - 14 * i);
          const shuffled = pieces
            .map((piece, at) => ({ at: order[at] ?? 0, piece }))
            .sort((a, b) => a.at - b.at)
            .map(({ piece }) => piece);
          if (shuffled.some((piece, at) => piece !== pieces[at])) moved++;
          return shuffled;
        });
        expect(linesOf(drawn).map(({ text }) => text)).toEqual(
          typed.map(({ text }) => text.join(' ')),
        );
      }),
      { numRuns: 1000 },
    );
    expect(moved).toBeGreaterThan(1000);
  });

  it('have every character of pieces that stand anywhere, in any size', async () => {
    const piece = fc.record({
      baseline: fc.integer({ min: 690, max: 710 }),
      size: fc.constantFrom(12, 12, 12, 8, 5),
      start: fc.integer({ min: 40, max: 200 }),
      text: fc.constantFrom(...WORDS, ' ', '', '2', '-1'),
    });
    await fc.assert(
      fc.property(
        fc.array(piece, { maxLength: 40 }),
        fc.integer({ min: 0, max: 40 }),
        (all, cut) => {
          const runs = all.map(({ baseline, size, start, text }) =>
            run(text, start, baseline, { size }),
          );
          const drawn = visible(runs.map(({ text }) => text));
          expect(visible(linesOf(runs, 12).map(({ text }) => text))).toBe(drawn);
          // The same pieces, of which some are in no tag.
          const texts = [runs.slice(cut)];
          const left = placeOnLines(runs.slice(0, cut), texts, 12);
          expect(visible([...left, ...texts.flat()].map(({ text }) => text))).toBe(drawn);
        },
      ),
      { numRuns: 1000 },
    );
  });
});

describe('the cost of a page', () => {
  const pieces = (count: number, place: (i: number) => [start: number, baseline: number]) =>
    Array.from({ length: count }, (_, i) => run('xxxx', ...place(i)));

  it.each<[string, number, (i: number, count: number) => [number, number], (n: number) => number]>([
    ['one line, drawn from left to right', 100_000, (i) => [30 * i, 700], () => 1],
    // Only so many pieces are put in order. The others stay lines of their own.
    ['one line, drawn from right to left', 3_000, (i, n) => [100 * (n - i), 700], (n) => n / 300],
    ['pieces that lie over each other', 8_000, (i) => [100 - (i % 2) * 50, 700], (n) => n / 2],
    ['lines of two pieces, the second drawn after them all', 8_000, late, (n) => (n * 3) / 4],
  ])('grows with its pieces: %s', (_, size, place, atLeast) => {
    const [small = [], large = []] = [size, size * 4].map((count) =>
      pieces(count, (i) => place(i, count)),
    );
    for (const all of [small, large]) {
      expect(linesOf(all, 12).length).toBeGreaterThanOrEqual(Math.floor(atLeast(all.length)));
    }
    // Four times the pieces take four times as long, and sixteen times when each looks at all the others.
    expectCostRatio(
      9,
      () => linesOf(small, 12),
      () => linesOf(large, 12),
    );
  });

  it('looks for no gap in a line of very many pieces', () => {
    const line = pieces(200_000, (i) => [100 * i, 700]);
    const lines = linesOf([...line, run('below', 72, 686), run('≤', 95, 700, { width: 4 })], 12);
    expect(lines.slice(1).map(({ text }) => text)).toEqual(['below', '≤']);
  });

  /** The first half of the pieces are lines of their own, and the second half stands to the right of them. */
  function late(i: number, count: number): [number, number] {
    const half = count / 2;
    return i < half ? [72, -14 * i] : [400, -14 * (i - half)];
  }
});
