/**
 * @fileoverview Tables that go on over a page break, and words that a narrow column divides: pages of six OASIS standards, read whole, and tables made here for each condition.
 * @module tests/services/sources/shared/pdf/joined-tables.test
 */

import { describe, expect, it } from 'vitest';
import { OASIS_LAYOUT } from '../../../../../src/services/sources/oasis/pdf.js';
import type { PageText } from '../../../../../src/services/sources/shared/pdf/furniture.js';
import {
  joinTables,
  mendWords,
} from '../../../../../src/services/sources/shared/pdf/joined-tables.js';
import type {
  PageBlock,
  TableBlock,
} from '../../../../../src/services/sources/shared/pdf/page-block.js';
import { block, line, table } from '../../../../helpers/pdf-blocks.js';
import { readTablePages, shownRows, wordChanges } from '../../../../helpers/table-pages.js';

const isTable = (each: PageBlock): each is TableBlock => each.kind === 'table';

/** A table as its number of names and rows, and each row behind its place in the whole table. */
const shown = ({ headerRows, rows, rowsInTree }: TableBlock) => ({
  headerRows,
  rows: rows.map(({ cells, index }) => `${index}: ${shownRows([cells])[0]}`),
  rowsInTree,
});

const FOOTERS = [/^ *Copyright © OASIS.*$/gm, /^ *\S+-os .*200\d$/gm];
/** The numbers of the lines, in the left margin. */
const NUMBERS = /^[ \f]*\d{2,4}(?= |$)/gm;

/** Reads an excerpt whose footers stand below a height, in points. */
const read = async (
  path: string,
  foot: number,
  leftOut: readonly RegExp[] = [...FOOTERS, NUMBERS],
) => {
  const pages = await readTablePages(path, OASIS_LAYOUT, foot);
  return {
    changes: wordChanges(path, pages, leftOut),
    pages,
    tables: pages.map(({ blocks }) => blocks.filter(isTable).map(shown)),
  };
};

describe('XACML 2.0 Core', () => {
  it('has a table on pages 95 and 96', async () => {
    const { changes, tables } = await read('xacml-2.0-core-conformance.pdf', 70);
    const [[above], [below]] = [tables[0] ?? [], tables[1] ?? []];
    expect([above?.headerRows, above?.rows.length, above?.rowsInTree]).toEqual([1, 26, 26]);
    expect(above?.rows.slice(0, 2)).toEqual([
      '0: Element name | M/O',
      '1: xacml-context:Action | M',
    ]);
    expect([below?.headerRows, below?.rows.length, below?.rowsInTree]).toEqual([0, 32, 26]);
    expect(below?.rows[0]).toBe('26: xacml:CombinerParameters | O');
    expect(below?.rows.at(-1)).toBe('57: xacml:XPathVersion | O');
    // The next page begins with a table of its own, and others follow it.
    expect(tables[2]?.map(({ headerRows, rows }) => [headerRows, rows[0]])).toEqual([
      [1, '0: Algorithm | M/O'],
      [1, '0: Identifier | M/O'],
      [1, '0: Identifier | M/O'],
    ]);
    expect(changes).toEqual({ added: [], lost: [] });
  });

  it('loses no word of the pages with its other tables', async () => {
    const { changes, tables } = await read('xacml-2.0-core.pdf', 70);
    expect(tables.map((each) => each.length)).toEqual([3, 1, 1, 1]);
    expect(changes).toEqual({ added: [], lost: [] });
  });
});

