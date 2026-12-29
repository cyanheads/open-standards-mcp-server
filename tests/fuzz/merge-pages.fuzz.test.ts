/**
 * @fileoverview However a document is cut into pages and whichever of them are read first, putting them together gives the document back in its order.
 * @module tests/fuzz/merge-pages.fuzz.test
 */

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../src/domain/model.js';
import { mergePages } from '../../src/services/library/merge-pages.js';
import { at, section, textOf, unnumbered } from '../services/catalog/catalog-world.js';

/** Chapters and annexes with sections under them, in the order a publisher prints them. */
const outline = fc
  .record({
    annexes: fc.integer({ min: 0, max: 4 }),
    chapters: fc.integer({ min: 1, max: 14 }),
    /** How many sections each chapter has, and how many the first of these has. */
    under: fc.array(fc.tuple(fc.integer({ min: 0, max: 12 }), fc.integer({ min: 0, max: 11 })), {
      minLength: 18,
      maxLength: 18,
    }),
  })
  .map(({ annexes, chapters, under }) => {
    const tops = [
      ...Array.from({ length: chapters }, (_, i) => `${i + 1}`),
      ...Array.from({ length: annexes }, (_, i) => String.fromCharCode(65 + i)),
    ];
    return tops.flatMap((top, i) => {
      const [count = 0, deeper = 0] = under[i] ?? [];
      const below = Array.from({ length: count }, (_, k) => `${top}.${k + 1}`);
      const deep = count > 0 ? Array.from({ length: deeper }, (_, k) => `${top}.1.${k + 1}`) : [];
      return [top, ...below.slice(0, 1), ...deep, ...below.slice(1)];
    });
  });

const ENTRY = { id: 'X', published: '2020-01-01' };

describe('mergePages()', () => {
  it('gives back the order of the document, with every section once', async () => {
    await fc.assert(
      fc.property(
        outline,
        fc.iterator(fc.boolean(), { minLength: Number.POSITIVE_INFINITY }),
        fc.iterator(fc.boolean(), { minLength: Number.POSITIVE_INFINITY }),
        fc.boolean(),
        (numbers, cuts, sides, hasEnds) => {
          const pages: ParsedSection[][] = [];
          for (const number of numbers) {
            if (pages.length === 0 || cuts.next().value) pages.push([]);
            const url = `https://x.test/${pages.length}.html#${number}`;
            pages.at(-1)?.push(section(number, `Text of ${number}.`, { url }));
          }
          if (hasEnds) {
            pages.unshift([
              unnumbered('front', '', { role: 'front', url: 'https://x.test/index.html' }),
            ]);
            pages.push([
              unnumbered('refs', '', { role: 'references', url: 'https://x.test/refs.html' }),
            ]);
          }
          const isStored = pages.map(() => sides.next().value);
          const some = (isWanted: boolean) =>
            textOf(ENTRY, at(0), {
              partial: true,
              sections: pages.filter((_, i) => isStored[i] === isWanted).flat(),
            });
          expect(mergePages(some(true), some(false)).sections).toEqual(pages.flat());
          expect(mergePages(some(false), some(true)).sections).toEqual(pages.flat());
        },
      ),
      { numRuns: 300 },
    );
  });
});
