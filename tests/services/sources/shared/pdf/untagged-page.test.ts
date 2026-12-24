/**
 * @fileoverview The blocks of pages without tags, made here from text whose place, size, and font each case sets. The usual text has 12 points, lines 14 points apart, and letters 6 points wide. Real pages are in `untagged-page.documents.test.ts`.
 * @module tests/services/sources/shared/pdf/untagged-page.test
 */

import { describe, expect, it } from 'vitest';
import type { PageBlock } from '../../../../../src/services/sources/shared/pdf/page-block.js';
import type { PageRules } from '../../../../../src/services/sources/shared/pdf/page-rules.js';
import type { TextRun } from '../../../../../src/services/sources/shared/pdf/text-lines.js';
import {
  type PdfLayout,
  type RowMargin,
  readUntaggedPages,
  type UntaggedPage,
} from '../../../../../src/services/sources/shared/pdf/untagged-page.js';
import { printedText, run } from '../../../../helpers/pdf-blocks.js';
import { drawn, STYLES } from '../../../../helpers/pdf-rows.js';

interface Set {
  font?: string;
  gap?: number;
  size?: number;
  start?: number;
}

/** Lines below each other, from `top` down. */
const text = (
  lines: string | readonly string[],
  top: number,
  { font = 'f1', gap = 14, size = 12, start = 72 }: Set = {},
): TextRun[] => [lines].flat().map((each, i) => run(each, start, top - i * gap, { font, size }));

/** A line of running text that is 468 points wide, as the page is. */
const FULL = 'The words of this line reach from the left edge of the page to the right edge.';
/** A line that many words would fit behind. */
const SHORT = 'The last line of it.';

const pageOf = (runs: readonly TextRun[], page = 1, rules?: PageRules): UntaggedPage => ({
  content: { edges: { bottom: 0, top: 792 }, items: drawn(runs), page },
  styles: STYLES,
  ...(rules && { rules }),
});

interface Reading {
  /** How far apart the lines of the document stand. */
  gap?: number;
  layout?: PdfLayout;
  rules?: PageRules;
}

/** The blocks of a page whose document goes on with a page of running text. */
function blocksOf(runs: readonly TextRun[], { gap = 14, layout, rules }: Reading = {}) {
  const others = text(
    Array.from({ length: 20 }, () => FULL),
    700,
    { gap },
  );
  const [page] = readUntaggedPages([pageOf(runs, 1, rules), pageOf(others, 2)], layout);
  return page?.blocks ?? [];
}

/** A block as its kind, its number, and its lines: `list_item [a.] One / and more`. */
function shown(block: PageBlock): string {
  const lines = printedText(block).trim().replaceAll('\n', ' / ');
  if (block.kind === 'table') return `table ${block.headerRows} ${lines}`;
  const term = block.term?.map((line) => line.text).join(' ');
  return [
    block.kind + (block.level ?? ''),
    ...(block.marker === undefined ? [] : [`[${block.marker}]`]),
    ...(term === undefined ? [] : [`<${term}>`]),
    lines,
  ]
    .join(' ')
    .trim();
}

const read = (runs: readonly TextRun[], given: Reading = {}) => blocksOf(runs, given).map(shown);

describe('paragraphs', () => {
  /** How many blocks two lines make that stand `drop` points apart, in a document whose lines stand `gap` apart. */
  const count = (drop: number, gap: number) =>
    blocksOf([...text(FULL, 600), ...text(FULL, 600 - drop)], { gap }).length;

  it('begin where the gap is over 1.3 times the size of the text', () => {
    expect([15.5, 15.7].map((drop) => count(drop, 12))).toEqual([1, 2]);
  });

  it('begin later in a text whose lines stand further apart', () => {
    // 1.15 times 14, and 1.15 times 24 in a text that is double-spaced.
    expect([16, 16.2].map((drop) => count(drop, 14))).toEqual([1, 2]);
    expect([27.5, 27.7].map((drop) => count(drop, 24))).toEqual([1, 2]);
    // A line has at most 2.2 times its size, here 26.4 points.
    expect([30.3, 30.5].map((drop) => count(drop, 40))).toEqual([1, 2]);
  });

  it('begin with text that is more than a point larger or smaller', () => {
    const sizes = (...all: number[]) =>
      blocksOf(all.flatMap((size, i) => text(FULL, 600 - i * 14, { size }))).map(
        (block) => block.kind !== 'table' && block.lines.length,
      );
    expect(sizes(12, 11)).toEqual([2]);
    expect(sizes(12, 10.9)).toEqual([1, 1]);
    // A line in the size of the first one goes on with it, whatever the size of the last.
    expect(sizes(12, 11.2, 10.4, 12)).toEqual([4]);
  });

  it('are those of the page, in its order, whatever the order of drawing', () => {
    const runs = [...text([FULL, SHORT], 600), ...text('Next', 560)];
    const expected = [`paragraph ${FULL} / ${SHORT}`, 'paragraph Next'];
    expect(read(runs)).toEqual(expected);
    expect(read(runs.toReversed())).toEqual(expected);
  });

  it('begin with the line that says who holds the copyright', () => {
    // WS-Security 1.0, page 56, where no gap is above it.
    const [above, line] = ['OASIS Executive Director.', 'Copyright © OASIS Open 2002-2004.'];
    expect(read(text([above, line, FULL], 600))).toEqual([
      `paragraph ${above}`,
      `paragraph ${line} / ${FULL}`,
    ]);
    expect(read(text([above, 'Copyright (C) The Internet Society'], 600))).toHaveLength(2);
    expect(read(text([above, 'Copyright is a word of this text.'], 600))).toHaveLength(1);
  });

  it('begin with a caption', () => {
    expect(read(text([FULL, 'Figure 2.1: Message Transfer', SHORT], 600))).toEqual([
      `paragraph ${FULL}`,
      `paragraph Figure 2.1: Message Transfer / ${SHORT}`,
    ]);
  });

  it('are all there is on a page that shows no more', () => {
    expect(readUntaggedPages([pageOf([])])).toEqual([
      { artifacts: [], blocks: [], edges: { bottom: 0, top: 792 }, page: 1 },
    ]);
    expect(readUntaggedPages([])).toEqual([]);
  });
});

