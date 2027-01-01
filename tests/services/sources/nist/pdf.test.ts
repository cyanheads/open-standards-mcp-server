/**
 * @fileoverview How a NIST publication's PDF is fetched, what its glossary tables become, and how its chapters are set around the controls that NIST keeps as data.
 * @module tests/services/sources/nist/pdf.test
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedSection } from '../../../../src/domain/model.js';
import {
  aroundControls,
  readPublicationText,
  withFipsAnnouncement,
  withSecurityRequirements,
} from '../../../../src/services/sources/nist/pdf.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import { fixtureBytes } from '../../../helpers/fixtures.js';
import { type SmallText, smallPdf } from '../../../helpers/small-pdf.js';

const URL = 'https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.197-upd1.pdf';

/** The blocks of the last section of a file. */
async function lastBlocks(body: Uint8Array): Promise<Block[]> {
  const { io } = fakeHosts({ [URL]: { body } });
  const text = await readPublicationText(URL, undefined, io);
  if (text.state !== 'read') throw new Error(text.state);
  return text.sections.at(-1)?.blocks ?? [];
}

const definition = (page: number, term: string, meaning: string): Block => ({
  kind: 'definition',
  page,
  terms: [term],
  text: `${term}\n${meaning}`,
});

describe('the request', () => {
  const body = smallPdf({ pages: [[{ tag: 'P', text: 'Hello.', y: 700 }]] });
  const read = async (page: FakePage, have?: { etag?: string; readAt: string }) => {
    const { io, requests } = fakeHosts({ [URL]: page });
    return { answer: await readPublicationText(URL, have, io), requests };
  };

  it('asks once, and gives the sections with the stamp of the answer', async () => {
    const { answer, requests } = await read({ body, etag: '"a1"' });
    expect(requests).toEqual([{ url: URL }]);
    expect(answer).toEqual({
      sections: [
        {
          blocks: [{ kind: 'paragraph', page: 1, text: 'Hello.' }],
          heading: 'Front matter',
          id: 'front',
          informative: false,
          level: 1,
          role: 'body',
          url: `${URL}#page=1`,
        },
      ],
      stamp: { etag: '"a1"', readAt: READ_AT },
      state: 'read',
    });
  });

  it('names the stored copy, and says that the file is the same', async () => {
    const { answer, requests } = await read({ body, etag: '"a1"' }, { etag: '"a1"', readAt: '' });
    expect(requests).toEqual([{ ifNoneMatch: '"a1"', url: URL }]);
    expect(answer).toEqual({ state: 'unchanged' });
  });

  it('calls a file that is gone a broken link', async () => {
    const { answer } = await read({ status: 404 });
    expect(answer).toEqual({ state: 'unreadable', why: 'broken_link' });
  });

  it('refuses a file over 25 MB', async () => {
    const { answer } = await read({ body: new Uint8Array(25 * 1024 * 1024 + 1) });
    expect(answer).toEqual({ state: 'unreadable', why: 'too_large' });
  });

  it('passes on what the reader finds unreadable', async () => {
    const { answer } = await read({ body: fixtureBytes('nist/sp800-16.pdf') });
    expect(answer).toEqual({ state: 'unreadable', why: 'no_text' });
  });

  it.each([
    ['a host that does not answer', { fails: unreachable(URL) }],
    ['another status', { status: 503 }],
    ['an error page with status 200', { body: '<html>Down for maintenance</html>' }],
    ['a file cut short', { body: body.slice(0, -40) }],
    ['an empty body', {}],
  ])('fails as `source_unavailable` on %s', async (_, page) => {
    await expect(read(page)).rejects.toMatchObject({
      data: { reason: 'source_unavailable', url: URL },
    });
  });

  it("fails with the caller's own reason when the call is cancelled", async () => {
    const reason = new Error('The caller has gone.');
    const { io } = fakeHosts({ [URL]: { body } }, AbortSignal.abort(reason));
    await expect(readPublicationText(URL, undefined, io)).rejects.toBe(reason);
  });
});

