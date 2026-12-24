/**
 * @fileoverview The tables that columns of text show where no borders are read: those of SAML 2.0 and DITA 1.0, and rows made here for each kind of proof and each limit. The usual text made here has 12 points, letters 6 points wide, and lines 14 points apart.
 * @module tests/services/sources/shared/pdf/untagged-table.test
 */

import { describe, expect, it } from 'vitest';
import {
  lineOf,
  type PageRow,
  rowsOf,
  toRow,
} from '../../../../../src/services/sources/shared/pdf/page-rows.js';
import { tableAt } from '../../../../../src/services/sources/shared/pdf/untagged-table.js';
import { row, rowsDown, STYLES } from '../../../../helpers/pdf-rows.js';
import { shownRows, tablePages } from '../../../../helpers/table-pages.js';

type Found = NonNullable<ReturnType<typeof tableAt>>;

const joined = (rows: readonly PageRow[]) =>
  rows.map((each) => lineOf(each).text.trim()).join(' / ');

/** The rows of a table as they are printed: bars between the cells, and a slash where a line of a cell ends. */
const shown = (table: Found | undefined): string[] | undefined =>
  table?.kind === 'pairs'
    ? table.pairs.map(({ left, right }) => `${joined(left)} | ${joined(right)}`)
    : table && shownRows(table.rows);

/** The tables of each page of an excerpt, and the rows between them. SAML's documents have the numbers of their lines in the left margin, and all have a footer. */
async function pagesOf(path: string) {
  const pages = await tablePages(path);
  return pages.map(({ runs, styles }) => {
    const rows = rowsOf(runs, styles).flatMap((printed): PageRow[] => {
      if (printed.baseline < 60) return [];
      const [first, ...own] = printed.runs.filter(({ text }) => /\S/.test(text));
      if (!first || first.start > 62 || !/^\d+$/.test(first.text)) return [printed];
      return own.length > 0 ? [{ ...toRow(own, styles), ids: [`line-${first.text}`] }] : [];
    });
    const tables: Found[] = [];
    const rest: string[] = [];
    for (let at = 0; at < rows.length; ) {
      const table = tableAt(rows, at, styles, 'any');
      const printed = rows[at];
      if (table) tables.push(table);
      else if (printed) rest.push(lineOf(printed).text.trim());
      at = table?.end ?? at + 1;
    }
    return { rest, tables };
  });
}