describe('programs', () => {
  const mono = { font: 'mono' };

  it('begin and end where the font does', () => {
    expect(
      read([
        ...text(FULL, 600),
        ...text(['<a>', '</a>'], 586, { ...mono, start: 90 }),
        ...text(SHORT, 558),
      ]),
    ).toEqual([`paragraph ${FULL}`, 'code <a> / </a>', `paragraph ${SHORT}`]);
  });

  it('are no name that fills a line of running text', () => {
    // XACML's hierarchical profile, line 425.
    const name = 'urn:oasis:names:tc:xacml:1.0:data-type:anyURI';
    const line = (given: Set) =>
      read([...text(FULL, 600), ...text(name, 586, { ...mono, ...given })]);
    expect(line({})).toEqual([`paragraph ${FULL} / ${name}`]);
    expect(line({ start: 75 })).toHaveLength(1);
    // It is set apart by its place, or by its size.
    expect(line({ start: 76 })).toEqual([`paragraph ${FULL}`, `code ${name}`]);
    expect(line({ size: 11.5 })).toEqual([`paragraph ${FULL}`, `code ${name}`]);
  });

  /** One row of a program: pieces with the place and the width of each. */
  const pieces = (...all: readonly (readonly [text: string, start: number, width: number])[]) =>
    read(all.map(([each, start, width]) => run(each, start, 600, { font: 'mono', width })));

  it('keep the space between two pieces as wide as on the page', () => {
    // Courier's letters are 7.2 points wide here, and those of Computer Modern Typewriter 6.3.
    expect(pieces(['name', 72, 28.8], ['CDATA', 144, 36])).toEqual(['code name      CDATA']);
    expect(pieces(['name', 72, 25.2], ['CDATA', 135, 31.5])).toEqual(['code name      CDATA']);
  });

  it('measure their letters by the longest piece, and by Courier when that is too narrow', () => {
    expect(pieces(['=', 72, 6.3], ['CDATA', 144, 36])).toEqual(['code =         CDATA']);
    // 5.7 points is under 0.48 of the size.
    expect(pieces(['name', 72, 22.8], ['CDATA', 144, 28.5])).toEqual(['code name      CDATA']);
  });

  it('go on after one blank line, and not after two', () => {
    // The lines stand 14 points apart, so that a blank line makes 28.
    const below = (drop: number) => read(text(['<a>', '<b>'], 600, { ...mono, gap: drop }));
    expect(below(28)).toEqual(['code <a> /  / <b>']);
    expect([21.5, 34.5].map((drop) => below(drop).length)).toEqual([1, 1]);
    expect(below(20.5)).toEqual(['code <a>', 'code <b>']);
    expect(below(42)).toEqual(['code <a>', 'code <b>']);
    const smaller = [...text('<a>', 600, mono), ...text('<b>', 572, { ...mono, size: 11.8 })];
    expect(read(smaller)).toEqual(['code <a>', 'code <b>']);
  });

  it('are nothing special in a document that is typewritten throughout', () => {
    const typed = (lines: number) => [
      ...text(
        Array.from({ length: lines }, () => 'typewritten'),
        700,
        mono,
      ),
      ...text(
        Array.from({ length: 20 - lines }, () => 'typeset'),
        380,
      ),
    ];
    const kinds = (lines: number) =>
      readUntaggedPages([pageOf(typed(lines))]).flatMap(({ blocks }) =>
        blocks.map(({ kind }) => kind),
      );
    // More than 85% of the rows.
    expect(kinds(17)).toEqual(['code', 'paragraph']);
    expect(kinds(18)).toEqual(['paragraph', 'paragraph']);
  });
});

