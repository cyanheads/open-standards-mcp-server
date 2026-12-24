/**
 * @fileoverview SAML 2.0: its eight documents, the numbers that count their lines, and the errata that cite those numbers.
 * @module tests/services/sources/oasis/saml
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeAll, describe, expect, it } from 'vitest';
import type {
  Block,
  CatalogEntry,
  Erratum,
  ParsedDocument,
  ParsedSection,
} from '../../../../src/domain/model.js';
import { documentDefinitions, extractStatements } from '../../../../src/domain/statements.js';
import {
  isSamlPart,
  loadSamlErrata,
  readSaml,
  SAML_GROUP,
  samlEntries,
} from '../../../../src/services/sources/oasis/saml.js';
import { oasisAdapter } from '../../../../src/services/sources/oasis.js';
import { MOST_BYTES } from '../../../../src/services/sources/shared/pdf-reader.js';
import type { ListedEntry } from '../../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import { fixtureBytes } from '../../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../../helpers/listed-entries.js';
import { replaced } from '../../../helpers/nist-site.js';
import { approvalRow, LIST_URL, listPage } from '../../../helpers/oasis-list.js';
import { pageWords } from '../../../helpers/page-words.js';
import { brief, sectionAt, wordChanges } from '../../../helpers/pdf-pages.js';
import { type PlainText, plainPdf } from '../../../helpers/plain-pdf.js';

const FOLDER = 'https://docs.oasis-open.org/security/saml/v2.0/';
const CORE = `${FOLDER}saml-core-2.0-os.pdf`;
const ERRATA = `${FOLDER}sstc-saml-approved-errata-2.0.html`;
const MODIFIED = 'Sun, 05 Apr 2026 14:01:40 GMT';
const ETAG = 'W/"ad8af011ea53e306c3991a26f8ab1d8a"';

const unavailable = (url: string, message?: string) => ({
  code: JsonRpcErrorCode.ServiceUnavailable,
  data: { reason: 'source_unavailable', url },
  ...(message !== undefined && { message }),
});

let listed: ListedEntry[];
let entries: ReadonlyMap<string, CatalogEntry>;
beforeAll(async () => {
  const approval = approvalRow('Security Assertion Markup Language (SAML) v2.0');
  const { io } = fakeHosts({ [LIST_URL]: listPage([approval]) });
  listed = listedIn(await oasisAdapter.loadList('oasis', undefined, io));
  entries = catalogEntries(listed);
});

describe('the eight documents', () => {
  it('are entries with the date of the one approval that OASIS lists for them', () => {
    const own = listed.filter(isSamlPart);
    expect(own.map(({ id, series, textUrl, title }) => [id, series, textUrl, title])).toStrictEqual(
      [
        ['CORE', 'core', 'Assertions and Protocols'],
        ['BINDINGS', 'bindings', 'Bindings'],
        ['PROFILES', 'profiles', 'Profiles'],
        ['METADATA', 'metadata', 'Metadata'],
        ['AUTHN-CONTEXT', 'authn-context', 'Authentication Context'],
        ['CONFORMANCE', 'conformance', 'Conformance Requirements'],
        ['SEC-CONSIDER', 'sec-consider', 'Security and Privacy Considerations'],
        ['GLOSSARY', 'glossary', 'Glossary'],
      ].map(([name, file, subject]) => [
        `SAML-${name}-2.0`,
        `SAML-${name}`,
        `${FOLDER}saml-${file}-2.0-os.pdf`,
        `${subject} for the OASIS Security Assertion Markup Language (SAML) V2.0`,
      ]),
    );
    expect(own[4]).toStrictEqual({
      id: 'SAML-AUTHN-CONTEXT-2.0',
      body: 'oasis',
      title: 'Authentication Context for the OASIS Security Assertion Markup Language (SAML) V2.0',
      abstract:
        'This specification defines a syntax for the definition of authentication context declarations and an initial list of authentication context classes for use with SAML.',
      status: 'OASIS Standard',
      version: '2.0',
      series: 'SAML-AUTHN-CONTEXT',
      seriesDefault: true,
      group: 'saml',
      aliases: ['SAMLAuthCtx', 'saml-authn-context-2.0-os'],
      indexable: true,
      url: `${FOLDER}saml-authn-context-2.0-os.pdf`,
      textUrl: `${FOLDER}saml-authn-context-2.0-os.pdf`,
      published: '2005-03-01',
      updatedBy: ['SSTC-SAML-APPROVED-ERRATA-2.0'],
    });
  });

  it('are named by what they call each other', () => {
    expect(listed.filter(isSamlPart).map(({ aliases }) => aliases[0])).toStrictEqual([
      'SAMLCore',
      'SAMLBind',
      'SAMLProf',
      'SAMLMeta',
      'SAMLAuthCtx',
      'SAMLConf',
      'SAMLSec',
      'SAMLGloss',
    ]);
  });

  it('are the group "SAML 2.0", without their errata', async () => {
    const { io } = fakeHosts({ [LIST_URL]: listPage([]) });
    const list = await oasisAdapter.loadList('oasis', undefined, io);
    expect(list).toMatchObject({ groups: [SAML_GROUP] });
    expect(SAML_GROUP).toStrictEqual({
      id: 'SAML-2.0',
      members: [
        'SAML-CORE-2.0',
        'SAML-BINDINGS-2.0',
        'SAML-PROFILES-2.0',
        'SAML-METADATA-2.0',
        'SAML-AUTHN-CONTEXT-2.0',
        'SAML-CONFORMANCE-2.0',
        'SAML-SEC-CONSIDER-2.0',
        'SAML-GLOSSARY-2.0',
      ],
    });
    expect(isSamlPart({ id: 'SSTC-SAML-APPROVED-ERRATA-2.0' })).toBe(false);
  });

  it.each([
    ['SAML-CORE-2.0', 'core'],
    ['SAML-SEC-CONSIDER-2.0', 'sec-consider'],
    ['SAML-GLOSSARY-2.0', 'glossary'],
  ])('have the abstract that they print: %s', async (id, name) => {
    const { sections } = await documentOf(id, excerpt(name));
    const { blocks } = sectionAt(sections, 'front');
    expect(blocks.map(({ text }) => text)).toContain(`Abstract: ${entryIn(entries, id).abstract}`);
  });

  it('have no date while the list lacks their approval', () => {
    const own = samlEntries(listed.filter(({ id }) => !id.startsWith('SSTC-')));
    expect(own).toHaveLength(8);
    expect(own.filter((entry) => 'published' in entry || 'updatedBy' in entry)).toStrictEqual([]);
  });
});

const pdf = (body: Uint8Array): FakePage => ({
  body,
  contentType: 'application/pdf',
  etag: ETAG,
  lastModified: MODIFIED,
});
const excerpt = (name: string) => pdf(fixtureBytes(`oasis/saml/${name}.pdf`));

/** Reads what a host answers for one of the documents. */
async function read(id: string, page: FakePage, signal?: AbortSignal) {
  const entry = entryIn(entries, id);
  const { textUrl: url = '' } = entry;
  const { io, requests } = fakeHosts({ [url]: page }, signal);
  const result = await readSaml({ entry, have: undefined }, { url, version: 'os' }, io);
  return { requests, result };
}

