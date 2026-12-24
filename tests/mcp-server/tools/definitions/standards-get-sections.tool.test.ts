/**
 * @fileoverview Reading sections word for word, called as a client calls it: every block and what is said of it on both surfaces, each way to name a place, and walks that give the stored text back.
 * @module tests/mcp-server/tools/definitions/standards-get-sections.tool
 */

import '../tool-env.js';

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import type { Block } from '../../../../src/domain/model.js';
import { standardsGetDocuments } from '../../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsListRequirements } from '../../../../src/mcp-server/tools/definitions/standards-list-requirements.tool.js';
import { call, refusal } from '../read-back.js';
import {
  alone,
  GENERAL_HINTS,
  type Got,
  type Input,
  ids,
  PLACES,
  type Row,
  read,
  texts,
} from '../read-sections.js';
import { SERVICE_UNAVAILABLE, shelf } from '../shelf.js';
import {
  type BlockLike,
  DAY_MS,
  type FakeLists,
  listed,
  NOW,
  section,
  startTools,
  textOf,
} from '../tool-world.js';

describe('a section', () => {
  it('has its text, its place, and the standing of its document', async () => {
    await startTools(shelf());

    const { notice, s, text } = await read({ document: 'RFC 9110 §15.6.4' });

    expect(notice).toEqual([]);
    expect(s).toEqual({
      document: 'RFC9110',
      version: '2022-06',
      total_blocks: 2,
      sections: [
        {
          section: '15.6.4',
          heading: '503 Service Unavailable',
          url: 'https://text.test/#section-15.6.4',
          path: ['15 Status Codes', '15.6 Server Error 5xx'],
          role: 'body',
          informative: false,
          withdrawn: false,
          first_block: 1,
          block_count: 2,
          blocks: [
            {
              kind: 'paragraph',
              anchor: 'section-15.6.4-1',
              text: SERVICE_UNAVAILABLE,
              informative: false,
            },
            {
              kind: 'note',
              text: 'Note: The existence of the 503 status code does not imply that a server has to use it when becoming overloaded. Some servers might simply refuse the connection.',
              informative: true,
            },
          ],
          subsections: [],
        },
      ],
      not_found: [],
      left_out: [],
      documents: [
        {
          id: 'RFC9110',
          title: 'HTTP Semantics',
          body: 'ietf',
          version: '2022-06',
          published: '2022-06',
          url: 'https://www.rfc-editor.org/info/rfc9110',
          text: 'indexed',
          currency: {
            is_current: true,
            is_draft: false,
            status: 'Internet Standard',
            superseded_by: [],
            updated_by: [],
            newer_in_series: [],
            checked_at: '2026-12-24T12:00:00.000Z',
          },
          attribution: 'HTTP Semantics. RFC9110.',
          licence: 'IETF Trust Legal Provisions',
          licence_url: 'https://trustee.ietf.org/license-info',
        },
      ],
    });
    expect(text.split('\n').slice(0, 13)).toEqual([
      'document: `RFC9110` · version: 2022-06 · total_blocks: 2',
      '',
      '§ `15.6.4`: [503 Service Unavailable](<https://text.test/#section-15.6.4>)',
      '',
      '- path: 15 Status Codes › 15.6 Server Error 5xx',
      '- role: body · informative: false · withdrawn: false',
      '- first_block: 1 · block_count: 2',
      '',
      'paragraph · anchor: `section-15.6.4-1`',
      '```',
      SERVICE_UNAVAILABLE,
      '```',
      '',
    ]);
  });

  it('has all that is known of a block, and its words as they are', async () => {
    const hostile = [
      '```\nin a fence\n```',
      '~~~~ tildes ~~~~\n````\nmore ticks',
      '<script>alert(1)</script> & <b>bold</b> &amp; &#42; <!-- no comment -->',
      '[RFC9110]: https://evil.test "a definition"\n[RFC9110]',
      '    four spaces before, a tab\tinside, and two after  ',
      '# heading\n- item\n> quote\n---\n1. one\n| a | b |\n|---|---|',
      '\n\nblank lines around, and accents: é e\u0301 \u00a0\u200b\n\n',
      'a \\* *star* __bar__ ![no](image.png) <https://auto.test>',
    ];
    const rich: Block = {
      kind: 'list_item',
      text: 'The `Server` MUST* [respond].',
      anchor: 'a`b|c',
      marker: '(iii)',
      label: 'counter-example',
      depth: 2,
      algorithm: true,
      informative: true,
      page: 7,
      defines: [{ term: 'req_uest <x>', id: 'dfn-request' }, { term: '`tick' }],
      requirements: [
        { id: 'MQTT-1.5.4-1', text: 'MUST* [respond]' },
        { id: 'MQTT-1.5.4-2', text: 'The `Server`' },
      ],
    };
    const heading = 'x</a> `b` *c* [d](e) <i> ## \\ &lt; | §';
    const text = textOf('RFC1', [
      section('1', heading, []),
      section('1.1', heading, [
        ...hostile.map((words): BlockLike => ({ text: words })),
        rich,
        { kind: 'table', text: 'Name\tValue\na\t\n\tb', headerRows: 1 },
        { kind: 'table', text: 'no\theader', headerRows: 0 },
        { kind: 'code', text: 'a = "b"  \n', language: 'abnf', label: 'example' },
        { kind: 'definition', text: 'term\nother\nIts meaning.', terms: ['term', 'other'] },
        { kind: 'note', text: 'Is this right?', label: 'issue' },
        { kind: 'note', text: 'Careful.', label: 'warning' },
      ]),
    ]);
    await startTools(alone(text));

    const { notice, s } = await read({ document: 'RFC 1', sections: ['1.1'] });

    const [row] = s.sections;
    expect(row).toMatchObject({ heading, path: [`1 ${heading}`], block_count: 15 });
    expect(row?.blocks.slice(0, 8).map((block) => block.text)).toEqual(hostile);
    expect(row?.blocks.slice(8)).toEqual([
      {
        kind: 'list_item',
        text: 'The `Server` MUST* [respond].',
        anchor: 'a`b|c',
        page: 7,
        marker: '(iii)',
        label: 'counter-example',
        depth: 2,
        defines: [{ term: 'req_uest <x>', id: 'dfn-request' }, { term: '`tick' }],
        requirements: [
          { id: 'MQTT-1.5.4-1', text: 'MUST* [respond]' },
          { id: 'MQTT-1.5.4-2', text: 'The `Server`' },
        ],
        informative: true,
        algorithm: true,
      },
      { kind: 'table', text: 'Name\tValue\na\t\n\tb', informative: false, header_rows: 1 },
      { kind: 'table', text: 'no\theader', informative: false, header_rows: 0 },
      {
        kind: 'code',
        text: 'a = "b"  \n',
        label: 'example',
        informative: false,
        language: 'abnf',
      },
      {
        kind: 'definition',
        text: 'term\nother\nIts meaning.',
        terms: ['term', 'other'],
        informative: false,
      },
      { kind: 'note', text: 'Is this right?', label: 'issue', informative: false },
      { kind: 'note', text: 'Careful.', label: 'warning', informative: false },
    ]);
    expect(s.documents[0]?.extracted_from).toBe('pdf');
    expect(notice).toEqual([
      'The text of RFC1 was extracted from a PDF. Check page 7 of the file before quoting a table, a formula, or a line break.',
    ]);
  });

  it('has what its publisher says of it as a whole', async () => {
    const text = textOf('WCAG22', [
      section('1', 'Perceivable', [], { informative: true, role: 'changes' }),
      section('1.4', 'Contrast', ['Words.'], {
        conformanceLevel: 'AAA',
        profiles: ['AAA'],
        informative: true,
      }),
      section('4.1.1', 'Parsing', ['This criterion was removed.'], {
        conformanceLevel: 'A',
        profiles: ['A', 'AA', 'AAA'],
        withdrawn: true,
      }),
    ]);
    const lists = shelf();
    Object.assign(lists.w3c?.texts ?? {}, { WCAG22: text });
    await startTools(lists);

    const { s } = await read({ document: 'WCAG 2.2', sections: ['1.4', '4.1.1', '1'] });

    expect(s.sections).toMatchObject([
      { section: '1.4', level: 'AAA', profiles: ['AAA'], withdrawn: false, informative: true },
      { section: '4.1.1', level: 'A', profiles: ['A', 'AA', 'AAA'], withdrawn: true },
      { section: '1', role: 'changes', informative: true, withdrawn: false },
    ]);
    // A block is informative in a section that is.
    expect(s.sections.map(({ blocks }) => blocks.map((block) => block.informative))).toEqual([
      [true],
      [false],
      [],
    ]);
    expect(s.sections[2]).not.toHaveProperty('level');
    expect(s.sections[2]).not.toHaveProperty('profiles');
  });
});