describe('headings', () => {
  const bold = (size: number) => ({ font: 'bold', gap: 20, size });

  it('stand apart from the text below them, and have the level of their size', () => {
    const runs = [
      ...text('Security of the messages', 700, bold(20)),
      ...text('1 Scope', 670, bold(18)),
      ...text(FULL, 656),
      ...text('1.1 Terms', 630, bold(14)),
      ...text(FULL, 616),
    ];
    expect(read(runs)).toEqual([
      // Larger than the numbered chapters, so at the top, too.
      'heading1 Security of the messages',
      'heading1 1 Scope',
      `paragraph ${FULL}`,
      'heading2 1.1 Terms',
      `paragraph ${FULL}`,
    ]);
  });

  /** The blocks of two headings of 14 points, the second `drop` points below the first. */
  const two = (second: string, drop: number, given: Set = {}) =>
    read([
      ...text('2.3.1 Distribution of Messages Based on', 700, bold(14)),
      ...text(second, 700 - drop, { ...bold(14), ...given }),
    ]);

  it('go on in the next row', () => {
    // EDXL-DE, § 2.3.1.
    const whole = ['heading1 2.3.1 Distribution of Messages Based on / Delivery Area'];
    expect(two('Delivery Area', 16)).toEqual(whole);
    // Up to 1.6 times the size, and to half a point of it.
    expect(two('Delivery Area', 22)).toEqual(whole);
    expect(two('Delivery Area', 22.5)).toHaveLength(2);
    expect(two('Delivery Area', 16, { size: 14.5 })).toHaveLength(1);
    expect(two('Delivery Area', 16, { size: 14.6 })).toHaveLength(2);
    expect(two('Delivery Area', 16, { font: 'f1', size: 15.1 })).toHaveLength(2);
  });

  it('do not go on in one that is not bold', () => {
    const runs = [
      ...text('Security', 700, bold(16)),
      ...text('of the messages', 684, { ...bold(16), font: 'f1' }),
    ];
    expect(read(runs)).toEqual(['heading1 Security', 'heading1 of the messages']);
  });

  it('do not go on in a heading that has its own number', () => {
    expect(two('2.3.2 Encapsulation', 16)).toHaveLength(2);
    expect(two('Appendix without a letter', 16)).toHaveLength(2);
    const runs = [
      ...text('Security', 700, bold(14)),
      ...text(FULL, 686),
      ...text('Terms', 672, bold(14)),
    ];
    expect(read(runs)).toEqual(['heading1 Security', `paragraph ${FULL}`, 'heading1 Terms']);
  });
});

describe('contents lists', () => {
  const entry = (title: string) => `${title} ${'.'.repeat(20)} 5`;

  it('have a block for each line', () => {
    expect(read(text([entry('1 Scope'), entry('2 Terms')], 600))).toEqual([
      `contents ${entry('1 Scope')}`,
      `contents ${entry('2 Terms')}`,
    ]);
  });

  it('have a title that takes several lines in one', () => {
    const title = [
      '2.3.1 Distribution of Messages',
      'or Alerts Based on',
      entry('the Delivery Area'),
    ];
    expect(read(text([entry('2.3 Usage'), ...title, entry('2.4 Terms')], 600))).toEqual([
      `contents ${entry('2.3 Usage')}`,
      `contents ${title.join(' / ')}`,
      `contents ${entry('2.4 Terms')}`,
    ]);
    // Also below the list's own heading, or at the top of a page.
    const heading = text('Contents', 620, { font: 'bold', size: 16 });
    expect(read([...heading, ...text(title, 600)])).toHaveLength(2);
    expect(read(text(title, 600))).toEqual([`contents ${title.join(' / ')}`]);
  });

  it('do not take in what is no title', () => {
    const last = entry('and the Area');
    // The next line begins with a number of its own.
    expect(read(text(['Foreword', entry('1 Scope')], 600))).toEqual([
      'paragraph Foreword',
      `contents ${entry('1 Scope')}`,
    ]);
    // A gap is between them.
    expect(read([...text('Foreword', 620), ...text(last, 600)])).toHaveLength(2);
    // It is a paragraph below another one, or a long one.
    expect(read([...text(FULL, 640), ...text(['Foreword', last], 600)])).toHaveLength(3);
    const long = Array.from({ length: 12 }, () => FULL);
    expect(read(text([...long, last], 600))).toEqual([
      `paragraph ${long.join(' / ')}`,
      `contents ${last}`,
    ]);
  });

  it('are found by their heading when they have no dots', () => {
    // AI RMF 1.0, page 4: the page numbers stand in one column.
    const line = (title: string, page: string, top: number) => [
      run(title, 72, top),
      run(page, 534, top, { width: 6 }),
    ];
    const lines = [
      ...line('1 Framing Risk', '4', 670),
      ...line('2 Audience', '9', 656),
      ...line('3 Core', '7', 642),
    ];
    const heading = text('Contents', 700, { font: 'bold', size: 16 });
    expect(read([...heading, ...lines])).toEqual([
      'heading1 Contents',
      'contents 1 Framing Risk 4',
      'contents 2 Audience 9',
      'contents 3 Core 7',
    ]);
    expect(read(lines).some((each) => each.startsWith('contents'))).toBe(false);
  });
});

