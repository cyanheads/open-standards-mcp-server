/**
 * @fileoverview The tables with borders of pages of XACML 2.0 and the ebXML Registry, read from their lines and the places of their text, and tables made here for the limits and for cells that go over several fields. The usual table made here has columns of 100 points from 100, and rows of 20 points down from 700.
 * @module tests/services/sources/shared/pdf/ruled-table.test
 */

import { describe, expect, it } from 'vitest';
import type { PageRules, Rule } from '../../../../../src/services/sources/shared/pdf/page-rules.js';
import {
  findRuledTables,
  type RuledTable,
} from '../../../../../src/services/sources/shared/pdf/ruled-table.js';
import type { TextRun } from '../../../../../src/services/sources/shared/pdf/text-lines.js';
import { run } from '../../../../helpers/pdf-blocks.js';
import { STYLES } from '../../../../helpers/pdf-rows.js';
import { shownRows, tablePages } from '../../../../helpers/table-pages.js';

const shown = ({ rows }: RuledTable) => shownRows(rows);

const words = (runs: Iterable<TextRun>) =>
  [...runs]
    .map(({ text }) => text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The tables of each page of an excerpt, and the text that is in none of them. */
async function pagesOf(path: string) {
  const pages = await tablePages(path);
  return pages.map(({ rules, runs, styles }) => {
    const tables = findRuledTables(rules, runs, styles);
    const rest = runs.filter((each) => tables.every((table) => !table.runs.has(each)));
    return { rest: words(rest), rules, tables };
  });
}

const places = ({ bottom, columns, top }: RuledTable) =>
  [top, bottom, ...columns].map((place) => Math.round(place));

describe('XACML 2.0 Core, pages 83 to 86', async () => {
  const pages = await pagesOf('xacml-2.0-core.pdf');
  const tables = pages.flatMap((page) => page.tables);

  it('has six tables, each below the one before it', () => {
    expect(pages.map((page) => page.tables.length)).toEqual([3, 1, 1, 1]);
    expect(tables.map(({ headerRows }) => headerRows)).toEqual([1, 1, 1, 1, 1, 1]);
    // As pdfplumber measures the same borders, to the point.
    expect(pages[0]?.tables.map(places)).toEqual([
      [720, 466, 187, 267, 346, 428, 513],
      [394, 303, 309, 434],
      [184, 82, 309, 434],
    ]);
  });

  it('has a line around every cell of the first', () => {
    const [table] = tables;
    expect(table && shown(table)).toEqual([
      'Subjects value | Resources / value | Actions value | Environments / value | Target value',
      '“Match” | “Match” | “Match” | “Match” | “Match”',
      '“No match” | “Match” or “No / match” | “Match” or “No / match” | “Match” or “No / match” | “No match”',
      '“Match” or “No / match” | “No match” | “Match” or “No / match” | “Match” or “No / match” | “No match”',
      '“Match” or “No / match” | “Match” or “No / match” | “No match” | “Match” or “No / match” | “No match”',
      '“Match” or “No / match” | “Match” or “No / match” | “Match” or “No / match” | “No match” | “No match”',
      "“Indeterminate” | Don't care | Don't care | Don't care | “Indeterminate”",
      "Don't care | “Indeterminate” | Don't care | Don't care | “Indeterminate”",
      "Don't care | Don't care | “Indeterminate” | Don't care | “Indeterminate”",
      "Don't care | Don't care | Don't care | “Indeterminate” | “Indeterminate”",
    ]);
  });

  it('has no line between the rows of the others', () => {
    // Three lines go across the page: above and below the names of the columns, and at the end.
    const table = tables[4];
    const { across = [] } = pages[2]?.rules ?? {};
    const heights = new Set(across.map(({ at }) => Math.round(at / 3)));
    expect(heights.size).toBe(3);
    expect(table && shown(table)).toEqual([
      'Target | Rule values | Policy Value',
      '“Match” | At least one rule / value is its Effect | Specified by the rule- / combining algorithm',
      '“Match” | All rule values / are / “NotApplicable” | “NotApplicable”',
      '“Match” | At least one rule / value is / “Indeterminate” | Specified by the rule- / combining algorithm',
      '“No-match” | Don’t care | “NotApplicable”',
      '“Indeterminate” | Don’t care | “Indeterminate”',
    ]);
    expect([1, 2, 3, 5].map((at) => tables[at] && shown(tables[at]))).toEqual([
      [
        '<Subject> values | <Subjects> Value',
        'At least one “Match” | “Match”',
        'None matches and at / least one “Indeterminate” | “Indeterminate”',
        'All “No match” | “No match”',
      ],
      [
        '<SubjectMatch> / values | <Subject> Value',
        'All “True” | “Match”',
        'No “False” and at least / one “Indeterminate” | “Indeterminate”',
        'At least one “False” | “No match”',
      ],
      [
        'Target | Condition | Rule Value',
        '“Match” | “True” | Effect',
        '“Match” | “False” | “NotApplicable”',
        '“Match” | “Indeterminate” | “Indeterminate”',
        '“No-match” | Don’t care | “NotApplicable”',
        '“Indeterminate” | Don’t care | “Indeterminate”',
      ],
      [
        'Target | Policy values | Policy Set Value',
        '“Match” | At least one policy / value is its / Decision | Specified by the policy- / combining algorithm',
        '“Match” | All policy values / are / “NotApplicable” | “NotApplicable”',
        '“Match” | At least one policy / value is / “Indeterminate” | Specified by the policy- / combining algorithm',
        '“No-match” | Don’t care | “NotApplicable”',
        '“Indeterminate” | Don’t care | “Indeterminate”',
      ],
    ]);
  });

  it('keeps the text around the tables out of them', () => {
    const [first, second] = pages;
    expect(first?.rest).toContain('Page 83 of 141 Table 1 - Target match table 3439 The subjects');
    // The caption of the last table is on the next page.
    expect(first?.rest).toMatch(/match 3448 tables are analogous\. 3449 3450 3451$/);
    expect(second?.rest).toContain('Table 4. 3472 Table 4 - Rule truth table 3473 If the target');
  });
});

describe('XACML 2.0 Core, pages 95 to 97', async () => {
  const pages = await pagesOf('xacml-2.0-core-conformance.pdf');

  it('has a table that a page break divides', () => {
    const [[above], [below]] = [pages[0]?.tables ?? [], pages[1]?.tables ?? []];
    const [first, second] = [above ? shown(above) : [], below ? shown(below) : []];
    expect([first.length, above?.headerRows]).toEqual([26, 1]);
    expect(first.slice(0, 3)).toEqual([
      'Element name | M/O',
      'xacml-context:Action | M',
      'xacml-context:Attribute | M',
    ]);
    expect(first.at(-1)).toBe('xacml:AttributeValue | M');
    expect([second.length, below?.headerRows]).toEqual([32, 0]);
    expect(second[0]).toBe('xacml:CombinerParameters | O');
    expect(second.at(-1)).toBe('xacml:XPathVersion | O');
    expect(below?.columns).toHaveLength(2);
    expect(below?.columns[0]).toBeCloseTo(above?.columns[0] ?? 0, 1);
  });

  it('has a list in a frame, which is no table', () => {
    expect(pages[1]?.tables).toHaveLength(1);
    expect(pages[1]?.rest).toMatch(
      /reserved by XACML\. 3882 Identifier urn:oasis:names:tc:xacml:2\.0 (?:urn:\S+ ){10}urn:oasis:names:tc:xacml:1\.0:status 10\.2\.3\. Algorithms 3883/,
    );
  });

  it('has names divided at the end of a line', () => {
    const [table, ...others] = pages[2]?.tables ?? [];
    const rows = table ? shown(table) : [];
    expect(rows).toHaveLength(12);
    expect(rows[4]).toBe(
      'urn:oasis:names:tc:xacml:1.0:policy-combining-algorithm:permit- / overrides | M',
    );
    expect(others.map(shown)).toEqual([
      [
        'Identifier | M/O',
        'urn:oasis:names:tc:xacml:1.0:status:missing-attribute | M',
        'urn:oasis:names:tc:xacml:1.0:status:ok | M',
        'urn:oasis:names:tc:xacml:1.0:status:processing-error | M',
        'urn:oasis:names:tc:xacml:1.0:status:syntax-error | M',
      ],
      [
        'Identifier | M/O',
        'urn:oasis:names:tc:xacml:1.0:environment:current-time | M',
        'urn:oasis:names:tc:xacml:1.0:environment:current-date | M',
        'urn:oasis:names:tc:xacml:1.0:environment:current-dateTime | M',
      ],
    ]);
  });
});

describe('XACML 2.0 Core, pages 17 and 18', async () => {
  const pages = await pagesOf('xacml-2.0-core-drawings.pdf');

  it('has drawings of boxes and arrows, which are no tables', () => {
    expect(pages.map(({ rules }) => (rules?.across.length ?? 0) > 100)).toEqual([true, true]);
    expect(pages.map(({ tables }) => tables)).toEqual([[], []]);
  });
});

describe('the ebXML Registry Information Model 3.0', async () => {
  const pages = await pagesOf('regrep-rim-3.0.pdf');
  const tableOn = (page: number, at = 0) => {
    const table = pages[page]?.tables[at];
    return table ? { headerRows: table.headerRows, rows: shown(table) } : undefined;
  };

  it('has two tables on page 18, the second of them open at its end', () => {
    expect(pages.map(({ tables }) => tables.length)).toEqual([2, 2, 1, 1, 2]);
    expect(tableOn(0)).toEqual({
      headerRows: 1,
      rows: [
        'Column | Description',
        'Attribute | The name of the attribute',
        'Data Type | The data type for the attribute',
        'Required | Specifies whether the attribute is required to be specified',
        'Default Value | Specifies the default value in case the attribute is omitted',
        'Specified By | Indicates whether the attribute is specified by the client or specified by the / registry. In some cases it may be both.',
        'Mutable | Specifies whether an attribute may be changed once it has been set to a / certain value',
      ],
    });
    expect(tableOn(0, 1)).toEqual({
      headerRows: 1,
      rows: [
        'Data Type | XML / Schema / Data Type | Description | Length',
        'Boolean | boolean | Used for a true or false value | ',
        'String4 | string | Used for 4 character long strings | 4 characters',
        'String8 | string | Used for 8 character long strings | 8 characters',
        'String16 | string | Used for 16 character long strings | 16 characters',
        'String32 | string | Used for 32 character long strings | 32 characters',
        'String | string | Used for unbounded Strings | unbounded',
        'ShortName | string | A short text string | 64 characters',
        'Language | language | A string that identifies a local / language. Values MUST be natural / language identifiers as defined by / [RFC 3066] | 32 character',
        'LongName | string | A long text string | 256 characters',
        'FreeFormText | string | A very long text string for free-form / text | 1024 characters',
        'UUID | anyURI | A URI of the form urn:uuid:<uuid> / where <uuid> MUST be a DCE 128 / Bit Universally unique Id. | 64 characters',
      ],
    });
  });

  it('goes on with it on page 19, where no line is above it', () => {
    const [table] = pages[1]?.tables ?? [];
    const { across = [] } = pages[1]?.rules ?? {};
    expect(across.filter(({ at }) => Math.abs(at - (table?.top ?? 0)) < 5)).toEqual([]);
    expect(tableOn(1)).toEqual({
      headerRows: 0,
      rows: [
        'ObjectRef | referenceURI | In XML Schema the referenceURI / attribute value is a URI that / references an ObjectRef within the / XML document. If no such ObjectRef / exists in the XML document then the / value implicitly references a / RegistryObject by the value of its id / attribute within the registry. | 64 characters',
        'URI | anyURI | Used for URL and URN values | 256 characters',
        'URN | anyURI | Must be a valid URN | 256 characters',
        'Integer | integer | Used for integer values | 4 bytes',
        'DateTime | dateTime | Used for a timestamp value such as / Date | ',
        'Set | sequence | As defined by OCL. An unordered / Collection in which an object can / occur only once. | ',
        'Bag | sequence | As defined by OCL. An unordered / Collection in which the same object / can occur multiple times. | ',
        'Sequence | sequence | As defined by OCL. An ordered / Collection in which the same object / can occur multiple times. | ',
      ],
    });
    // The first columns of both parts end at the same places.
    expect(table?.columns).toEqual(pages[0]?.tables[1]?.columns);
  });

  it('has words on page 26 that a narrow column divides', () => {
    expect(tableOn(2)).toEqual({
      headerRows: 1,
      rows: [
        'Attribute | Data Type | Required | Default / Value | Specified / By | Mutable',
        'contentVersionI / nfo | VersionInfo | Yes for / READs, No / for / WRITEs. |  | Registry | No',
        'isOpaque | Boolean | No | false | Client | No',
        'mimeType | LongName | No | application/o / ctet-stream | Client | No',
      ],
    });
  });

  it('has the names of a table at the end of page 33, and its rows on page 34', () => {
    const names = 'Attribute | Data Type | Required | Default / Value | Specified By | Mutable';
    expect(tableOn(3)).toEqual({ headerRows: 1, rows: [names] });
    expect(tableOn(4)).toEqual({
      headerRows: 0,
      rows: [
        'isInternal | Boolean | Yes |  | Client | No',
        'nodeType | ObjectRef | Yes |  | Client | No',
      ],
    });
    expect(tableOn(4, 1)).toEqual({
      headerRows: 1,
      rows: [
        names,
        'parent | ObjectRef | No |  | Client | No',
        'code | LongName | No |  | Client | No',
        'path | String | No |  | Registry | No',
      ],
    });
  });
});

describe('the ebXML Registry Information Model 3.0, pages 40 and 41', async () => {
  const [first, second] = await pagesOf('regrep-rim-3.0-divided.pdf');

  it('has a table whose last row is on the next page', () => {
    expect(first?.tables.map(shown)).toEqual([
      [
        'Attribute | Data Type | Required | Default / Value | Specified / By | Mutable',
        'addresses | Set of PostalAddress | No |  | Client | Yes',
        'emailAddresses | Set of EmailAddress | No |  | Client | Yes',
        'parent | ObjectRef | No |  | Client | Yes',
        'primaryContact | ObjectRef | No |  | Client | No',
      ],
    ]);
  });

  it('goes on with it when the only line across is below that row', () => {
    expect(second?.tables.map(shown)).toEqual([
      ['telephoneNumbers | Set of / TelephoneNumber | No |  | Client | Yes'],
    ]);
  });
});

describe('the ebXML Registry Services 3.0, page 47', async () => {
  const [page] = await pagesOf('regrep-rs-3.0.pdf');
  const [outer, inner] = page?.tables ?? [];

  it('has a table inside a cell of another', () => {
    expect(page?.tables).toHaveLength(2);
    expect(outer && shown(outer).slice(1)).toEqual([
      'No | No |  |  |  | Do nothing',
      'No | Yes |  |  |  | Not possible',
      'Yes | No |  |  |  | ',
    ]);
    expect(inner && shown(inner)).toEqual([
      'No | No | Do nothing',
      'No | Yes | Not possible',
      'Yes | No | Version / ExtrinsicObject / (case A)',
      'Yes | Yes | Not possible',
    ]);
  });

  it('has each word once', () => {
    const both = [...(inner?.runs ?? [])].filter((each) => outer?.runs.has(each));
    expect(words(both)).toBe('');
  });
});

describe('WebCGM 2.1, page 79', async () => {
  const [page] = await pagesOf('webcgm-2.1.pdf');

  it('has a table whose cells have borders of their own', () => {
    expect(page?.tables.map(shown)).toEqual([
      [
        'Interface | nodeName | nodeValue',
        'WebCGMAppStructure | WebCGMAppStructure type: / "layer" | "grobject" | "para" | "subpara" | "grnode" | empty string',
        'WebCGMAttr | WebCGMAttr.name | empty string',
        'WebCGMPicture | "#picture" | empty string',
      ],
    ]);
  });
});

describe('WebCGM 2.1, pages 80 and 85', async () => {
  const [first, second] = await pagesOf('webcgm-2.1-joined.pdf');

  // PDF.js gives "background-color yes" and "absolute RGB or relative intensity (0..100%) 100%" as one piece each.
  it('has the texts of two cells apart that nearly touch', () => {
    const rows = second?.tables.flatMap(shown) ?? [];
    expect(rows.find((each) => each.startsWith('background-color'))).toBe(
      'background-color | yes | no | absolute RGB or relative intensity (0..100%) | 100% | "#000000" or "75%"',
    );
    expect(first?.tables.flatMap(shown)).toContain(
      'APP_STRUCTURE_NODE | apsid (always); NS attributes; APS Attributes',
    );
  });
});

/** Where the columns end and begin, and where the rows do, from the top. */
interface Fields {
  xs?: readonly number[];
  ys?: readonly number[];
}

const XS = [100, 200, 300];
const YS = [700, 680, 660, 640];

/** One line for each border, from one side of the table to the other. */
const frame = ({ xs = XS, ys = YS }: Fields = {}): PageRules => ({
  across: ys.map((at) => ({ at, end: xs.at(-1) ?? 0, start: xs[0] ?? 0 })),
  down: xs.map((at) => ({ at, end: ys[0] ?? 0, start: ys.at(-1) ?? 0 })),
});

/** The lines down the page as Word draws them, a piece for each row. */
const pieces = ({ xs = XS, ys = YS }: Fields = {}): Rule[] =>
  ys.slice(1).flatMap((start, i) => xs.map((at) => ({ at, end: ys[i] ?? 0, start })));

/** Texts five points from the left and the lower border of their cells. */
const inCells = (
  texts: readonly (readonly string[])[],
  { font = 'f1', xs = XS, ys = YS }: Fields & { font?: string } = {},
): TextRun[] =>
  texts.flatMap((row, i) =>
    row.flatMap((text, column) =>
      text === '' ? [] : [run(text, (xs[column] ?? 0) + 5, (ys[i + 1] ?? 0) + 5, { font })],
    ),
  );

const find = (rules: PageRules, runs: readonly TextRun[]) => findRuledTables(rules, runs, STYLES);
const read = (rules: PageRules, runs: readonly TextRun[]) => find(rules, runs).map(shown);

const TEXTS = [
  ['a', 'b'],
  ['c', 'd'],
  ['e', 'f'],
];
const ROWS = ['a | b', 'c | d', 'e | f'];

describe('the lines of a page', () => {
  const runs = inCells(TEXTS);

  it('are the borders of a table, whatever their order and that of its text', () => {
    const { across, down } = frame();
    const [table, ...others] = find(
      { across: across.toReversed(), down: down.toReversed() },
      runs.toReversed(),
    );
    expect(others).toEqual([]);
    expect(table).toMatchObject({ bottom: 640, columns: [200, 300], headerRows: 0, top: 700 });
    expect(table && shown(table)).toEqual(ROWS);
    expect(table?.runs).toEqual(new Set(runs));
  });

  it('can come in pieces that touch', () => {
    const inHalves = (rules: readonly Rule[], gap: number) =>
      rules.flatMap(({ at, end, start }) => {
        const middle = (start + end) / 2;
        return [
          { at: at + 1, end, start: middle + gap },
          { at, end: middle, start },
        ];
      });
    const { across, down } = frame();
    expect(read({ across: inHalves(across, 2.5), down }, runs)).toEqual([ROWS]);
    // Two tables' worth of loose ends.
    expect(read({ across: inHalves(across, 3), down }, runs)).toEqual([]);
    // One piece can lie in another.
    const long = across.flatMap((rule) => [rule, { ...rule, end: rule.start + 40 }]);
    expect(read({ across: long, down }, runs)).toEqual([ROWS]);
  });

  it('can end a little before the line they lead to', () => {
    const { across, down } = frame();
    const shorter = (by: number) =>
      across.map((rule) => ({ ...rule, end: rule.end - by, start: rule.start + by }));
    expect(read({ across: shorter(2.5), down }, runs)).toEqual([ROWS]);
    // Only the line in the middle of the page still leads to them.
    expect(read({ across: shorter(3), down }, runs)).toEqual([]);
  });

  it('are none when they are as short as the corner of a border', () => {
    const { across, down } = frame();
    // A stroke of six points through a cell, and one that is longer.
    const stroke = (length: number) => ({ at: 150, end: 670 + length, start: 670 });
    const dash = { at: 670, end: 206, start: 200 };
    const short = { across: [...across, dash], down: [...down, stroke(6)] };
    expect(find(short, runs)[0]?.columns).toEqual([200, 300]);
    // One of 6.5 points touches no other line, unless it begins at one.
    const touching = { at: 150, end: 686.5, start: 680 };
    expect(find({ across, down: [...down, touching] }, runs)[0]?.columns).toEqual([150, 200, 300]);
    const corner = { at: 150, end: 686, start: 680 };
    expect(find({ across, down: [...down, corner] }, runs)[0]?.columns).toEqual([200, 300]);
  });

  it('make several tables when they don’t touch', () => {
    const low = { ys: [400, 380, 360] };
    const beside = { xs: [330, 400, 500], ys: [600, 580, 560] };
    const all = [low, beside, {}].map(frame);
    const texts = [
      ...inCells([['Low', 'x']], low),
      ...inCells([['Beside', 'y']], beside),
      ...inCells(TEXTS),
    ];
    const rules = {
      across: all.flatMap(({ across }) => across),
      down: all.flatMap(({ down }) => down),
    };
    expect(read(rules, texts)).toEqual([ROWS, ['Beside | y'], ['Low | x']]);
  });

  it('make one table when one of them touches both parts', () => {
    // The left border goes on from the upper part to the lower one.
    const upper = frame();
    const lower = frame({ ys: [600, 580] });
    const rules = {
      across: [...upper.across, ...lower.across],
      down: [...upper.down, ...lower.down, { at: 100, end: 640, start: 600 }],
    };
    const texts = [...inCells(TEXTS), ...inCells([['g', 'h']], { ys: [600, 580] })];
    expect(read(rules, texts)).toEqual([[...ROWS, 'g | h']]);
  });
});

describe('a cell over several fields', () => {
  it('has its text in the first column', () => {
    // No border between the two columns in the first row.
    const { across, down } = frame();
    const [left, middle, right] = down;
    if (!left || !middle || !right) throw new Error('A table has three lines down.');
    const rules = { across, down: [left, { ...middle, end: 680 }, right] };
    // The second piece of its text stands over the second column.
    const texts = [
      run('Over both', 105, 685),
      run('columns', 215, 685),
      ...inCells([[], ['c', 'd'], ['e', 'f']]),
    ];
    expect(read(rules, texts)).toEqual([['Over both columns | ', 'c | d', 'e | f']]);
  });

  it('has a text whole that goes over the place of a border', () => {
    const { across, down } = frame();
    const [left, middle, right] = down;
    if (!left || !middle || !right) throw new Error('A table has three lines down.');
    // The blanks of this font are so narrow that two pieces as close as that are one word.
    const widths = Array.from({ length: 128 }, (_, code) => (code === 32 ? 80 : 500));
    const narrow = { isBold: false, isMono: false, isOrnament: false, widths };
    const styles = new Map([...STYLES, ['narrow', narrow] as const]);
    const text = run('ab cd', 187.5, 685, { font: 'narrow', width: 24.96 });
    const texts = [text, ...inCells([[], ['c', 'd'], ['e', 'f']])];
    const read = (first: Rule) =>
      findRuledTables({ across, down: [left, first, right] }, texts, styles).map(shown);
    expect(read({ ...middle, end: 680 })).toEqual([['ab cd | ', 'c | d', 'e | f']]);
    expect(read(middle)).toEqual([['ab | cd', 'c | d', 'e | f']]);
  });

  it('has its text in the first row', () => {
    // No border below the first cell of the second row.
    const { across, down } = frame();
    const rules = {
      across: across.map((rule) => (rule.at === 660 ? { ...rule, start: 200 } : rule)),
      down,
    };
    const texts = [
      ...inCells([
        ['a', 'b'],
        ['', 'd'],
        ['', 'f'],
      ]),
      run('Over', 105, 663),
      run('rows', 105, 649),
    ];
    expect(read(rules, texts)).toEqual([['a | b', 'Over / rows | d', ' | f']]);
  });

  it('has its text in the first of three rows', () => {
    const xs = [100, 200, 300, 400];
    const { across, down } = frame({ xs });
    const rules = {
      across: across.map((rule) =>
        rule.at === 660 || rule.at === 680 ? { ...rule, start: 200 } : rule,
      ),
      down,
    };
    const texts = inCells(
      [
        ['', 'b', 'x'],
        ['', 'd', 'y'],
        ['last', 'f', 'z'],
      ],
      { xs },
    );
    expect(read(rules, texts)).toEqual([['last | b | x', ' | d | y', ' | f | z']]);
  });

  it('can go over both', () => {
    const xs = [100, 200, 300, 400];
    const rules: PageRules = {
      across: [
        { at: 700, end: 400, start: 100 },
        { at: 680, end: 400, start: 300 },
        { at: 660, end: 400, start: 100 },
        { at: 640, end: 400, start: 100 },
      ],
      down: [
        { at: 100, end: 700, start: 640 },
        { at: 200, end: 660, start: 640 },
        { at: 300, end: 700, start: 640 },
        { at: 400, end: 700, start: 640 },
      ],
    };
    const texts = [
      ...inCells(
        [
          ['', '', 'x'],
          ['', '', 'y'],
          ['p', 'q', 'r'],
        ],
        { xs },
      ),
      // In the last of its four fields.
      run('Large', 205, 665),
    ];
    expect(read(rules, texts)).toEqual([['Large |  | x', ' |  | y', 'p | q | r']]);
  });
});

describe('rows without a line between them', () => {
  /** Lines around the whole table and nowhere else. */
  const around = (ys: readonly number[] = YS): Rule[] =>
    [ys[0] ?? 0, ys.at(-1) ?? 0].map((at) => ({ at, end: 300, start: 100 }));

  it('begin where the borders of all the columns do', () => {
    expect(read({ across: around(), down: pieces() }, inCells(TEXTS))).toEqual([ROWS]);
    // In one piece they say nothing of the rows.
    const text = [['a / c / e | b / d / f']];
    expect(read({ across: around(), down: frame().down }, inCells(TEXTS))).toEqual(text);
    // Nor does a border of one column.
    const [first = [], others = []] = [
      [0, 1, 2],
      [3, 4, 5, 6, 7, 8],
    ].map((own) => own.map((i) => pieces()[i]).filter((rule) => rule !== undefined));
    const inOne = [
      { at: 100, end: 700, start: 640 },
      ...[...first, ...others].filter(({ at }) => at !== 100),
    ];
    expect(read({ across: around(), down: inOne }, inCells(TEXTS))).toEqual(text);
  });

  it('begin there when the borders don’t meet to the point', () => {
    const uneven = pieces().map((rule) =>
      rule.at === 200 ? { ...rule, end: rule.end - 2, start: rule.start - 2 } : rule,
    );
    expect(read({ across: around(), down: uneven }, inCells(TEXTS))).toEqual([ROWS]);
    const apart = pieces().map((rule) =>
      rule.at === 200 ? { ...rule, end: rule.end - 3, start: rule.start - 3 } : rule,
    );
    expect(read({ across: around(), down: apart }, inCells(TEXTS))).toEqual([
      ['a / c / e | b / d / f'],
    ]);
  });

  it('begin there when a border is a little beside that of another row', () => {
    // The middle border is missing in the second row, and two points further on in the third.
    const down = pieces().flatMap((rule) => {
      if (rule.at !== 200 || rule.start === 680) return [rule];
      return rule.start === 660 ? [] : [{ ...rule, at: 202 }];
    });
    const texts = inCells([['a', 'b'], ['both'], ['e', 'f']]);
    expect(read({ across: around(), down }, texts)).toEqual([['a | b', 'both | ', 'e | f']]);
  });

  it('can be the first and the last of a page, where no line is above or below them', () => {
    const [top, bottom] = around();
    if (!top || !bottom) throw new Error('Two lines are around a table.');
    const between = { at: 680, end: 300, start: 100 };
    const runs = inCells(TEXTS);
    expect(read({ across: [between, bottom], down: pieces() }, runs)).toEqual([ROWS]);
    expect(read({ across: [top, between], down: pieces() }, runs)).toEqual([ROWS]);
    const [table] = find({ across: [between, bottom], down: pieces() }, runs);
    expect([table?.top, table?.bottom]).toEqual([700, 640]);
  });

  it('are not where the corner of a border or a line close by is', () => {
    const corners = XS.map((at) => ({ at, end: 673, start: 667 }));
    const rules = frame();
    const lines = [run('first', 150, 673, { size: 5 }), run('second', 150, 662, { size: 5 })];
    expect(
      read({ ...rules, down: [...rules.down, ...corners] }, [
        ...lines,
        ...inCells([
          ['a', 'b'],
          ['', 'd'],
          ['e', 'f'],
        ]),
      ]),
    ).toEqual([['a | b', 'first / second | d', 'e | f']]);
    /** With a border drawn double, whose lower line ends at a height below that of 660. */
    const doubled = (end: number) => {
      const lower = XS.map((at) => ({ at, end, start: 640 }));
      const high = run('high', 150, 654.5, { size: 4 });
      return read({ ...rules, down: [...rules.down, ...lower] }, [
        ...inCells(TEXTS),
        high,
        { ...high, start: 250 },
      ]);
    };
    expect(doubled(655)).toEqual([['a | b', 'c | d', 'high / e | high / f']]);
    expect(doubled(654.9)).toEqual([['a | b', 'c | d', 'high | high', 'e | f']]);
  });

  it('have names above them, when that is where the only line goes across', () => {
    const lineAt = (at: number) => ({ at, end: 300, start: 100 });
    /** Of a table with four rows, or with the first of them only. */
    const headerRows = (lines: readonly number[], rows = 4) => {
      const ys = [700, 680, 660, 640, 620].slice(0, rows + 1);
      const texts = [...TEXTS, ['g', 'h']].slice(0, rows);
      const across = [ys[0] ?? 0, ...lines, ys.at(-1) ?? 0].map(lineAt);
      const [table] = find({ across, down: pieces({ ys }) }, inCells(texts, { ys }));
      expect(table && shown(table)).toEqual([...ROWS, 'g | h'].slice(0, rows));
      return table?.headerRows;
    };
    expect(headerRows([680])).toBe(1);
    expect(headerRows([660])).toBe(0);
    expect(headerRows([])).toBe(0);
    // With a second line, neither says more than the other.
    expect(headerRows([680, 660])).toBe(0);
    expect(headerRows([680, 640])).toBe(0);
    // Without a line above them, they can be the rest of a row on the page before.
    const [open] = find({ across: [680, 640].map(lineAt), down: pieces() }, inCells(TEXTS));
    expect([open && shown(open), open?.headerRows]).toEqual([ROWS, 0]);
    const ys = [700, 680, 660, 640, 620];
    const [below] = find(
      { across: [680, 620].map(lineAt), down: pieces({ ys }) },
      inCells([...TEXTS, ['g', 'h']], { ys }),
    );
    expect([below?.rows.length, below?.headerRows]).toEqual([4, 0]);
    // One end of a row without a line can be a cell over two rows.
    expect(headerRows([680], 3)).toBe(0);
  });
});

describe('the names of the columns', () => {
  const headerRows = (bold: number, texts = TEXTS) => {
    const runs = [
      ...inCells(texts.slice(0, bold), { font: 'bold' }),
      ...inCells(texts.slice(bold), { ys: YS.slice(bold) }),
    ];
    const [table] = find(frame(), runs);
    expect(table && shown(table)).toEqual(ROWS);
    return table?.headerRows;
  };

  it('are the bold rows at the top', () => {
    expect([0, 1, 2, 3].map((bold) => headerRows(bold))).toEqual([0, 1, 2, 3]);
  });

  it('are bold in every cell', () => {
    const [name, ...others] = inCells(TEXTS);
    if (!name) throw new Error('A table has text.');
    expect(find(frame(), [{ ...name, font: 'bold' }, ...others])[0]?.headerRows).toBe(0);
  });
});

describe('the text of a cell', () => {
  const rules = frame();

  it('begins in it, however far it goes', () => {
    const [, ...others] = inCells(TEXTS);
    // It goes on over the next column, and stands a little before its own.
    expect(read(rules, [run('a'.repeat(20), 105, 685), ...others])).toEqual([
      [`${'a'.repeat(20)} | b`, 'c | d', 'e | f'],
    ]);
    expect(read(rules, [run('before', 95, 685), ...others])).toEqual([
      ['before | b', 'c | d', 'e | f'],
    ]);
    // A narrow letter that ends at the border is in the cell before it.
    expect(read(rules, [run('i', 194, 685), ...others])).toEqual([['i | b', 'c | d', 'e | f']]);
  });

  it('is in several lines, from the top to the bottom', () => {
    const texts = [run('second', 105, 683, { size: 6 }), run('first', 105, 692, { size: 6 })];
    expect(read(rules, [...texts, ...inCells(TEXTS).slice(1)])).toEqual([
      ['first / second | b', 'c | d', 'e | f'],
    ]);
  });

  it('is not what stands around the table', () => {
    const outside = [
      run('above', 105, 698),
      run('below', 105, 634),
      run('left', 80, 685),
      run('right', 296, 685),
    ];
    const [table] = find(rules, [...outside, ...inCells(TEXTS)]);
    expect(table && shown(table)).toEqual(ROWS);
    expect(outside.filter((each) => table?.runs.has(each))).toEqual([]);
    // Each of them is in it when it stands two points further in.
    const inside = [
      run('above', 105, 696),
      run('below', 105, 637),
      run('left', 95, 685),
      run('right', 293, 685),
    ];
    expect(find(rules, [...inside, ...inCells(TEXTS)])[0]?.runs.size).toBe(10);
  });

  it('is in the cell beside the border on which its middle stands', () => {
    const over = run('over', 105, 697, { size: 10 });
    expect(read(rules, [over, ...inCells(TEXTS)])).toEqual([['over / a | b', 'c | d', 'e | f']]);
    // The lines of a cell go from the top to the bottom, and those of a row from left to right.
    expect(read(rules, [run('beside', 294, 685), ...inCells(TEXTS)])).toEqual([
      ['a | b beside', 'c | d', 'e | f'],
    ]);
  });
});

describe('fields without text', () => {
  it('are no column when they are the space between two lines of one border', () => {
    const columns = (width: number, texts: readonly TextRun[] = []) => {
      const xs = [100, 200, 200 + width, 300];
      const [table] = find(frame({ xs }), [
        ...inCells(
          TEXTS.map(([a = '', b = '']) => [a, '', b]),
          { xs },
        ),
        ...texts,
      ]);
      return table?.columns;
    };
    expect(columns(11)).toEqual([200, 300]);
    expect(columns(12)).toEqual([200, 212, 300]);
    expect(columns(11, [run('*', 202, 685)])).toEqual([200, 211, 300]);
  });

  it('are no row', () => {
    expect(read(frame(), inCells([['a', 'b'], [], ['e', 'f']]))).toEqual([['a | b', 'e | f']]);
  });
});

describe('a table that goes on from the page before', () => {
  const [above] = find(
    frame(),
    inCells([
      ['a', 'b'],
      ['c', 'd'],
      ['e', 'f'],
    ]),
  );
  const rest = (given: Fields = {}, text = 'the rest') => {
    const fields = { ys: [700, 680], ...given };
    return findRuledTables(
      frame(fields),
      inCells([['', text]], fields).map((each) => ({ ...each, font: 'bold' })),
      STYLES,
      above ? [above] : [],
    );
  };

  it('can begin with a row that has text in one cell alone', () => {
    // It has no names, though all of its text is bold.
    expect(rest()).toMatchObject([{ headerRows: 0 }]);
    expect(rest().map(shown)).toEqual([[' | the rest']]);
    expect(
      find(frame({ ys: [700, 680] }), inCells([['', 'the rest']], { ys: [700, 680] })),
    ).toEqual([]);
  });

  it('has some text', () => {
    expect(rest({}, '')).toEqual([]);
  });

  it('has the same columns', () => {
    expect(rest({ xs: [100, 202, 302] })).toHaveLength(1);
    expect(rest({ xs: [100, 200, 302.1] })).toEqual([]);
    expect(rest({ xs: [100, 150, 200, 300] })).toEqual([]);
  });
});

describe('what is no table', () => {
  it('is a frame around text', () => {
    const xs = [100, 300];
    expect(read(frame({ xs }), inCells([['a'], ['b'], ['c']], { xs }))).toEqual([]);
  });

  it('is a page of lines without text', () => {
    expect(read(frame(), [])).toEqual([]);
  });

  it('has one text at a time in half of its rows', () => {
    const three = inCells([['a', 'b'], ['c', 'd'], ['e']]);
    expect(read(frame(), three)).toEqual([['a | b', 'c | d', 'e | ']]);
    expect(read(frame(), inCells([['a', 'b'], ['c'], ['e']]))).toEqual([]);
    const ys = [700, 680, 660];
    expect(read(frame({ ys }), inCells([['a', 'b'], ['c']], { ys }))).toEqual([]);
  });

  it('has boxes of different widths', () => {
    // The lower line goes under a part of the box above it.
    const under = (end: number): PageRules => {
      const { across, down } = frame();
      const cut = across.map((rule) => (rule.at === 640 ? { ...rule, end } : rule));
      return { across: cut, down };
    };
    expect(read(under(281), inCells(TEXTS))).toEqual([ROWS]);
    expect(read(under(280), inCells(TEXTS))).toEqual([]);
    const { across, down } = under(280);
    const upsideDown = across.map((rule) => ({ ...rule, at: 1340 - rule.at }));
    expect(read({ across: upsideDown, down }, inCells(TEXTS))).toEqual([]);
  });
});

const upTo = (count: number) => Array.from({ length: count }, (_, i) => i);

describe('a page with many lines', () => {
  /** A table of so many columns and rows with a letter in each cell, `down` for a line of each border. */
  const large = (columns: number, rows: number) => {
    const xs = upTo(columns + 1).map((i) => 100 + i * 15);
    const ys = upTo(rows + 1).map((i) => 90_000 - i * 15);
    const runs = ys
      .slice(1)
      .flatMap((y) => xs.slice(1).map((x) => run('x', x - 10, y + 4, { size: 8 })));
    return { runs, rules: frame({ xs, ys }), xs, ys };
  };
  const rowsIn = (rules: PageRules, runs: readonly TextRun[]) =>
    find(rules, runs).map(({ rows }) => rows.length);

  it('has tables of up to 10,000 fields', () => {
    const [most, more] = [large(100, 100), large(73, 137)];
    expect(rowsIn(most.rules, most.runs)).toEqual([100]);
    // 10,001.
    expect(rowsIn(more.rules, more.runs)).toEqual([]);
  });

  it('has tables when it has up to 3,000 lines', () => {
    const { rules, runs } = large(2, 100);
    // Lines that touch none of the table's: 101 go across it, and 3 down.
    const others = (count: number): PageRules => ({
      across: [...rules.across, ...upTo(count).map((i) => ({ at: i * 5, end: 700, start: 600 }))],
      down: rules.down,
    });
    expect(rowsIn(others(2896), runs)).toEqual([100]);
    expect(rowsIn(others(2897), runs)).toEqual([]);
  });

  it('has tables when it has up to 12,000 pieces of lines', () => {
    const { rules, runs } = large(2, 100);
    const [first] = rules.across;
    if (!first) throw new Error('A table has lines.');
    const others = (count: number): PageRules => ({
      across: [...rules.across, ...upTo(count).map(() => first)],
      down: rules.down,
    });
    expect(rowsIn(others(11_896), runs)).toEqual([100]);
    expect(rowsIn(others(11_897), runs)).toEqual([]);
  });

  /** How often the places of the lines down a page are read, a measure of the work for them. */
  const workFor = (rules: PageRules, runs: readonly TextRun[], tables: number) => {
    let reads = 0;
    const down = rules.down.map(({ at, end, start }) => ({
      end,
      start,
      get at() {
        reads++;
        return at;
      },
    }));
    expect(find({ ...rules, down }, runs)).toHaveLength(tables);
    return reads;
  };

  it('takes twice the work for twice the rows', () => {
    const [small, twice] = [large(3, 100), large(3, 200)].map(({ runs, xs, ys }) =>
      workFor({ across: frame({ xs, ys }).across, down: pieces({ xs, ys }) }, runs, 1),
    );
    expect(small).toBeGreaterThan(400);
    expect((twice ?? 0) / (small ?? 0)).toBeLessThan(2.4);
  });

  it('takes twice the work for twice the tables', () => {
    const page = (count: number) => {
      const all = upTo(count).map((i) => ({ ys: [20_000 - i * 40, 19_980 - i * 40] }));
      return workFor(
        {
          across: all.flatMap((fields) => frame(fields).across),
          down: all.flatMap((fields) => frame(fields).down),
        },
        all.flatMap((fields) => inCells([['a', 'b']], fields)),
        count,
      );
    };
    expect(page(100) / page(50)).toBeLessThan(2.4);
  });
});