describe('SAML 2.0 Conformance, pages 6, 7, and 9', async () => {
  const pages = await pagesOf('saml-conformance-2.0.pdf');
  const [first, second, third] = pages.map(({ tables: [table] }) => table);

  it('has one table on each page, below a bold row of names', () => {
    expect(pages.map(({ tables }) => tables.map(({ kind }) => kind))).toEqual([
      ['grid'],
      ['grid'],
      ['grid'],
    ]);
    expect([first, second, third]).toMatchObject([
      { headerRows: 1 },
      { headerRows: 1 },
      { headerRows: 1 },
    ]);
    expect(pages[0]?.rest.at(-1)).toBe('Table 1: Possible Implementations');
    expect(pages[1]?.rest).toEqual([]);
  });

  it('has a table with cells for several rows', () => {
    expect(shown(first)).toEqual([
      'Profile | Message Flows | Binding',
      'Web SSO | <AuthnRequest> from SP to IdP | HTTP redirect',
      ' |  | HTTP POST',
      ' |  | HTTP artifact',
      ' | IdP <Response> to SP | HTTP POST',
      ' |  | HTTP artifact',
      'Enhanced Client/Proxy / SSO | ECP to SP, SP to ECP to IdP | PAOS',
      ' | IdP to ECP to SP, SP to ECP | PAOS',
      'Identity Provider / Discovery | Cookie setter | HTTP',
      ' | Cookie getter | HTTP',
      'Single Logout | <LogoutRequest> | HTTP redirect',
      ' |  | HTTP POST',
      ' |  | HTTP artifact',
      ' |  | SOAP',
      ' | <LogoutResponse> | HTTP redirect',
      ' |  | HTTP POST',
      ' |  | HTTP artifact',
      ' |  | SOAP',
      'Name Identifier / Management | <ManageNameIDRequest> | HTTP redirect',
      ' |  | HTTP POST',
      ' |  | HTTP artifact',
      ' |  | SOAP',
      ' | <ManageNameIDResponse> | HTTP redirect',
      ' |  | SOAP',
      'Artifact Resolution | <ArtifactResolve>, / <ArtifactResponse> | SOAP',
      'Authentication Query | <AuthNQuery>, <Response> | SOAP',
      'Attribute Query | <AttributeQuery>, <Response> | SOAP',
    ]);
    expect(shown(second)).toEqual([
      'Profile | Message Flows | Binding',
      'Authorization Decision / Query | <AuthZDecisionQuery>, / <Response> | SOAP',
      'Request for Assertion by / Identifier | <AssertionIDRequest>, / <Response> | SOAP',
      'Name Identifier Mapping | <NameIDMappingRequest>, / <NameIDMappingResponse> | SOAP',
      'SAML URI binding | GET, HTTP Response | HTTP',
      'UUID attribute profile |  | ',
      'DCE PAC attribute profile |  | ',
      'X.500 attribute profile |  | ',
      'XACML attribute profile |  | ',
      'Metadata | Consumption | ',
      ' | Exchange | ',
    ]);
  });

  it('has the features that each kind of implementation must have', () => {
    expect(shown(third)).toEqual([
      'Feature | IdP | IdP Lite | SP | SP Lite | ECP',
      'Web SSO, <AuthnRequest>, / HTTP redirect | MUST | MUST | MUST | MUST | N/A',
      'Web SSO, <Response>, HTTP / POST | MUST | MUST | MUST | MUST | N/A',
      'Web SSO, <Response>, HTTP / artifact | MUST | MUST | MUST | MUST | N/A',
      'Artifact Resolution, SOAP | MUST | MUST | MUST | MUST | N/A',
      'Enhanced Client/Proxy SSO, / PAOS | MUST | MUST | MUST | MUST | MUST',
      'Name Identifier Management, / HTTP redirect (IdP-initiated) | MUST | MUST NOT | MUST | MUST NOT | N/A',
      'Name Identifier Management, / SOAP (IdP-initiated) | MUST | MUST NOT | OPTIONAL | MUST NOT | N/A',
      'Name Identifier Management, / HTTP redirect | MUST | MUST NOT | MUST | MUST NOT | N/A',
      'Name Identifier Management, / SOAP (SP-initiated) | MUST | MUST NOT | OPTIONAL | MUST NOT | N/A',
      'Single Logout (IdP-initiated) – / HTTP redirect | MUST | MUST | MUST | MUST | N/A',
      'Single Logout (IdP-initiated) – / SOAP | MUST | OPTIONAL | MUST | OPTIONAL | N/A',
      'Single Logout (SP-initiated) – / HTTP redirect | MUST | MUST | MUST | MUST | N/A',
      'Single Logout (SP-initiated) – / SOAP | MUST | OPTIONAL | MUST | OPTIONAL | N/A',
      'Identity Provider Discovery / (cookie) | MUST | MUST | OPTIONAL | OPTIONAL | N/A',
    ]);
    // The text below it has numbers in the margin, and the table has none.
    expect(pages[2]?.rest).toEqual([
      'Table 2: Feature Matrix',
      'The following table summarizes operational modes that extend the IdP or SP modes defined above.',
      'These are to be understood as a combination of an IdP or SP mode from the table above with the',
      'corresponding extended feature set below.',
    ]);
  });
});

