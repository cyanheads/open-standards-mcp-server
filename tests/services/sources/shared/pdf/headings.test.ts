/**
 * @fileoverview Where the sections of a document begin: by its outline, or by its contents list and its tags. The titles are those of the publications named beside them.
 * @module tests/services/sources/shared/pdf/headings.test
 */

import { describe, expect, it } from 'vitest';
import { findHeadings } from '../../../../../src/services/sources/shared/pdf/headings.js';
import type { OutlineEntry } from '../../../../../src/services/sources/shared/pdf/outline.js';
import type { PageBlock } from '../../../../../src/services/sources/shared/pdf/page-block.js';
import { block, line, printedText, table } from '../../../../helpers/pdf-blocks.js';

const heading = (text: string, page = 1, given: { baseline?: number; level?: number } = {}) => {
  const { baseline = 500, level = 1 } = given;
  return block('heading', [line(text, { baseline })], { level, page });
};
const text = (words: string, page = 1) =>
  block('paragraph', [line(words, { baseline: 300 })], { page });
const listed = (words: string, page = 1) =>
  block('contents', [line(`${words} ........ 7`)], { page });

/** Four headings far away. An outline of fewer than five entries is no list of sections. */
const OTHERS = ['Alpha', 'Beta', 'Gamma', 'Delta'];
const others = OTHERS.map((title) => heading(title, 90));

/** The sections that an outline finds, but for those of `OTHERS`: the words of the heading, `+` when its block keeps its text, and the title from the outline. */
function byOutline(blocks: readonly PageBlock[], ...entries: OutlineEntry[]): string[] {
  const all = [...blocks, ...others];
  const outline = [...entries, ...OTHERS.map((title) => ({ page: 90, title }))];
  return findHeadings(all, outline)
    .filter(({ page }) => page !== 90)
    .map(({ end, first, level, page, title }) => {
      const words = all
        .slice(first, Math.max(end, first + 1))
        .map(printedText)
        .join(' / ');
      return `${level} p${page} ${words}${end === first ? ' +' : ''}${title === undefined ? '' : ` = ${title}`}`;
    });
}