describe('the ebXML Registry Information Model 3.0', async () => {
  const { changes, pages, tables } = await read('regrep-rim-3.0.pdf', 50);

  it('has a table on pages 18 and 19, with no line above its second part', () => {
    const [above, below] = [tables[0]?.[1], tables[1]?.[0]];
    expect(above?.rows[0]).toBe('0: Data Type | XML / Schema / Data Type | Description | Length');
    expect(above?.rows).toHaveLength(12);
    expect(below).toMatchObject({ headerRows: 0, rowsInTree: 12 });
    expect(below?.rows).toHaveLength(8);
    expect(below?.rows[1]).toBe('13: URI | anyURI | Used for URL and URN values | 256 characters');
    // The table below it has other columns.
    expect(tables[1]?.[1]).toMatchObject({ headerRows: 1, rowsInTree: 2 });
  });

  it('has a table on pages 33 and 34, with nothing but the names on the first', () => {
    expect([tables[3]?.at(-1), tables[4]?.[0]]).toEqual([
      {
        headerRows: 1,
        rows: ['0: Attribute | Data Type | Required | Default / Value | Specified By | Mutable'],
        rowsInTree: 2,
      },
      {
        headerRows: 0,
        rows: [
          '1: isInternal | Boolean | Yes |  | Client | No',
          '2: nodeType | ObjectRef | Yes |  | Client | No',
        ],
        rowsInTree: 2,
      },
    ]);
  });

  it('has a name on page 26 that a narrow column divides', () => {
    const cells = pages[2]?.blocks.filter(isTable)[0]?.rows.map((each) => each.cells);
    const [name, type] = [cells?.[1]?.[0], cells?.[3]?.[3]];
    expect(name?.map(({ text, tight }) => [text.trim(), tight])).toEqual([
      ['contentVersionI', true],
      ['nfo', undefined],
    ]);
    // "application/octet-stream" stands nowhere else on these pages.
    expect(type?.map(({ text, tight }) => [text.trim(), tight])).toEqual([
      ['application/o', undefined],
      ['ctet-stream', undefined],
    ]);
  });

  it('loses no word but the bullets of a list', () => {
    expect(changes).toEqual({
      added: ['contentVersionInfo'],
      lost: ['contentVersionI', 'nfo', 'o', 'o', 'o'],
    });
  });

  it('has every word of a table whose last row is on the next page', async () => {
    const divided = await read('regrep-rim-3.0-divided.pdf', 50);
    expect(divided.changes).toEqual({ added: [], lost: [] });
  });
});

describe('a row that a page break divides', () => {
  const readSecurity = () =>
    read('wss-soap-1.1.pdf', 160, [
      /^ *Copyright © OASIS.*$/gm,
      /^ *WSS: SOAP Message Security.*2006$/gm,
      NUMBERS,
    ]);

  it('goes on below the names of the columns: WS-ResourceLifetime 1.2, page 29', async () => {
    const { tables } = await read('wsrf-resource-lifetime-1.2.pdf', 90, [...FOOTERS, NUMBERS]);
    expect(tables[0]?.[0]?.rows.at(-1)).toMatch(/^10: wd-09 .*Acknowledgements section per Ian’s$/);
    expect(tables[1]?.[0]?.rows[0]).toBe('10:  |  |  | mail');
  });

  it('goes on with one cell alone: WS-Security 1.1, page 32', async () => {
    const { tables } = await readSecurity();
    expect(tables[0]?.[0]?.rows.at(-1)).toMatch(/^2: http.*representation/);
    expect(tables[1]?.[0]?.rows[0]).toMatch(/^2: {2}\| raw octets which would be/);
  });

  it('loses no word all the same', async () => {
    const lifetime = await read('wsrf-resource-lifetime-1.2.pdf', 90, [...FOOTERS, NUMBERS]);
    // The names of the columns that page 29 has again.
    expect(lifetime.changes).toEqual({ added: [], lost: ['Rev', 'Date', 'By', 'Whom', 'What'] });
    const security = await readSecurity();
    expect(security.changes).toEqual({ added: [], lost: [] });
  });
});

describe('WS-BaseFaults 1.2, pages 13 and 14', async () => {
  const { changes, tables } = await read('wsrf-base-faults-1.2.pdf', 90, FOOTERS);

  // The second page has them again, which shows what they are.
  it('has a table whose names are not bold', () => {
    expect(tables[0]?.[0]).toMatchObject({ headerRows: 1 });
    expect(tables[0]?.[0]?.rows[0]).toBe('0: Rev | Date | By Whom | What');
    expect(tables[1]?.[0]?.rows.at(-1)).toMatch(/: pr-02\.a \| 2005-11-17 \| Lily Liu \| Accept/);
    expect(changes.added).toEqual([]);
  });

  it('has them once', () => {
    expect(tables[1]?.[0]?.rows[0]).toMatch(/^12: wd-09 /);
  });
});