describe('the glossary of FIPS 197, page 2', () => {
  const blocks = () => lastBlocks(fixtureBytes('nist/fips197.pdf'));

  it('makes a definition of each term, with the rows that go on with it', async () => {
    // The letters of the file have no "i" after an "f".
    const all = await blocks();
    expect(all[0]).toEqual({
      kind: 'paragraph',
      page: 1,
      text: 'The following defnitions are used in this Standard:',
    });
    expect(all[1]).toEqual(definition(1, 'AES', 'Advanced Encryption Standard.'));
    expect(all.find(({ terms }) => terms?.[0] === 'Array')).toEqual(
      definition(
        1,
        'Array',
        'A fxed-size data structure that stores a collection of elements, where each element is identifed by its integer index or indices.',
      ),
    );
    expect(all.filter(({ kind }) => kind === 'table')).toEqual([]);
  });

  it('begins a new line after a row that is a whole sentence', async () => {
    const round = (await blocks()).find(({ terms }) => terms?.[0] === 'Round');
    expect(round?.text.split('\n').slice(0, 2)).toEqual([
      'Round',
      'A sequence of transformations of the state that is iterated Nr times in the specifcations of CIPHER(), INVCIPHER(), and EQINVCIPHER().',
    ]);
  });

  // The file has a row for each printed line, and a soft hyphen at the end of "com-".
  it('joins a word that is divided between two rows', async () => {
    expect((await blocks()).find(({ terms }) => terms?.[0] === 'Rijndael')).toEqual(
      definition(
        1,
        'Rijndael',
        'The block cipher that NIST selected as the winner of the AES competition.',
      ),
    );
  });
});

describe('the acronyms of SP 800-207, page 45', () => {
  // The page prints two columns. The file has an empty one before them.
  it('makes definitions of a table whose other columns are empty throughout', async () => {
    const [first] = await lastBlocks(fixtureBytes('nist/sp800-207-acronyms.pdf'));
    expect(first).toEqual(definition(1, 'API', 'Application Programming Interface'));
  });
});

