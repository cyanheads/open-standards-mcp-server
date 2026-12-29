/**
 * @fileoverview Contents lists on pages without tags: those without leader dots, and those in two columns.
 * @module tests/services/sources/shared/pdf/untagged-contents.test
 */

import { describe, expect, it } from 'vitest';
import type { PageRow } from '../../../../../src/services/sources/shared/pdf/page-rows.js';
import {
  inOneColumn,
  plainContents,
} from '../../../../../src/services/sources/shared/pdf/untagged-contents.js';
import { readUntaggedPages } from '../../../../../src/services/sources/shared/pdf/untagged-page.js';
import { run } from '../../../../helpers/pdf-blocks.js';
import { drawn, row, STYLES, textsOf } from '../../../../helpers/pdf-rows.js';
import {
  printedWords,
  readUntagged,
  readWords,
  textOf,
} from '../../../../helpers/untagged-pages.js';

/** A line with its page number at the right edge, which it reaches at `end`. The letters are 6 points wide. */
const entry = (title: string, page: string, height: number, end = 540) =>
  row(
    [
      [title, 72],
      [page, end - page.length * 6],
    ],
    height,
  );

/** The rows of a page below a heading, 14 points apart. */
const listed = (
  heading: string,
  ...entries: readonly (readonly [title: string, page: string])[]
) => [row(heading, 700), ...entries.map(([title, page], i) => entry(title, page, 680 - i * 14))];

const found = (rows: readonly PageRow[]) => textsOf([...plainContents(rows)]);

describe('plainContents', () => {
  const lines = [
    ['1 Framing Risk', '4'],
    ['1.2.4 Organizational Integration', '8'],
    ['Appendix D: Attributes', '42'],
  ] as const;
  const texts = lines.map(([title, page]) => `${title} ${page}`);

  it('finds the lines below the heading whose page numbers end in one column', () => {
    // AI RMF 1.0, page 4.
    expect(found(listed('Table of Contents', ...lines))).toEqual(texts);
    expect(found(listed('List of Figures', ...lines))).toEqual(texts);
    expect(
      found(listed('Contents', ['Foreword', 'iv'], ['Scope', 'xii'], ['Terms', '100'])),
    ).toEqual(['Foreword iv', 'Scope xii', 'Terms 100']);
  });

  it('wants such a heading above them, and three lines', () => {
    expect(found(listed('Results by year', ...lines))).toEqual([]);
    expect(found(listed('References', ...lines))).toEqual([]);
    expect(found(listed('Contents', ...lines.slice(0, 2)))).toEqual([]);
    // What stands above the heading is no part of the list.
    const above = entry('Edition of', '2005', 720);
    expect(found([above, entry('Part', '2', 710), ...listed('Contents', ...lines)])).toEqual(texts);
  });

  it('passes over a row that ends in anything else, or elsewhere', () => {
    const rows = [
      ...listed('Contents', ...lines),
      row('In the year 2005', 600),
      entry('The year', '2005', 586),
      // A number with nothing before it.
      row([['9', 534]], 579),
      entry('Section', '1.2', 572),
      entry('A number', '7', 558, 536),
      entry('A number a little to the left', '7', 544, 537),
    ];
    expect(found(rows)).toEqual([...texts, 'A number a little to the left 7']);
  });
});

describe('plainContents, below lines with leader dots', () => {
  /** A line with dots up to its page number, which ends at a place. */
  const dotted = (title: string, page: string, height: number, end = 540) => {
    const text = `${title} . . . . ${page}`;
    return row([[text, end - text.length * 6]], height);
  };
  const heading = row('Contents', 700);
  const lines = ['One', 'Two', 'Three'].map((title, i) => dotted(title, `${i + 1}`, 680 - i * 14));
  const without = (...rows: readonly PageRow[]) =>
    found([heading, ...rows]).filter((text) => !text.includes('. .'));

  it('finds the lines whose title leaves no room for the dots', () => {
    const between = entry('A title that fills its line', '12', 673);
    const below = entry('Another one at the end of the list', '14', 638);
    const [first, ...others] = lines;
    if (!first) throw new Error('There are three lines.');
    expect(without(first, between, ...others, below)).toEqual([
      'A title that fills its line 12',
      'Another one at the end of the list 14',
    ]);
  });

  it('wants their number, and in the column of three dotted lines', () => {
    const others = [
      row([['No number at the end', 420]], 675),
      entry('A number elsewhere', '12', 674, 500),
    ];
    expect(others[0]?.end).toBe(540);
    expect(without(...others, ...lines)).toEqual([]);
    // One dotted line that ends there makes no column.
    expect(without(...others, dotted('Four', '4', 673, 500), ...lines)).toEqual([]);
  });

  it('ends at the first row that is no line of the list', () => {
    const rows = [
      ...lines,
      entry('The last title', '9', 638),
      row('This part has 3 chapters.', 624),
      entry('In the year of', '200', 610),
    ];
    expect(without(...rows)).toEqual(['The last title 9']);
  });
});