describe('pages with tables of every kind', () => {
  it.each([
    ['webcgm-2.1.pdf', 0, []],
    ['webcgm-2.1-joined.pdf', 0, []],
    ['saml-profiles-2.0.pdf', 50, [...FOOTERS, NUMBERS]],
    ['dita-1.0-langspec.pdf', 40, [/^ *1$/gm, /^ *Chapter 1\. Topic elements +3$/gm]],
  ])('lose no word: %s', async (path, foot, leftOut) => {
    expect((await read(path, foot, leftOut)).changes).toEqual({ added: [], lost: [] });
  });

  it('lose the names that a page has again: SAML 2.0 Conformance', async () => {
    const { changes, tables } = await read('saml-conformance-2.0.pdf', 50);
    expect(changes).toEqual({ added: [], lost: ['Profile', 'Message', 'Flows', 'Binding'] });
    expect(tables.map(([each]) => [each?.headerRows, each?.rows[0]])).toEqual([
      [1, '0: Profile | Message Flows | Binding'],
      [0, '27: Authorization Decision / Query | <AuthZDecisionQuery>, / <Response> | SOAP'],
      [1, '0: Feature | IdP | IdP Lite | SP | SP Lite | ECP'],
    ]);
  });

  it('lose no word of a table in another: ebXML Registry Services 3.0', async () => {
    expect((await read('regrep-rs-3.0.pdf', 50)).changes.lost).toEqual([]);
  });
});

const NAMES = ['Name', 'Use'];

/** Joins the tables of some pages, each a list of blocks. */
function joined(...pages: readonly (readonly PageBlock[])[]) {
  const texts = pages.map(
    (blocks, i): PageText => ({
      artifacts: [],
      blocks: [...blocks],
      edges: { bottom: 0, top: 792 },
      page: i + 1,
    }),
  );
  joinTables(texts);
  return texts.map(({ blocks }) => blocks.filter(isTable).map(shown));
}