describe('a glossary', () => {
  /** The rows of a table from a height down, 20 points apart. */
  const rows = (table: number, top: number, cells: readonly (readonly string[])[]): SmallText[] =>
    cells.flatMap((row, i) =>
      row.map((text, column) => ({
        cell: [table, i] as const,
        tag: 'TD',
        text,
        x: 72 + 150 * column,
        y: top - 20 * i,
      })),
    );
  const under = (heading: string, ...pages: SmallText[][]) => {
    const [first = [], ...rest] = pages;
    return lastBlocks(
      smallPdf({ pages: [[{ tag: 'H1', text: heading, y: 740 }, ...first], ...rest] }),
    );
  };

  it('separates glossary labels printed inside one paragraph tag', async () => {
    const page = [
      { tag: 'P', text: 'records', y: 700 },
      {
        tag: 'P',
        text: 'The recordings of activities or results used to verify performance.',
        y: 686,
      },
      { text: 'remote access', y: 658 },
      { text: 'Access from outside.', y: 644 },
      { text: 'risk', y: 616 },
      { text: 'A measure of harm.', y: 602 },
    ];
    expect(await under('Glossary', page)).toEqual([
      definition(
        1,
        'records',
        'The recordings of activities or results used to verify performance.',
      ),
      definition(1, 'remote access', 'Access from outside.'),
      definition(1, 'risk', 'A measure of harm.'),
    ]);
    expect(await under('Introduction', page)).toHaveLength(2);
  });

  it('keeps confidence scales and run-in meanings with detached sources as prose', async () => {
    const lines = [
      'AAL3',
      'Very high confidence',
      'Identification The process of discovering the identity.',
      'acquirer Organization that acquires a product',
      '. [IEEE15288, adapted]',
    ];
    const blocks = await under(
      'Glossary',
      lines.map((text, i) => ({ tag: 'P', text, y: 700 - i * 20 })),
    );
    expect(blocks.map(({ kind }) => kind)).toEqual(lines.map(() => 'paragraph'));
  });

  it('keeps a numeric citation under the term and the closing source on the meaning', async () => {
    const blocks = await under('Glossary', [
      { tag: 'P', text: 'availability [79]', y: 700 },
      { tag: 'P', text: 'Ensuring timely and reliable access. [7, adapted]', y: 680 },
    ]);
    expect(blocks).toEqual([
      definition(1, 'availability', '[79] Ensuring timely and reliable access. [7, adapted]'),
    ]);
  });

  it('pairs separate paragraphs, retaining citations, notes and page breaks', async () => {
    const paragraphs = (...lines: string[]) =>
      lines.map((text, i) => ({ text, y: 700 - i * 20, tag: 'P' }));
    const blocks = await under(
      'Glossary',
      paragraphs(
        'COMMON TERMS AND DEFINITIONS',
        'Appendix B provides definitions.',
        'agency [OMB A-130]',
        'An organization.',
        'Note: This includes departments.',
        'security category',
      ),
      paragraphs('A number.', 'shall', 'Used to indicate a requirement.'),
    );
    expect(blocks.slice(2)).toEqual([
      definition(1, 'agency', '[OMB A-130] An organization.'),
      { kind: 'paragraph', page: 1, text: 'Note: This includes departments.' },
      definition(1, 'security category', 'A number.'),
      definition(2, 'shall', 'Used to indicate a requirement.'),
    ]);
  });

  it.each(['Glossary', 'Terms and Definitions', 'List of Symbols', 'Acronyms', 'Abbreviations'])(
    'has definitions under "%s"',
    async (heading) => {
      expect(
        await under(
          heading,
          rows(0, 700, [
            ['Key', 'A secret.'],
            ['Bit', '0 or 1.'],
          ]),
        ),
      ).toEqual([definition(1, 'Key', 'A secret.'), definition(1, 'Bit', '0 or 1.')]);
    },
  );

  it('leaves the tables of other sections, and tables that have a third column in any row', async () => {
    const two = [
      ['Key', 'A secret.'],
      ['Bit', '0 or 1.'],
    ];
    expect(await under('Determination', rows(0, 700, two))).toEqual([
      { headerRows: 0, kind: 'table', page: 1, text: 'Key\tA secret.\nBit\t0 or 1.' },
    ]);
    const three = [
      ['Key', 'A secret.'],
      ['Bit', '0 or 1.', 'b'],
    ];
    expect(await under('Glossary', rows(0, 700, three))).toEqual([
      { headerRows: 0, kind: 'table', page: 1, text: 'Key\tA secret.\nBit\t0 or 1.\tb' },
    ]);
  });

  it('drops a row that names the columns, and only when both cells do', async () => {
    const named = [
      ['Term', 'Definition'],
      ['Key', 'A secret.'],
    ];
    expect(await under('Glossary', rows(0, 700, named))).toEqual([
      definition(1, 'Key', 'A secret.'),
    ]);
    const first = [
      ['Term', 'A word that is defined.'],
      ['Key', 'A secret.'],
    ];
    expect(await under('Glossary', rows(0, 700, first))).toEqual([
      definition(1, 'Term', 'A word that is defined.'),
      definition(1, 'Key', 'A secret.'),
    ]);
  });

  it('cites the page each term starts on in a table spanning three pages', async () => {
    // Each page sees the same tag tree. Only its own rows have ink.
    const empty = ['', ''];
    const blocks = await under(
      'Glossary',
      rows(0, 700, [['Term', 'Definition'], ['Unit', 'A measure.'], empty, empty]),
      rows(0, 700, [empty, empty, ['Sample', 'A portion of'], empty]),
      rows(0, 700, [empty, empty, ['', 'the whole.'], ['Rate', 'A ratio.']]),
    );
    expect(blocks).toEqual([
      definition(1, 'Unit', 'A measure.'),
      definition(2, 'Sample', 'A portion of the whole.'),
      definition(3, 'Rate', 'A ratio.'),
    ]);
  });

  it('goes on with the last definition in the table of the next page, also behind a footnote', async () => {
    const blocks = await under(
      'Glossary',
      [
        ...rows(0, 700, [
          ['Key', 'A secret that two'],
          ['Bit', 'One of'],
        ]),
        { tag: 'Note', text: 'See the other volume.', y: 100 },
      ],
      rows(0, 700, [
        [' ', 'two values.'],
        [' ', 'It has no unit.'],
        ['Hash', 'A digest.'],
      ]),
    );
    expect(blocks).toEqual([
      definition(1, 'Key', 'A secret that two'),
      // A row after a whole sentence begins a new line.
      definition(1, 'Bit', 'One of two values.\nIt has no unit.'),
      { informative: true, kind: 'note', page: 1, text: 'See the other volume.' },
      definition(2, 'Hash', 'A digest.'),
    ]);
  });

  it('goes on when no row of the next page has a term', async () => {
    const blocks = await under(
      'Glossary',
      rows(0, 700, [['Bit', 'One of']]),
      rows(0, 700, [
        [' ', 'two'],
        [' ', 'values.'],
      ]),
    );
    expect(blocks).toEqual([definition(1, 'Bit', 'One of two values.')]);
  });

  it('does not go on with a definition behind other text', async () => {
    const blocks = await under('Glossary', [
      ...rows(0, 700, [
        ['Key', 'A secret.'],
        ['Bit', '0 or 1.'],
      ]),
      { tag: 'P', text: 'These are of another kind.', y: 640 },
      ...rows(1, 600, [
        [' ', 'A meaning without a term.'],
        ['Hash', 'A digest.'],
      ]),
    ]);
    expect(blocks.slice(2)).toEqual([
      { kind: 'paragraph', page: 1, text: 'These are of another kind.' },
      { kind: 'definition', page: 1, text: 'A meaning without a term.' },
      definition(1, 'Hash', 'A digest.'),
    ]);
  });

  it('moves the sources under a term into its meaning, and keeps the brackets of a symbol', async () => {
    const cells = [
      ['adequate security [OMB A-130]', 'Protection that fits.'],
      ['integrity [FIPS 199], [CNSSI 4009]', 'Guarding against change.'],
      ['x [i]', 'The letter at i.'],
      ['agency [44 USC] head', 'The one in charge.'],
    ];
    expect(await under('Glossary', rows(0, 700, cells))).toEqual([
      definition(1, 'adequate security', '[OMB A-130] Protection that fits.'),
      definition(1, 'integrity', '[FIPS 199], [CNSSI 4009] Guarding against change.'),
      definition(1, 'x [i]', 'The letter at i.'),
      definition(1, 'agency [44 USC] head', 'The one in charge.'),
    ]);
  });
});

