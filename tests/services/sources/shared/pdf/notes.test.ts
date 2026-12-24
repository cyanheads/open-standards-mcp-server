/**
 * @fileoverview Footnotes behind the blocks that refer to them, and raised numbers that are no marks. The texts are those of the publications named beside them.
 * @module tests/services/sources/shared/pdf/notes.test
 */

import { describe, expect, it } from 'vitest';
import { placeNotes } from '../../../../../src/services/sources/shared/pdf/notes.js';
import type { PageBlock } from '../../../../../src/services/sources/shared/pdf/page-block.js';
import type { TextLine } from '../../../../../src/services/sources/shared/pdf/text-lines.js';
import { block, line, printedText } from '../../../../helpers/pdf-blocks.js';

/** A line in which `{…}` holds a raised number, as `linesOf()` gives it. */
function raised(text: string, given: Partial<TextLine> = {}): TextLine {
  const marks = [...text.matchAll(/\{(\^?)([^}]+)\}/g)];
  return line(text.replace(/[{}]/g, ''), {
    ...given,
    raised: marks.map(([whole, sign = '', number = ''], i) => {
      const start = (marks[i]?.index ?? 0) - 2 * i;
      return { end: start + whole.length - 2, number: number.replace(sign, ''), start };
    }),
  });
}
const text = (...lines: string[]) =>
  block(
    'paragraph',
    lines.map((each, i) => raised(each, { baseline: 600 - 14 * i })),
  );
const note = (marker: string | undefined, words = `Note ${marker}.`) =>
  block('note', [line(words, { baseline: 90, size: 9 })], marker === undefined ? {} : { marker });
/** A paragraph that begins with its raised number, as FIPS 203 has its footnotes. */
const untagged = (number: string, size = 9) =>
  block('paragraph', [raised(`{${number}}Note ${number}.`, { baseline: 90, size })]);

const place = (...blocks: PageBlock[]) =>
  placeNotes(blocks).map((each) =>
    [
      each.kind,
      ...(each.kind !== 'table' && each.marker ? [each.marker] : []),
      printedText(each),
    ].join(' | '),
  );