describe('list items', () => {
  it('begin at a bullet, also in the middle of a block', () => {
    expect(read(text(['• One item', 'that goes on', '• Another', '▪ And one more'], 600))).toEqual([
      'list_item One item / that goes on',
      'list_item Another',
      'list_item And one more',
    ]);
    expect(read(text([FULL, '• One'], 600))).toEqual([`paragraph ${FULL}`, 'list_item One']);
  });

  it('know the letters l, m, and n of a font of ornaments for bullets', () => {
    // WebCGM 2.0, page 5: a disc, a circle, and a square.
    const line = (mark: string, title: string, top: number, font = 'ornament') => [
      run(mark, 72, top, { font }),
      run(title, 90, top),
    ];
    const lines = [
      ...line('l', 'Concepts', 600),
      ...line('m', 'Structure', 586),
      ...line('n', 'Overview', 572),
    ];
    expect(read(lines)).toEqual([
      'list_item Concepts',
      'list_item Structure',
      'list_item Overview',
    ]);
    expect(read(line('l', 'Concepts', 600, 'f1'))).toEqual(['paragraph l Concepts']);
    expect(read(line('a', 'Concepts', 600))).toEqual(['paragraph a Concepts']);
  });

  /** Where the first item's mark and text stand, and its number. */
  const placeOf = (...runs: TextRun[]) => {
    const [block] = blocksOf(runs);
    return block?.kind === 'list_item' && [block.start, block.lines[0]?.start, block.marker];
  };

  it('say where their number and their text stand', () => {
    const item = [run('(a)', 90, 600), run('One, ', 120, 600), run('or two', 150, 600)];
    expect(placeOf(...item)).toEqual([90, 120, '(a)']);
    expect(placeOf(run('(a)', 90, 600), run(' ', 108, 600), run('One', 120, 600))).toEqual([
      90,
      120,
      '(a)',
    ]);
    // A number in one piece with its text.
    expect(placeOf(run('1. One', 90, 600))).toEqual([90, 90, '1.']);
  });

  // The text of an item begins at its first piece behind the bullet, as it does behind a number.
  it('say where their bullet and their text stand', () => {
    // SP 800-92, page 21: the bullet at 90, the text at 108, and its second piece further to the right.
    const item = [run('•', 90, 600), run('An act ', 108, 600), run('of 2002', 150, 600)];
    expect(placeOf(...item)).toEqual([90, 108, undefined]);
    // A blank of its own between the two, and one that ends the bullet, make no difference.
    const [bullet, ...words] = item;
    const blank = run(' ', 95, 600, { width: 13 });
    expect(placeOf(...(bullet ? [bullet] : []), blank, ...words)).toEqual([90, 108, undefined]);
    expect(placeOf(run('• ', 90, 600), ...words)).toEqual([90, 108, undefined]);
    // With its mark in one piece, the text has no place that is known.
    expect(placeOf(run('• An act ', 90, 600), run('of 2002', 150, 600))).toEqual([
      90,
      90,
      undefined,
    ]);
  });

  it('begin at the number after the last one', () => {
    expect(read(text(['1. One, which', 'goes on', '2. Two', '3. Three'], 600))).toEqual([
      'list_item [1.] One, which / goes on',
      'list_item [2.] Two',
      'list_item [3.] Three',
    ]);
    // The ninth letter or the first Roman number.
    expect(read(text(['(h) Eight', '(i) Nine'], 600))).toHaveLength(2);
    expect(read(text(['(i) One', '(ii) Two'], 600))).toHaveLength(2);
  });

  it('go on in a line that begins with any other number', () => {
    const whole = (second: string, given: Set = {}) =>
      read([...text('1. As described in section', 600), ...text(second, 586, given)]).length;
    expect(whole('5. The next one')).toBe(1);
    expect(whole('1. The same one')).toBe(1);
    expect(whole('2) Another kind')).toBe(1);
    expect(whole('b. Another kind')).toBe(1);
    // Under the text of the item, and not under its number.
    expect(whole('2. of this document', { start: 90 })).toBe(1);
    expect(whole('2. Two', { start: 75 })).toBe(2);
  });

  it('begin at a dash or a number in running text only when it stands out', () => {
    const line = (second: string, start: number) =>
      read([...text(FULL, 600), ...text(second, 586, { start })]);
    expect(line('– that is, all of them', 72)).toHaveLength(1);
    expect(line('– one of them', 90)).toEqual([`paragraph ${FULL}`, 'list_item one of them']);
    expect(line('2005. It has', 72)).toHaveLength(1);
    expect(line('1. One', 90)).toEqual([`paragraph ${FULL}`, 'list_item [1.] One']);
  });

  it('with a dash follow each other at one place', () => {
    expect(read(text(['– One', '– Two'], 600))).toEqual(['list_item One', 'list_item Two']);
    // Within an item, it is a dash of the sentence.
    expect(read([...text('– One', 600), ...text('– or two', 586, { start: 90 })])).toHaveLength(1);
    expect(read(text(['1. One', '– or two'], 600))).toHaveLength(1);
  });

  it('are none when the letter is the first name of an author', () => {
    const references = [
      // EDXL-DE 1.0, page 7, and WS-ServiceGroup 1.2, page 26.
      'N. Freed, Multipurpose Internet Mail Extensions',
      'T. Berners-Lee, R. Fielding, L. Masinter, Uniform Resource Identifiers',
      'D. Kristol et al. HTTP State Management Mechanism. 2000.',
    ];
    for (const each of references) expect(read(text(each, 600))).toEqual([`paragraph ${each}`]);
    expect(read(text('N. Freed the slaves', 600))).toEqual(['list_item [N.] Freed the slaves']);
    expect(read(text('A. Scope, and more', 600))).toEqual(['list_item [A.] Scope, and more']);
    // The letter after the one above numbers an item.
    expect(read(text(['A. Scope, and more', 'B. Terms, and more'], 600))).toEqual([
      'list_item [A.] Scope, and more',
      'list_item [B.] Terms, and more',
    ]);
  });

  it('are none when nothing stands behind the mark', () => {
    expect(read(text('•', 600))).toEqual(['paragraph •']);
  });

  // "a." is the first item of a list in item 11, since it stands to the right of the item's text.
  it('begin a list in a list right below a full line', () => {
    // EDXL-DE 1.0, page 9.
    const item = [
      run('11.', 90, 600),
      run('Provide specific lists of values and their definitions for:', 114, 600),
    ];
    const nested = [run('a.', 132, 586), run('Types of incidents', 150, 586)];
    expect(read([...item, ...nested])).toEqual([
      'list_item [11.] Provide specific lists of values and their definitions for:',
      'list_item [a.] Types of incidents',
    ]);
    // A line of the item itself can begin with a number, too.
    const further = run('1. of the second table.', 114, 586);
    expect(read([...item, further])).toEqual([
      'list_item [11.] Provide specific lists of values and their definitions for: / 1. of the second table.',
    ]);
  });
});