/** A row with an entry in each column. The one on the right begins at 320 points. */
const both = (left: string, right: string, height: number) =>
  row(
    [
      [`${left} . . . . 1`, 72],
      [`${right} . . . . 2`, 320],
    ],
    height,
  );

describe('inOneColumn', () => {
  const [a, b, c] = [both('a', 'd', 600), both('b', 'e', 586), both('c', 'f', 572)];
  const inOrder = ['a', 'b', 'c'].map((name) => `${name} . . . . 1`);
  const onRight = ['d', 'e', 'f'].map((name) => `${name} . . . . 2`);

  it('puts the right half of the list below the left one', () => {
    expect(textsOf(inOneColumn([a, b, c], STYLES))).toEqual([...inOrder, ...onRight]);
  });

  it('leaves the text above and below the list where it is', () => {
    const [above, below] = [row('Contents', 640), row('The end of the page', 500)];
    const rows = [above, a, b, c, below];
    expect(textsOf(inOneColumn(rows, STYLES))).toEqual([
      'Contents',
      ...inOrder,
      ...onRight,
      'The end of the page',
    ]);
  });

  it('gives a row with one entry to the column it stands in', () => {
    const left = row('Chapter 2 . . . . 3', 558);
    const right = row([['Chapter 5 . . . . 9', 320]], 544);
    // The page number of the last line on the left stands close to the right column.
    expect(textsOf(inOneColumn([a, b, c, left, right], STYLES))).toEqual([
      ...inOrder,
      'Chapter 2 . . . . 3',
      ...onRight,
      'Chapter 5 . . . . 9',
    ]);
  });

  it('looks for the column on the right behind the blanks between the two', () => {
    const blank = (made: PageRow): PageRow => ({
      ...made,
      runs: made.runs.toSpliced(1, 0, run(' ', 150, made.baseline, { width: 160 })),
    });
    // The page number of this line on the left is a piece of its own, further to the right than the others.
    const left = row(
      [
        ['A longer title . . . .', 72],
        ['3', 230],
      ],
      558,
    );
    expect(textsOf(inOneColumn([blank(a), blank(b), blank(c), left], STYLES)).slice(3)).toEqual([
      'A longer title . . . . 3',
      ...onRight,
    ]);
  });

  it('wants three such rows', () => {
    const rows = [a, b, row('Chapter 2 . . . . 3', 558)];
    expect(inOneColumn(rows, STYLES)).toBe(rows);
  });

  it('begins with a row whose entry on the right goes on in the next', () => {
    const open = row(
      [
        ['a . . . . 1', 72],
        ['A title that goes', 320],
      ],
      614,
    );
    expect(textsOf(inOneColumn([open, a, b, c], STYLES))).toEqual([
      'a . . . . 1',
      ...inOrder,
      'A title that goes',
      ...onRight,
    ]);
  });

  it('wants three lines in each column when they stand at different heights', () => {
    const column = (names: string, start: number, top: number) =>
      [...names].map((name, i) => row([[`${name} . . . . 1`, start]], top - i * 14));
    const inHeight = (rows: readonly PageRow[]) =>
      rows.toSorted((one, other) => other.baseline - one.baseline);
    const read = (left: string, right: string) => {
      const rows = inHeight([...column(left, 72, 600), ...column(right, 320, 593)]);
      return textsOf(inOneColumn(rows, STYLES)).map((text) => text[0]);
    };
    expect(read('abc', 'def')).toEqual([...'abcdef']);
    expect(read('ab', 'def')).toEqual([...'adbef']);
    expect(read('abc', 'de')).toEqual([...'adbec']);
  });

  it('knows an entry on the right from more dots of the same line', () => {
    // DITA 1.0 sets its dots apart, so that a line is a piece for each of them.
    const spaced = (title: string, height: number) =>
      row(
        [
          [title, 72],
          ...Array.from({ length: 8 }, (_, i) => ['.', 120 + i * 40] as const),
          ['17', 440],
        ],
        height,
      );
    const rows = [spaced('One', 600), spaced('Two', 586), spaced('Three', 572)];
    expect(inOneColumn(rows, STYLES)).toBe(rows);
  });

  it('splits non-overlapping two-column rows when none ends in a page number', () => {
    const wrapped = (left: string, right: string, height: number) =>
      row(
        [
          [`${left} ........ 1`, 72],
          [right, 320],
        ],
        height,
      );
    const rows = [
      row('Contents', 640),
      wrapped('1. Scope', '4. Security of', 600),
      wrapped('2. Terms', '5. Conformance of', 586),
      wrapped('3. Model', '6. Transport of', 572),
    ];
    expect(textsOf(inOneColumn(rows, STYLES))).toEqual([
      'Contents',
      '1. Scope ........ 1',
      '2. Terms ........ 1',
      '3. Model ........ 1',
      '4. Security of',
      '5. Conformance of',
      '6. Transport of',
    ]);
  });

  it('splits a trailing two-entry row after the last line that ends in a page number', () => {
    const trailing = row(
      [
        ['3. Model ........ 3', 72],
        ['6. Transport of', 320],
      ],
      558,
    );
    expect(textsOf(inOneColumn([row('Contents', 640), a, b, c, trailing], STYLES))).toEqual([
      'Contents',
      ...inOrder,
      '3. Model ........ 3',
      ...onRight,
      '6. Transport of',
    ]);
  });

  it('leaves rows unchanged when betweenOthers matches prefixed page numbers with trailing text', () => {
    const prefixed = (left: string, right: string, height: number) =>
      row(
        [
          [left, 72],
          [right, 320],
        ],
        height,
      );
    const rows = [
      row('Heading Above', 700),
      prefixed('Appendix A ........ A-1', 'note one', 660),
      prefixed('Appendix B ........ A-2', 'note two', 646),
      prefixed('Appendix C ........ A-3', 'note three', 632),
      row(
        [
          ['Appendix D ........ B-1', 320],
          ['trailing one', 520],
        ],
        653,
      ),
      row(
        [
          ['Appendix E ........ B-2', 320],
          ['trailing two', 520],
        ],
        639,
      ),
      row(
        [
          ['Appendix F ........ B-3', 320],
          ['trailing three', 520],
        ],
        625,
      ),
    ];
    expect(inOneColumn(rows, STYLES)).toBe(rows);
  });

  it('does not duplicate a line above overlapping two-entry contents rows', () => {
    const full = 'The words of this line reach from the left edge of the page to the right edge.';
    const runs = [
      run('Scope ........ 5', 72, 560, { font: 'f1', isTurned: false, size: 12 }),
      run('Scope ........ 5', 72, 561, { font: 'f1', isTurned: false, size: 12 }),
      run(full, 72, 575, { font: 'f1', isTurned: false, size: 12 }),
      run(full, 72, 560, { font: 'f1', isTurned: false, size: 12 }),
      run(full, 300, 565, { font: 'f1', isTurned: false, size: 12 }),
      run('Scope ........ 5', 72, 570, { font: 'f1', isTurned: false, size: 12 }),
      run(full, 72, 566, { font: 'f1', isTurned: false, size: 12 }),
    ];
    const pages = readUntaggedPages([
      { content: { edges: { bottom: 0, top: 792 }, items: drawn(runs), page: 1 }, styles: STYLES },
    ]);
    const letters = (texts: readonly string[]) =>
      [...texts.join('').replace(/[^\p{L}\p{N}]/gu, '')].sort().join('');
    const out = pages.flatMap(({ blocks }) => blocks.map(textOf));
    expect(letters(out)).toBe(letters(runs.map(({ text }) => text)));
    expect(letters(out)).toHaveLength(262);
  });
});