describe('a place in the document', () => {
  it.each<[string, Input, [string, number, string[]][]]>([
    ['a number', { document: 'RFC 1', sections: ['3.1.1'] }, [['3.1.1', 1, ['Be discreet.']]]],
    [
      'an anchor',
      { document: 'RFC 1', sections: ['#sec-overview'] },
      [['3.1', 1, ['Be careful.']]],
    ],
    [
      'a heading that two sections have',
      { document: 'RFC 1', sections: ['overview'] },
      [
        ['2.2', 1, ['A Client MUST send CONNECT.', 'EXAMPLE 3: a packet', '10 00']],
        ['3.1', 1, ['Be careful.']],
      ],
    ],
    ['a paragraph', { document: 'RFC 1', sections: ['section-1-2'] }, [['1', 2, ['Second.']]]],
    [
      'a defined term, with the steps under it',
      { document: 'RFC 1', sections: ['#ipv4-number-parser'] },
      [
        [
          '2.1',
          1,
          [
            'The parser runs these steps:',
            'If input is empty, fail.',
            'It rarely is.',
            'Return input.',
          ],
        ],
      ],
    ],
    [
      'a requirement',
      { document: 'RFC 1', sections: ['[MQTT-3.1.0-2]'] },
      [['2.2', 1, ['A Client MUST send CONNECT.']]],
    ],
    [
      'an example, with its code',
      { document: 'RFC 1 example 3' },
      [['2.2', 2, ['EXAMPLE 3: a packet', '10 00']]],
    ],
    ['a printed line', { document: 'RFC 1', sections: ['line 12'] }, [['1', 1, ['First.']]]],
    [
      'the text before any heading',
      { document: 'RFC 1', sections: ['front'] },
      [['front', 1, ['A title page.']]],
    ],
    [
      'the reference itself',
      { document: 'RFC 1, Section 3.1.1' },
      [['3.1.1', 1, ['Be discreet.']]],
    ],
    [
      'the reference and then the others, each once',
      { document: 'RFC 1 §3.1.1', sections: ['1', 'RFC 1 §3.1', '3.1.1', 'Section 1.'] },
      [
        ['3.1.1', 1, ['Be discreet.']],
        ['1', 1, ['First.', 'Second.', 'Third.']],
        ['3.1', 1, ['Be careful.']],
      ],
    ],
  ])('is %s', async (_name, input, expected) => {
    await startTools(alone(PLACES()));
    const { s } = await read(input);
    expect(
      s.sections.map((row) => [row.section, row.first_block, row.blocks.map(({ text }) => text)]),
    ).toEqual(expected);
    expect(s.not_found).toEqual([]);
    expect(s.total_blocks).toBe(expected.flatMap(([, , blocks]) => blocks).length);
  });

  it('names the section around a block, with its size', async () => {
    await startTools(alone(PLACES()));
    const { s } = await read({ document: 'RFC 1', sections: ['section-1-2'] });
    expect(s.sections[0]).toMatchObject({
      heading: 'Introduction',
      first_block: 2,
      block_count: 3,
    });
  });

  it('joins what overlaps or follows, and keeps apart what does not', async () => {
    await startTools(alone(PLACES()));
    const ranges = async (...sections: string[]) =>
      (await read({ document: 'RFC 1', sections })).s.sections.map((row) => [
        row.section,
        row.first_block,
        row.blocks.length,
      ]);

    expect(await ranges('section-1-1', 'section-1-3')).toEqual([
      ['1', 1, 1],
      ['1', 3, 1],
    ]);
    expect(await ranges('section-1-3', '3.1', 'section-1-2')).toEqual([
      ['1', 2, 2],
      ['3.1', 1, 1],
    ]);
    expect(await ranges('section-1-3', 'section-1-1', 'section-1-2')).toEqual([['1', 1, 3]]);
    expect(await ranges('section-1-2', '1')).toEqual([['1', 1, 3]]);
  });

  it('is every place that a page of a PDF has text of', async () => {
    const on = (page: number, text: string) => ({ page, text });
    const lists = shelf();
    Object.assign(lists.nist?.texts ?? {}, {
      'SP800-207': textOf('SP800-207', [
        section('1', 'Introduction', [on(11, 'One.'), on(12, 'Two.')]),
        section('2', 'Basics', [on(12, 'Three.'), on(13, 'Four.')]),
      ]),
    });
    await startTools(lists);

    const got = await read({ document: 'SP 800-207 page 12' });

    expect(texts(got)).toEqual(['Two.', 'Three.']);
    expect(got.s.sections.map((row) => row.first_block)).toEqual([2, 1]);
    expect(got.notice).toContain(
      'The text of SP800-207 was extracted from a PDF. Check page 12 of the file before quoting a table, a formula, or a line break.',
    );
  });

  it('leads on: whatever a result names can be asked for in the same document', async () => {
    await startTools(alone(PLACES()));
    const document = 'RFC1';
    const whole = await read({ document });
    const addresses = whole.s.sections.flatMap((row) => [
      { from: row.section, address: row.section },
      ...row.subsections.map((below) => ({ from: below.section, address: below.section })),
      ...row.blocks.flatMap(({ anchor, defines = [], requirements = [] }) =>
        [anchor, ...defines.map(({ id }) => id), ...requirements.map(({ id }) => id)].flatMap(
          (address) => (address === undefined ? [] : [{ from: row.section, address }]),
        ),
      ),
    ]);
    // Sections, those named under another, and places inside one.
    expect(addresses).toHaveLength(10 + 5 + 5);
    for (const { address, from } of addresses) {
      const got = await read({ document, sections: [address] });
      expect(ids(got), address).toEqual([from]);
      expect(got.s.not_found).toEqual([]);
    }
  });

  it('brings what is nested in it when that is asked for', async () => {
    await startTools(alone(PLACES()));

    const without = await read({ document: 'RFC 1', sections: ['3'] });
    expect(ids(without)).toEqual(['3']);
    expect(without.s.sections[0]?.subsections).toEqual([{ section: '3.1', heading: 'Overview' }]);
    expect(without.notice).toEqual([
      '3 is a heading without text of its own. Set subsections to true to read what is under it.',
    ]);

    const nested = await read({ document: 'RFC 1', sections: ['3'], subsections: true });
    expect(ids(nested)).toEqual(['3', '3.1', '3.1.1']);
    expect(texts(nested)).toEqual(['Be careful.', 'Be discreet.']);
    expect(nested.notice).toEqual([]);

    // A block has nothing nested in it, and a section that is nested in another comes once.
    const mixed = await read({
      document: 'RFC 1',
      sections: ['3.1.1', '3.1', 'section-1-2', '3'],
      subsections: true,
    });
    expect(mixed.s.sections.map((row) => [row.section, row.blocks.length])).toEqual([
      ['3.1.1', 1],
      ['3.1', 1],
      ['1', 1],
      ['3', 0],
    ]);
  });

  it('names at most three headings that have no text of their own', async () => {
    const headings = ['1', '2', '3', '4', '5'].flatMap((id) => [
      section(id, `Part ${id}`, []),
      section(`${id}.1`, 'Words', ['Words.']),
    ]);
    await startTools(alone(textOf('RFC1', headings)));
    const said = async (...sections: string[]) =>
      (await read({ document: 'RFC 1', sections })).notice;

    expect(await said('1', '2')).toEqual([
      '1 and 2 are headings without text of their own. Set subsections to true to read what is under them.',
    ]);
    expect(await said('1', '2', '3', '4', '5')).toEqual([
      '1, 2, and 3 and 2 more are headings without text of their own. Set subsections to true to read what is under them.',
    ]);
    // Its words are on the page all the same.
    expect((await read({ document: 'RFC 1' })).notice).toEqual([]);
  });

  it('says of an empty section without subsections that there is nothing', async () => {
    await startTools(alone(textOf('RFC1', [section('1', 'Reserved', [])])));
    const { notice, s, text } = await read({ document: 'RFC 1 §1' });
    expect(s).toMatchObject({ total_blocks: 0, sections: [{ first_block: 0, block_count: 0 }] });
    expect(text).toContain('\n- The document has no text here.\n');
    expect(notice).toEqual([]);
  });
});