describe('footnotes', () => {
  const mark = (number: string, top: number) =>
    run(number, 72, top + 5, { size: 7, width: 4 * number.length });
  const note = (number: string, words: string, top: number) => [
    mark(number, top),
    run(words, 82, top, { size: 10 }),
  ];

  it('begin with a small raised number, which is their mark', () => {
    // SP 800-92, page 21.
    expect(
      read([
        ...text(FULL, 640),
        ...note('11', 'Copies of it are available.', 600),
        ...note('12', 'So is this.', 588),
      ]),
    ).toEqual([
      `paragraph ${FULL}`,
      'note [11] Copies of it are available.',
      'note [12] So is this.',
    ]);
  });

  it('go on in a line that begins with none', () => {
    const runs = [...note('1', 'One note', 600), run('that goes on', 82, 588, { size: 10 })];
    expect(read(runs)).toEqual(['note [1] One note / that goes on']);
  });

  it('are no line of running text that begins with one', () => {
    // The mark belongs to the last word of the line above.
    const runs = [...text(FULL, 600), mark('3', 586), run('and the text goes on', 78, 586)];
    expect(blocksOf(runs)).toHaveLength(1);
  });
});

describe('paragraphs without a gap', () => {
  const layout = { hasTightParagraphs: true };
  const tight = (lines: readonly string[], given: Reading = {}) =>
    read(text(lines, 600), { layout, ...given });

  it('end with a line that leaves room for the next word', () => {
    expect(tight([FULL, SHORT, FULL])).toEqual([
      `paragraph ${FULL} / ${SHORT}`,
      `paragraph ${FULL}`,
    ]);
    // Only in a layout that has them.
    expect(read(text([FULL, SHORT, FULL], 600))).toHaveLength(1);
  });

  it('measure the room by the next word and three letters', () => {
    // 468 points hold 78 letters.
    const ends = (letters: number, word: string) =>
      tight([FULL, 'x'.repeat(letters), `${word} and more of it`]).length;
    expect([66, 67].map((letters) => ends(letters, 'eight888'))).toEqual([2, 1]);
    expect([71, 72].map((letters) => ends(letters, 'the'))).toEqual([2, 1]);
  });

  it('measure up to the longest line that begins at the same place, in the block or on the page', () => {
    const [half, next] = ['Half of a line, or a little more', 'words that follow'];
    // Nothing on the page is wider than the first line.
    expect(tight([half, next])).toHaveLength(1);
    expect(read([...text(FULL, 640), ...text([half, next], 600)], { layout })).toHaveLength(3);
    const elsewhere = text(FULL, 640, { start: 100 });
    expect(read([...elsewhere, ...text([half, next], 600)], { layout })).toHaveLength(2);
    // An item's first line begins further to the left than its others.
    const item = [
      ...text(`1. ${FULL}`, 600),
      ...text(['a short line', 'and another'], 586, { start: 90 }),
    ];
    expect(read(item, { layout })).toHaveLength(2);
  });

  it('measure no label of a drawing', () => {
    const runs = [run(FULL, 72, 640), ...line(1, 'Half of a line', 600), ...line(2, 'words', 586)];
    const blocks = read(runs, { layout: { ...layout, ...numbered() } });
    expect(blocks).toEqual([`figure ${FULL}`, 'paragraph Half of a line / words']);
  });

  it('go on after the label of a reference, which can have a line to itself', () => {
    expect(tight(['[RFC2046]', FULL])).toEqual([`paragraph [RFC2046] / ${FULL}`]);
    expect(tight(['RFC2046', FULL])).toHaveLength(2);
  });
});

