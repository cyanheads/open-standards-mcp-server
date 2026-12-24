/**
 * @fileoverview The rows of a page without tags, how their fonts look, and which rows are headers and footers. The usual row has text of 12 points.
 * @module tests/services/sources/shared/pdf/page-rows.test
 */

import type { PDFPageProxy } from 'unpdf/pdfjs';
import { describe, expect, it } from 'vitest';
import {
  lineOf,
  type PageRow,
  type PageRows,
  piecesOf,
  readFontStyles,
  rowsOf,
  toRow,
  withoutFurniture,
} from '../../../../../src/services/sources/shared/pdf/page-rows.js';
import type { TextRun } from '../../../../../src/services/sources/shared/pdf/text-lines.js';
import { run } from '../../../../helpers/pdf-blocks.js';
import { pageOf, row, STYLES, textsOf } from '../../../../helpers/pdf-rows.js';

/** A page as far as `readFontStyles()` uses it. As in PDF.js, its fonts are known after its drawing is read. */
function fontPage(fonts: Record<string, unknown>) {
  let isRead = false;
  return {
    commonObjs: { get: (id: string) => fonts[id], has: (id: string) => isRead && id in fonts },
    getOperatorList: () => {
      isRead = true;
      return Promise.resolve();
    },
  } as unknown as PDFPageProxy;
}

/** How a font with this name looks: `bold`, `mono`, `ornament`, or a list of them. */
async function look(font: unknown): Promise<string> {
  const styles = await readFontStyles(fontPage({ g_d0_f1: font }), [
    run('Text', 72, 400, { font: 'g_d0_f1' }),
  ]);
  const { isBold, isMono, isOrnament } = styles.get('g_d0_f1') ?? {};
  return [isBold && 'bold', isMono && 'mono', isOrnament && 'ornament'].filter(Boolean).join(' ');
}

describe('readFontStyles', () => {
  // The fonts of OASIS's and SAML's files, by the names they have there.
  it.each([
    ['CAAAAA+Arial-BoldMT', 'bold'],
    ['ABCDEF+Arial,BoldItalic', 'bold'],
    ['ABCDEF+Arial-Black', 'bold'],
    ['ABCDEF+NimbusRomNo9L-Medi', 'bold'],
    ['ABCDEF+NimbusRomNo9L-MediItal', 'bold'],
    ['ABCDEF+CourierNewPS-BoldMT', 'bold mono'],
    ['CourierNewPSMT', 'mono'],
    ['ABCDEF+CMTT9', 'mono'],
    ['ABCDEF+LucidaConsole', 'mono'],
    ['ABCDEF+ZapfDingbats', 'ornament'],
    ['Wingdings-Regular', 'ornament'],
    ['ABCDEF+ArialMT', ''],
    ['ABCDEF+HelveticaNeue-Medium', ''],
    ['ABCDEF+TTE1806A88t00', ''],
  ])('reads %s as "%s"', async (name, expected) => {
    expect(await look({ name })).toBe(expected);
  });

  it('takes the word of the file for letters of one width, whatever the name', async () => {
    // Cumberland, the Courier of StarOffice, is in XACML's privacy profile.
    expect(await look({ isMonospace: true, name: 'CAAAAA+Cumberland' })).toBe('mono');
    expect(await look({ isMonospace: false, name: 'CAAAAA+Cumberland' })).toBe('');
  });

  it('says nothing of a font that PDF.js has no name for', async () => {
    expect(await look(undefined)).toBe('');
    expect(await look(null)).toBe('');
    expect(await look({ name: 7 })).toBe('');
    const styles = await readFontStyles(fontPage({}), [run('Text', 72, 400, { font: 'absent' })]);
    expect([...styles]).toEqual([['absent', { isBold: false, isMono: false, isOrnament: false }]]);
  });
});