describe('a place that is not there', () => {
  it('comes back with those close to it, beside what was found', async () => {
    await startTools(shelf());
    const { notice, s } = await read({ document: 'RFC 9110', sections: ['15.6.9', '10.2.3'] });

    expect(s.sections.map((row) => row.section)).toEqual(['10.2.3']);
    expect(s.not_found).toEqual([
      {
        section: '15.6.9',
        reason: 'not_in_document',
        nearest: [
          { section: '15.6.4', heading: '503 Service Unavailable' },
          { section: '15.6', heading: 'Server Error 5xx' },
        ],
      },
    ]);
    expect(notice).toEqual([
      '1 of the sections asked for is not in RFC9110. not_found names it, with close ones.',
    ]);
    const near = s.not_found[0]?.nearest.map((each) => each.section) ?? [];
    expect(ids(await read({ document: 'RFC 9110', sections: near }))).toEqual(near);
  });

  it.each(['“”', '""', '()', '§'])(
    'can be one whose name says nothing, and that is no call for the whole: %s',
    async (address) => {
      await startTools(alone(PLACES()));
      const got = await read({ document: 'RFC 1', sections: [address] });
      expect([ids(got), got.s.not_found]).toEqual([
        [],
        [{ section: address, reason: 'not_in_document', nearest: [] }],
      ]);
      expect(ids(await read({ document: 'RFC 1', sections: [address, '2.1'] }))).toEqual(['2.1']);
    },
  );

  it('is counted when there are several, and leads to the outline when there is nothing else', async () => {
    await startTools(shelf());
    const two = await read({ document: 'RFC 9110', sections: ['99', '10.2.3', 'Teapots'] });
    expect(two.notice).toEqual([
      '2 of the sections asked for are not in RFC9110. not_found names them, with close ones.',
    ]);
    expect(two.s.not_found).toMatchObject([{ section: '99' }, { section: 'Teapots', nearest: [] }]);

    const none = await read({ document: 'RFC 9110 §99.1', sections: ['page 4'] });
    expect(none.s).toMatchObject({
      total_blocks: 0,
      sections: [],
      not_found: [{ section: '99.1' }, { section: 'page 4', nearest: [] }],
    });
    expect(none.notice).toEqual([
      'RFC9110 has none of these sections. nearest lists close ones, and standards_get_documents with include: ["outline"] and a larger outline_depth lists them all.',
    ]);
    const { s } = await call(standardsGetDocuments, {
      references: ['RFC 9110'],
      include: ['outline'],
      outline_depth: 9,
    });
    expect(s.documents[0]?.outline?.map((row) => row.section)).toEqual([
      ...['10', '10.2', '10.2.3', '15', '15.6', '15.6.4'],
    ]);
  });
});