describe('SAML 2.0 Profiles, pages 15 and 52', async () => {
  const [drawing, list] = await pagesOf('saml-profiles-2.0.pdf');

  it('has a drawing under three bold names, which is no table', () => {
    expect(drawing?.rest[0]).toMatch(/^User Agent\s+Service Provider\s+Identity Provider$/);
    expect(drawing?.tables).toEqual([]);
  });

  it('has a list in two columns, one of whose texts nearly touches the other', () => {
    expect(list?.tables.map(({ kind }) => kind)).toEqual(['pairs']);
    const arc = '1.3.6.1.4.1.1466.115.121.1';
    expect(shown(list?.tables[0])).toEqual([
      `Attribute Type Description | ${arc}.3`,
      `Bit String | ${arc}.6`,
      `Boolean | ${arc}.7`,
      `Country String | ${arc}.11`,
      `DN | ${arc}.12`,
      `Directory String | ${arc}.15`,
      `Facsimile Telephone Number | ${arc}.22`,
      `Generalized Time | ${arc}.24`,
      `IA5 String | ${arc}.26`,
      `INTEGER | ${arc}.27`,
      `LDAP Syntax Description | ${arc}.54`,
      `Matching Rule Description | ${arc}.30`,
      `Matching Rule Use Description | ${arc}.31`,
      `Name And Optional UID | ${arc}.34`,
      `Name Form Description | ${arc}.35`,
      `Numeric String | ${arc}.36`,
      `Object Class Description | ${arc}.37`,
      `Octet String | ${arc}.40`,
      `OID | ${arc}.38`,
      `Other Mailbox | ${arc}.39`,
      `Postal Address | ${arc}.41`,
      `Presentation Address | ${arc}.43`,
      `Printable String | ${arc}.44`,
      `Substring Assertion | ${arc}.58`,
      `Telephone Number | ${arc}.50`,
      `UTC Time | ${arc}.53`,
    ]);
    expect(list?.rest).toContain(
      'A list of some LDAP attribute syntaxes to which this applies is:',
    );
    expect(list?.rest).toContain(
      'For all other LDAP syntaxes, the attribute value is encoded, as the content of the <AttributeValue>',
    );
  });
});

describe('DITA 1.0’s language specification, pages 8 and 10', async () => {
  const [first, second] = await pagesOf('dita-1.0-langspec.pdf');

  it('has a table with five columns', () => {
    expect(first?.tables).toMatchObject([{ headerRows: 1, kind: 'grid' }]);
    expect(shown(first?.tables[0])?.slice(0, 2)).toEqual([
      'Name | Description | Data Type | Default / Value | Required?',
      '%global-atts; (xtrf, xtrc) | A set of related attributes, described at / “%global-atts;” on page 218 | parameter / entity | PE not / applicable | Not / applicable',
    ]);
  });

  // The heading "Example", which is larger than the names, and a program.
  it('has text below it that is in none of its columns', () => {
    expect(shown(first?.tables[0])).toHaveLength(2);
  });

  // The first line of the names is "Default" alone, above "Value".
  it('has another at the top of the page, whose names take two lines', () => {
    expect(second?.tables[0]).toMatchObject({ first: 0, headerRows: 1, kind: 'grid' });
    expect(shown(second?.tables[0])?.[0]).toBe(
      'Name | Description | Data Type | Default / Value | Required?',
    );
    expect(shown(second?.tables[0])).toContain(
      'domains | Indicates the specialized domains that / are included in the DTD. | CDATA | ui-d hi-d pr-d / sw-d | No',
    );
  });
});

const find = (rows: readonly PageRow[], first = 0) => tableAt(rows, first, STYLES, 'any');

/** Rows with a text in each of some columns, `gap` points apart. An empty text is none. */
const inColumns = (
  texts: readonly (readonly string[])[],
  { gap = 20, places = [72, 200, 330], top = 600 } = {},
) =>
  texts.map((cells, i) =>
    row(
      cells.flatMap((text, column) => (text === '' ? [] : [[text, places[column] ?? 0] as const])),
      top - gap * (i + 1),
    ),
  );

const NAMES = row(
  [
    ['Name', 72],
    ['Use', 200],
  ],
  600,
  { font: 'bold' },
);