describe('a table that begins with the names of the one before it', () => {
  it('goes on with it, without the names', () => {
    const [[above], [below]] = joined(
      [table([NAMES, ['id', 'required'], ['class', 'optional']], { headerRows: 1 })],
      [table([NAMES, ['type', 'required'], ['lang', 'optional']], { headerRows: 1 })],
    ) as [TableRows, TableRows];
    expect(above).toEqual({
      headerRows: 1,
      rows: ['0: Name | Use', '1: id | required', '2: class | optional'],
      rowsInTree: 3,
    });
    expect(below).toEqual({
      headerRows: 0,
      rows: ['3: type | required', '4: lang | optional'],
      rowsInTree: 3,
    });
  });

  it('can have names in two rows', () => {
    const part = (name: string) =>
      table([['Attribute', 'Value'], NAMES, [name, 'x']], { headerRows: 2 });
    expect(joined([part('a')], [part('b')]).flat()).toEqual([
      { headerRows: 2, rows: ['0: Attribute | Value', '1: Name | Use', '2: a | x'], rowsInTree: 3 },
      { headerRows: 0, rows: ['3: b | x'], rowsInTree: 3 },
    ]);
  });

  it('goes on with the row that the page break divides', () => {
    const [, [below]] = joined(
      [table([NAMES, ['id', 'an address that']], { headerRows: 1 })],
      [table([NAMES, ['', 'goes on'], ['lang', 'optional']], { headerRows: 1 })],
    ) as [TableRows, TableRows];
    expect(below?.rows).toEqual(['1:  | goes on', '2: lang | optional']);
  });

  it('knows them again when they are not bold, on every page', () => {
    const columns = [200, 300];
    const part = (name: string) => table([NAMES, [name, 'x']], { columns });
    expect(joined([part('a')], [part('b')], [part('c')]).flat()).toEqual([
      { headerRows: 1, rows: ['0: Name | Use', '1: a | x'], rowsInTree: 2 },
      { headerRows: 0, rows: ['2: b | x'], rowsInTree: 2 },
      { headerRows: 0, rows: ['3: c | x'], rowsInTree: 2 },
    ]);
    // A text in one cell alone says too little.
    const single = (name: string) =>
      table(
        [
          ['Note', ''],
          [name, 'x'],
        ],
        { columns },
      );
    expect(joined([single('a')], [single('b')])[1]?.[0]?.rows).toEqual(['2: Note | ', '3: b | x']);
    // Without borders nothing shows that the columns are the same.
    const plain = (name: string) => table([NAMES, [name, 'x']]);
    expect(joined([plain('a')], [plain('b')])[1]?.[0]).toMatchObject({ headerRows: 0 });
    expect(joined([plain('a')], [plain('b')])[1]?.[0]?.rows).toHaveLength(2);
  });

  it('goes on over as many pages as it has', () => {
    const part = (name: string) =>
      table([NAMES, [name, 'x'], [`${name}2`, 'x']], { headerRows: 1 });
    expect(joined([part('a')], [part('b')], [part('c')], [part('d')]).flat()).toEqual([
      { headerRows: 1, rows: ['0: Name | Use', '1: a | x', '2: a2 | x'], rowsInTree: 3 },
      { headerRows: 0, rows: ['3: b | x', '4: b2 | x'], rowsInTree: 3 },
      { headerRows: 0, rows: ['5: c | x', '6: c2 | x'], rowsInTree: 3 },
      { headerRows: 0, rows: ['7: d | x', '8: d2 | x'], rowsInTree: 3 },
    ]);
  });

  it('is another one when a name differs', () => {
    const above = table([NAMES, ['id', 'x']], { headerRows: 1 });
    const other = [
      ['Name', 'Type'],
      ['id', 'x'],
    ];
    expect(joined([above], [table(other, { headerRows: 1 })])[1]).toEqual([
      { headerRows: 1, rows: ['0: Name | Type', '1: id | x'], rowsInTree: 2 },
    ]);
    // The same words in other cells are other names.
    const [, second] = joined(
      [
        table(
          [
            ['Name of', 'it'],
            ['id', 'x'],
          ],
          { headerRows: 1 },
        ),
      ],
      [
        table(
          [
            ['Name', 'of it'],
            ['id', 'x'],
          ],
          { headerRows: 1 },
        ),
      ],
    );
    expect(second?.[0]?.headerRows).toBe(1);
  });

  it('is another one when neither has names, nor borders', () => {
    const rows = [
      ['id', 'x'],
      ['class', 'y'],
    ];
    expect(joined([table(rows)], [table(rows)])[1]).toEqual([
      { headerRows: 0, rows: ['0: id | x', '1: class | y'], rowsInTree: 2 },
    ]);
  });

  it('is another one when anything is between them', () => {
    const part = () => table([NAMES, ['id', 'x']], { headerRows: 1 });
    const text = block('paragraph', ['Text.']);
    const places = (...pages: PageBlock[][]) =>
      joined(...pages).flatMap((tables) => tables.map(({ rows }) => rows.length));
    expect(places([part()], [part()])).toEqual([2, 1]);
    expect(places([part(), text], [part()])).toEqual([2, 2]);
    expect(places([part()], [text, part()])).toEqual([2, 2]);
    expect(places([part()], [], [part()])).toEqual([2, 2]);
    // On one page they are two.
    expect(places([part(), part()])).toEqual([2, 2]);
  });
});

type TableRows = [ReturnType<typeof shown>];