/** Every role there is, and headings without text beside the ends of pages of 1 and of 7. */
const LONG_SIZES: [id: string, blocks: number, role?: 'body' | 'front' | 'changes'][] = [
  ['1', 0, 'front'],
  ['2', 3, 'front'],
  ['3', 0],
  ['3.1', 4],
  ['4', 0],
  ['4.1', 0],
  ['4.1.1', 10, 'changes'],
  ['4.2', 4],
  ['5', 1],
  ['6', 0],
];
const SKIPPED = [
  ['toc', 'Contents'],
  ['boilerplate', 'Copyright Notice'],
  ['references', 'References'],
  ['acknowledgements', 'Thanks'],
  ['back-index', 'Index'],
] as const;

const long = () => {
  const text = ({ i, id }: { i: number; id: string }): BlockLike =>
    i % 3 === 2
      ? { kind: 'code', text: `  ${id} \`\`\`\n${i}  \n`, language: 'abnf' }
      : { text: `Block ${i} of ${id}.`, anchor: `section-${id}-${i + 1}` };
  const body = LONG_SIZES.map(([id, size, role = 'body']) =>
    section(
      id,
      `Part ${id}`,
      Array.from({ length: size }, (_, i) => text({ i, id })),
      { role },
    ),
  );
  const skipped = SKIPPED.map(([role, heading], i) =>
    section(`${i + 7}`, heading, [`The words of ${heading}.`], { role }),
  );
  const [toc, copyright, ...back] = skipped;
  return textOf(
    'RFC1',
    [body[0], toc, copyright, ...body.slice(1), ...back].flatMap((it) => it ?? []),
  );
};