describe('a bold row of names', () => {
  it('is the header of the rows that keep to its columns', () => {
    const rows = [
      NAMES,
      ...inColumns([
        ['id', 'required'],
        ['class', 'optional'],
      ]),
    ];
    const text = row('Text that goes over the gap between the two columns.', 520);
    expect(find([...rows, text])).toMatchObject({ end: 3, first: 0, headerRows: 1, kind: 'grid' });
    expect(shown(find([...rows, text]))).toEqual([
      'Name | Use',
      'id | required',
      'class | optional',
    ]);
    // It can stand anywhere on the page.
    expect(find([text, ...rows], 1)).toMatchObject({ end: 4, first: 1 });
    // At its end a row is enough.
    expect(shown(find(rows.slice(0, 2)))).toEqual(['Name | Use', 'id | required']);
  });

  it('is bold in all its parts', () => {
    const below = inColumns([['id', 'required']]);
    const plain = row(
      [
        ['Name', 72],
        ['Use', 200],
      ],
      600,
    );
    expect(find([plain, ...below])).toBeUndefined();
    const { runs } = plain;
    const half = toRow(
      runs.map((run, i) => (i === 0 ? { ...run, font: 'bold' } : run)),
      STYLES,
    );
    expect(find([half, ...below])).toBeUndefined();
  });

  it('has two texts that stand apart by more than one and a half letters', () => {
    // "Name" ends at 96.
    const names = (start: number) =>
      row(
        [
          ['Name', 72],
          ['Use', start],
        ],
        600,
        { font: 'bold' },
      );
    const below = inColumns([['id', 'required']], { places: [72, 114] });
    expect(find([names(114), ...below])).toBeUndefined();
    expect(shown(find([names(115), ...below]))).toEqual(['Name | Use', 'id | required']);
  });

  it('is no heading with its number', () => {
    const below = inColumns([['id', 'required']]);
    const header = (first: string) => [
      row(
        [
          [first, 72],
          ['Use', 200],
        ],
        600,
        { font: 'bold' },
      ),
      ...below,
    ];
    expect(find(header('2.1'))).toBeUndefined();
    expect(find(header('A.1'))).toBeUndefined();
    expect(shown(find(header('Part')))).toEqual(['Part | Use', 'id | required']);
    // With a third text it is one of names.
    const three = row(
      [
        ['2.1', 72],
        ['Use', 200],
        ['Type', 330],
      ],
      600,
      { font: 'bold' },
    );
    expect(shown(find([three, ...inColumns([['id', 'required', 'ID']])]))).toEqual([
      '2.1 | Use | Type',
      'id | required | ID',
    ]);
  });

  it('can have a second one below it', () => {
    const second = row(
      [
        ['of it', 72],
        ['in text', 200],
      ],
      580,
      { font: 'bold' },
    );
    const rows = [NAMES, second, ...inColumns([['id', 'required']], { top: 574 })];
    expect(find(rows)).toMatchObject({ headerRows: 2 });
    expect(shown(find(rows))).toEqual(['Name | Use', 'of it | in text', 'id | required']);
  });

  it('can have a name of two lines that begins above the others', () => {
    const names = (gap: number, given: Parameters<typeof row>[2] = {}) => [
      row([['Default', 200]], 600 + gap, { font: 'bold', ...given }),
      row(
        [
          ['Name', 72],
          ['Value', 200],
        ],
        600,
        { font: 'bold' },
      ),
      ...inColumns([['id', 'none']]),
    ];
    expect(find(names(12))).toMatchObject({ first: 0, headerRows: 1 });
    expect(shown(find(names(12)))).toEqual(['Name | Default / Value', 'id | none']);
    // What stands apart, is of another size, or is not bold belongs to the text above.
    for (const rows of [
      names(16),
      names(12, { size: 14 }),
      names(12, { size: 10 }),
      names(12, { font: 'f1' }),
    ]) {
      expect(find(rows)).toBeUndefined();
    }
  });

  it('has none of the text above it, though that has a gap, too', () => {
    const names = row(
      [
        ['Name', 72],
        ['Use', 200],
        ['Type', 330],
      ],
      600,
      { font: 'bold' },
    );
    const text = row(
      [
        ['These are', 72],
        ['all', 230],
      ],
      612,
    );
    const rows = [text, names, ...inColumns([['id', 'required', 'ID']])];
    expect(find(rows)).toBeUndefined();
    expect(shown(find(rows, 1))).toEqual(['Name | Use | Type', 'id | required | ID']);
  });

  it('is a row of its own by its font when the next stands close', () => {
    const texts = [
      ['id', 'required'],
      ['ref', 'optional'],
    ];
    // The rows below it can't be told from the lines of one.
    expect(shown(find([NAMES, ...inColumns(texts, { gap: 14 })]))).toEqual([
      'Name | Use',
      'id / ref | required / optional',
    ]);
  });

  it('is above a row that is bold in a part only', () => {
    const { runs } = row(
      [
        ['id', 72],
        ['required', 200],
      ],
      580,
    );
    const half = toRow(
      runs.map((run, i) => (i === 1 ? { ...run, font: 'bold' } : run)),
      STYLES,
    );
    expect(find([NAMES, half])).toMatchObject({ headerRows: 1 });
  });

  it('is no header without a row of another font below it', () => {
    expect(find([NAMES])).toBeUndefined();
    expect(
      find([
        NAMES,
        row(
          [
            ['id', 72],
            ['none', 200],
          ],
          580,
          { font: 'bold' },
        ),
      ]),
    ).toBeUndefined();
  });

  it('is no header when the first row has one text, as below the boxes of a drawing', () => {
    expect(
      find([
        NAMES,
        ...inColumns([
          ['id', ''],
          ['class', 'optional'],
        ]),
      ]),
    ).toBeUndefined();
    expect(
      shown(
        find([
          NAMES,
          ...inColumns([
            ['id', 'x'],
            ['class', ''],
          ]),
        ]),
      ),
    ).toEqual(['Name | Use', 'id | x', 'class | ']);
  });
});