describe('the widths of the letters', () => {
  const widthsOf = async (font: Record<string, unknown>) => {
    const styles = await readFontStyles(fontPage({ g_d0_f1: { name: 'ArialMT', ...font } }), [
      run('Text', 72, 400, { font: 'g_d0_f1' }),
    ]);
    return styles.get('g_d0_f1')?.widths;
  };

  it('are those of the font, unless its codes are its own', async () => {
    expect(await widthsOf({ composite: false, widths: [278, 556] })).toEqual([278, 556]);
    expect(await widthsOf({ composite: true, widths: [278, 556] })).toBeUndefined();
    expect(await widthsOf({ widths: 'none' })).toBeUndefined();
  });
});

/** The texts of the rows that some pieces make. */
const rowTexts = (...runs: TextRun[]) => textsOf(rowsOf(runs, STYLES));

describe('rowsOf', () => {
  it('reads rows from the top and pieces from the left, in whatever order the page draws them', () => {
    const runs = [
      run('below', 72, 386),
      run('right', 120, 400),
      run('left', 72, 400),
      run(' ', 200, 420),
      run('above', 72, 414),
    ];
    expect(rowTexts(...runs)).toEqual(['above', 'left right', 'below']);
    expect(rowTexts(...runs.toReversed())).toEqual(['above', 'left right', 'below']);
  });

  it('puts pieces into one row up to a third of their size apart', () => {
    // 0.35 of 12 points is 4.2.
    expect(rowTexts(run('A', 72, 400), run('B', 90, 395.9))).toEqual(['A B']);
    expect(rowTexts(run('A', 72, 400), run('B', 90, 395.7))).toEqual(['A', 'B']);
  });

  it('measures that by the larger of the two sizes', () => {
    const large = { size: 20 };
    const small = { size: 18 };
    expect(rowTexts(run('A', 72, 400, large), run('B', 90, 393.5, small))).toEqual(['A B']);
    expect(rowTexts(run('A', 72, 400, small), run('B', 90, 393.5, large))).toEqual(['A B']);
    expect(rowTexts(run('A', 72, 400, small), run('B', 90, 393.5, small))).toEqual(['A', 'B']);
  });

  it('measures from the highest piece, so that labels on a slope are no row', () => {
    const slope = [run('A', 72, 400), run('B', 90, 396.5), run('C', 108, 393)];
    expect(rowTexts(...slope)).toEqual(['A B', 'C']);
  });

  it('puts an exponent into the row it stands above', () => {
    // AMQP 1.0, page 28: "Integer in the range −(2^15) to 2^15 - 1 inclusive."
    const small = { size: 7 };
    expect(
      rowTexts(
        run('−(2', 154.7, 632.7, { size: 10, width: 17 }),
        run('15', 171.7, 636.3, { ...small, width: 7.8 }),
        run(') to 2', 179.9, 632.7, { size: 10, width: 23 }),
        run('15', 203, 636.3, { ...small, width: 7.8 }),
        run('- 1', 213, 632.7, { size: 10, width: 12 }),
      ),
    ).toEqual(['−(2^15) to 2^15 - 1']);
  });

  const text = run('Some text of a row', 72, 400);
  /** Whether a mark of a size goes into a row of 12 points that stands from 72 to 180 at 400. */
  const isMark = (baseline: number, start: number, size = 6) =>
    rowsOf([text, run('12', start, baseline, { size })], STYLES).length === 1;

  it('takes for a mark only what is small enough, near enough, and beside the row', () => {
    // Under 0.85 of the size.
    expect([10.1, 10.3].map((size) => isMark(406, 90, size))).toEqual([true, false]);
    // Up to 0.6 of the size above or below.
    expect([407, 393].map((baseline) => isMark(baseline, 90))).toEqual([true, true]);
    expect([407.5, 392.5].map((baseline) => isMark(baseline, 90))).toEqual([false, false]);
    // Up to three letters' height to the left or the right. The mark is 6 points wide.
    expect([37, 209].map((start) => isMark(406, start))).toEqual([true, true]);
    expect([35, 211].map((start) => isMark(406, start))).toEqual([false, false]);
  });

  it('gives a mark between two rows to the nearer one', () => {
    const rows = [run('Upper row', 72, 400), run('Lower row', 72, 388)];
    const withMark = (baseline: number) =>
      rowsOf([...rows, run('2', 127, baseline, { size: 6 })], STYLES).map(
        ({ runs }) => runs.length,
      );
    expect(withMark(394.2)).toEqual([2, 1]);
    expect(withMark(393.8)).toEqual([1, 2]);
  });

  it('puts several marks into one row, and those of each row into that one', () => {
    const mark = { size: 6, width: 6 };
    const rows = rowsOf(
      [
        run('x', 72, 400, { width: 6 }),
        run('2', 78, 406, mark),
        run('i', 78, 394, mark),
        run('+ y', 90, 400, { width: 18 }),
        run('z', 72, 370, { width: 6 }),
        run('3', 78, 376, mark),
      ],
      STYLES,
    );
    expect(rows.map(({ runs }) => runs.map(({ text }) => text).sort())).toEqual([
      ['+ y', '2', 'i', 'x'],
      ['3', 'z'],
    ]);
    expect(rows.map(({ baseline, size }) => [baseline, size])).toEqual([
      [400, 12],
      [370, 12],
    ]);
  });

  // The exponent of an exponent stays in the row of the text below both.
  it('keeps the exponent of an exponent', () => {
    // 2 to the power of 2 to the power of n, as TeX sets it in 10, 7, and 5 points.
    const rows = rowsOf(
      [
        run('2', 72, 400, { size: 10, width: 5 }),
        run('2', 77, 403.6, { size: 7, width: 4 }),
        run('n', 81, 406.4, { size: 5, width: 3 }),
      ],
      STYLES,
    );
    expect(rows.flatMap(({ runs }) => runs.map((each) => each.text))).toEqual(['2', '2', 'n']);
  });

  it('takes a longer text for a mark when less than half of it stands under the row', () => {
    // The row ends at 180. "index" is 15 points wide.
    const under = (start: number) => rowTexts(text, run('index', start, 395, { size: 6 }));
    expect(under(173)).toHaveLength(1);
    expect(under(172)).toHaveLength(2);
    // A short one can stand anywhere under it.
    expect(rowTexts(text, run('max', 100, 395, { size: 6 }))).toHaveLength(1);
  });

  // A footer is no mark of the text above it, so each is a row.
  it('keeps a footer apart from a line of text that runs into it', () => {
    // WebCGM 2.0, page 73, where the text goes down to 31.7 points and the footer stands at 26.
    const footer = { font: 'f1', size: 8 };
    expect(
      rowTexts(
        run('Defines the visibility for the picture', 8.2, 31.7, { size: 10.3, width: 264 }),
        run('webcgm-v2.0.pdf', 36, 26, { ...footer, width: 61 }),
        run('webcgm', 275.7, 31.7, { size: 10.3, width: 37 }),
        run('element of this XCF.', 315.6, 31.7, { size: 10.3, width: 270 }),
        run('1 January 2007', 520.9, 26, { ...footer, width: 55 }),
      ),
    ).toEqual([
      'Defines the visibility for the picture webcgm element of this XCF.',
      'webcgm-v2.0.pdf 1 January 2007',
    ]);
  });
});