describe('aroundControls', () => {
  const section = (
    id: string,
    heading: string,
    given: Partial<ParsedSection> = {},
  ): ParsedSection => ({
    blocks: [{ kind: 'paragraph', page: 1, text: `About ${heading}.` }],
    heading,
    id,
    informative: false,
    level: 1,
    role: 'body',
    url: URL,
    ...given,
  });
  const ids = (sections: readonly ParsedSection[]) => sections.map(({ id }) => id);
  /** Two families of SP 800-53, as its catalog has them. */
  const controls = [
    section('ac', 'Access Control', { ids: ['ac-family'] }),
    section('ac-1', 'Policy and Procedures', { level: 2, number: 'AC-1', parent: 'ac' }),
    section('ac-2.1', 'Automated Management', { level: 3, number: 'AC-2(1)', parent: 'ac-2' }),
    section('au', 'Audit and Accountability'),
    section('au-1', 'Policy and Procedures', { level: 2, number: 'AU-1', parent: 'au' }),
  ];

  it('puts the controls where the PDF has them, and leaves out what it says of them', () => {
    const chapters = [
      section('front', 'Front matter', { role: 'front' }),
      section('the-controls', 'THE CONTROLS'),
      section('3.1', 'ACCESS CONTROL', { level: 2, number: '3.1', parent: 'the-controls' }),
      section('ac-1-policy', 'AC-1 POLICY AND PROCEDURES', { level: 3, parent: '3.1' }),
      section('discussion', 'Discussion', { level: 4, parent: 'ac-1-policy' }),
      section('3.2', 'AUDIT AND ACCOUNTABILITY', {
        level: 2,
        number: '3.2',
        parent: 'the-controls',
      }),
      section('references', 'REFERENCES', { role: 'references' }),
    ];
    const placed = aroundControls(chapters, controls);
    expect(ids(placed)).toEqual(['front', 'the-controls', ...ids(controls), 'references']);
    // A reader who cites § 3.1 finds the family.
    expect(placed.find(({ id }) => id === 'ac')?.ids).toEqual(['ac-family', '3.1']);
    expect(placed.find(({ id }) => id === 'au')?.ids).toEqual(['3.2']);
    expect(placed[3]).toEqual(controls[1]);
  });

  it('knows the family headings of SP 800-53 Rev. 4, and a control by its number', () => {
    const chapters = [
      section('F', 'SECURITY CONTROL CATALOG', { number: 'F' }),
      section('family', 'FAMILY: ACCESS CONTROL', { level: 2, parent: 'F' }),
      section('AC-1', 'Policy and Procedures', { level: 2, number: 'AC-1', parent: 'F' }),
      section('G', 'INFORMATION SECURITY PROGRAMS', { number: 'G' }),
    ];
    const placed = aroundControls(chapters, controls);
    expect(ids(placed)).toEqual(['F', ...ids(controls), 'G']);
    expect(placed.find(({ id }) => id === 'ac')?.ids).toEqual(['ac-family']);
  });

  it('keeps a chapter that has the name of a family, and the lines of the contents', () => {
    const chapters = [
      section('contents', 'Table of Contents', { role: 'toc' }),
      section('listed', 'AC-1 Policy and Procedures', {
        level: 2,
        parent: 'contents',
        role: 'toc',
      }),
      section('1', 'Access Control', { number: '1' }),
      section('1.1', 'Purpose', { level: 2, number: '1.1', parent: '1' }),
    ];
    expect(ids(aroundControls(chapters, controls))).toEqual([
      'contents',
      'listed',
      '1',
      '1.1',
      // Nothing was left out, so they come last.
      ...ids(controls),
    ]);
  });

  it('leaves out a block that states a control, and keeps one that only names it', () => {
    const outcomes = [
      section('GV', 'Govern'),
      section('GV.OC', 'Organizational Context', { level: 2, number: 'GV.OC', parent: 'GV' }),
      section('GV.OC-01', 'GV.OC-01', { level: 3, number: 'GV.OC-01', parent: 'GV.OC' }),
    ];
    const block = (text: string, kind: Block['kind'] = 'paragraph'): Block => ({
      kind,
      page: 20,
      text,
    });
    const stated = [
      block('Organizational Context (GV.OC): The circumstances are understood'),
      block('GV.OC-01: The organizational mission is understood'),
      block('Task\tGV.OC-01: The organizational mission is understood', 'table'),
    ];
    const kept = [
      block(
        'Function\tCategory\tCategory Identifier\nGovern (GV)\tOrganizational Context\tGV.OC',
        'table',
      ),
      block('See GV.OC-01: it has an example.'),
      block('GV.XX-01: No such outcome'),
    ];
    const lists = section('list-of-tables', 'List of Tables', { blocks: stated, role: 'toc' });
    const chapters = [
      lists,
      section('A', 'CSF Core', { blocks: [...kept, ...stated], number: 'A' }),
      section('B', 'CSF Tiers', { number: 'B' }),
    ];
    const placed = aroundControls(chapters, outcomes);
    expect(ids(placed)).toEqual(['list-of-tables', 'A', 'GV', 'GV.OC', 'GV.OC-01', 'B']);
    expect(placed[0]).toEqual(lists);
    expect(placed[1]?.blocks).toEqual(kept);
  });
});