describe('the end of a table with names', () => {
  const body = inColumns([['id', 'required']]);
  const rowsIn = (next: PageRow, header = NAMES) => find([header, ...body, next])?.end;
  const cells = [
    ['class', 72],
    ['optional', 200],
  ] as const;

  it('is where a text goes over the gap between two columns', () => {
    // The gap is from 96, the end of "Name", to 200, and two points of it are enough.
    const over = (letters: number) => row([['x'.repeat(letters), 72]], 566, { size: 12 });
    expect(rowsIn(over(21))).toBe(3);
    expect(rowsIn(over(22))).toBe(2);
    const wide = row(
      [
        ['x', 72],
        ['y', 97],
      ],
      566,
    );
    expect(rowsIn(wide)).toBe(3);
  });

  it('is where the text is larger than the names', () => {
    expect(rowsIn(row(cells, 566, { size: 13.5 }))).toBe(3);
    expect(rowsIn(row(cells, 566, { size: 13.6 }))).toBe(2);
  });

  it('is where rows begin or cease to have addresses', () => {
    const ids = ['line-7'];
    expect(rowsIn(row(cells, 566, { ids }))).toBe(2);
    // Without a row below them the names are the first row of a list.
    expect(find([{ ...NAMES, ids }, ...body, row(cells, 566)])?.kind).toBe('pairs');
    const numbered = [{ ...NAMES, ids }, ...body.map((each) => ({ ...each, ids }))];
    expect(find(numbered)?.end).toBe(2);
  });

  it.each(['Table 2', 'Figure 3', 'Fig. 1', 'Algorithm 4', 'Exhibit A'])(
    'is the caption of the next: %s',
    (caption) => {
      expect(rowsIn(row(caption, 540))).toBe(2);
      expect(rowsIn(row(caption.toLowerCase(), 540))).toBe(3);
    },
  );

  it('is on the row 300 rows after the names', () => {
    const many = inColumns(
      Array.from({ length: 320 }, (_, i) => [`id${i}`, 'x']),
      { top: 9000 },
    );
    const table = find([{ ...NAMES, baseline: 9000 }, ...many]);
    expect(table?.end).toBe(300);
  });
});

describe('the columns of a table with names', () => {
  it('begin where the text below the names does', () => {
    // The names stand over the middle of their columns.
    const names = row(
      [
        ['Name', 110],
        ['Use', 300],
      ],
      600,
      { font: 'bold' },
    );
    const rows = [
      names,
      ...inColumns([
        ['id', 'required'],
        ['class', 'optional'],
      ]),
    ];
    expect(shown(find(rows))).toEqual(['Name | Use', 'id | required', 'class | optional']);
  });

  it('begin where most rows have text, and not behind the widest gap', () => {
    // Nothing stands between 134 and 150, nor between 174 and 300.
    const names = row(
      [
        ['Name', 110],
        ['Use', 300],
      ],
      600,
      { font: 'bold' },
    );
    const below = inColumns(
      [
        ['id', 'true'],
        ['xml', 'none'],
      ],
      { places: [72, 150] },
    );
    expect(shown(find([names, ...below]))).toEqual(['Name | Use', 'id | true', 'xml | none']);
  });

  it('begin behind the widest gap when the rows don’t say', () => {
    // A text begins behind each of the two gaps, which go from 96 to 150 and from 174 to 400.
    const names = row(
      [
        ['Name', 72],
        ['Use', 400],
      ],
      600,
      { font: 'bold' },
    );
    const below = [
      row(
        [
          ['xml', 72],
          ['no', 400],
        ],
        580,
      ),
      row(
        [
          ['id', 72],
          ['true', 150],
        ],
        560,
      ),
    ];
    const [, first, second] = shown(find([names, ...below])) ?? [];
    expect(first).toBe('xml | no');
    expect(second).toMatch(/^id\s+true \| $/);
  });

  it('are as many as there are names', () => {
    const names = row(
      [
        ['Name', 72],
        ['Use', 200],
        ['Type', 330],
      ],
      600,
      { font: 'bold' },
    );
    const rows = [
      names,
      ...inColumns([
        ['id', 'yes', 'ID'],
        ['', '', 'NMTOKEN'],
      ]),
    ];
    expect(shown(find(rows))).toEqual(['Name | Use | Type', 'id | yes | ID', ' |  | NMTOKEN']);
  });
});

