/**
 * @fileoverview Blocks that a page break, a footnote, or a tag cuts in two, and pairs that only look like it. The sentences are those of the publications named beside them.
 * @module tests/services/sources/shared/pdf/join-blocks.test
 */

import { describe, expect, it } from 'vitest';
import {
  joinBlocks,
  LineEnds,
} from '../../../../../src/services/sources/shared/pdf/join-blocks.js';
import type { PageBlock } from '../../../../../src/services/sources/shared/pdf/page-block.js';
import type { TextLine } from '../../../../../src/services/sources/shared/pdf/text-lines.js';
import { block, line, printedText, table } from '../../../../helpers/pdf-blocks.js';

const join = (...blocks: PageBlock[]) => joinBlocks(blocks, new LineEnds(blocks));
const shown = (...blocks: PageBlock[]) =>
  join(...blocks).map((each) => `${each.kind} ${each.page}-${each.lastPage}: ${printedText(each)}`);

/** Whether a paragraph at the foot of page 1 and one at the head of page 2 become one. */
function joined(
  last: string,
  next: string,
  given: { last?: Partial<TextLine>; next?: Partial<TextLine> } = {},
): boolean {
  const first = block('paragraph', [line(last, { baseline: 80, ...given.last })]);
  const second = block('paragraph', [line(next, { baseline: 700, ...given.next })], { page: 2 });
  // Another block shows how far the text goes to the right.
  const wide = (page: number) =>
    block('paragraph', [line('A full line.', { baseline: 300 })], { page });
  const blocks = [wide(1), first, second, wide(2)];
  return joinBlocks(blocks, new LineEnds(blocks)).length === 3;
}