describe('DITA 1.0', () => {
  it('has the contents list of its language specification in two columns', async () => {
    const path = 'pdf/untagged/dita-1.0-langspec.pdf';
    const pages = await readUntagged(path);
    const lines =
      pages[0]?.blocks.map(
        (block) => `${block.kind} ${textOf(block).replace(/[ .]{4,}/, ' … ')}`,
      ) ?? [];
    // The heading, 103 lines, and the number of the page.
    expect(lines).toHaveLength(105);
    expect(lines.slice(0, 4)).toEqual([
      'heading Contents',
      'contents Chapter 1. Topic elements … 1',
      'contents dita … 1',
      'contents topic … 1',
    ]);
    expect(lines.slice(54, 57)).toEqual([
      'contents choptionhd … 51',
      'contents Chapter 5. Body elements … 53',
      'contents alt … 53',
    ]);
    // `pdftotext -raw` goes down one column after the other, too.
    expect(readWords(pages)).toEqual(printedWords(path));
  });

  // The left column before the right one, though their lines stand at different heights.
  it('has that of its architecture in two columns, too', async () => {
    const pages = await readUntagged('oasis/pages/dita-1.0-archspec.pdf');
    const titles =
      pages[1]?.blocks.map(
        (block) => `${block.kind} ${textOf(block).replace(/( \.)+ \d+$/, '')}`,
      ) ?? [];
    expect(titles.slice(2, 6)).toEqual([
      'contents Chapter 2. An introduction to DITA',
      'contents Definitions and background concepts',
      'contents Basic concepts',
      'contents Terminology',
    ]);
  });
});
