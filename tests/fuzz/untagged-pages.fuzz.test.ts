/**
 * @fileoverview Pages without tags whose text stands anywhere: every letter of them is in a block, whatever the order of drawing, and a page of many rows costs no more for each of them than a page of few.
 * @module tests/fuzz/untagged-pages
 */

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { TextRun } from '../../src/services/sources/shared/pdf/text-lines.js';
import { CONTENTS_LINE } from '../../src/services/sources/shared/pdf/untagged-measures.js';
import {
  type PdfLayout,
  readUntaggedPages,
  type UntaggedPage,
} from '../../src/services/sources/shared/pdf/untagged-page.js';
import { expectCostRatio } from '../helpers/cpu-cost.js';
import { run } from '../helpers/pdf-blocks.js';
import { drawn, STYLES } from '../helpers/pdf-rows.js';
import { textOf } from '../helpers/untagged-pages.js';

const pageOf = (runs: readonly TextRun[], bottom = 0): UntaggedPage => ({
  content: { edges: { bottom, top: 792 }, items: drawn(runs), page: 1 },
  styles: STYLES,
});

/** The blocks of a page, each as its kind and its text. */
const read = (runs: readonly TextRun[], layout: PdfLayout, bottom?: number) =>
  readUntaggedPages([pageOf(runs, bottom)], layout).flatMap(({ blocks }) =>
    blocks.map((block) => `${block.kind} ${textOf(block)}`),
  );

/** The letters and digits of some texts, sorted. */
const letters = (texts: readonly string[]) =>
  [...texts.join('').replace(/[^\p{L}\p{N}]/gu, '')].sort().join('');

/** A row whose first piece is a number has it in its margin, and any other is part of a drawing. */
const numbered: PdfLayout = {
  readMargins: () => (row) => {
    const [first, ...runs] = row.runs;
    return first && /^\d+$/.test(first.text) ? { ids: [`line-${first.text}`], runs } : undefined;
  },
};

const TEXTS = [
  'The words of this line reach from the left edge of the page to the right edge.',
  'Security of the messages',
  '2.1 Terms',
  'Contents',
  '• One item',
  '– that is',
  '2. Two',
  '(a)',
  'Figure 1. Data flow',
  'Copyright © OASIS Open',
  'Scope ........ 5',
  '<a b="c">',
  'the',
  '12',
  ' ',
];

describe('a page without tags', () => {
  // Three sizes, each less than 0.85 of the one before, lose the text of the third: see `page-rows.test.ts`.
  const piece = fc.record({
    baseline: fc.integer({ max: 700, min: 560 }),
    font: fc.constantFrom('f1', 'f1', 'f1', 'bold', 'mono'),
    isTurned: fc.constantFrom(false, false, false, false, false, true),
    size: fc.constantFrom(12, 12, 12, 12, 12.7, 8),
    start: fc.constantFrom(72, 72, 72, 90, 126, 300, 420),
    text: fc.constantFrom(...TEXTS),
  });
  const layouts: PdfLayout[] = [
    {},
    { hasTightParagraphs: true },
    { hasPlainPrograms: true, hasTightParagraphs: true },
    { hasDefinitions: true },
  ];

  /** A list in two columns below the other text. */
  const pairs = ['id', 'class', 'name', 'type'].flatMap((term, i) => [
    run(term, 72, 500 - 14 * i),
    run(`what ${term} is for`, 220, 500 - 14 * i),
  ]);

  it('has every letter in a block, and no other, wherever its text stands', async () => {
    const kinds = new Set<string | undefined>();
    await fc.assert(
      fc.property(
        fc.array(piece, { maxLength: 30 }),
        fc.constantFrom(...layouts),
        fc.boolean(),
        (pieces, layout, hasPairs) => {
          const runs = pieces.map(({ baseline, start, text, ...given }) =>
            run(text, start, baseline, given),
          );
          if (hasPairs) runs.push(...pairs);
          const blocks = read(runs, layout);
          for (const block of blocks) kinds.add(block.split(' ', 1)[0]);
          const texts = blocks.map((block) => block.slice(block.indexOf(' ')));
          expect(letters(texts)).toBe(letters(runs.map(({ text }) => text)));
        },
      ),
      { numRuns: 2000 },
    );
    // A note needs a small number at the beginning of a line, which is rare here.
    kinds.delete('note');
    expect([...kinds].sort()).toEqual([
      'code',
      'contents',
      'definition',
      'figure',
      'heading',
      'list_item',
      'paragraph',
      'table',
    ]);
  });

  it('keeps every letter on regression seed 1378597074', async () => {
    await fc.assert(
      fc.property(
        fc.array(piece, { maxLength: 30 }),
        fc.constantFrom(...layouts),
        fc.boolean(),
        (pieces, layout, hasPairs) => {
          const runs = pieces.map(({ baseline, start, text, ...given }) =>
            run(text, start, baseline, given),
          );
          if (hasPairs) runs.push(...pairs);
          const texts = read(runs, layout).map((block) => block.slice(block.indexOf(' ')));
          expect(letters(texts)).toBe(letters(runs.map(({ text }) => text)));
        },
      ),
      { numRuns: 1000, seed: 1378597074 },
    );
  });

  it('reads the same in whatever order its lines are drawn', async () => {
    const line = fc.record({
      font: fc.constantFrom('f1', 'f1', 'bold', 'mono'),
      gap: fc.constantFrom(14, 14, 28, 20),
      order: fc.nat(),
      start: fc.constantFrom(72, 72, 90),
      text: fc.constantFrom(...TEXTS),
    });
    await fc.assert(
      fc.property(fc.array(line, { maxLength: 20 }), (typed) => {
        let baseline = 700;
        const placed = typed.map(({ font, gap, order, start, text }) => {
          baseline -= gap;
          return { order, piece: run(text, start, baseline, { font }) };
        });
        const inOrder = placed.map((each) => each.piece);
        const shuffled = placed.toSorted((a, b) => a.order - b.order).map((each) => each.piece);
        expect(read(shuffled, {})).toEqual(read(inOrder, {}));
      }),
      { numRuns: 500 },
    );
  });
});

