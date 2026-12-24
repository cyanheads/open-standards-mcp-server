/**
 * @fileoverview Pages without tags whose text stands anywhere: every letter of them is in a block, whatever the order of drawing, and a page of many rows costs no more for each of them than a page of few.
 * @module tests/fuzz/untagged-pages
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { TextRun } from '../../src/services/sources/shared/pdf/text-lines.js';
import { CONTENTS_LINE } from '../../src/services/sources/shared/pdf/untagged-measures.js';
import {
  type PdfLayout,
  readUntaggedPages,
  type UntaggedPage,
} from '../../src/services/sources/shared/pdf/untagged-page.js';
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

  it('has every letter in a block, and no other, wherever its text stands', () => {
    const kinds = new Set<string | undefined>();
    fc.assert(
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

  it('reads the same in whatever order its lines are drawn', () => {
    const line = fc.record({
      font: fc.constantFrom('f1', 'f1', 'bold', 'mono'),
      gap: fc.constantFrom(14, 14, 28, 20),
      order: fc.nat(),
      start: fc.constantFrom(72, 72, 90),
      text: fc.constantFrom(...TEXTS),
    });
    fc.assert(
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
  /** The number of blocks, and the least CPU time of three runs in milliseconds. A run on a busy machine takes more, and never less. */
  function readTimed(runs: readonly TextRun[], layout: PdfLayout) {
    const all = Array.from({ length: 3 }, () => {
      const before = process.cpuUsage();
      const { length } = read(runs, layout, -1e7);
      const { system, user } = process.cpuUsage(before);
      return { cost: (system + user) / 1000, count: length };
    });
    return all.reduce((least, each) => (each.cost < least.cost ? each : least));
  }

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
    const [small, large] = [size, size * 4].map((count) => readTimed(rows(count, row), layout));
    expect([small?.count, large?.count]).toEqual([blocks(size), blocks(size * 4)]);
    // Four times the rows take four times as long, and sixteen times when each looks at all the others.
    expect(large?.cost).toBeLessThan((small?.cost ?? 0) * 8 + 20);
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
    const timed = (count: number) => {
      const before = process.cpuUsage();
      expect(CONTENTS_LINE.test(`Title ${'.'.repeat(count)} and more`)).toBe(false);
      const { system, user } = process.cpuUsage(before);
      return (system + user) / 1000;
    };
    timed(100);
    const [small, large] = [timed(20_000), timed(80_000)];
    expect(large).toBeLessThan(small * 8 + 20);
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