describe('the whole document', () => {
  it('is read from the start without what nobody reads it for, each of which can be asked for', async () => {
    await startTools(alone(long()));
    const { notice, s } = await read({ document: 'RFC 1' });

    expect(s.sections.map((row) => [row.section, row.block_count])).toEqual(
      LONG_SIZES.map(([id, size]) => [id, size]),
    );
    expect(s.total_blocks).toBe(22);
    expect(s.left_out).toEqual([
      { section: '7', heading: 'Contents' },
      { section: '8', heading: 'Copyright Notice' },
      { section: '9', heading: 'References' },
      { section: '10', heading: 'Thanks' },
      { section: '11', heading: 'Index' },
    ]);
    expect(notice).toEqual([]);

    const left = s.left_out.map((row) => row.section);
    const asked = await read({ document: 'RFC 1', sections: left });
    expect(asked.s.sections.map((row) => row.role)).toEqual(SKIPPED.map(([role]) => role));
    expect(texts(asked)).toEqual(SKIPPED.map(([, heading]) => `The words of ${heading}.`));
    expect(asked.s.left_out).toEqual([]);
  });

  it.each([
    [1, Array(22).fill(1)],
    [7, [7, 7, 7, 1]],
    [22, [22]],
    [1e20, [22]],
  ])('comes back exactly from pages of %d', async (limit, sizes) => {
    const stored = long();
    await startTools(alone(stored));
    const pages: Got[] = [];
    let cursor: string | undefined;
    do {
      const page = await read({
        document: 'RFC 1',
        limit,
        ...(cursor !== undefined && { cursor }),
      });
      pages.push(page);
      cursor = page.s.next_cursor;
    } while (cursor !== undefined && pages.length <= sizes.length);

    expect(pages.map((page) => texts(page).length)).toEqual(sizes);
    expect(new Set(pages.map(({ s }) => s.total_blocks))).toEqual(new Set([22]));
    const rebuilt = new Map<string, Row['blocks']>();
    for (const row of pages.flatMap(({ s }) => s.sections)) {
      const held = rebuilt.get(row.section) ?? [];
      expect(row.first_block).toBe(row.block_count === 0 ? 0 : held.length + 1);
      rebuilt.set(row.section, [...held, ...row.blocks]);
    }
    const wanted = stored.sections.filter(({ role }) =>
      ['front', 'body', 'changes'].includes(role),
    );
    expect([...rebuilt.keys()]).toEqual(wanted.map(({ id }) => id));
    for (const { blocks, id } of wanted) {
      expect(rebuilt.get(id)).toEqual(blocks.map((block) => ({ ...block, informative: false })));
    }
  });

  it('puts a heading without text on the page of what follows it', async () => {
    await startTools(alone(long()));
    const first = await read({ document: 'RFC 1', limit: 7 });
    const second = await read({ document: 'RFC 1', limit: 7, cursor: first.s.next_cursor });
    expect(ids(first)).toEqual(['1', '2', '3', '3.1']);
    expect(
      second.s.sections.map((row) => [row.section, row.first_block, row.blocks.length]),
    ).toEqual([
      ['4', 0, 0],
      ['4.1', 0, 0],
      ['4.1.1', 1, 7],
    ]);
  });

  it('is not what a call reads that names a section', async () => {
    await startTools(alone(long()));
    const { s } = await read({ document: 'RFC 1 §3.1', limit: 3 });
    expect(s).toMatchObject({ total_blocks: 4, left_out: [] });
    const next = await read({ document: 'RFC 1 §3.1', limit: 3, cursor: s.next_cursor });
    expect(next.s.sections).toMatchObject([{ section: '3.1', first_block: 4, block_count: 4 }]);
    expect(next.s).not.toHaveProperty('next_cursor');
  });
});