async function documentOf(id: string, page: FakePage): Promise<ParsedDocument> {
  const { result } = await read(id, page);
  if (result.state !== 'read') throw new Error(`${id} was not read: ${JSON.stringify(result)}`);
  return result.document;
}

/** The lines that an address names, as the page counts them: `223-227`, or `243, 245`. */
function linesOf(ids: readonly string[] = []): string {
  const runs: [first: number, last: number][] = [];
  for (const number of ids.map((id) => Number(id.replace(/^line-/, '')))) {
    const open = runs.at(-1);
    if (open?.[1] === number - 1) open[1] = number;
    else runs.push([number, number]);
  }
  return runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ');
}

const blockRow = ({ ids, informative, kind, page, text }: Block) => [
  linesOf(ids),
  `p${page}`,
  informative ? `${kind}, informative` : kind,
  brief(text),
];
const rowsOf = (sections: readonly ParsedSection[], id: string) =>
  sectionAt(sections, id).blocks.map(blockRow);

/** What stands at the foot of a page, and the numbers of its lines, which the page draws after its text. */
const FOOT =
  /\nsaml-[a-z-]+-2\.0-os 15 March 2005\nCopyright © OASIS Open 2005\. All Rights Reserved\. Page \d+ of \d+(?:\n\d{1,3}(?=\n|$))+/g;

describe('the core', () => {
  let core: ParsedDocument;
  beforeAll(async () => {
    core = await documentOf('SAML-CORE-2.0', excerpt('core'));
  });

  it('is read from its one address', async () => {
    const { requests, result } = await read('SAML-CORE-2.0', excerpt('core'));
    expect(requests).toStrictEqual([{ url: CORE }]);
    expect(result).toStrictEqual({
      state: 'read',
      document: {
        entryId: 'SAML-CORE-2.0',
        version: 'os',
        isLatest: true,
        partial: false,
        sections: expect.any(Array),
        stamp: { etag: ETAG, lastModified: MODIFIED, readAt: READ_AT },
        // The approval is of 1 March.
        statusText: 'OASIS Standard, 15 March 2005',
        convention: {
          quote:
            'The keywords "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this specification are to be interpreted as described in IETF RFC 2119 [RFC 2119].',
          url: `${CORE}#page=7`,
          caseRule: 'upper',
        },
      },
    });
  });

  it('has the sections of its contents list, each with the number of its line', () => {
    expect(
      core.sections.map(({ heading, id, ids, level, parent, role, url }) => [
        linesOf(ids),
        url.replace(CORE, ''),
        `${level} ${parent ?? '-'}`,
        id,
        heading,
        role,
      ]),
    ).toStrictEqual([
      ['', '#page=1', '1 -', 'front', 'Front matter', 'front'],
      ['60', '#page=3', '1 -', 'table-of-contents', 'Table of Contents', 'toc'],
      ['222', '#page=7', '1 -', '1', 'Introduction', 'body'],
      ['239', '#page=7', '2 1', '1.1', 'Notation', 'body'],
      ['257', '#page=8', '2 1', '1.2', 'Schema Organization and Namespaces', 'body'],
      ['272', '#page=8', '2 1', '1.3', 'Common Data Types', 'body'],
      ['275', '#page=8', '3 1.3', '1.3.1', 'String Values', 'body'],
    ]);
    // A number is no fragment.
    expect(core.sections.filter((section) => 'anchor' in section)).toStrictEqual([]);
    expect(core.sections.filter(({ informative }) => informative)).toStrictEqual([]);
  });

  it('has the numbers of its lines, which are no part of its text', () => {
    expect(rowsOf(core.sections, '1')).toStrictEqual([
      [
        '223-227',
        'p7',
        'paragraph',
        'The Security Assertion Markup Language (SAML) … managing a SAML system.',
      ],
      [
        '228-233',
        'p7',
        'paragraph',
        'SAML assertions and protocol messages are … when using SAML features.',
      ],
      [
        '234-237',
        'p7',
        'paragraph',
        'For additional explanation of SAML terms … that comprise SAML V2.0.',
      ],
      [
        '238',
        'p7',
        'paragraph',
        'The following sections describe how to understand the rest of this specification.',
      ],
    ]);
    expect(sectionAt(core.sections, '1').blocks[0]?.text).toBe(
      'The Security Assertion Markup Language (SAML) defines the syntax and processing semantics of assertions made about a subject by a system entity. In the course of making, or relying upon such assertions, SAML system entities may use other protocols to communicate either regarding an assertion itself, or the subject of an assertion. This specification defines both the structure of SAML assertions, and an associated set of protocols, in addition to the processing rules involved in managing a SAML system.',
    );
  });

  it('has programs, notes, and a table without numbers', () => {
    expect(rowsOf(core.sections, '1.1')).toStrictEqual([
      [
        '240-242',
        'p7',
        'paragraph',
        'The keywords "MUST", "MUST NOT", "REQUIRED", … RFC 2119 [RFC 2119].',
      ],
      // Line 244 is blank.
      [
        '243, 245',
        'p7',
        'code',
        'Listings of SAML schemas appear like this.\n\nExample code listings appear like this.',
      ],
      [
        '246',
        'p7',
        'note, informative',
        'Note: Notes like this are sometimes used to highlight non-normative commentary.',
      ],
      [
        '247-251',
        'p7',
        'paragraph',
        'This specification uses schema documents conforming … by the schema documents.',
      ],
      [
        '252-254',
        'p7',
        'paragraph',
        'Conventional XML namespace prefixes are used … present in the example:',
      ],
      ['', 'p7', 'table', expect.stringMatching(/^Prefix\tXML Namespace\tComments\nsaml:\t/)],
      [
        '255-256',
        'p8',
        'paragraph',
        'This specification uses the following typographical … <ns:ForeignElement>, XMLAttribute, Datatype, OtherKeyword.',
      ],
    ]);
  });

  it('has a contents list with a line for each of its 160 entries', () => {
    const { blocks } = sectionAt(core.sections, 'table-of-contents');
    expect(blocks.map(({ ids }) => linesOf(ids))).toStrictEqual(
      Array.from({ length: 160 }, (_, i) => String(61 + i)),
    );
    expect(blocks.map(({ text }) => text.replace(/\s*\.{3,}\s*/, ' p')).at(-1)).toBe(
      'Appendix B. Notices p86',
    );
  });

  it('states requirements by the page they are on', () => {
    const { statements } = extractStatements(core);
    expect(
      statements
        .filter(({ sectionId }) => sectionId === '1.3.1')
        .map(({ keywords, page, text }) => [keywords, page, brief(text)]),
    ).toStrictEqual([
      [
        ['MUST'],
        8,
        'Unless otherwise noted in this specification … Recommendation [XML] Section 2.3).',
      ],
      [['MUST'], 8, 'Unless otherwise noted in this specification … an exact binary comparison.'],
      [
        ['MUST NOT'],
        8,
        'In particular, SAML implementations and deployments … or conversion of locale-specific',
      ],
    ]);
  });

  it('has every word of its pages but the feet and a header that is printed again', async () => {
    const { added, lost } = await wordChanges('oasis/saml/core.pdf', core.sections, [FOOT]);
    // The table goes on over the page.
    expect(lost).toStrictEqual(['Comments', 'Namespace', 'Prefix', 'XML']);
    expect(added).toStrictEqual([]);
  });
});