describe('an outline', () => {
  it('finds a block that equals the title, but for spaces, signs, and case', () => {
    expect(
      byOutline([text('Purpose and scope'), heading('1.  PURPOSE')], {
        page: 1,
        title: '1 Purpose',
      }),
    ).toEqual(['1 p1 1.  PURPOSE']);
  });

  it('finds a title in blocks that follow each other', () => {
    // SP 800-38D: the number is the label of a list. SP 800-34 cuts a title in two.
    const blocks = [
      heading('4.1'),
      heading('Definitions'),
      heading('and Abbreviations'),
      text('Text'),
    ];
    expect(byOutline(blocks, { page: 1, title: '4.1 Definitions and Abbreviations' })).toEqual([
      '1 p1 4.1 / Definitions / and Abbreviations',
    ]);
    const five = ['A', 'B', 'C', 'D', 'E'].map((letter) => heading(letter));
    expect(byOutline(five, { page: 1, title: 'A B C D E' })).toEqual([]);
  });

  it('finds a heading with a number that the title lacks', () => {
    // FIPS 140-2.
    expect(
      byOutline([heading('4.5 Physical Security')], { page: 1, title: 'Physical Security' }),
    ).toEqual(['1 p1 4.5 Physical Security']);
    expect(
      byOutline([text('On Physical Security')], { page: 1, title: 'Physical Security' }),
    ).toEqual([]);
  });

  it('makes no section of a title that stands only in a table', () => {
    const cells = table([
      ['Role', 'Authorized Services'],
      ['…', '…'],
    ]);
    expect(byOutline([cells], { page: 1, title: 'Role' })).toEqual([]);
    expect(byOutline([cells, text('Role of the key')], { page: 1, title: 'Role' })).toEqual([]);
    expect(byOutline([cells, heading('Role')], { page: 1, title: 'Role' })).toEqual(['1 p1 Role']);
  });

  it('begins a section at a paragraph that begins with the title, and leaves it its text', () => {
    // FIPS 140-3.
    const blocks = [text('1. Name of Standard. Security Requirements (FIPS 140-3).')];
    expect(byOutline(blocks, { page: 1, title: '1. Name of Standard' })).toEqual([
      '1 p1 1. Name of Standard. Security Requirements (FIPS 140-3). + = 1. Name of Standard',
    ]);
    expect(
      byOutline([heading('2.4 Loop Syntax and Types')], { page: 1, title: '2.4 Loop Syntax' }),
    ).toEqual(['1 p1 2.4 Loop Syntax and Types']);
  });

  it('looks on the page before and the page after', () => {
    // FIPS 203 § 2.4.3 leads to the page after its heading.
    const title = '2.4.3 Arithmetic With Arrays';
    for (const page of [1, 3]) {
      expect(byOutline([heading(title, page), text('Text', 2)], { page: 2, title })).toEqual([
        `1 p${page} ${title}`,
      ]);
    }
    expect(byOutline([heading(title, 4), text('Text', 2)], { page: 2, title })).toEqual([]);
    // A paragraph there needs a number to be the place.
    const begins = (words: string) =>
      byOutline([text(`${words} is short.`, 1), text('Text', 2)], { page: 2, title: words });
    expect(begins('2.4.3 Arithmetic')).toEqual([
      '1 p1 2.4.3 Arithmetic is short. + = 2.4.3 Arithmetic',
    ]);
    expect(begins('Arithmetic')).toEqual([]);
  });

  it('takes the page it names before the ones beside it', () => {
    const blocks = [heading('Scope', 1), heading('Scope', 2), heading('Scope', 3)];
    expect(byOutline(blocks, { page: 2, title: 'Scope' })).toEqual(['1 p2 Scope']);
  });

  it('uses the heading that stands where the entry leads when its letters are nearly those of the title', () => {
    // FIPS 197 prints "Definitions", and its text layer has no "i" after an "f".
    const near = (baseline: number, words = '2. Defnitions') =>
      byOutline([heading(words, 1, { baseline })], {
        height: 720,
        page: 1,
        title: '2 Definitions',
      });
    expect(near(706)).toEqual(['1 p1 2. Defnitions = 2 Definitions']);
    expect(near(660)).toEqual(['1 p1 2. Defnitions = 2 Definitions']);
    expect([near(659), near(721)]).toEqual([[], []]);
    // The number is enough, or the words without it.
    expect(near(706, '2. Vocabulary')).toEqual(['1 p1 2. Vocabulary = 2 Definitions']);
    expect(near(706, 'Definitions')).toEqual(['1 p1 Definitions = 2 Definitions']);
  });

  it('begins a section there with other words, and leaves the page its text', () => {
    const entry = { height: 720, page: 1, title: 'Cover' };
    expect(byOutline([heading('NIST Special Publication', 1, { baseline: 700 })], entry)).toEqual([
      '1 p1 NIST Special Publication + = Cover',
    ]);
    expect(byOutline([text('NIST Special Publication')], entry)).toEqual([]);
  });

  it('finds a numbered title behind other words, on a page that is one block', () => {
    // SP 800-171 Rev. 3, Appendix A.
    const blocks = [text('NIST SP 800-171r3 May 2024 Appendix A. Acronyms AES Advanced')];
    expect(byOutline(blocks, { page: 1, title: 'Appendix A. Acronyms' })).toEqual([
      '1 p1 NIST SP 800-171r3 May 2024 Appendix A. Acronyms AES Advanced + = Appendix A. Acronyms',
    ]);
    expect(byOutline(blocks, { page: 1, title: 'Acronyms' })).toEqual([]);
  });

  it('takes the title from the outline when the page has spaces inside its words', () => {
    // SP 800-34 Rev. 1.
    const title = '4.2 Activation and Notification Phase';
    expect(
      byOutline([heading('4.2 A ctivation and N otification P hase')], { page: 1, title }),
    ).toEqual([`1 p1 4.2 A ctivation and N otification P hase = ${title}`]);
  });

  it('gives a heading to the entry with its words before one that only comes near', () => {
    const blocks = [
      heading('Purpose', 1, { baseline: 700 }),
      heading('Scope', 1, { baseline: 650 }),
    ];
    expect(
      byOutline(
        blocks,
        { height: 710, page: 1, title: 'Cover' },
        { height: 710, page: 1, title: 'Purpose' },
      ),
    ).toEqual(['1 p1 Purpose', '1 p1 Scope + = Cover']);
  });

  it('has the depth of its entries, without those that no heading has', () => {
    const blocks = [heading('1 Scope'), heading('1.1 Terms'), heading('1.1.1 Keys')];
    const found = byOutline(
      blocks,
      { page: 1, title: 'The Title of the Document' },
      { page: 1, parent: 0, title: '1 Scope' },
      { page: 1, parent: 1, title: '1.1 Terms' },
      { page: 1, parent: 2, title: '1.1.1 Keys' },
    );
    expect(found).toEqual(['1 p1 1 Scope', '2 p1 1.1 Terms', '3 p1 1.1.1 Keys']);
  });

  it('is in the order of the document, whatever its own', () => {
    const found = byOutline(
      [heading('1 Scope'), heading('2 Terms')],
      { page: 1, title: '2 Terms' },
      { page: 1, title: '1 Scope' },
    );
    expect(found).toEqual(['1 p1 1 Scope', '1 p1 2 Terms']);
  });
});