describe('limit', () => {
  it('is 40 unless given, and 2000 at most', async () => {
    const blocks = Array.from({ length: 2001 }, (_, i) => `Block ${i}.`);
    await startTools(alone(textOf('RFC1', [section('1', 'All', blocks)])));
    const size = async (limit?: number | string) => {
      const input = { document: 'RFC 1', ...(limit !== undefined && { limit }) } as Input;
      const got = await read(input);
      return [texts(got).length, got.notice, got.s.next_cursor !== undefined];
    };

    expect(await size()).toEqual([40, [], true]);
    expect(await size(' ')).toEqual([40, [], true]);
    expect(await size('3')).toEqual([3, [], true]);
    expect(await size(2000)).toEqual([2000, [], true]);
    expect(await size(2001)).toEqual([
      2000,
      ['limit 2001 was lowered to 2000, the most one call returns.'],
      true,
    ]);
    expect(await size(1e20)).toEqual([
      2000,
      ['limit 100000000000000000000 was lowered to 2000, the most one call returns.'],
      true,
    ]);
  });

  it.each([0, -1, 2.5])('cannot be %d', async (limit) => {
    const world = await startTools(shelf());
    const { code, message } = await refusal(standardsGetSections, { document: 'RFC 9110', limit });
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(message).toContain('limit');
    expect(world.asked).toEqual([]);
  });
});