describe('the glossary', () => {
  let glossary: ParsedDocument;
  beforeAll(async () => {
    glossary = await documentOf('SAML-GLOSSARY-2.0', excerpt('glossary'));
  });

  it('defines the terms of its left column', () => {
    const { blocks } = sectionAt(glossary.sections, '1');
    const rows = blocks.map(({ ids, kind, marker, page, terms = [] }) =>
      [`p${page}`, linesOf(ids), kind, ...(marker ? [marker] : []), terms.join(' | ')]
        .filter(Boolean)
        .join(' '),
    );
    expect(rows).toStrictEqual([
      'p4 64-65 paragraph',
      'p4 66-69 paragraph',
      'p4 70-71 paragraph',
      'p4 72 paragraph',
      // "Term" and "Definition", over the two columns.
      'p4 74 paragraph',
      'p4 76-78 definition Access',
      'p4 79-82 definition Access Control',
      'p4 83-90 definition Access Control Information',
      'p4 91-93 definition Access Rights',
      'p4 94-96 definition Account',
      'p4 97-101 definition Account Linkage',
      'p4 102-103 definition Active Role',
      'p5 104-116 definition Administrative Domain',
      'p5 117-122 definition Administrator',
      'p5 123-124 definition Affiliation | Affiliation Group',
      'p5 125-127 definition Anonymity',
      'p5 128 definition Artifact',
      'p5 129-132 definition Assertion',
      'p5 133-134 definition Asserting Party',
      'p5 135-145 definition Attribute',
      'p5 146 definition Attribute Authority',
      'p5 147-148 definition Attribute Assertion',
      'p5 149-151 definition Authentication',
      'p6 152-153 definition Authentication Assertion',
      'p6 154-155 definition Authentication Authority',
      'p6 156-161 definition Authorization',
      'p6 162-164 definition Authorization Decision',
      'p6 165-166 definition Authorization Decision Assertion',
      'p6 167-170 definition Back Channel',
      'p6 171-177 definition Binding | Protocol Binding',
      'p6 178-179 definition Credentials',
      'p6 180-182 definition End User',
      'p6 183-186 definition Federated Identity',
      'p6 187 definition Federate',
      'p6 188 definition Federation',
      // Its two senses have no numbers on the page.
      'p6 list_item a)',
      'p6 list_item b)',
      'p6 189-193 definition Front Channel',
    ]);
    expect(
      blocks.filter(({ ids }) => /^(?:103|124|128)$/.test(linesOf(ids).split('-').at(-1) ?? '')),
    ).toStrictEqual([
      {
        kind: 'definition',
        ids: ['line-102', 'line-103'],
        page: 4,
        terms: ['Active Role'],
        text: 'Active Role\nA role that a system entity has donned when performing some operation, for example accessing a resource.',
      },
      {
        kind: 'definition',
        ids: ['line-123', 'line-124'],
        page: 5,
        terms: ['Affiliation', 'Affiliation Group'],
        text: 'Affiliation, Affiliation Group\nA set of system entities that share a single namespace (in the federated sense) of identifiers for principals.',
      },
      {
        kind: 'definition',
        ids: ['line-128'],
        page: 5,
        terms: ['Artifact'],
        text: 'Artifact\nSee SAML Artifact.',
      },
    ]);
  });

  it('gives each of two names a row among the definitions', () => {
    const url = `${FOLDER}saml-glossary-2.0-os.pdf#page=4`;
    const own = documentDefinitions(glossary).filter(({ term }) => /Binding/.test(term));
    expect(
      own.map(({ basis, sectionId, term, url }) => [term, basis, sectionId, url]),
    ).toStrictEqual([
      ['Binding', 'terminology_section', '1', url],
      ['Protocol Binding', 'terminology_section', '1', url],
    ]);
  });

  it('has every word of its pages but the feet', async () => {
    expect(await wordChanges('oasis/saml/glossary.pdf', glossary.sections, [FOOT])).toStrictEqual({
      added: [],
      lost: [],
    });
  });
});