describe('the cells of a table with names', () => {
  it('go on in lines that stand close', () => {
    // 1.3 times 12 points is the most.
    const read = (gap: number) => {
      const first = inColumns([['id', 'the name']]);
      return shown(find([NAMES, ...first, row([['of the element', 200]], 580 - gap)]));
    };
    expect(read(15.5)).toEqual(['Name | Use', 'id | the name / of the element']);
    expect(read(15.7)).toEqual(['Name | Use', 'id | the name', ' | of the element']);
  });

  it('go on where their bold font ends', () => {
    const rows = [
      NAMES,
      ...inColumns([['id', '']]),
      row([['Required', 200]], 580, { font: 'bold' }),
      row([['in every topic', 200]], 566),
      ...inColumns([['class', 'optional']], { top: 566 }),
    ];
    expect(shown(find(rows))).toEqual([
      'Name | Use',
      'id | Required / in every topic',
      'class | optional',
    ]);
  });

  it('are in one row when they begin at about one height', () => {
    // Half the size of the text is the most.
    const read = (lower: number) =>
      shown(
        find([
          NAMES,
          ...inColumns([['id', 'yes']]),
          row([['class', 72]], 550),
          row([['no', 200]], 550 - lower),
        ]),
      );
    expect(read(6)).toEqual(['Name | Use', 'id | yes', 'class | no']);
    expect(read(6.1)).toEqual(['Name | Use', 'id | yes', 'class | ', ' | no']);
  });
});

/** Entries of a list in two columns, each below the one before it. */
const list = (terms: readonly string[], { gap = 14, right = 200, top = 600 } = {}) =>
  terms.map((term, i) =>
    row(
      [
        [term, 72],
        [`use of ${term}`, right],
      ],
      top - i * gap,
    ),
  );
const FOUR = ['id', 'class', 'name', 'type'];
const FOUR_SHOWN = FOUR.map((term) => `${term} | use of ${term}`);

