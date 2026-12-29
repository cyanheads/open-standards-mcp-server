/**
 * @fileoverview A passage against every other piece of its section that could have been shown: none has more of the words, and none of the same size would hold more of the text.
 * @module tests/fuzz/passages
 */

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Block } from '../../src/domain/model.js';
import { type SentenceSpan, splitSentences } from '../../src/domain/sentences.js';
import { passageOf } from '../../src/services/search/passages.js';
import { BLOCK_GAP } from '../../src/services/store/document-store.js';
import type { TextMatch } from '../../src/services/store/search-store.js';

const LIMIT = 700;
const WORDS = ['alpha', 'beta', 'gamma', 'delta'];

/** Pieces of text that are mostly long, so that many blocks have to be cut. */
const piece = fc.oneof(
  { weight: 2, arbitrary: fc.constantFrom(...WORDS) },
  { weight: 3, arbitrary: fc.integer({ min: 1, max: 260 }).map((length) => 'x'.repeat(length)) },
  { weight: 3, arbitrary: fc.constantFrom('. ', '. ', '.  ', '? ', '\n', '\n\n', ', ', ' ') },
  { weight: 1, arbitrary: fc.constantFrom('👩‍👩‍👧', 'cafe\u0301', '𝒳', '\t', 'S') },
);
const block: fc.Arbitrary<Block> = fc.record({
  kind: fc.constantFrom('paragraph', 'paragraph', 'list_item', 'table', 'code'),
  text: fc.array(piece, { maxLength: 40, size: 'max' }).map((pieces) => pieces.join(' ')),
});

/** Where the words are, each a term by its place in `WORDS`. */
const matchesIn = (text: string): TextMatch[] =>
  [...text.matchAll(new RegExp(WORDS.join('|'), 'g'))].map(({ 0: word, index }) => ({
    start: index,
    end: index + word.length,
    terms: [WORDS.indexOf(word)],
  }));

/** The lines with something on them. */
function linesOf(text: string): SentenceSpan[] {
  return [...text.matchAll(/[^\n]+/g)]
    .filter(([line]) => line.trim() !== '')
    .map(({ 0: line, index }) => [index, index + line.length]);
}

/** How many of the words a piece of text has. */
const countIn = (text: string, [start, end]: SentenceSpan) =>
  new Set(
    matchesIn(text)
      .filter((match) => match.start >= start && match.start < end)
      .flatMap(({ terms }) => terms),
  ).size;

describe('passageOf', () => {
  it('shows the best piece there is, whole sentences or lines, and as much as fits', async () => {
    let cut = 0;
    await fc.assert(
      fc.property(fc.array(block, { minLength: 1, maxLength: 4 }), (blocks) => {
        const passage = passageOf(
          { blocks },
          matchesIn(blocks.map(({ text }) => text).join(BLOCK_GAP)),
        );
        const counts = blocks.map(({ text }) => countIn(text, [0, text.length]));
        const most = Math.max(...counts);
        if (most === 0) {
          expect(passage?.block).toBe(blocks.find(({ text }) => /[\p{L}\p{N}]/u.test(text)));
        }
        if (!passage) return;
        const held = blocks.map(
          ({ text }) => new Set(matchesIn(text).flatMap(({ terms }) => terms)),
        );
        /** In how many blocks each term of a block is, the rarest first, as text that sorts the same way. */
        const rarity = held.map((terms) =>
          Array.from(terms, (term) => held.filter((other) => other.has(term)).length)
            .sort((x, y) => x - y)
            .join(','),
        );
        const rivals = blocks.flatMap((_, i) => (counts[i] === most && most > 0 ? i : []));
        const rarest = rivals.map((i) => rarity[i] ?? '').sort()[0];
        const wanted = rivals.find((i) => rarity[i] === rarest);
        if (wanted !== undefined) expect(passage.block).toBe(blocks[wanted]);

        const { kind, text } = passage.block;
        if (passage.whole) expect(passage.text).toBe(text);
        if (text.length <= LIMIT) expect(passage.whole).toBe(true);
        if (passage.whole) return;
        cut += 1;

        const spans = kind === 'code' || kind === 'table' ? linesOf(text) : splitSentences(text);
        /** Every run of them that could be shown, by its first and its last. */
        const runs = spans.flatMap(([start], first) =>
          spans.slice(first).flatMap(([, end], i) => {
            const fits = i === 0 || end - start <= LIMIT;
            return fits ? { first, last: first + i, terms: countIn(text, [start, end]) } : [];
          }),
        );
        const best = Math.max(...runs.map(({ terms }) => terms));
        const [earliest] = runs
          .filter(({ terms }) => terms === best)
          .sort((a, b) => a.last - b.last || b.first - a.first);
        const shown = runs.find(
          ({ first, last }) =>
            text.slice(spans[first]?.[0], spans[last]?.[1]) === passage.text &&
            first <= (earliest?.first ?? 0) &&
            last >= (earliest?.last ?? 0),
        );
        expect(shown?.terms).toBe(best);
        const wider = runs.filter(
          ({ first, last }) =>
            first <= (shown?.first ?? 0) &&
            last >= (shown?.last ?? 0) &&
            last - first > (shown?.last ?? 0) - (shown?.first ?? 0),
        );
        expect(wider).toEqual([]);
      }),
      { numRuns: 1500 },
    );
    // Most blocks are long enough to be cut, or this would prove little.
    expect(cut).toBeGreaterThan(300);
  });
});