describe('withFipsAnnouncement', () => {
  const sec = (
    id: string,
    heading: string,
    role: ParsedSection['role'],
    texts: string[],
    extra: Partial<ParsedSection> = {},
  ): ParsedSection => ({
    id,
    heading,
    role,
    level: 1,
    informative: false,
    url: `${URL}#page=1`,
    blocks: texts.map((text) => ({ kind: 'paragraph', page: 1, text })),
    ...extra,
  });

  it('splits an announcement out of front or Keywords into its own body section', () => {
    const fromFront = withFipsAnnouncement(
      [
        sec('front', 'Front matter', 'front', [
          'Title',
          'Announcing the SHA',
          'This standard shall be used.',
        ]),
        sec('table-of-contents', 'Table of Contents', 'toc', ['1 Intro']),
      ],
      URL,
    );
    expect(fromFront.map(({ id, role, blocks }) => [id, role, blocks.length])).toEqual([
      ['front', 'front', 1],
      ['announcement', 'body', 2],
      ['table-of-contents', 'toc', 1],
    ]);

    const fromKeywords = withFipsAnnouncement(
      [
        sec('front', 'Front matter', 'front', ['Title']),
        sec('keywords', 'Keywords', 'front', [
          'AES; cryptography',
          'Announcing the AES',
          'Effective immediately.',
        ]),
        sec('table-of-contents', 'Table of Contents', 'toc', ['1 Intro']),
      ],
      URL,
    );
    expect(fromKeywords.map(({ id, role, blocks }) => [id, role, blocks.length])).toEqual([
      ['front', 'front', 1],
      ['keywords', 'front', 1],
      ['announcement', 'body', 2],
      ['table-of-contents', 'toc', 1],
    ]);
  });

  it('promotes existing announcement sections and numbered sub-items to body, and leaves FIPS without one alone', () => {
    const fips140 = withFipsAnnouncement(
      [
        sec('front', 'Front matter', 'front', ['Cover']),
        sec('announcement-section', 'Announcement Section', 'front', [
          'Announcing the Standard for',
          'FIPS 140-3',
        ]),
        sec('6', 'Applicability', 'front', ['Shall be used.'], { number: '6' }),
        sec('table-of-contents', 'Table of Contents', 'toc', ['1 Intro']),
      ],
      URL,
    );
    expect(fips140.map(({ id, role }) => [id, role])).toEqual([
      ['front', 'front'],
      ['announcement-section', 'body'],
      ['6', 'body'],
      ['table-of-contents', 'toc'],
    ]);

    const fips199 = withFipsAnnouncement(
      [
        sec('front', 'Front matter', 'front', ['Cover only']),
        sec('1', 'Purpose', 'body', ['Text'], { number: '1' }),
      ],
      URL,
    );
    expect(fips199.map(({ id, role }) => [id, role])).toEqual([
      ['front', 'front'],
      ['1', 'body'],
    ]);
  });
});