describe('a table with borders and no names', () => {
  const above = (columns: readonly number[]) =>
    table([NAMES, ['id', 'x.']], { columns, headerRows: 1 });
  const next = (columns: readonly number[], headerRows = 0) =>
    table(
      [
        ['type', 'y'],
        ['lang', 'z'],
      ],
      { columns, headerRows },
    );
  const places = (first: TableBlock, second: TableBlock) =>
    joined([first], [second])[1]?.[0]?.rows.map((row) => row.split(':')[0]);

  it('goes on with one whose columns end at the same places', () => {
    expect(places(above([200, 300]), next([200, 300]))).toEqual(['2', '3']);
    expect(places(above([200, 300]), next([202, 298]))).toEqual(['2', '3']);
    expect(places(above([200, 300]), next([200, 302.1]))).toEqual(['0', '1']);
    expect(places(above([200, 300]), next([197.9, 300]))).toEqual(['0', '1']);
    expect(places(above([200, 300, 400]), next([200, 300]))).toEqual(['0', '1']);
    expect(places(above([200]), next([200, 300]))).toEqual(['0', '1']);
  });

  it('is another one when it has names of its own', () => {
    expect(places(above([200, 300]), next([200, 300], 1))).toEqual(['0', '1']);
  });

  it('is another one when the first has no borders', () => {
    expect(places(table([NAMES, ['id', 'x']], { headerRows: 1 }), next([200, 300]))).toEqual([
      '0',
      '1',
    ]);
  });

  it('counts as a table of several rows, also when a part has one', () => {
    const [[first], [second]] = joined(
      [table([NAMES], { columns: [200, 300], headerRows: 1 })],
      [table([['id', 'x']], { columns: [200, 300] })],
    ) as [TableRows, TableRows];
    expect([first.rowsInTree, second.rowsInTree]).toEqual([2, 2]);
  });
});

describe('the first row on a new page', () => {
  /** The place of the row with some texts, below a row with others that has place 1. */
  const placeOf = (above: readonly string[], below: readonly string[]) => {
    const columns = above.map((_, i) => 100 * (i + 1));
    const names = above.map((_, i) => `Name ${i}`);
    const [, second] = joined(
      [table([names, above], { columns, headerRows: 1 })],
      [table([below, above], { columns })],
    );
    return second?.[0]?.rows.map((row) => row.split(':')[0]);
  };

  it('is the rest of the last one when its first cell is empty and a text of that goes on', () => {
    expect(placeOf(['id', 'the name of'], ['', 'the element'])).toEqual(['1', '2']);
    expect(placeOf(['id', 'the name of'], ['class', 'the element'])).toEqual(['2', '3']);
  });

  it.each(['.', ':', ';', '?', '!', ')', ']', '"', '”', '. '])(
    'is another one when the text above it ends with "%s"',
    (mark) => {
      expect(placeOf(['id', `the name${mark}`], ['', 'the element'])).toEqual(['2', '3']);
    },
  );

  it('is compared with the cell above it', () => {
    // Its text is in the third column, where the text above ends, and the second goes on nowhere.
    expect(placeOf(['id', 'the name of', 'an ID.'], ['', '', 'none'])).toEqual(['2', '3']);
    expect(placeOf(['id', 'the name.', 'an ID or'], ['', '', 'none'])).toEqual(['1', '2']);
    expect(placeOf(['id', 'the name of', ''], ['', '', 'none'])).toEqual(['2', '3']);
    // One text that goes on is enough.
    expect(placeOf(['id', 'the name.', 'an ID or'], ['', 'It', 'none'])).toEqual(['1', '2']);
  });

  it('is compared by the last line of that cell', () => {
    const columns = [100, 200];
    const long = (lines: readonly string[]): TableBlock => ({
      ...table([NAMES, ['id', '']], { columns, headerRows: 1 }),
      rows: [
        { cells: NAMES.map((text) => [line(text)]), index: 0 },
        { cells: [[line('id')], lines.map((text) => line(text))], index: 1 },
      ],
    });
    const place = (lines: readonly string[]) =>
      joined([long(lines)], [table([['', 'x']], { columns })])[1]?.[0]?.rows[0];
    expect(place(['It ends.', 'It goes on'])).toBe('1:  | x');
    expect(place(['It goes on', 'and ends.'])).toBe('2:  | x');
  });
});