describe('a paragraph over a page break', () => {
  it('is one block, with its first page and its last', () => {
    // SP 800-38D, pages 1 and 2.
    const [whole, ...rest] = join(
      block('paragraph', ['a hash function that is defined over a']),
      block('paragraph', ['binary Galois field.', 'It is short.'], { page: 2 }),
    );
    expect(rest).toEqual([]);
    expect(whole).toMatchObject({ lastPage: 2, page: 1 });
    expect(whole && printedText(whole)).toBe(
      'a hash function that is defined over a\nbinary Galois field.\nIt is short.',
    );
  });

  it.each([
    ['a small letter', 'binary field'],
    ['a digit', '256 bits long'],
    ['a bracket', '(see Section 2)'],
    ['a quotation mark', '“shall” means'],
  ])('goes on with %s', (_, next) => {
    expect(joined('a function defined over the', next)).toBe(true);
  });

  it.each(['.', ':', ';', '?', '!', ')', ']', '”'])('has ended when it ends with "%s"', (mark) => {
    expect(joined(`a function defined over the${mark}`, 'binary field')).toBe(false);
  });

  it('goes on with a capital only behind a word that no sentence ends with', () => {
    // FIPS 186-5, pages 44 and 45.
    expect(joined('using the procedure in', 'Appendix A.4.1 or an equivalent process')).toBe(true);
    expect(joined('as specified in Section', 'A.3.1 of this standard')).toBe(true);
    expect(joined('using the known procedure', 'Appendix A.4.1 or another')).toBe(false);
    // SP 800-57 Part 1, page 128, where a new sentence follows a table.
    expect(joined('replaced by the use of', 'In a system of this kind')).toBe(false);
    expect(joined('the item is complete; and', 'Keys are destroyed')).toBe(false);
    expect(joined('as it is shown in', 'Figure 3: The key states')).toBe(false);
  });

  it('does not go on with a new item, or with the number of the page', () => {
    // FIPS 186-5, page 78: "4. firstseed".
    expect(joined('a function defined over the', '4. firstseed is set')).toBe(false);
    expect(joined('a function defined over the', '• the key')).toBe(false);
    expect(joined('a function defined over the', '45')).toBe(false);
  });

  it('needs a last line that reaches the right edge, with no text behind it', () => {
    // The text of the page ends at 540, and four fifths of that are 432.
    expect(joined('a function defined over the', 'binary field', { last: { end: 432 } })).toBe(
      true,
    );
    expect(joined('a function defined over the', 'binary field', { last: { end: 431 } })).toBe(
      false,
    );
    const behind = [
      block('paragraph', [line('(4.1)', { baseline: 80.4, start: 500 })]),
      block('paragraph', [line('a function over the', { baseline: 80, end: 440 })]),
      block('paragraph', [line('binary field', { baseline: 700 })], { page: 2 }),
    ];
    expect(join(...behind)).toHaveLength(3);
  });

  it('needs a next line in the same column, or one that is full', () => {
    const next = { end: 300, start: 75 };
    expect(joined('a function defined over the', 'binary field', { next })).toBe(true);
    expect(joined('a function defined over the', 'k = 2', { next: { end: 300, start: 76 } })).toBe(
      false,
    );
    expect(joined('a function defined over the', 'binary field', { next: { start: 200 } })).toBe(
      true,
    );
  });

  it('needs text of one size, words, and the very next page', () => {
    expect(joined('a function defined over the', 'binary field', { next: { size: 11.4 } })).toBe(
      false,
    );
    expect(joined('9f86d081884c7d65 9a2feaa0c55ad015', 'a3bf4f1b2b0b822c')).toBe(false);
    const apart = [
      block('paragraph', ['a function defined over the']),
      block('paragraph', ['binary field'], { page: 3 }),
    ];
    expect(join(...apart)).toHaveLength(2);
  });

  it('goes on behind a footnote and a drawing, which come after it', () => {
    expect(
      shown(
        block('paragraph', ['a function defined over the']),
        block('note', ['See the other volume.'], { marker: '1' }),
        block('figure', ['K0']),
        block('paragraph', ['binary field.'], { page: 2 }),
      ),
    ).toEqual([
      'paragraph 1-2: a function defined over the\nbinary field.',
      'note 1-1: See the other volume.',
      'figure 1-1: K0',
    ]);
  });

  it('does not go on behind a heading', () => {
    const blocks = [
      block('paragraph', ['a function defined over the']),
      block('heading', ['Fields']),
      block('paragraph', ['binary field.'], { page: 2 }),
    ];
    expect(join(...blocks)).toHaveLength(3);
  });
});

describe('an item over a page break', () => {
  const first = block('list_item', ['a function defined over the'], { marker: '1.', start: 72 });

  it('goes on with the item that has no mark on the next page', () => {
    const rest = block('list_item', ['binary field.'], { isUnmarked: true, page: 2, start: 72 });
    expect(shown(first, rest)).toEqual([
      'list_item 1-2: a function defined over the\nbinary field.',
    ]);
  });

  it('does not take in a new item, also where no item of the list has a mark', () => {
    const marked = block('list_item', ['binary field.'], { marker: '2.', page: 2, start: 72 });
    expect(join(first, marked)).toHaveLength(2);
    // FIPS 140-2, page 28.
    const unmarked = { isUnmarked: true, start: 72 };
    const last = block('list_item', ['a function defined over the'], unmarked);
    const next = block('list_item', ['binary field.'], { ...unmarked, page: 2 });
    expect(join(last, next)).toHaveLength(2);
  });
});