describe('toRow', () => {
  it('has the size and the height of most of its characters', () => {
    const runs = [run('No', 72, 404, { size: 20 }), run('running text', 100, 400)];
    expect(toRow(runs, STYLES)).toMatchObject({ baseline: 400, size: 12, start: 72, end: 172 });
    // Blanks say nothing of the size.
    const blank = run(' '.repeat(40), 92, 404, { size: 20 });
    expect(toRow([...runs, blank], STYLES)).toMatchObject({ baseline: 400, size: 12, end: 172 });
  });

  it('goes as far to the right as any of its pieces', () => {
    const runs = [run('wide', 72, 400, { width: 200 }), run('over it', 100, 400, { width: 42 })];
    expect(toRow(runs, STYLES).end).toBe(272);
  });

  it('begins at its first letter, and keeps the blank before it', () => {
    const made = toRow([run('Text', 90, 400), run(' ', 60, 400, { width: 3 })], STYLES);
    expect(made.start).toBe(90);
    expect(made.runs.map(({ start }) => start)).toEqual([60, 90]);
  });

  it('is bold or typewritten only as a whole, blanks aside', () => {
    const looks = (...fonts: string[]) => {
      const runs = fonts.map((font, i) => run('Text', 72 + i * 30, 400, { font }));
      const blank = run(' ', 60, 400, { width: 3 });
      const { isBold, isMono } = toRow([...runs, blank], STYLES);
      return { isBold, isMono };
    };
    expect(looks('bold', 'bold')).toEqual({ isBold: true, isMono: false });
    expect(looks('bold', 'f1')).toEqual({ isBold: false, isMono: false });
    expect(looks('mono', 'mono')).toEqual({ isBold: false, isMono: true });
    expect(looks('mono', 'f1')).toEqual({ isBold: false, isMono: false });
  });
});