describe('numbered headings that the outline lacks', () => {
  const entry = { page: 1, title: '4.1.4 Card Topology' };

  it('are added when they are deeper in the section that is open', () => {
    // FIPS 201-3, § 4.1.4.1.
    const blocks = [
      heading('4.1.4 Card Topology'),
      heading('4.1.4.1 Mandatory Items'),
      heading('4.1.5 Logical Credentials'),
      heading('Notes'),
      text('4.1.4.2 is not used.'),
    ];
    expect(byOutline(blocks, entry)).toEqual([
      '1 p1 4.1.4 Card Topology',
      '4 p1 4.1.4.1 Mandatory Items',
    ]);
  });

  it('are added when the contents list has them, whatever their tag', () => {
    const blocks = [
      listed('4.1.5 Logical Credentials'),
      listed('4.1.4 Card Topology'),
      heading('4.1.4 Card Topology'),
      text('4.1.5 Logical Credentials'),
      text('4.1.5 Logical Credentials'),
    ];
    expect(byOutline(blocks, entry)).toEqual([
      '1 p1 4.1.4 Card Topology',
      '3 p1 4.1.5 Logical Credentials',
    ]);
  });

  it('are not added when the outline has their number', () => {
    const blocks = [heading('4.1.4 Card Topology'), heading('4.1.4.1 Mandatory Items')];
    const missed = { page: 60, title: '4.1.4.1 Items' };
    expect(byOutline(blocks, entry, missed)).toEqual(['1 p1 4.1.4 Card Topology']);
  });
});

describe('a document without an outline', () => {
  const found = (blocks: readonly PageBlock[], outline: OutlineEntry[] = [], omits = false) =>
    findHeadings(blocks, outline, omits).map(({ end, first, level }) => {
      const words = blocks.slice(first, end).map(printedText).join(' / ');
      return `${level} ${words}`;
    });
  const contents = [
    '1 Purpose',
    '2 Impact Levels',
    '3 Requirements',
    'Appendix A Terms',
    'Table 1 Keys',
  ];

  it('has a section at each heading, and at each text that the contents list names', () => {
    // FIPS 200 tags "4 Security Control Selection" as a paragraph.
    const blocks = [
      heading('Purpose of This Paper'),
      ...contents.map((title) => listed(title)),
      heading('1 Purpose'),
      text('2'),
      text('Impact Levels'),
      text('SECTION 3 REQUIREMENTS'),
      heading('3.1 Lower Down', 1, { level: 2 }),
      text('Terms of use'),
      text('A Terms'),
    ];
    expect(found(blocks)).toEqual([
      '1 1 Purpose',
      '1 2 / Impact Levels',
      '1 SECTION 3 REQUIREMENTS',
      '2 3.1 Lower Down',
      '1 A Terms',
    ]);
  });

  it('has none at a caption, or at a tagged piece of text without a number', () => {
    // SP 800-22 tags pieces of its formulas as headings.
    const blocks = [
      ...contents.map((title) => listed(title)),
      text('Table 1 Keys'),
      heading('x + y'),
    ];
    expect(found(blocks)).toEqual([]);
    // With fewer than five lines there is no list to go by.
    expect(
      found([...contents.slice(0, 4).map((title) => listed(title)), heading('x + y')]),
    ).toEqual(['1 x + y']);
  });

  it('has one section for a numbered title, at its first place', () => {
    const blocks = [
      ...contents.map((title) => listed(title)),
      heading('1 Purpose'),
      text('1 Purpose'),
      heading('1 Purposes of Others'),
    ];
    expect(found(blocks)).toEqual(['1 1 Purpose', '1 1 Purposes of Others']);
  });

  it('goes by an outline from five entries on', () => {
    const blocks = [heading('Tagged'), text('Named')];
    const entry = { page: 1, title: 'Named' };
    const nowhere = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ page: 9, title: `Nowhere ${'abcd'[i]}` }));
    expect(found(blocks, [entry, ...nowhere(3)])).toEqual(['1 Tagged']);
    expect(found(blocks, [entry, ...nowhere(4)])).toEqual(['1 Named']);
  });

  it('has the usual parts that no list names only when it is asked to', () => {
    const blocks = [
      heading('Notices'),
      ...contents.map((title) => listed(title)),
      heading('1 Purpose'),
      heading('A. Acknowledgments'),
      heading('x + y'),
      text('Notices'),
    ];
    expect(found(blocks)).toEqual(['1 1 Purpose']);
    expect(found(blocks, [], true).slice(0, 2)).toEqual(['1 Notices', '1 1 Purpose']);
    const outline = ['1 Purpose', 'Nowhere', 'Neither', 'Never', 'None'].map((title) => ({
      page: 1,
      title,
    }));
    expect(found(blocks, outline)).toEqual(['1 1 Purpose']);
    expect(found(blocks, outline, true)).toEqual([
      '1 Notices',
      '1 1 Purpose',
      '1 A. Acknowledgments',
    ]);
  });

  // `findHeadings()` promises such a heading also when neither the outline nor the contents list has it.
  it('has a usual part behind the contents list when it is asked to', () => {
    const blocks = [
      ...contents.map((title) => listed(title)),
      heading('1 Purpose'),
      heading('A. Acknowledgments'),
    ];
    expect(found(blocks, [], true)).toEqual(['1 1 Purpose', '1 A. Acknowledgments']);
  });
});