describe('the security considerations', () => {
  it('are informative as a whole, by their abstract', async () => {
    const { sections } = await documentOf('SAML-SEC-CONSIDER-2.0', excerpt('sec-consider'));
    expect(sections.map(({ id, informative }) => [id, informative])).toStrictEqual([
      ['front', true],
      ['table-of-contents', true],
      ['1', true],
    ]);
    expect(rowsOf(sections, 'front')[6]).toStrictEqual([
      '43-45',
      'p2',
      'paragraph',
      'Abstract: This non-normative specification describes and … privacy properties of SAML.',
    ]);
  });
});

/** A line of a small file: the number beside it, and its text. */
type Line = readonly [
  number: string,
  text: string,
  given?: Partial<PlainText> & { beside?: Partial<PlainText>; gap?: number },
];

/** A page whose numbers stand 49 points from the left in 8 points, as SAML's do, unless `beside` says otherwise. */
function numbered(lines: readonly Line[]): FakePage {
  let y = 720;
  return pdf(
    plainPdf([
      lines.flatMap(([number, text, { beside, gap = 12, ...given } = {}]) => {
        y -= gap;
        return [
          ...(number === '' ? [] : [{ size: 8, text: number, x: 49, y, ...beside }]),
          ...(text === '' ? [] : [{ text, y, ...given }]),
        ];
      }),
    ]),
  );
}

const TITLE: readonly Line[] = [
  ['1', 'Core'],
  ['2', 'OASIS Standard, 15 March 2005', { gap: 30 }],
  ['3', 'Document identifier: saml-core-2.0-os', { gap: 30 }],
];
const HEADING: Line = ['4', '1 Introduction', { font: 'bold', gap: 30, size: 14 }];

/** The one paragraph below the title and the heading: its lines, and its text. */
async function underHeading(lines: readonly Line[]) {
  const { sections } = await documentOf('SAML-CORE-2.0', numbered([...TITLE, HEADING, ...lines]));
  return sectionAt(sections, '1').blocks.map(({ ids = [], text }) => [linesOf(ids), text]);
}

describe('the numbers in the margin', () => {
  it('go on after up to three that are missing', async () => {
    expect(
      await underHeading([
        ['5', 'five'],
        ['9', 'nine'],
        ['14', 'fourteen'],
        ['10', 'ten'],
      ]),
    ).toStrictEqual([['5, 9-10', 'five nine fourteen ten']]);
  });

  it('are those of a footnote when they don’t go on, and name nothing', async () => {
    expect(
      await underHeading([
        ['5', 'five'],
        ['5', 'five again'],
        ['1', 'a footnote'],
        ['6', 'six'],
      ]),
    ).toStrictEqual([['5-6', 'five five again a footnote six']]);
  });

  it('stand beside a blank line, too', async () => {
    expect(
      await underHeading([
        ['5', 'five'],
        ['6', ''],
        ['7', 'seven', { gap: 18 }],
      ]),
    ).toStrictEqual([
      ['5', 'five'],
      ['7', 'seven'],
    ]);
  });

  it('are small, have up to four digits, and stand at the edge', async () => {
    const boxes = (beside: Partial<PlainText>) => underHeading([['5', 'boxes', { beside }]]);
    const inMargin = [['5', 'boxes']];
    const inText = [['', '5 boxes']];
    expect(await boxes({ size: 9 })).toStrictEqual(inMargin);
    expect(await boxes({ size: 9.5 })).toStrictEqual(inText);
    expect(await boxes({ x: 62 })).toStrictEqual(inMargin);
    expect(await boxes({ x: 62.5 })).toStrictEqual(inText);
    const beside = { x: 40 };
    expect(await underHeading([['5000', 'boxes', { beside }]])).toStrictEqual([['', 'boxes']]);
    expect(await underHeading([['50000', 'boxes', { beside }]])).toStrictEqual([
      ['', '50000 boxes'],
    ]);
    expect(await underHeading([['5a', 'boxes']])).toStrictEqual([['', '5a boxes']]);
  });
});

/** In the encoding of the file's fonts. */
const BULLET = String.fromCodePoint(0x95);

describe('a note', () => {
  it('is a paragraph that begins with "Note:"', async () => {
    const { sections } = await documentOf(
      'SAML-CORE-2.0',
      numbered([
        ...TITLE,
        HEADING,
        ['5', 'Note: this one is.', { gap: 30 }],
        ['6', 'Note that this one is not.', { gap: 30 }],
        ['7', 'See Note: 7.', { gap: 30 }],
        ['8', `${BULLET} Note: that is an item.`, { gap: 30 }],
      ]),
    );
    const { blocks } = sectionAt(sections, '1');
    expect(blocks[0]).toStrictEqual({
      kind: 'note',
      ids: ['line-5'],
      informative: true,
      page: 1,
      text: 'Note: this one is.',
    });
    expect(blocks.map(({ informative, kind }) => [kind, informative])).toStrictEqual([
      ['note', true],
      ['paragraph', undefined],
      ['paragraph', undefined],
      ['list_item', undefined],
    ]);
  });
});

describe('the title page', () => {
  it('gives the status alone when it has no date', async () => {
    const [first, , last] = TITLE;
    if (!first || !last) throw new Error('The title page has three lines.');
    const { statusText } = await documentOf(
      'SAML-CORE-2.0',
      numbered([first, ['2', 'OASIS Standards', { gap: 30 }], last, HEADING, ['5', 'five']]),
    );
    expect(statusText).toBe('OASIS Standard');
  });

  it('says what is non-normative, and no other page does', async () => {
    const { sections } = await documentOf(
      'SAML-CORE-2.0',
      numbered([
        ...TITLE,
        HEADING,
        ['5', 'This non-normative specification is another.', { gap: 30 }],
      ]),
    );
    expect(sections.map(({ informative }) => informative)).toStrictEqual([false, false]);
  });
});