describe('the cost of a page', () => {
  const [FULL = ''] = TEXTS;
  /** `count` rows, 14 points apart. */
  const rows = (count: number, row: (baseline: number, i: number) => readonly TextRun[]) =>
    Array.from({ length: count }, (_, i) => row(-14 * i, i)).flat();
  const label = (at: number) => [run('PEP', 200, at)];
  const numberedLine = (at: number) => [run('1', 50, at), run('Text', 72, at)];

  const grows = (
    size: number,
    row: (baseline: number, i: number) => readonly TextRun[],
    blocks: (rows: number) => number,
    layout: PdfLayout = {},
  ) => {
    const [small = [], large = []] = [size, size * 4].map((count) => rows(count, row));
    const blocksOf = (runs: readonly TextRun[]) => read(runs, layout, -1e7);
    expect([small, large].map((runs) => blocksOf(runs).length)).toEqual([
      blocks(size),
      blocks(size * 4),
    ]);
    // Four times the rows take four times as long, and sixteen times when each looks at all the others.
    expectCostRatio(
      9,
      () => blocksOf(small),
      () => blocksOf(large),
    );
  };

  it.each<
    [
      string,
      (baseline: number, i: number) => readonly TextRun[],
      (rows: number) => number,
      PdfLayout?,
    ]
  >([
    ['one paragraph', (at) => [run(FULL, 72, at)], () => 1],
    ['items of two lines', (at, i) => [run(i % 2 ? 'goes on' : '• One', 72, at)], (n) => n / 2],
    ['an item whose lines begin with a number', (at) => [run('5. Not the next', 72, at)], () => 1],
    ['a contents list', (at) => [run('Title ........ 5', 72, at)], (n) => n],
    [
      'a contents list in two columns',
      (at) => [run('Title . . . . 1', 72, at), run('Title . . . . 2', 320, at)],
      (n) => n * 2,
    ],
    ['a program', (at) => [run('<a>', 90, at, { font: 'mono' })], () => 1],
    ['a drawing', label, () => 1, numbered],
  ])('grows with its rows: %s', (_, row, blocks, layout) => {
    grows(2000, row, blocks, layout);
  });

  it('grows with its dots: a line that is not of a contents list', () => {
    const line = (count: number) => `Title ${'.'.repeat(count)} and more`;
    const [small, large] = [line(20_000), line(80_000)];
    expect([small, large].map((text) => CONTENTS_LINE.test(text))).toEqual([false, false]);
    expectCostRatio(
      9,
      () => CONTENTS_LINE.test(small),
      () => CONTENTS_LINE.test(large),
    );
  });

  // A drawing costs what its own rows do, and not what the whole page does.
  it('grows with its rows: labels between lines of text', () => {
    grows(
      3000,
      (at, i) => (i % 2 ? label(at) : numberedLine(at)),
      (n) => n,
      numbered,
    );
  });
});