describe('a list in two columns', () => {
  it('has at least three rows with both', () => {
    expect(find(list(FOUR))).toMatchObject({ end: 4, first: 0, kind: 'pairs' });
    expect(shown(find(list(FOUR.slice(0, 3))))).toEqual(FOUR_SHOWN.slice(0, 3));
    expect(find(list(FOUR.slice(0, 2)))).toBeUndefined();
  });

  it('is all that is looked for when no table has names', () => {
    const rows = [NAMES, ...list(FOUR, { top: 580 })];
    expect(tableAt(rows, 0, STYLES, 'any')?.kind).toBe('grid');
    const [names, ...entries] = shown(tableAt(rows, 0, STYLES, 'pairs')) ?? [];
    expect([names, entries]).toEqual(['Name | Use', FOUR_SHOWN]);
  });

  it('begins at the row that is asked for', () => {
    const rows = [
      row('Text above the list, from one edge of the page to the other.', 620),
      ...list(FOUR),
    ];
    expect(find(rows, 0)).toBeUndefined();
    expect(find(rows, 1)).toMatchObject({ end: 5, first: 1 });
  });

  it('has its columns at one place', () => {
    const [first, ...others] = list(FOUR);
    if (!first) throw new Error('A list has rows.');
    const moved = (left: number, right: number) =>
      find([
        first,
        ...others.map((_, i) =>
          row(
            [
              ['xml', left],
              ['none', right],
            ],
            586 - i * 14,
          ),
        ),
      ])?.end;
    expect(moved(73.5, 200)).toBe(4);
    expect(moved(74, 200)).toBeUndefined();
    expect(moved(72, 201.5)).toBe(4);
    expect(moved(72, 202)).toBeUndefined();
  });

  it('can have a text on the left that nearly touches the other', () => {
    // SAML 2.0 Profiles, page 52: "Matching Rule Use Description".
    const long = (letters: number) => {
      const [term, use] = [row([['x'.repeat(letters), 72]], 558), row([['a use', 200]], 558)];
      return toRow([...term.runs, ...use.runs], STYLES);
    };
    // 21 letters end at 198, and the other begins at 200.
    expect(find([...list(FOUR.slice(0, 3)), long(21)])?.end).toBe(4);
    expect(find([...list(FOUR.slice(0, 3)), long(22)])?.end).toBe(3);
  });

  it('has all that stands on the right in one column', () => {
    const rows = FOUR.map((term, i) =>
      row(
        [
          [term, 72],
          ['one', 200],
          ['two', 300],
        ],
        600 - i * 14,
      ),
    );
    expect(shown(find(rows))?.[0]).toMatch(/^id \| one\s+two$/);
  });

  it('has entries of several lines', () => {
    const rows = [
      ...list(['id', 'class']),
      row([['and more of it', 200]], 572),
      ...list(['a long', 'name'], { top: 558 }),
      row([['of two lines', 72]], 530),
      ...list(['type'], { top: 516 }),
    ];
    expect(shown(find(rows))).toEqual([
      'id | use of id',
      'class | use of class / and more of it',
      'a long | use of a long',
      'name / of two lines | use of name',
      'type | use of type',
    ]);
  });

  it('has a second line of both parts in the entry above when the others stand apart', () => {
    const apart = list(FOUR, { gap: 30 });
    const second = row(
      [
        ['of it', 72],
        ['which goes on', 200],
      ],
      600 - 3 * 30 - 14,
    );
    const last = list(['value'], { top: 480 });
    expect(shown(find([...apart, second, ...last]))).toEqual([
      ...FOUR_SHOWN.slice(0, 3),
      'type / of it | use of type / which goes on',
      'value | use of value',
    ]);
    // Of three or fewer that stand apart for each that doesn't, all are entries.
    expect(shown(find([...apart, second]))).toEqual([...FOUR_SHOWN, 'of it | which goes on']);
  });

  it('keeps the addresses of its rows on both parts', () => {
    const rows = list(FOUR).map((each, i) => ({ ...each, ids: [`line-${i}`] }));
    const table = find(rows);
    const ids =
      table?.kind === 'pairs'
        ? table.pairs.map(({ left, right }) => [...left, ...right].map((each) => each.ids))
        : [];
    expect(ids).toEqual([0, 1, 2, 3].map((i) => [[`line-${i}`], [`line-${i}`]]));
    const plain = find(list(FOUR));
    expect(plain?.kind === 'pairs' && plain.pairs[0]?.left[0]).not.toHaveProperty('ids');
  });
});

describe('the end of a list in two columns', () => {
  const end = (next: PageRow) => find([...list(FOUR), next])?.end;

  it('is a row in neither column', () => {
    expect(end(row([['text', 100]], 540))).toBe(4);
    expect(end(row([['text', 200]], 540))).toBe(5);
    expect(end(row([['text', 230]], 540))).toBe(5);
  });

  it('is a text on the left alone, unless it is the next line of a term', () => {
    expect(end(row([['text', 72]], 544))).toBe(5);
    // 1.3 times 12 points below the last row, at 558.
    expect(end(row([['text', 72]], 542))).toBe(4);
    expect(end(row([['text', 72]], 544, { font: 'bold' }))).toBe(4);
    expect(end(row([['x'.repeat(24), 72]], 544))).toBe(4);
  });

  it('is a text of another size', () => {
    expect(end(row([['more', 200]], 544, { size: 13.5 }))).toBe(5);
    expect(end(row([['more', 200]], 544, { size: 13.6 }))).toBe(4);
  });
});