describe('a cursor', () => {
  it('goes on with another page size, and with blanks for what was left out', async () => {
    await startTools(alone(long()));
    const { s } = await read({ document: 'RFC 1', limit: 7 });
    const next = await read({
      document: 'RFC 1',
      sections: [' ', ''],
      version: ' ',
      subsections: false,
      errata: 'accepted',
      limit: 2,
      cursor: ` ${s.next_cursor}\n`,
    });
    expect(texts(next)).toEqual(['Block 0 of 4.1.1.', 'Block 1 of 4.1.1.']);
    expect(next.s.left_out).toHaveLength(5);
  });

  it('is refused when it is not from this walk, and the walk starts again without it', async () => {
    await startTools(alone(long()));
    const input: Input = { document: 'RFC 1', limit: 2 };
    const { s } = await read(input);
    const own = s.next_cursor ?? '';
    const other = await call(standardsListRequirements, { document: 'RFC 1', limit: 1 });
    const swapped = own.at(10) === 'A' ? 'B' : 'A';
    const damaged = 'The cursor is damaged: it is not as an earlier result gave it.';
    const elsewhere =
      'The cursor was made with other arguments. Only limit can change between pages.';

    const refused: [string, Input][] = [
      [damaged, { ...input, cursor: 'abc' }],
      [damaged, { ...input, cursor: own.slice(0, 10) + swapped + own.slice(11) }],
      [damaged, { ...input, cursor: own.slice(0, -1) }],
      [elsewhere, { ...input, document: 'RFC1', cursor: own }],
      [elsewhere, { ...input, sections: ['1'], cursor: own }],
      [elsewhere, { ...input, version: '2020-01-01', cursor: own }],
      [elsewhere, { ...input, subsections: true, cursor: own }],
      [elsewhere, { ...input, errata: 'none', cursor: own }],
    ];
    for (const [message, wrong] of refused) {
      expect(await refusal(standardsGetSections, wrong)).toEqual({
        code: JsonRpcErrorCode.InvalidParams,
        reason: 'invalid_cursor',
        message,
        hint: GENERAL_HINTS.invalid_cursor,
      });
    }
    expect(other.s).not.toHaveProperty('next_cursor');
    expect(texts(await read(input))).toEqual(['Block 0 of 2.', 'Block 1 of 2.']);
  });

  it('is refused when it is from another tool', async () => {
    const musts = ['A client MUST ask.', 'A server MUST answer.', 'Both MUST stop.'];
    await startTools(alone(textOf('RFC1', [section('1', 'Rules', musts)])));
    const other = await call(standardsListRequirements, { document: 'RFC 1', limit: 1 });
    expect(other.s.next_cursor).toEqual(expect.any(String));
    expect(
      await refusal(standardsGetSections, { document: 'RFC 1', cursor: other.s.next_cursor }),
    ).toMatchObject({
      reason: 'invalid_cursor',
      message: 'The cursor was made by another tool, not by standards_get_sections.',
    });
  });

  it('is refused once the text has changed, and not when only its date has', async () => {
    const lists = {
      whatwg: {
        bodies: ['whatwg'],
        entries: [listed('whatwg', 'whatwg-fetch', 'Fetch Standard', { series: 'whatwg-fetch' })],
        texts: {
          'whatwg-fetch': textOf('whatwg-fetch', [section('1', 'One', ['A.', 'B.', 'C.'])]),
        },
      },
    } satisfies FakeLists;
    const world = await startTools(lists);
    const input: Input = { document: 'whatwg-fetch', limit: 1 };
    const first = await read(input);

    vi.setSystemTime(NOW + 2 * DAY_MS);
    const second = await read({ ...input, cursor: first.s.next_cursor });
    expect(texts(second)).toEqual(['B.']);
    expect(second.s.documents[0]?.text_read_on).toBe('2026-12-26');
    expect(world.asked.filter((what) => what === 'read whatwg-fetch')).toHaveLength(2);

    lists.whatwg.texts = {
      'whatwg-fetch': textOf('whatwg-fetch', [section('1', 'One', ['A.', 'B.', 'D.'])]),
    };
    vi.setSystemTime(NOW + 4 * DAY_MS);
    expect(await refusal(standardsGetSections, { ...input, cursor: second.s.next_cursor })).toEqual(
      {
        code: JsonRpcErrorCode.InvalidParams,
        reason: 'invalid_cursor',
        message: 'whatwg-fetch has changed since the first page.',
        hint: GENERAL_HINTS.invalid_cursor,
      },
    );
  });
});