describe('a document that can’t be read', () => {
  it('is not at its address', async () => {
    expect((await read('SAML-CORE-2.0', { status: 404 })).result).toStrictEqual({
      state: 'unreadable',
      why: 'broken_link',
    });
  });

  it('is larger than 25 MB', async () => {
    // Blanks, since PDF.js takes four times as long to look through zeros.
    const blanks = (bytes: number) => pdf(new Uint8Array(bytes).fill(0x20));
    expect((await read('SAML-CORE-2.0', blanks(MOST_BYTES + 1))).result).toStrictEqual({
      state: 'unreadable',
      why: 'too_large',
    });
    // One of 25 MB is looked at.
    await expect(read('SAML-CORE-2.0', blanks(MOST_BYTES))).rejects.toMatchObject(
      unavailable(CORE, "The publisher's file could not be read as a PDF."),
    );
  });

  it('has no text', async () => {
    expect((await read('SAML-CORE-2.0', pdf(plainPdf([[]])))).result).toStrictEqual({
      state: 'unreadable',
      why: 'no_text',
    });
  });

  it('is damaged, or no PDF', async () => {
    const whole = fixtureBytes('oasis/saml/core.pdf');
    for (const body of [
      new Uint8Array(),
      whole.slice(0, whole.length / 2),
      fixtureBytes('oasis/pages/not-found.html'),
    ]) {
      await expect(read('SAML-CORE-2.0', pdf(body))).rejects.toMatchObject(
        unavailable(CORE, "The publisher's file could not be read as a PDF."),
      );
    }
  });

  it('is another document, or only a title page', async () => {
    const message = 'The file for SAML-CORE-2.0 is not that document.';
    await expect(read('SAML-CORE-2.0', excerpt('glossary'))).rejects.toMatchObject(
      unavailable(CORE, message),
    );
    await expect(read('SAML-CORE-2.0', numbered(TITLE))).rejects.toMatchObject(
      unavailable(CORE, message),
    );
    await expect(
      read(
        'SAML-CORE-2.0',
        numbered([...TITLE, ['4', 'Introduction', { font: 'bold', size: 14 }], ['5', 'five']]),
      ),
    ).rejects.toMatchObject(unavailable(CORE, message));
    // A page that only cites it has the name, and not on its title page.
    await expect(
      read(
        'SAML-CORE-2.0',
        numbered([
          ['1', 'Another'],
          ['2', '1 Introduction', { font: 'bold', gap: 30, size: 14 }],
          ['3', 'See saml-core-2.0-os.'],
        ]),
      ),
    ).rejects.toMatchObject(unavailable(CORE, message));
  });

  it('is none of the eight', async () => {
    const entry = entryIn(entries, 'SSTC-SAML-APPROVED-ERRATA-2.0');
    const { io, requests } = fakeHosts({});
    await expect(
      readSaml({ entry, have: undefined }, { url: ERRATA, version: 'os' }, io),
    ).rejects.toThrow('SSTC-SAML-APPROVED-ERRATA-2.0 is no part of SAML 2.0.');
    expect(requests).toStrictEqual([]);
  });

  it('comes from a host that fails', async () => {
    for (const page of [{ status: 500 }, { status: 403 }, { fails: unreachable(CORE) }]) {
      await expect(read('SAML-CORE-2.0', page)).rejects.toMatchObject(unavailable(CORE));
    }
  });

  it('is no longer wanted, before the request or after it', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    await expect(read('SAML-CORE-2.0', excerpt('core'), AbortSignal.abort(reason))).rejects.toBe(
      reason,
    );

    const controller = new AbortController();
    const entry = entryIn(entries, 'SAML-CORE-2.0');
    const { io } = fakeHosts({ [CORE]: excerpt('core') }, controller.signal);
    const { bytes } = io.http;
    io.http.bytes = async (request, scope) => {
      const answer = await bytes(request, scope);
      controller.abort(reason);
      return answer;
    };
    await expect(
      readSaml({ entry, have: undefined }, { url: CORE, version: 'os' }, io),
    ).rejects.toBe(reason);
  });
});

describe('a stored copy', () => {
  it('stands while the file has not changed', async () => {
    const entry = entryIn(entries, 'SAML-CORE-2.0');
    const have = { etag: ETAG, lastModified: MODIFIED, readAt: '2026-12-17T06:00:00.000Z' };
    const { io, requests } = fakeHosts({ [CORE]: excerpt('core') });
    expect(await readSaml({ entry, have }, { url: CORE, version: 'os' }, io)).toStrictEqual({
      state: 'unchanged',
    });
    expect(requests).toStrictEqual([{ url: CORE, ifNoneMatch: ETAG, ifModifiedSince: MODIFIED }]);
  });
});

/** The markup of the page. It is in Windows-1252, and `errataPage()` gives the same bytes back. */
const errataMarkup = () =>
  new TextDecoder('windows-1252').decode(fixtureBytes('oasis/saml/errata.html'));
const markupOf = (item: string, markup = errataMarkup()) => {
  const [found] =
    new RegExp(`<h2[^>]*>(?:(?!<h[12]).)*?${item}:(?:(?!<h[12]).)*`, 's').exec(markup) ?? [];
  if (found === undefined) throw new Error(`The page has no ${item}.`);
  return found;
};
/** The items that the excerpt has. */
const KEPT = 19;

/** The page with as many items as its row check asks for: E22, which has no wording, stands in it again under other numbers. */
function errataPage(markup = errataMarkup(), items = 80): FakePage {
  const more = Array.from({ length: items - KEPT }, (_, i) =>
    replaced(markupOf('E22', markup), 'E22:', `E${200 + i}:`),
  );
  const page = replaced(markup, markupOf('E36', markup), more.join('') + markupOf('E36', markup));
  const latin = [...page].map((letter) => WINDOWS_1252.get(letter) ?? letter).join('');
  return {
    body: new Uint8Array(Buffer.from(latin, 'latin1')),
    contentType: 'text/html',
    lastModified: 'Tue, 21 Apr 2026 11:01:23 GMT',
  };
}
/** The characters of the page that Windows-1252 has where Latin-1 has control characters. */
const WINDOWS_1252 = new Map(
  [0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x85].map((byte) => [
    new TextDecoder('windows-1252').decode(new Uint8Array([byte])),
    String.fromCodePoint(byte),
  ]),
);

async function errataIn(page: FakePage): Promise<Erratum[]> {
  const list = await loadSamlErrata(undefined, fakeHosts({ [ERRATA]: page }).io);
  if (list.state !== 'loaded') throw new Error(`The list is ${list.state}.`);
  return list.errata ?? [];
}