describe('programs in the font of the text', () => {
  const layout = { hasPlainPrograms: true };
  const kinds = (lines: readonly string[], given: PdfLayout = layout) =>
    blocksOf(text(lines, 600), { layout: given }).map(({ kind }) => kind);

  it('are known when they are XML', () => {
    expect(kinds(['<wsrf-rp:Update>', '<Name>x</Name>', '</wsrf-rp:Update>'])).toEqual(['code']);
    expect(kinds(['<element name="a"', 'type="b"/>'])).toEqual(['code']);
    expect(kinds(['<!ELEMENT layer %layerEXT; >'])).toEqual(['code']);
    // With curly quotes, and with the marks of a pattern behind it.
    expect(kinds(['<a b=”c”>'])).toEqual(['code']);
    expect(kinds(['<a b="c"/>*'])).toEqual(['code']);
    expect(kinds(['<a b="c"/>'], {})).toEqual(['paragraph']);
  });

  it('are none when the text only names an element', () => {
    expect(kinds(['<Subject>'])).toEqual(['paragraph']);
    expect(kinds(['<Subject> is the element for it.'])).toEqual(['paragraph']);
    expect(kinds(['<a b="c"/> is an element.'])).toEqual(['paragraph']);
    expect(kinds(['The element <a b="c"/>'])).toEqual(['paragraph']);
    expect(kinds(['<b>c'])).toEqual(['paragraph']);
  });

  it('stay whole where a paragraph would end', () => {
    const both = { hasPlainPrograms: true, hasTightParagraphs: true };
    const program = [
      ...text('<a href="x"', 600),
      ...text('b="y"', 586, { start: 90 }),
      ...text('/>', 572),
    ];
    const runs = [...text(FULL, 640), ...program];
    expect(read(runs, { layout: both })).toEqual([
      `paragraph ${FULL}`,
      'code <a href="x" / b="y" / />',
    ]);
    // A line of it can have no sign of XML but its place, further to the right.
    const attribute = [
      ...text('<option value="x"', 600),
      ...text('selected', 586, { start: 90 }),
      ...text('/>', 572),
    ];
    const wide = text(FULL, 640, { start: 90 });
    expect(read([...wide, ...attribute], { layout: both })[1]).toBe(
      'code <option value="x" / selected / />',
    );
    // A line that is no XML ends it.
    const more = text('The element has two attributes.', 558);
    expect(read([...runs, ...more], { layout: both })).toEqual([
      `paragraph ${FULL}`,
      'code <a href="x" / b="y" / />',
      'paragraph The element has two attributes.',
    ]);
  });
});

/** The margin of a document whose lines have numbers: a row without one is no running text. */
const numbered = (given: Partial<RowMargin> = {}): PdfLayout => ({
  readMargins: () => (row) => {
    const [first, ...runs] = row.runs;
    if (!first || !/^\d+$/.test(first.text)) return;
    return { ids: [`line-${first.text}`], runs, ...given };
  },
});
const line = (number: number, words: string, top: number, start = 72) => [
  run(String(number), 50, top),
  ...(words === '' ? [] : [run(words, start, top)]),
];

describe('what stands in the margin', () => {
  it('goes to the addresses of the block beside it', () => {
    const runs = [
      ...line(7, FULL, 600),
      ...line(8, SHORT, 586),
      // The number of a blank line is no text.
      ...line(9, '', 572),
      ...line(10, 'Next', 558),
    ];
    const blocks = blocksOf(runs, { layout: numbered() });
    expect(blocks.map((block) => [shown(block), block.ids])).toEqual([
      [`paragraph ${FULL} / ${SHORT}`, ['line-7', 'line-8']],
      ['paragraph Next', ['line-10']],
    ]);
  });

  it('leaves no trace when it is no address', () => {
    const [block] = blocksOf(line(7, FULL, 600), { layout: numbered({ ids: [] }) });
    expect(block).toMatchObject({ kind: 'paragraph' });
    expect(block).not.toHaveProperty('ids');
  });

  it('is asked for once for each row, from the first page to the last', () => {
    const asked: string[] = [];
    let begun = 0;
    const layout: PdfLayout = {
      readMargins: (pages) => {
        begun++;
        asked.push(`${pages.length} pages`);
        return (row) => {
          asked.push(row.runs.map((each) => each.text).join(''));
          return { ids: [], runs: row.runs };
        };
      },
    };
    readUntaggedPages(
      [pageOf(text(['b', 'c'], 600).toReversed()), pageOf(text('d', 700), 2)],
      layout,
    );
    expect(begun).toBe(1);
    expect(asked).toEqual(['2 pages', 'b', 'c', 'd']);
  });
});