describe('lineOf', () => {
  it('reads an index that stands far from its letter last', () => {
    // 0.6 of the size is as far as a piece can stand from its line.
    const runs = [run('Integer x', 72, 400), run('below', 132, 392, { size: 6 })];
    const line = lineOf(toRow(runs, STYLES));
    expect(line).toMatchObject({ baseline: 400, start: 72, text: 'Integer x below' });
    expect(line.end).toBe(147);
  });

  it('has no text for a row of blanks', () => {
    expect(lineOf(toRow([], STYLES)).text).toBe('');
  });
});

describe('piecesOf', () => {
  const pieces = (made: PageRow) => piecesOf(made).map((runs) => runs.map(({ text }) => text));

  it('parts a row at a gap of more than one and a half letters', () => {
    // "Name" ends at 96, and 1.5 times 12 is 18.
    expect(
      pieces(
        row(
          [
            ['Name', 72],
            ['Type', 114],
          ],
          400,
        ),
      ),
    ).toEqual([['Name', 'Type']]);
    expect(
      pieces(
        row(
          [
            ['Name', 72],
            ['Type', 114.5],
          ],
          400,
        ),
      ),
    ).toEqual([['Name'], ['Type']]);
  });

  it('takes a blank as wide as the gap for the gap', () => {
    const blank = run(' ', 96, 400, { width: 60 });
    const made = toRow([run('Name', 72, 400), blank, run('Type', 156, 400)], STYLES);
    expect(pieces(made)).toEqual([['Name'], ['Type']]);
  });

  it('measures from the piece that goes furthest', () => {
    const wide = run('wide', 72, 400, { width: 100 });
    const made = toRow([wide, run('a', 80, 400), run('next', 180, 400)], STYLES);
    expect(pieces(made)).toEqual([['wide', 'a', 'next']]);
  });
});

/** Pages with one row each, made by `text` from the page's number, at a height. */
const repeated = (
  count: number,
  text: (page: number) => Parameters<typeof row>[0],
  height: number | ((page: number) => number),
  given: Partial<PageRow> = {},
): PageRows[] =>
  Array.from({ length: count }, (_, i) => {
    const at = typeof height === 'number' ? height : height(i + 1);
    return pageOf([row(text(i + 1), at, given)], i + 1);
  });

/** On how many of the pages a row is left. */
const left = (pages: readonly PageRows[]) =>
  withoutFurniture(pages).flatMap(({ rows }) => rows).length;