describe('the approved errata', () => {
  let errata: ReadonlyMap<string, Erratum>;
  const at = (id: string): Erratum => {
    const erratum = errata.get(id);
    if (erratum === undefined) throw new Error(`There is no ${id}.`);
    return erratum;
  };
  beforeAll(async () => {
    errata = new Map((await errataIn(errataPage())).map((erratum) => [erratum.id, erratum]));
  });

  it('are read from one page, and name no document of their own', async () => {
    const { io, requests } = fakeHosts({ [ERRATA]: errataPage() });
    expect(await loadSamlErrata(undefined, io)).toStrictEqual({
      state: 'loaded',
      entries: [],
      errata: expect.any(Array),
      stamp: { lastModified: 'Tue, 21 Apr 2026 11:01:23 GMT', readAt: READ_AT },
    });
    expect(requests).toStrictEqual([{ url: ERRATA }]);
  });

  it('say which section they change, what it says, and what it should say', () => {
    expect(at('SAMLBind-E1')).toStrictEqual({
      id: 'SAMLBind-E1',
      entryId: 'SAML-BINDINGS-2.0',
      status: 'verified',
      notes: 'Relay State for HTTP Redirect',
      sectionText:
        'Change [SAMLBind] Section 3.4.3 at lines 551-553 to reflect the fact that, indeed, the RelayState parameter is covered by the query string signature described in Section 3.4.4.1 (DEFLATE encoding). Note that Section 3.5.3, which has similar original wording, remains correct for its case.',
      sections: ['3.4.3', '3.4.4.1', '3.5.3'],
      url: `${ERRATA}#__RefHeading__8038_1983180497`,
      original:
        'RelayState data MAY be included with a SAML protocol message transmitted with this binding. The value MUST NOT exceed 80 bytes in length and SHOULD be integrity protected by the entity creating the message. Signing is not realistic given the space limitation, but because the value is exposed to third-party tampering, the entity SHOULD insure that the value has not been tampered with by using a checksum, a pseudo-random value, or similar means.',
      corrected:
        'RelayState data MAY be included with a SAML protocol message transmitted with this binding. The value MUST NOT exceed 80 bytes in length and SHOULD be integrity protected by the entity creating the message, either via a digital signature (see Section 3.4.4.1) or by some independent means.',
    });
  });

  it('are one for each document that an item changes, with its own sections', () => {
    const own = [...errata.values()].filter(({ id }) => !/-E2\d\d$/.test(id));
    expect(own.map(({ entryId, id, sections }) => [id, entryId, sections.join(' ')])).toStrictEqual(
      [
        ['SAMLBind-E1', 'SAML-BINDINGS-2.0', '3.4.3 3.4.4.1 3.5.3'],
        ['SAMLCore-E12', 'SAML-CORE-2.0', '3.6'],
        ['SAMLProf-E12', 'SAML-PROFILES-2.0', '4.5'],
        ['SAMLCore-E13', 'SAML-CORE-2.0', expect.any(String)],
        ['SAMLBind-E21', 'SAML-BINDINGS-2.0', '3.3.3'],
        ['SAMLProf-E22', 'SAML-PROFILES-2.0', '4.2.4.1'],
        ['SAMLCore-E36', 'SAML-CORE-2.0', '2.7.4.2'],
        ['SAMLCore-E38', 'SAML-CORE-2.0', '3.7.1'],
        ['SAMLProf-E38', 'SAML-PROFILES-2.0', '4.4.4.1'],
        ['SAMLProf-E39', 'SAML-PROFILES-2.0', '8.5.6'],
        ['SAMLProf-E54', 'SAML-PROFILES-2.0', '4.2.3.1'],
        ['SAMLSec-E64', 'SAML-SEC-CONSIDER-2.0', '7.1.1.9'],
        // "Change section 3.3.2.2.1, lines 1817-1819."
        ['SAMLCore-E65', 'SAML-CORE-2.0', '3.3.2.2.1 3.4.1.5.1'],
        ['SAMLMeta-E66', 'SAML-METADATA-2.0', ''],
        ['SAMLCore-E74', 'SAML-CORE-2.0', ''],
        ['SAMLBind-E74', 'SAML-BINDINGS-2.0', ''],
        ['SAMLProf-E74', 'SAML-PROFILES-2.0', ''],
        ['SAMLMeta-E74', 'SAML-METADATA-2.0', ''],
        ['SAMLAuthCtx-E74', 'SAML-AUTHN-CONTEXT-2.0', ''],
        ['SAMLConf-E74', 'SAML-CONFORMANCE-2.0', ''],
        ['SAMLSec-E74', 'SAML-SEC-CONSIDER-2.0', ''],
        // "New in Sections 2.3.1 and 2.3.2, before lines 336 and 409:"
        ['SAMLMeta-E76', 'SAML-METADATA-2.0', '2.3.1 2.3.2 2.4.1 2.5'],
        ['SAMLCore-E81', 'SAML-CORE-2.0', '5.4.1'],
        ['SAMLMeta-E81', 'SAML-METADATA-2.0', '3.1.1'],
        // "Section 3.4.5.2. before line 678, Section 3.5.5.2. before line 861"
        ['SAMLBind-E90', 'SAML-BINDINGS-2.0', '3.1.1 3.4.5.2 3.5.5.2 3.6.5.2'],
        ['SAMLProf-E90', 'SAML-PROFILES-2.0', '4.1.5 4.2.5'],
        ['SAMLCore-E91', 'SAML-CORE-2.0', ''],
        ['SAMLMeta-E91', 'SAML-METADATA-2.0', ''],
        // "Replace Section 6.2 in [SAMLCore]", "Section 4.2.2 of [SAMLSec]", "Add new Section 4.6 to [SAMLSec]"
        ['SAMLCore-E93', 'SAML-CORE-2.0', '6.2'],
        ['SAMLProf-E93', 'SAML-PROFILES-2.0', '4.1.3.5 4.1.4.3 4.2.5 6.4.2'],
        ['SAMLSec-E93', 'SAML-SEC-CONSIDER-2.0', '4.2.2 4.6'],
        ['SAMLMeta-E94', 'SAML-METADATA-2.0', '4.3.1 4.3.2'],
      ],
    );
  });

  it('name a section whose number is one digit', () => {
    // "Change [SAMLCore] Section 2 at lines 357-358 to complete the list …" names § 2.
    expect(at('SAMLCore-E13').sections).toStrictEqual(['2']);
  });

  it('have the wording that is for their document', () => {
    const wording = (id: string) => {
      const { corrected = '', original = '' } = at(id);
      return [brief(original), ...corrected.split('\n\n').map(brief)];
    };
    expect(wording('SAMLCore-E38')).toStrictEqual([
      '<SessionIndex> [Optional]\nThe identifier that indexes this session at the message recipient.',
      '<SessionIndex> [Optional]\nThe index of the session … that is being terminated.',
    ]);
    expect(wording('SAMLProf-E38')).toStrictEqual([
      '',
      "If the requester is a session … the principal's applicable sessions.",
    ]);
    // Two changes to one document are apart.
    expect(wording('SAMLCore-E12')).toStrictEqual([
      '',
      'After establishing a name identifier for … them a <ManageNameIDRequest> message.',
      'If the requester is the identity … be changed once established).',
    ]);
    expect(wording('SAMLProf-E12')).toStrictEqual([
      '',
      'Subsequently, the identity provider may wish … principal in the future.',
    ]);
    // One wording for both.
    for (const id of ['SAMLCore-E81', 'SAMLMeta-E81']) {
      expect(wording(id)).toStrictEqual([
        'SAML processors SHOULD support the use … algorithm identified by http://www.w3.org/2000/09/xmldsig#rsa-sha1.',
        'Any algorithm defined for use with … specification MAY be used.',
      ]);
    }
    // "Strike [SAMLCore], lines 3439-3440:" is about the core alone.
    expect(at('SAMLCore-E74').original).toMatch(/^\[RFC 3075\] D\. Eastlake, J\. Reagle/);
    expect(at('SAMLBind-E74').original).toMatch(/^If the Format value is omitted/);
    expect(at('SAMLBind-E74').original).not.toContain('RFC 3075');
  });

  it('have the lines of a wording as the page divides them', () => {
    expect(at('SAMLCore-E36')).toMatchObject({
      original:
        'Namespace [Optional]\nA URI reference representing the namespace in which the name of the specified action is to be interpreted. If this element is absent, the namespace urn:oasis:names:tc:SAML:1.0:action:rwedc-negation specified in Section 8.1.2 is in effect.',
      corrected:
        'Namespace [Required]\nA URI reference representing the namespace in which the name of the specified action is to be interpreted.',
    });
    expect(at('SAMLProf-E39').corrected).toBe(
      [
        '<saml:Attribute',
        '  xmlns:xacmlprof="urn:oasis:names:tc:SAML:2.0:profiles:attribute:XACML"',
        '  xmlns:ldapprof="urn:oasis:names:tc:SAML:2.0:profiles:attribute:LDAP"',
        '  xacmlprof:DataType="http://www.w3.org/2001/XMLSchema#string"',
        '  NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:uri"',
        '  Name="urn:oid:2.5.4.42" FriendlyName="givenName">',
        '  <saml:AttributeValue xsi:type="xs:string"',
        '  ldapprof:Encoding="LDAP">By-Tor</saml:AttributeValue>',
        '</saml:Attribute>',
      ].join('\n'),
    );
  });

  it('say all that stands above a wording but "Original:" and "New:"', () => {
    expect(at('SAMLProf-E39').sectionText).toBe(
      'Note: E39 corrects text in a section that is affected by E53, which deprecates the entire section. Please see E53 for details.\nChange [SAMLProf] Section 8.5.6 at lines 2095-2098 to move the ldapprof:Encoding attribute to the correct location.',
    );
    // "Old:" is another word for "Original:".
    expect(at('SAMLMeta-E94').sectionText?.split('\n').slice(1)).toStrictEqual([
      'Change lines 320-321, 380-381, 561-562, and 955-956 of [SAMLMeta] to:',
      'Change Section 4.3.1, lines 1396-1400 of [SAMLMeta]:',
      'Add new Section 4.3.2 to [SAMLMeta], after line 1405:',
    ]);
  });

  it('can only describe the change', () => {
    expect(at('SAMLProf-E22')).toStrictEqual({
      id: 'SAMLProf-E22',
      entryId: 'SAML-PROFILES-2.0',
      status: 'verified',
      notes: 'Error in Profile/ECP',
      sectionText:
        'Change [SAMLProf] Section 4.2.4.1 at line 907 to refer to the AssertionConsumerServiceURL attribute rather than the AssertionServiceConsumerURL attribute. This was a typographical error.',
      sections: ['4.2.4.1'],
      url: `${ERRATA}#__RefHeading__8072_1983180497`,
    });
  });

  it('link the first of the anchors in their heading', () => {
    expect(at('SAMLProf-E54').url).toBe(`${ERRATA}#OLE_LINK14`);
    expect(at('SAMLProf-E54').notes).toBe('Corrections to ECP URN');
  });

  it('name a section with the document that is named last', async () => {
    const sectionsWithout = async (from: string, to: string) =>
      (await errataIn(errataPage(replaced(errataMarkup(), from, to))))
        .filter(({ id }) => id.endsWith('-E93'))
        .map(({ id, sections }) => [id, sections.join(' ')]);
    // Without the line above it, "Add new Section 4.6 to [SAMLSec]" follows one about the profiles.
    expect(
      await sectionsWithout('Add text to Section 4.2.2 of [SAMLSec], at line 371:', ''),
    ).toStrictEqual([
      ['SAMLCore-E93', '6.2'],
      ['SAMLProf-E93', '4.1.3.5 4.1.4.3 4.2.5 6.4.2'],
      ['SAMLSec-E93', '4.6'],
    ]);
    expect(
      await sectionsWithout('Section 4.1.4.3 of [SAMLProf], after', 'Section 4.1.4.3, after'),
    ).toStrictEqual([
      ['SAMLCore-E93', '6.2'],
      ['SAMLProf-E93', '4.1.3.5 4.1.4.3 4.2.5 6.4.2'],
      ['SAMLSec-E93', '4.2.2 4.6'],
    ]);
  });

  it('link the page when their heading has no anchor, whatever their text has', async () => {
    const heading = '<a\r\nname="__RefHeading__8072_1983180497"></a>E22:';
    const markup = replaced(errataMarkup(), heading, 'E22:');
    const withAnchor = replaced(
      markup,
      'Change [SAMLProf] Section 4.2.4.1',
      '<a name="OLE_LINK3"></a>Change [SAMLProf] Section 4.2.4.1',
    );
    const found = await errataIn(errataPage(withAnchor));
    expect(found.find(({ id }) => id === 'SAMLProf-E22')?.url).toBe(ERRATA);
  });

  it('are none of the examples, the contents, and the names around them', () => {
    const page = errataMarkup();
    const texts = JSON.stringify([...errata.values()]);
    for (const other of ['This is the wholly new content', 'Eve Maler', 'E90: RelayState']) {
      expect(page).toContain(other);
      expect(texts).not.toContain(other);
    }
  });

  it('leave out what the page has struck through', () => {
    // § 1: "text to be removed" is "both highlighted in bold and struck through".
    expect(at('SAMLSec-E64').corrected).toBe(
      'Cookies posted by identity providers MAY be used to support this validation process, though SAML V2.0 does not mandate a cookie-based approach.',
    );
    // One space is left where struck words had one on each side: "in the ~~format and/or~~ value".
    expect(at('SAMLProf-E12').corrected).toMatch(/a change in the value that it will use/);
    // The old wording keeps its struck words: E74 takes a whole reference out.
    expect(at('SAMLCore-E74').original).toMatch(/^\[RFC 3075\] D\. Eastlake/);
  });

  it('keep the space behind struck words that have none before them', async () => {
    const markup = replaced(errataMarkup(), 'in the <b><s>format', 'in the<b><s> format');
    const found = await errataIn(errataPage(markup));
    expect(found.find(({ id }) => id === 'SAMLProf-E12')?.corrected).toMatch(
      /a change in the value that it will use/,
    );
  });

  it('have a bullet where the page shows one', () => {
    // It is an "l" in Wingdings. The words "at a minimum" behind the address are struck through.
    expect(at('SAMLBind-E21').corrected).toBe(
      '• The HTTP PAOS Header field MUST be present and specify the PAOS version with "urn:liberty:paos:2003-08".',
    );
  });

  it('have a wording under "New at" as the new one, whatever its class', () => {
    // E74 has both references in `Erratatext-original`, the second below "New at [SAMLCore] lines 3415-3416, …".
    expect(at('SAMLBind-E74').corrected).toBe(
      '[XMLSig] D. Eastlake et al. XML Signature Syntax and Processing, Second Edition. World Wide Web Consortium, June 2008. See http://www.w3.org/TR/xmldsig-core/.',
    );
    expect(at('SAMLBind-E74').original).toMatch(/\[XMLSig-XSD\], listed below\.$/);
  });

  it('have the wording of another place as the old one again, below one that is new', async () => {
    const above = '<p class=Standard>New at [SAMLCore] Section 3.7.1, line 2546:</p>';
    const pair = `<p class=Erratatext-new>Some new words.</p>
<p class=Standard>Old at [SAMLCore] Section 3.7.1, line 2600:</p>
<p class=Erratatext-original>Words of another place.</p>`;
    const markup = replaced(errataMarkup(), above, `${above}\n${pair}\n${above}`);
    const found = (await errataIn(errataPage(markup))).find(({ id }) => id === 'SAMLCore-E38');
    expect(found?.original).toContain('Words of another place.');
    expect(found?.corrected).toContain('Some new words.');
    expect(found?.corrected).not.toContain('Words of another place.');
  });

  it('have every word of an item', () => {
    const items = ['E1', 'E13', 'E22', 'E36', 'E39', 'E54', 'E65', 'E76', 'E94'];
    const sorted = (words: readonly string[]) => [...words].sort();
    for (const item of items) {
      const [erratum, ...others] = [...errata.values()].filter(({ id }) => id.endsWith(`-${item}`));
      expect(others).toStrictEqual([]);
      const { corrected, notes, original, sectionText } = erratum ?? {};
      const markup = markupOf(item).replace(
        /(<p class=(?:Standard|List1)[^>]*>(?:<span[^>]*>)?)(?:New|Old|Original):(?=<)/g,
        '$1',
      );
      const own = [item, notes, sectionText, original, corrected].join('\n');
      expect(sorted(own.match(/[\p{L}\p{N}]+/gu) ?? [])).toStrictEqual(sorted(pageWords(markup)));
    }
  });

  it('are at least 80, or the page has lost some', async () => {
    expect(await errataIn(errataPage())).toHaveLength(32 + 80 - KEPT);
    await expect(errataIn(errataPage(errataMarkup(), 79))).rejects.toMatchObject(
      unavailable(ERRATA, "The page of SAML's errata came back with 79 items."),
    );
  });

  it('fail with a page that has none, and one that is cut off', async () => {
    const { body, ...page } = errataPage();
    if (!(body instanceof Uint8Array)) throw new Error('The page is bytes.');
    for (const [other, items] of [
      [{ ...page, body: '' }, 0],
      [{ ...page, body: fixtureBytes('oasis/pages/not-found.html') }, 0],
      [{ ...page, body: body.slice(0, body.length / 4) }, expect.any(Number)],
    ] as const) {
      await expect(errataIn(other)).rejects.toMatchObject({
        ...unavailable(ERRATA),
        message:
          typeof items === 'number'
            ? `The page of SAML's errata came back with ${items} items.`
            : expect.stringMatching(/^The page of SAML's errata came back with \d+ items\.$/),
      });
    }
    for (const other of [{ status: 404 }, { status: 500 }, { fails: unreachable(ERRATA) }]) {
      await expect(errataIn(other)).rejects.toMatchObject(unavailable(ERRATA));
    }
  });

  it('are not sent again while the page has not changed', async () => {
    const lastModified = 'Tue, 21 Apr 2026 11:01:23 GMT';
    const { io, requests } = fakeHosts({ [ERRATA]: errataPage() });
    const have = { lastModified, readAt: '2026-12-17T06:00:00.000Z' };
    expect(await loadSamlErrata(have, io)).toStrictEqual({
      state: 'unchanged',
      stamp: { lastModified, readAt: READ_AT },
    });
    expect(requests).toStrictEqual([{ url: ERRATA, ifModifiedSince: lastModified }]);
  });

  it('give back the caller’s own cancellation', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const { io } = fakeHosts({ [ERRATA]: errataPage() }, AbortSignal.abort(reason));
    await expect(loadSamlErrata(undefined, io)).rejects.toBe(reason);
  });
});