describe('drawings', () => {
  const layout = numbered();

  it('are the rows without a margin, in the order they are drawn', () => {
    const labels = [run('PEP', 200, 560), run('PDP', 300, 574), run('PIP', 200, 546)];
    const blocks = read([...line(1, 'Above', 600), ...labels, ...line(2, 'Below', 520)], {
      layout,
    });
    expect(blocks).toEqual(['paragraph Above', 'figure PEP / PDP / PIP', 'paragraph Below']);
  });

  it('have a caption that is text', () => {
    const labels = [
      run('Figure 1. Data flow', 200, 574),
      run('PEP', 200, 560),
      run('PDP', 200, 546),
    ];
    expect(read(labels, { layout })).toEqual(['paragraph Figure 1. Data flow', 'figure PEP / PDP']);
    // It ends with its row, also right above running text.
    const above = [run('Figure 1. Data flow', 200, 574), ...line(1, 'Below', 560)];
    expect(read(above, { layout })).toEqual(['paragraph Figure 1. Data flow', 'paragraph Below']);
  });

  // A caption is text below the drawing, too, where most of them stand.
  it('have a caption below them that is text', () => {
    const labels = [
      run('PEP', 200, 574),
      run('PDP', 200, 560),
      run('Figure 1. Data flow', 200, 546),
    ];
    expect(read(labels, { layout })).toEqual(['figure PEP / PDP', 'paragraph Figure 1. Data flow']);
  });

  // Rows of a font whose letters all have one width are a program, also without a margin.
  it('are none when they are typewritten', () => {
    const program = [
      run('<Policy>', 122, 574, { font: 'mono' }),
      run('</Policy>', 122, 560, { font: 'mono' }),
    ];
    expect(read(program, { layout })).toEqual(['code <Policy> / </Policy>']);
    // A label in such a font is a label.
    const label = run('Request', 122, 546);
    expect(read([...program, label], { layout })).toEqual([
      'figure <Policy> / </Policy> / Request',
    ]);
  });

  it('end where a table with borders begins', () => {
    const rules: PageRules = {
      across: [560, 540].map((at) => ({ at, end: 300, start: 100 })),
      down: [100, 200, 300].map((at) => ({ at, end: 560, start: 540 })),
    };
    const labels = [run('PEP', 200, 580), run('PDP', 200, 520)];
    const cells = [run('id', 105, 545), run('required', 205, 545)];
    const given = { layout: { ...layout, hasRuledTables: true }, rules };
    expect(read([...labels, ...cells], given)).toEqual([
      'figure PEP',
      'table 0 id|required',
      'figure PDP',
    ]);
  });

  it('go on to the end of the page', () => {
    expect(read([...line(1, 'Above', 600), run('PEP', 200, 560)], { layout })).toEqual([
      'paragraph Above',
      'figure PEP',
    ]);
  });

  it('come last when their text runs up the page', () => {
    const turned = run('Vertical label', 100, 300, { isTurned: true });
    const blank = run(' ', 100, 320, { isTurned: true });
    expect(read([turned, blank, ...text(FULL, 600)])).toEqual([
      `paragraph ${FULL}`,
      'figure Vertical label',
    ]);
    expect(read([blank, ...text(FULL, 600)])).toEqual([`paragraph ${FULL}`]);
  });
});

describe('tables', () => {
  /** A table with borders, of two rows of 20 points and two columns of 100. */
  const rules: PageRules = {
    across: [560, 540, 520].map((at) => ({ at, end: 300, start: 100 })),
    down: [100, 200, 300].map((at) => ({ at, end: 560, start: 520 })),
  };
  const cells = [
    run('Name', 105, 545, { font: 'bold' }),
    run('Use', 205, 545, { font: 'bold' }),
    run('id', 105, 525),
    run('required', 205, 525),
  ];

  it('with borders stand between the text above and below, which has none of theirs', () => {
    const layout = { hasRuledTables: true };
    const runs = [...text(FULL, 600), ...cells, ...text(SHORT, 480)];
    const expected = [`paragraph ${FULL}`, 'table 1 Name|Use / id|required', `paragraph ${SHORT}`];
    expect(read(runs, { layout, rules })).toEqual(expected);
    // At the end of the page.
    expect(read(runs.slice(0, 5), { layout, rules })).toEqual(expected.slice(0, 2));
    expect(blocksOf(runs, { layout, rules })[1]).toMatchObject({
      columns: [200, 300],
      rowsInTree: 2,
    });
  });

  const pairs = (starts: readonly [number, number]) =>
    ['id', 'class', 'name', 'type'].flatMap((term, i) => [
      run(term, starts[0], 600 - i * 14),
      run(`what ${term} is for`, starts[1], 600 - i * 14),
    ]);

  it('in two columns keep the addresses of their rows', () => {
    const runs = [1, 2, 3, 4].map((number, i) => run(String(number), 50, 600 - i * 14));
    const [block, ...others] = blocksOf([...runs, ...pairs([72, 200])], { layout: numbered() });
    expect(others).toEqual([]);
    expect(block && shown(block)).toBe(
      'table 0 id|what id is for / class|what class is for / name|what name is for / type|what type is for',
    );
    expect(block?.ids).toEqual(['line-1', 'line-2', 'line-3', 'line-4']);
  });

  it('are not looked for in rows that are running text', () => {
    const runs = [1, 2, 3, 4].map((number, i) => run(String(number), 50, 600 - i * 14));
    const layout = numbered({ isText: true });
    const blocks = blocksOf([...runs, ...pairs([72, 200])], { layout });
    expect(blocks.map(({ kind }) => kind)).toEqual(['paragraph']);
  });
});