describe('withSecurityRequirements', () => {
  const family = (number: string, heading: string, texts: string[]): ParsedSection => ({
    id: number,
    number,
    heading,
    role: 'body',
    level: 2,
    informative: false,
    url: `${URL}#page=1`,
    blocks: texts.map((text) => ({ kind: 'paragraph', page: 37, text })),
  });

  it('splits 3.x.y and 3.x.ye requirements into addressable sections and stops at category and mapping labels', () => {
    const result = withSecurityRequirements(
      [
        family('2.2', 'Examples', [
          'Basic Security Requirements',
          '3.5.3 Example repeated in 2.2.',
        ]),
        family('3.5', 'IDENTIFICATION AND AUTHENTICATION', [
          'Basic Security Requirements',
          '3.5.1 Identify system users.',
          'DISCUSSION',
          'Device identifiers include MAC addresses.',
          'Derived Security Requirements',
          '3.5.3 Use multifactor authentication.',
          'Mapping identification and authentication requirements to controls',
          'NARA, SECURITY REQUIREMENTS, AND THE FAR CLAUSE',
        ]),
        family('3.1', 'ACCESS CONTROL', [
          'Enhanced Security Requirements',
          '3.1.1e Use dual authorization.',
          'PROTECTION STRATEGY',
          'Penetration-Resistant Architecture.',
        ]),
      ],
      URL,
    );
    expect(result.map(({ id, parent, blocks }) => [id, parent ?? '-', blocks.length])).toEqual([
      ['2.2', '-', 2],
      ['3.5', '-', 4],
      ['3.5.1', '3.5', 3],
      ['3.5.3', '3.5', 1],
      ['3.1', '-', 1],
      ['3.1.1e', '3.1', 3],
    ]);
    const req351 = result.find(({ id }) => id === '3.5.1');
    expect(req351?.blocks[0]).toMatchObject({
      ids: ['3.5.1'],
      requirements: [{ id: '3.5.1', text: '3.5.1 Identify system users.' }],
    });
    expect(req351?.blocks[1]?.informative).toBe(true);
    expect(req351?.blocks[2]?.informative).toBe(true);
    const req311e = result.find(({ id }) => id === '3.1.1e');
    expect(req311e?.blocks[0]).toMatchObject({
      ids: ['3.1.1e'],
      requirements: [{ id: '3.1.1e', text: '3.1.1e Use dual authorization.' }],
    });
  });
});