describe('what is no list in two columns', () => {
  it.each([
    ['the labels of references', ['[ISO 8601]', '[ISO 10646]', '[Merriam-Webster]']],
    ['the numbers of list items', ['1.', '2.', '3.']],
    ['bullets', ['•', '•', '•']],
    ['the lines of a contents list', ['Scope ......', 'Terms ......', 'Notes ......']],
    ['the numbers of sections', ['2.1', '2.2', '2.3']],
  ])('is text behind %s', (_, terms) => {
    expect(shown(find(list(['id', 'class', 'name'])))).toHaveLength(3);
    expect(find(list(terms))).toBeUndefined();
  });

  it('is a program', () => {
    const rows = FOUR.map((term, i) =>
      row(
        [
          [term, 72],
          ['ID', 200],
        ],
        600 - i * 14,
        { font: 'mono' },
      ),
    );
    expect(find(rows)).toBeUndefined();
  });

  it('is text without a gap', () => {
    expect(
      find(rowsDown(['One line.', 'Another line.', 'The third.', 'The last.'], 600)),
    ).toBeUndefined();
  });
});

describe('a list at the top of a page', () => {
  const rest = row([['the end of an entry', 200]], 614);

  it('can begin with the end of an entry', () => {
    const table = find([rest, ...list(FOUR)]);
    expect(table).toMatchObject({ end: 5, first: 0 });
    expect(shown(table)).toEqual([' | the end of an entry', ...FOUR_SHOWN]);
    // A little further to the left it is no part of it.
    expect(find([row([['the end', 199]], 614), ...list(FOUR)])).toMatchObject({ first: 0 });
    expect(find([row([['the end', 198]], 614), ...list(FOUR)])).toBeUndefined();
  });

  it('doesn’t begin with a line of the text above it', () => {
    const above = row('Terms', 614);
    expect(find([above, ...list(FOUR)])).toBeUndefined();
    expect(find([above, ...list(FOUR)], 1)).toMatchObject({ end: 5, first: 1 });
  });

  it('is the only one that can', () => {
    const above = row('A line above it.', 640);
    expect(find([above, rest, ...list(FOUR)], 1)).toBeUndefined();
    expect(find([above, rest, ...list(FOUR)], 2)).toMatchObject({ end: 6, first: 2 });
  });
});

describe('a page with many rows', () => {
  /** How often the pieces of text in the rows are looked at when a table is looked for in some of them, a measure of the work. */
  const workFor = (rows: readonly PageRow[], wanted: Iterable<number> = rows.keys()) => {
    let reads = 0;
    const counted = rows.map(({ runs, ...each }) => ({
      ...each,
      get runs() {
        reads++;
        return runs;
      },
    }));
    for (const i of wanted) expect(find(counted, i)).toBeUndefined();
    return reads;
  };
  const upTo = (count: number) => Array.from({ length: count }, (_, i) => i);
  const expectLinear = (page: (count: number) => PageRow[], count = 200) => {
    const [small, twice] = [workFor(page(count)), workFor(page(count * 2))];
    expect(small).toBeGreaterThan(200);
    expect(twice / small).toBeLessThan(2.4);
  };

  it('takes twice the work for twice the rows of text with gaps', () => {
    expectLinear((count) =>
      upTo(count).map((i) => {
        const start = 72 + (i % 40) * 3;
        return row(
          [
            ['A line that', start],
            ['has a gap', start + 130],
          ],
          9000 - i * 14,
        );
      }),
    );
  });

  it('looks at no more than 300 rows for each that can have the names of a table', () => {
    // All are bold, so that none has a row of text below it.
    const page = (count: number) =>
      upTo(count).map((i) =>
        row(
          [
            ['[1]', 72],
            ['A title', 200],
          ],
          9000 - i * 14,
          { font: 'bold' },
        ),
      );
    const work = workFor(page(400), [1]);
    expect(work).toBeGreaterThan(300);
    expect(workFor(page(800), [1])).toBe(work);
  });

  it('takes twice the work for twice the rows that each stand to the right of the one above', () => {
    // From 300 rows on, which is how many it looks at for each.
    expectLinear(
      (count) =>
        upTo(count).map((i) =>
          row(
            [
              ['ab', i * 90],
              ['cd', i * 90 + 45],
            ],
            20_000 - i * 14,
          ),
        ),
      600,
    );
  });
});