describe('a glossary', () => {
  const layout = { hasDefinitions: true };
  /** An entry: its term on the left, and the lines of its description on the right. */
  const entry = (term: string, lines: readonly string[], top: number) => [
    ...(term === '' ? [] : [run(term, 72, top)]),
    ...text(lines, top, { start: 220 }),
  ];
  const others = [
    ...entry('Account', ['A formal business agreement.'], 500),
    ...entry('Anonymity', ['The quality of being anonymous.'], 480),
  ];

  it('gives each term with its description', () => {
    // SAML 2.0's glossary, page 4.
    const runs = [
      ...entry('Access', ['To interact with a system entity', 'in order to use it.'], 600),
      ...entry('Access Rights', ['A description of the type.'], 566),
      ...others,
    ];
    expect(read(runs, { layout })).toEqual([
      'definition <Access> To interact with a system entity / in order to use it.',
      'definition <Access Rights> A description of the type.',
      'definition <Account> A formal business agreement.',
      'definition <Anonymity> The quality of being anonymous.',
    ]);
  });

  it('leaves the names of the two columns to the text', () => {
    // SAML 2.0's glossary, page 4, where they stand in the middle of their columns.
    const bold = { font: 'bold' };
    const names = [run('Term', 76, 614, bold), run('Definition', 240, 614, bold)];
    const runs = [...names, ...entry('Access', ['To interact.'], 600), ...others];
    expect(read(runs, { layout }).slice(0, 2)).toEqual([
      'paragraph Term Definition',
      'definition <Access> To interact.',
    ]);
  });

  it('gives a term the first paragraph of its description, and the others after it', () => {
    const runs = [
      ...entry('Access', ['The first sense.'], 600),
      ...entry('', ['The second sense.'], 566),
      ...others,
    ];
    expect(read(runs, { layout }).slice(0, 3)).toEqual([
      'definition <Access> The first sense.',
      'paragraph The second sense.',
      'definition <Account> A formal business agreement.',
    ]);
  });

  it('gives a term whose description is a list alone', () => {
    const runs = [
      ...entry('Federation', ['a) The act of establishing it.', 'b) A group of providers.'], 600),
      ...others,
    ];
    expect(read(runs, { layout }).slice(0, 3)).toEqual([
      'definition <Federation>',
      'list_item [a)] The act of establishing it.',
      'list_item [b)] A group of providers.',
    ]);
  });

  it('marks the rest of the last description at the top of a page', () => {
    const isTail = (runs: readonly TextRun[]) =>
      blocksOf(runs, { layout }).map((block) => block.kind !== 'table' && block.isTail === true);
    const rest = entry('', ['and more of the last one.'], 600);
    expect(isTail([...rest, ...entry('Access', ['To interact.'], 570), ...others])).toEqual([
      true,
      false,
      false,
      false,
    ]);
    // Below other text it is none.
    const title = text('Terms', 640, { font: 'bold', size: 16 });
    expect(
      isTail([...title, ...rest, ...entry('Access', ['To interact.'], 570), ...others]),
    ).not.toContain(true);
  });

  it('keeps the addresses of its lines', () => {
    const lines: PdfLayout = { ...layout, ...numbered() };
    const beside = (runs: TextRun[], number: number, top: number) => [
      run(String(number), 40, top),
      ...runs,
    ];
    const runs = [
      ...beside(entry('Access', ['To interact with it.'], 600), 76, 600),
      ...beside(entry('', ['And more.'], 586), 77, 586),
      ...beside(entry('Federation', ['a) The act of it.'], 560), 78, 560),
      ...beside(entry('Account', ['An agreement.'], 530), 79, 530),
    ];
    expect(blocksOf(runs, { layout: lines }).map((block) => [shown(block), block.ids])).toEqual([
      ['definition <Access> To interact with it. / And more.', ['line-76', 'line-77']],
      ['definition <Federation>', ['line-78']],
      ['list_item [a)] The act of it.', ['line-78']],
      ['definition <Account> An agreement.', ['line-79']],
    ]);
  });
});