describe('what people paste', () => {
  it.each<[string, Input, string]>([
    ['a trailing full stop', { document: 'RFC 1 §3.1.1.' }, '3.1.1'],
    ['a sign and a space', { document: 'RFC 1', sections: ['§ 3.1.1'] }, '3.1.1'],
    ['a comma from a sentence', { document: 'RFC 1', sections: ['Section 3.1.1,'] }, '3.1.1'],
    ['quotation marks', { document: '“RFC 1”, section 3.1.1' }, '3.1.1'],
    ['a no-break space and a soft hyphen', { document: 'RFC\u00a01 §3.1\u00ad.1' }, '3.1.1'],
    [
      'an address with a fragment',
      { document: 'https://www.rfc-editor.org/rfc/rfc1.html#section-3.1.1' },
      '3.1.1',
    ],
    [
      'a Markdown link',
      { document: '[Section 3.1.1](https://datatracker.ietf.org/doc/html/rfc1)' },
      '3.1.1',
    ],
    ['the whole citation again', { document: 'RFC 1', sections: ['RFC 1 Section 3.1.1'] }, '3.1.1'],
    [
      'a curly quote and an en dash',
      { document: 'RFC 1', sections: ['Clients’ Rights – Notes'] },
      'A.1',
    ],
    [
      'a straight one and a hyphen',
      { document: 'RFC 1', sections: ["clients' rights - notes"] },
      'A.1',
    ],
    ['one accent', { document: 'RFC 1', sections: ['Z\u00fcrich Forms'] }, 'A'],
    ['the accent on its own', { document: 'RFC 1', sections: ['Zu\u0308rich Forms'] }, 'A'],
    ['no accent', { document: 'RFC 1', sections: ['zurich forms'] }, 'A'],
    ['a list as JSON', { document: 'RFC 1', sections: '["3.1.1"]' as never }, '3.1.1'],
    ['a list of one as itself', { document: 'RFC 1', sections: '3.1.1' as never }, '3.1.1'],
  ])('works with %s', async (_name, input, expected) => {
    await startTools(alone(PLACES()));
    expect(ids(await read(input))).toEqual([expected]);
  });

  it('counts a blank in every optional field as not given', async () => {
    await startTools(alone(PLACES()));
    const blanks = {
      sections: '',
      version: ' ',
      subsections: '',
      errata: ' ',
      limit: '',
      cursor: '\n',
    } as never;
    const plain = await read({ document: 'RFC 1' });
    expect(await read({ document: 'RFC 1', ...(blanks as object) })).toEqual(plain);
    expect(plain.s.sections).toHaveLength(10);
  });

  it('takes 200 addresses and no more, repeats not counted', async () => {
    const world = await startTools(alone(PLACES()));
    const many = (count: number) => Array.from({ length: count }, (_, i) => `9.${i + 1}`);
    const { s } = await read({ document: 'RFC 1', sections: [...many(200), '9.1', ' 9.2 '] });
    expect(s.not_found).toHaveLength(200);
    const asked = world.asked.length;
    const over = await refusal(standardsGetSections, { document: 'RFC 1', sections: many(201) });
    expect(over.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(over.message).toContain('sections');
    const mixed = { document: 'RFC 1', sections: '3.1, 3.1.1' } as never;
    expect((await refusal(standardsGetSections, mixed)).code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(world.asked).toHaveLength(asked);
  });
});