/** Whether the first of two lines of a cell is mended. The cell is in the first of two columns, which ends at 200, and its text ends at `end`. */
function isMended(
  [first, second]: readonly [string, string],
  {
    columns = [200, 300],
    elsewhere = '',
    end = 195,
  }: { columns?: readonly number[]; elsewhere?: string; end?: number } = {},
) {
  const cell = [line(first, { end }), line(second, { end: 120 })];
  const own: TableBlock = {
    ...table([['', '']], { columns }),
    rows: [{ cells: [cell, [line('text')]], index: 0 }],
  };
  mendWords([own, block('paragraph', [elsewhere])]);
  expect(cell[1]).not.toHaveProperty('tight');
  return cell[0]?.tight === true;
}

describe('a word that a narrow column divides', () => {
  const NAME = ['contentVersionI', 'nfo'] as const;

  it('is one word when the document has it elsewhere', () => {
    expect(isMended(NAME, { elsewhere: 'A contentVersionInfo attribute.' })).toBe(true);
    expect(isMended(NAME, { elsewhere: 'A contentversioninfo attribute.' })).toBe(false);
    expect(isMended(NAME, { elsewhere: 'A contentVersionInfos attribute.' })).toBe(false);
    expect(isMended(NAME)).toBe(false);
  });

  it('is one word when another table has it', () => {
    const other = table([['id', 'contentVersionInfo']]);
    const own = table([['', 'x']], { columns: [200, 300] });
    const cell = [line('contentVersionI', { end: 195 }), line('nfo')];
    own.rows = [{ cells: [[], cell], index: 0 }];
    mendWords([other, { ...own, columns: [80, 200] }]);
    expect(cell[0]?.tight).toBe(true);
    // The border is that of its own column.
    const short = [line('contentVersionI', { end: 195 }), line('nfo')];
    own.rows = [{ cells: [[], short], index: 0 }];
    mendWords([other, { ...own, columns: [200, 400] }]);
    expect(short[0]).not.toHaveProperty('tight');
  });

  it('is one word with the other words of its lines around it', () => {
    const elsewhere = 'The type application/octet-stream is one.';
    expect(isMended(['of application/o', 'ctet-stream or'], { elsewhere })).toBe(true);
    // Its marks are no part of it.
    expect(isMended(['(application/o', 'ctet-stream)'], { elsewhere })).toBe(true);
  });

  it('are two words when the first one alone is what the document has', () => {
    expect(isMended(['Registry', '(all)'], { elsewhere: 'A Registry.' })).toBe(false);
    expect(isMended(['Yes for', 'READs'], { elsewhere: 'READs' })).toBe(false);
  });

  it('fills its line, up to 1.6 letters from the border', () => {
    const elsewhere = 'contentVersionInfo';
    // The size is 12 points.
    expect(isMended(NAME, { elsewhere, end: 181 })).toBe(true);
    expect(isMended(NAME, { elsewhere, end: 180 })).toBe(false);
  });

  it('is one in a table without borders, which are unknown, as it stands', () => {
    const cell = [line('contentVersionI', { end: 195 }), line('nfo')];
    const own = { ...table([['']]), rows: [{ cells: [cell], index: 0 }] };
    mendWords([own, block('paragraph', ['contentVersionInfo'])]);
    expect(cell[0]).not.toHaveProperty('tight');
  });
});

describe('an address that a narrow column divides', () => {
  it('is one when it fills its line', () => {
    // XACML 2.0 Core, page 97, and WS-Security 1.1, page 31.
    expect(
      isMended(['urn:oasis:names:tc:xacml:1.0:policy-combining-algorithm:permit-', 'overrides']),
    ).toBe(true);
    expect(isMended(['http://docs.oasis-', 'open.org/wss/oasis-'])).toBe(true);
    expect(isMended(['http://docs.oasis-', 'open.org/wss/oasis-'], { end: 180 })).toBe(false);
  });

  it('is none behind other words, or when it is as short as a prefix', () => {
    expect(isMended(['see urn:oasis:names:tc', 'the list'])).toBe(false);
    expect(isMended(['xs:string', 'or none'])).toBe(false);
    expect(isMended(['xs:string78', 'or none'])).toBe(true);
  });
});