describe('withoutFurniture', () => {
  it('leaves out a footer with its page number, and keeps the text above it', () => {
    // WebCGM 2.0. The pages have 206 of them.
    const pages = [5, 30, 31].map((page) =>
      pageOf(
        [
          row(`Text of page ${page}`, 400),
          row(
            [
              ['webcgm-v2.0.pdf', 36],
              ['1 January 2007', 521],
            ],
            26,
            { size: 8 },
          ),
          row(`Copyright © 2007 OASIS Open. Page ${page} of 206`, 18, { size: 8 }),
        ],
        page,
      ),
    );
    expect(withoutFurniture(pages).map(({ page, rows }) => [page, ...textsOf(rows)])).toEqual([
      [5, 'Text of page 5'],
      [30, 'Text of page 30'],
      [31, 'Text of page 31'],
    ]);
  });

  it('looks within an inch of the upper edge, and an inch and a quarter of the lower one', () => {
    const header = () => 'The same words';
    expect([721, 720].map((height) => left(repeated(3, header, height)))).toEqual([0, 3]);
    expect([89, 90].map((height) => left(repeated(3, header, height)))).toEqual([0, 3]);
    // The page can begin elsewhere than at 0.
    const shifted = repeated(3, header, 189).map((page) => ({
      ...page,
      edges: { bottom: 100, top: 892 },
    }));
    expect(left(shifted)).toBe(0);
  });

  it('wants three pages, and one in twenty of a long document', () => {
    const header = () => 'The same words';
    expect([2, 3].map((count) => left(repeated(count, header, 750)))).toEqual([2, 0]);
    const long = (count: number) => [
      ...repeated(count, header, 750),
      ...repeated(100 - count, (page) => 'a'.repeat(page), 750),
    ];
    expect(
      withoutFurniture(long(5))
        .slice(0, 5)
        .flatMap(({ rows }) => rows),
    ).toEqual([]);
    expect(
      withoutFurniture(long(4))
        .slice(0, 4)
        .flatMap(({ rows }) => rows),
    ).toHaveLength(4);
  });

  it('wants one height, give or take a few points', () => {
    const header = () => 'The same words';
    // Heights count in steps of 3 points, and the next step is the same height.
    expect(left(repeated(3, header, (page) => [751, 753, 750][page - 1] ?? 0))).toBe(0);
    expect(left(repeated(3, header, (page) => 730 + page * 10))).toBe(3);
    expect(left(repeated(3, header, (page) => (page === 3 ? 758 : 751)))).toBe(3);
  });

  it('passes over numbers, small Roman ones, and spaces', () => {
    expect(left(repeated(3, (page) => `${page * 7}`, 40))).toBe(0);
    expect(left(repeated(3, (page) => ['iii', 'iv', 'v'][page - 1] ?? '', 40))).toBe(0);
    expect(left(repeated(3, (page) => ['Page 1', 'Page  12', 'Pa ge 3'][page - 1] ?? '', 40))).toBe(
      0,
    );
    expect(left(repeated(3, (page) => ['One', 'Two', 'Three'][page - 1] ?? '', 40))).toBe(3);
  });

  it('knows a header by its first part when the title of a section follows it', () => {
    // AMQP 1.0, pages 28, 32, and 117. "PART 1. TYPES" would be another first part.
    const titles = ['2.1 Transport', '2.3 Framing', '2.6 Links'];
    const header = (first: string) => (page: number) =>
      [
        [first, 58],
        [titles[page - 1] ?? '', 480],
      ] as const;
    expect(left(repeated(3, header('PART 2. TRANSPORT'), 763.6))).toBe(0);
    // A short first part, such as a number, says too little.
    expect(left(repeated(3, header('2.'), 763.6))).toBe(3);
    // Without a gap behind it, it is the beginning of a sentence.
    expect(left(repeated(3, (page) => `The part ${titles[page - 1]}`, 763.6))).toBe(3);
  });

  it('looks outside the margins only at what is no running text, on at least half of the pages', () => {
    // The lines of OASIS's documents have numbers, and its footers have none.
    const footer = (page: number) => `Copyright © OASIS Open. Page ${page}`;
    const isDrawn = { isDrawn: true };
    expect(left(repeated(4, footer, 100, isDrawn))).toBe(0);
    expect(left(repeated(4, footer, 100))).toBe(4);
    const half = (count: number) => [
      ...repeated(count, footer, 100, isDrawn),
      ...repeated(10 - count, (page) => 'a'.repeat(page), 100, isDrawn),
    ];
    expect([4, 5].map((count) => left(half(count)))).toEqual([10, 5]);
    // The same words in running text don't count.
    expect(left([...repeated(2, footer, 100, isDrawn), ...repeated(2, footer, 100)])).toBe(4);
  });

  it('knows a header that few pages have by its place, where half of all pages have one', () => {
    // DITA 1.0: "Chapter 5. Body elements 53" stands on a page or two, as high as the footers of the others.
    const chapter = (page: number) => `Chapter ${'x'.repeat(page)}`;
    const mixed = (repeats: number, others: number, height = 37) => [
      ...repeated(repeats, () => 'DITA Language Specification', 37),
      ...repeated(others, chapter, height),
    ];
    expect(left(mixed(3, 3))).toBe(0);
    expect(left(mixed(3, 4))).toBe(4);
    expect(left(mixed(2, 1))).toBe(3);
    // At another height it is text, and so is anything outside the margins.
    expect(left(mixed(3, 3, 60))).toBe(3);
    const drawnOnes = repeated(3, () => 'Page', 300, { isDrawn: true });
    expect(left([...drawnOnes, ...repeated(1, chapter, 300)])).toBe(1);
  });

  it('keeps the rest of the page as it is', () => {
    const [page] = repeated(1, () => 'Text', 400);
    expect(withoutFurniture(page ? [page] : [])).toEqual([page]);
    expect(withoutFurniture([])).toEqual([]);
  });

  // "in the style of one specific parameter value, from the" is in no footer, and stays.
  it('keeps a line of text that stands at the height of the footer', () => {
    // WebCGM 2.0, page 180.
    const footer = [
      run('webcgm-v2.0.pdf', 36, 26, { size: 8 }),
      run('1 January 2007', 521, 26, { size: 8 }),
    ];
    const text = run('in the style of one specific parameter value, from the', 137.4, 28.4, {
      size: 8.9,
    });
    const pages = [footer, footer, [...footer, text]].map((runs, i) =>
      pageOf(rowsOf(runs, STYLES), i + 1),
    );
    expect(withoutFurniture(pages).map(({ rows }) => textsOf(rows).join(' '))).toEqual([
      '',
      '',
      expect.stringContaining(text.text),
    ]);
  });

  /** What is left on the last of three pages with a footer, of the row in which it has something else. */
  const beside = (footer: TextRun, other: TextRun) => {
    const pages = [[footer], [footer], [footer, other]].map((runs, i) =>
      pageOf(rowsOf(runs, STYLES), i + 1),
    );
    return withoutFurniture(pages)[2]?.rows ?? [];
  };

  it('has no mark of the footer in that line', () => {
    const footer = run('WebCGM', 36, 26, { size: 8 });
    expect(beside(footer, run('TM', 76, 29, { size: 5 }))).toEqual([]);
    expect(textsOf(beside(footer, run('Text', 90, 28.5, { size: 8 })))).toEqual(['Text']);
  });

  it('keeps how that line looks', () => {
    const mono = { font: 'mono', size: 8 };
    const [line] = beside(run('schema.xsd', 36, 26, mono), run('</element>', 120, 28.5, mono));
    expect(line).toMatchObject({ isBold: false, isMono: true });
  });

  it('leaves out what is left when that is a footer, too', () => {
    const [name, place] = [run('saml-core', 72, 26), run('Page', 300, 28)];
    const pages = [
      ...[1, 2, 3].map((page) => pageOf([row('Page', 28)], page)),
      ...[4, 5, 6].map((page) => pageOf([row('saml-core', 26)], page)),
      pageOf(rowsOf([name, place], STYLES), 7),
    ];
    expect(withoutFurniture(pages).flatMap(({ rows }) => textsOf(rows))).toEqual([]);
  });
});