describe('placeNotes', () => {
  it('puts each footnote behind the block with its mark, and takes the mark out of the text', () => {
    // SP 800-34 Rev. 1 has its footnotes first in the tree.
    expect(
      place(
        note('2'),
        note('1'),
        text('is fixed.{2} The input'),
        text('a word{1}, and more'),
        text('Rest'),
      ),
    ).toEqual([
      'paragraph | is fixed. The input',
      'note | 2 | Note 2.',
      'paragraph | a word, and more',
      'note | 1 | Note 1.',
      'paragraph | Rest',
    ]);
  });

  it('puts a footnote whose mark is nowhere at the end of the page', () => {
    expect(place(note('4'), text('Text'), text('Rest'))).toEqual([
      'paragraph | Text',
      'paragraph | Rest',
      'note | 4 | Note 4.',
    ]);
  });

  it('keeps a further paragraph of a footnote with it', () => {
    expect(place(text('One{1}'), text('Two'), note('1'), note(undefined, 'And more.'))).toEqual([
      'paragraph | One',
      'note | 1 | Note 1.',
      'note | And more.',
      'paragraph | Two',
    ]);
  });

  it.each([
    ['a word', 'the key{9} is', 'the key is'],
    ['an end mark', 'is fixed.{9}', 'is fixed.'],
    ['a bracket, when it is the only one', '(see Section 2){9} and', '(see Section 2) and'],
    ['the number of a document', 'as in SP 800-53{9} and', 'as in SP 800-53 and'],
    ['a year', 'the Act of 2002{9} and', 'the Act of 2002 and'],
    ['FIPS 140', 'as in FIPS 140{9} and', 'as in FIPS 140 and'],
  ])('takes a raised number after %s for a mark', (_, given, expected) => {
    expect(place(text(given), text('Rest'), note('9'))).toEqual([
      `paragraph | ${expected}`,
      'note | 9 | Note 9.',
      'paragraph | Rest',
    ]);
  });

  it.each([
    ['a plain number', 'is 10{^9} bits'],
    ['a single letter', 'is k{^9} bits'],
  ])('leaves an exponent after %s, though the page has a footnote of that number', (_, given) => {
    expect(place(text(given), text('Rest'), note('9'))).toEqual([
      `paragraph | ${given.replace(/[{}]/g, '')}`,
      'paragraph | Rest',
      'note | 9 | Note 9.',
    ]);
  });

  it('takes a number of ten or more after a single letter for a mark, and a smaller one for an exponent', () => {
    expect(place(text('the prime p{^15} of'), note('15'))[0]).toBe('paragraph | the prime p of');
    expect(place(text('the prime p{^9} of'), note('9'))[0]).toBe('paragraph | the prime p^9 of');
  });

  it('takes none of two that are both unsure, and every one that is sure', () => {
    expect(place(text('(a){8} and (b){8}'), note('8'))).toEqual([
      'paragraph | (a)8 and (b)8',
      'note | 8 | Note 8.',
    ]);
    // The first place that is sure has the footnote.
    expect(place(text('(a){8}'), text('word{8}'), text('other{8}'), note('8'))).toEqual([
      'paragraph | (a)8',
      'paragraph | word',
      'note | 8 | Note 8.',
      'paragraph | other',
    ]);
  });

  it('leaves a raised number that no footnote of the page has', () => {
    expect(place(text('is fixed.{3} The'), note('4'))[0]).toBe('paragraph | is fixed.3 The');
    expect(place(text('is fixed.{3} The'))).toEqual(['paragraph | is fixed.3 The']);
  });

  it('takes several marks at one place together, and only when all of them have a footnote', () => {
    expect(place(text('modules{7, 8} are'), note('7'), note('8'))).toEqual([
      'paragraph | modules are',
      'note | 7 | Note 7.',
      'note | 8 | Note 8.',
    ]);
    expect(place(text('modules{7, 8} are'), note('7'))[0]).toBe('paragraph | modules7, 8 are');
  });

  it('makes a footnote of a small paragraph with a raised number that the page has as a mark', () => {
    expect(place(text('a key pair{1} is'), text('Rest'), untagged('1'))).toEqual([
      'paragraph | a key pair is',
      'note | 1 | Note 1.',
      'paragraph | Rest',
    ]);
    // Without a mark on the page, or in the size of the text, it stays what it is.
    expect(place(text('a key pair is'), untagged('1'))).toEqual([
      'paragraph | a key pair is',
      'paragraph | 1Note 1.',
    ]);
    expect(place(text('a key pair{1} is'), untagged('1', 12))).toEqual([
      'paragraph | a key pair1 is',
      'paragraph | 1Note 1.',
    ]);
  });

  it('finds a mark that is a paragraph of its own above a line', () => {
    // SP 800-82 Rev. 3, page 198.
    const base = line('see the volume of', { baseline: 600, end: 400 });
    const lone = (given: Partial<TextLine>) =>
      block('paragraph', [line('3', { baseline: 605, end: 404, size: 7, start: 400, ...given })]);
    const at = (given: Partial<TextLine> = {}) =>
      place(
        block('paragraph', [base]),
        lone(given),
        block('paragraph', [line('Rest', { baseline: 500 })]),
        note('3'),
      );
    expect(at()).toEqual([
      'paragraph | see the volume of',
      'note | 3 | Note 3.',
      'paragraph | Rest',
    ]);
    const apart = [
      'paragraph | see the volume of',
      'paragraph | 3',
      'paragraph | Rest',
      'note | 3 | Note 3.',
    ];
    // In full size, on the line, a line higher, and far to the right.
    expect([
      at({ size: 12 }),
      at({ baseline: 600 }),
      at({ baseline: 614 }),
      at({ start: 500 }),
    ]).toEqual([apart, apart, apart, apart]);
  });

  it('takes marks out of the cells of a table', () => {
    const cells = [[raised('FIPS 140-3{8}')], [raised('the module{9}')]];
    const given: PageBlock = {
      headerRows: 0,
      kind: 'table',
      lastPage: 1,
      page: 1,
      rows: [{ cells, index: 0 }],
      rowsInTree: 1,
    };
    expect(place(given, note('8'), note('9'), text('Rest'))).toEqual([
      'table | FIPS 140-3|the module',
      'note | 8 | Note 8.',
      'note | 9 | Note 9.',
      'paragraph | Rest',
    ]);
  });

  it('gives a page without footnotes back unchanged', () => {
    const blocks = [text('is 10{^9} bits'), text('Rest')];
    expect(placeNotes(blocks)).toEqual(blocks);
  });
});