describe('two blocks on one page', () => {
  const pair = (
    next: Partial<TextLine>,
    text = 'as specified here.',
    kind: 'list_item' | 'paragraph' = 'paragraph',
  ) =>
    join(
      block('list_item', [line('7. Applicability to all agencies', { baseline: 500 })], {
        marker: '7.',
      }),
      block(kind, [line(text, { baseline: 486, ...next })]),
    ).length === 1;

  it('are one when the second goes on in the next line with a small letter', () => {
    // FIPS 140-2, page 4.
    expect(pair({})).toBe(true);
    expect(pair({}, 'As specified here.')).toBe(false);
    expect(pair({}, '10 agencies')).toBe(false);
    expect(pair({}, 'as specified here.', 'list_item')).toBe(false);
    // Lines are 14 points apart. One and a half lines, 19.2 points, is a gap.
    expect(pair({ baseline: 481 })).toBe(true);
    expect(pair({ baseline: 480 })).toBe(false);
    expect(pair({ baseline: 520 })).toBe(false);
  });

  it('are one when the second goes on in the same line, directly behind the first', () => {
    const beside = (start: number) =>
      join(
        block('paragraph', [line('modules', { baseline: 500, end: 120 })]),
        block('paragraph', [line('validated to', { baseline: 501, end: 300, start })]),
      ).length === 1;
    expect(beside(144)).toBe(true);
    expect(beside(145)).toBe(false);
  });
});

describe('footnotes', () => {
  it('go on with one that has no number at the head of the next page', () => {
    const first = block('note', ['See the volume that is used with'], { marker: '3' });
    const rest = (marker?: string) =>
      block('note', ['this one.'], { page: 2, ...(marker && { marker }) });
    const text = block('paragraph', ['Text of the page.'], { page: 2 });
    expect(shown(first, text, rest())).toEqual([
      'note 1-2: See the volume that is used with\nthis one.',
      'paragraph 2-2: Text of the page.',
    ]);
    expect(join(first, text, rest('4'))).toHaveLength(3);
  });
});

describe('tables', () => {
  const head = [
    ['Term', 'Meaning'],
    ['Key', 'A secret that'],
  ];

  it('go on over a page break when both trees have the same number of rows', () => {
    const [whole, ...rest] = join(
      table(head, { headerRows: 1, rowsInTree: 4 }),
      block('note', ['See the other volume.']),
      table([['Bit', '0 or 1.']], { from: 2, headerRows: 1, page: 2, rowsInTree: 4 }),
      table([['Hash', 'A digest.']], { from: 3, headerRows: 1, page: 3, rowsInTree: 4 }),
    );
    expect(rest.map(({ kind }) => kind)).toEqual(['note']);
    expect(whole).toMatchObject({ headerRows: 1, lastPage: 3, page: 1 });
    expect(whole && printedText(whole)).toBe(
      'Term|Meaning\nKey|A secret that\nBit|0 or 1.\nHash|A digest.',
    );
  });

  it('make one row of the two halves that a page break divides', () => {
    const [whole] = join(
      table(head, { rowsInTree: 3 }),
      table(
        [
          ['', 'two share.'],
          ['Bit', '0 or 1.'],
        ],
        { from: 1, page: 2, rowsInTree: 3 },
      ),
    );
    expect(whole && printedText(whole)).toBe(
      'Term|Meaning\nKey|A secret that two share.\nBit|0 or 1.',
    );
  });

  it('are two when the number of rows, the pages, or the order says so', () => {
    const next = (given: Parameters<typeof table>[1]) =>
      join(
        table(head, { rowsInTree: 4 }),
        table([['Bit', '0 or 1.']], { from: 2, page: 2, rowsInTree: 4, ...given }),
      ).length;
    expect(next({})).toBe(1);
    expect(next({ rowsInTree: 5 })).toBe(2);
    expect(next({ page: 3 })).toBe(2);
    expect(next({ page: 1 })).toBe(2);
    expect(next({ from: 0 })).toBe(2);
    expect(join(table([['a', 'b']]), table([['c', 'd']], { page: 2 }))).toHaveLength(2);
  });

  it('are left as they were given', () => {
    const first = table(head, { rowsInTree: 3 });
    const text = block('paragraph', ['a function defined over the']);
    const blocks = [first, table([['Bit', '0']], { from: 2, page: 2, rowsInTree: 3 }), text];
    join(...blocks, block('paragraph', ['binary field.'], { page: 2 }));
    expect(first.rows).toHaveLength(2);
    expect(text.lines).toHaveLength(1);
  });
});
