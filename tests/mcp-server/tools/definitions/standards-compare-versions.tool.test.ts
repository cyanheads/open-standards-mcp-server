/**
 * @fileoverview Comparing two texts, called as a client calls it: a row for each way sections pair or don't, both texts and the sentences of a section on request, filters, and walks that give each row once. Which two texts a call means is in the file beside this one.
 * @module tests/mcp-server/tools/definitions/standards-compare-versions.tool
 */

import '../tool-env.js';

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import type {
  KeywordConvention,
  ParsedDocument,
  ParsedSection,
} from '../../../../src/domain/model.js';
import { standardsCompareVersions } from '../../../../src/mcp-server/tools/definitions/standards-compare-versions.tool.js';
import { standardsListRequirements } from '../../../../src/mcp-server/tools/definitions/standards-list-requirements.tool.js';
import { getServices } from '../../../../src/services/services.js';
import type { ListedEntry } from '../../../../src/services/sources/source-adapter.js';
import { changes, compare, type Got, type Input } from '../compare-versions.js';
import { call, refusal } from '../read-back.js';
import { GENERAL_HINTS } from '../read-sections.js';
import {
  DAY_MS,
  type FakeLists,
  listed,
  NOW,
  section,
  startTools,
  stock,
  stopTools,
  textOf,
} from '../tool-world.js';

const CAPITALS: KeywordConvention = {
  quote: 'The key words are to be read as in BCP 14.',
  url: 'https://text.test/#section-1',
  caseRule: 'upper',
};

/** RFC 1, which RFC 2 replaced. */
const rfcs = (old: ParsedSection[], newer: ParsedSection[]): FakeLists => ({
  'ietf-rfc': {
    bodies: ['ietf'],
    ids: /^RFC\d+$/i,
    entries: [
      listed('ietf', 'RFC2', 'New Protocol', { aliases: ['RFC 2'], published: '2020-02' }),
      listed('ietf', 'RFC1', 'Old Protocol', {
        aliases: ['RFC 1'],
        published: '2010-01',
        supersededBy: ['RFC2'],
      }),
    ],
    texts: {
      RFC1: textOf('', old, { convention: CAPITALS }),
      RFC2: textOf('', newer, { convention: CAPITALS }),
    },
  },
});

/** WCAG 2.1 and 2.2, which keep one address for one thing. */
const wcag = (old: ParsedSection[], newer: ParsedSection[]): FakeLists => ({
  w3c: {
    bodies: ['w3c'],
    entries: [
      listed('w3c', 'WCAG21', 'WCAG 2.1', {
        aliases: ['WCAG 2.1'],
        series: 'WCAG',
        version: '2.1',
        published: '2025-05-06',
        newerInSeries: ['WCAG22'],
      }),
      listed('w3c', 'WCAG22', 'WCAG 2.2', {
        aliases: ['WCAG 2.2'],
        series: 'WCAG',
        seriesDefault: true,
        version: '2.2',
        published: '2024-12-12',
      }),
    ],
    texts: { WCAG21: textOf('', old), WCAG22: textOf('', newer) },
  },
});

const OLD = () => [
  section('1', 'Introduction', ['The same words.']),
  section('2', 'Methods', ['A client MUST send one.', 'It is so.']),
  section('3', 'Trailers', ['Only here.']),
  section('4', 'Notes', []),
  section('4.1', 'Examples', ['Of the notes.']),
  section('5', 'Examples', ['Of the rest.']),
];
const NEW = () => [
  section('1', 'Status', ['Only there.']),
  section('2', 'Introduction', ['The  same\nwords.']),
  section('3', 'Methods', ['A client MUST send two.', 'It is so.']),
  section('4', 'Notes', []),
  section('4.1', 'Examples', ['Of all the notes.']),
  section('4.2', 'Examples', ['More of them.']),
];
const RENAMED = 'An added or removed section may have been renamed, split, or merged.';

describe('a comparison', () => {
  it('has a row for each section that differs, in the order of the newer text', async () => {
    await startTools(rfcs(OLD(), NEW()));

    const got = await compare({ old: 'RFC 1', new: 'RFC 2' });

    const { documents, notice: _, ...rest } = got.s as Got['s'] & { notice?: string };
    expect(documents.map(({ id }) => id)).toEqual(['RFC1', 'RFC2']);
    const side = (document: string, id: string, heading: string) => ({
      document,
      section: id,
      heading,
      url: `https://text.test/#section-${id}`,
      withdrawn: false,
    });
    expect(rest).toEqual({
      old: { document: 'RFC1', version: '2010-01', published: '2010-01' },
      new: [{ document: 'RFC2', version: '2020-02', published: '2020-02' }],
      relation: 'replaced_by',
      stated_changes: [],
      stated_changes_total: 0,
      counts: { added: 1, removed: 1, changed: 1, unpaired: 4, unchanged: 2 },
      total: 7,
      rows: [
        { change: 'added', new: side('RFC2', '1', 'Status') },
        {
          change: 'changed',
          matched_by: 'heading',
          old: side('RFC1', '2', 'Methods'),
          new: side('RFC2', '3', 'Methods'),
        },
        { change: 'removed', old: side('RFC1', '3', 'Trailers') },
        { change: 'unpaired', old: side('RFC1', '4.1', 'Examples') },
        { change: 'unpaired', old: side('RFC1', '5', 'Examples') },
        { change: 'unpaired', new: side('RFC2', '4.1', 'Examples') },
        { change: 'unpaired', new: side('RFC2', '4.2', 'Examples') },
      ],
      not_found: [],
    });
    expect(got.notice).toEqual([RENAMED, 'RFC1 was replaced by RFC2.']);
    expect(got.text.split('\n').slice(0, 13)).toEqual([
      '- old: `RFC1` · version: 2010-01 · published: 2010-01',
      '- new: `RFC2` · version: 2020-02 · published: 2020-02',
      '- relation: replaced_by · total: 7',
      '- counts: 1 added, 1 removed, 1 changed, 4 unpaired, 2 unchanged',
      '',
      'stated_changes_total: 0',
      '',
      '- **added**',
      '- new: `RFC2` § `1`: [Status](<https://text.test/#section-1>) · withdrawn: false',
      '',
      '- **changed** · matched_by: heading',
      '- old: `RFC1` § `2`: [Methods](<https://text.test/#section-2>) · withdrawn: false',
      '- new: `RFC2` § `3`: [Methods](<https://text.test/#section-3>) · withdrawn: false',
    ]);
  });

  it('is the same whichever text came first to the store, and whichever is asked for first', async () => {
    const lists = rfcs(OLD(), NEW());
    lists['ietf-rfc']?.entries?.reverse();
    await startTools(lists);
    await stock('RFC2', 'RFC1');
    const got = await compare({ old: 'RFC 1' });
    expect(changes(got)).toEqual([
      'added - 1',
      'changed 2 3 heading',
      'removed 3 -',
      'unpaired 4.1 -',
      'unpaired 5 -',
      'unpaired - 4.1',
      'unpaired - 4.2',
    ]);
  });

  it('finds none between two texts that say the same, and one word that differs', async () => {
    const texts = () => [
      section('1', 'Introduction', ['One.', { kind: 'table', text: 'a\tb\nc\td' }]),
      section('2', 'Methods', ['Two.']),
    ];
    const [first, second] = texts();
    await startTools(rfcs(texts(), texts()));
    const same = await compare({ old: 'RFC 1' });
    expect(same.s).toMatchObject({ total: 0, rows: [], counts: { changed: 0, unchanged: 2 } });
    expect(same.notice).toEqual([
      'No section differs in the 2 pairs compared.',
      'RFC1 was replaced by RFC2.',
    ]);
    const one = await compare({ old: 'RFC 1', sections: ['2'] });
    expect(one.notice[0]).toBe('No section differs in the 1 pair compared.');
    expect([first?.id, second?.id]).toEqual(['1', '2']);
  });
});

type Lists = typeof rfcs;

describe('rows', () => {
  it('begin with the sections of the specification itself', async () => {
    const text = (word: string) => [
      section('front', word, [word], { role: 'front' }),
      section('toc', 'Contents', [word], { role: 'toc' }),
      section('1', 'First', [word]),
      section('8', 'References', [word], { role: 'references' }),
      section('9', 'Last', [word]),
    ];
    await startTools(rfcs(text('Old'), text('New')));
    const got = await compare({ old: 'RFC 1' });
    expect(got.s.rows.map((row) => (row.new ?? row.old)?.section)).toEqual([
      '1',
      '9',
      'front',
      'front',
      'toc',
      '8',
    ]);
    expect(got.s.counts).toMatchObject({ changed: 4, added: 1, removed: 1 });
  });
});

describe('the account of the publisher', () => {
  const changesIn = (id: string, heading: string, blocks: Parameters<typeof section>[2]) =>
    section(id, heading, blocks, { role: 'changes' });
  const titles = (got: Got) => got.s.stated_changes.map(({ title }) => title);

  it('leaves out changes since other documents, and says where they are', async () => {
    const newer = [
      ...NEW(),
      changesIn('B', 'Changes from Previous RFCs', []),
      changesIn('B.1', 'Changes from RFC 7', ['Of seven.']),
      changesIn('B.1.1', 'Details', ['Of seven too.']),
      changesIn('B.2', 'Changes from RFC 1', ['Of one.']),
      changesIn('B.2.1', 'Details', ['Of one too.']),
      changesIn('C', 'Change Log', ['Of all.']),
    ];
    await startTools(rfcs(OLD(), newer));
    const got = await compare({ old: 'RFC 1' });
    expect(titles(got)).toEqual(['B.2 Changes from RFC 1', 'B.2.1 Details', 'C Change Log']);
    expect(got.s.stated_changes_url).toBe('https://text.test/#section-B');
  });

  it('is whole when no heading names the older document', async () => {
    const newer = [...NEW(), changesIn('B', 'Changes from RFC 7', ['Of seven.'])];
    await startTools(rfcs(OLD(), newer));
    const got = await compare({ old: 'RFC 1' });
    expect(titles(got)).toEqual(['B Changes from RFC 7']);
    expect(got.s).not.toHaveProperty('stated_changes_url');
  });

  it('has of a table only the rows that name the sections of a call', async () => {
    const text = 'WHAT\tPAGE\nSection 3: a word\t1\nSection 3.1: a word\t2\nSection 13: a word\t3';
    const table = { kind: 'table' as const, text, headerRows: 1 };
    await startTools(rfcs(OLD(), [...NEW(), changesIn('B', 'Errata', ['A list.', table])]));
    const whole = await compare({ old: 'RFC 1' });
    expect(whole.s.stated_changes[0]?.text).toBe(`A list.\n\n${text}`);
    const one = await compare({ old: 'RFC 1', sections: ['RFC 2 §3'] });
    expect(one.s.stated_changes[0]?.text).toBe('A list.\n\nWHAT\tPAGE\nSection 3: a word\t1');
    expect(one.s.stated_changes_url).toBe('https://text.test/#section-B');
    const none = await compare({ old: 'RFC 1', sections: ['RFC 2 §4.1'] });
    expect(none.s.stated_changes).toEqual([]);
    expect(none.s.stated_changes_url).toBe('https://text.test/#section-B');
  });
});

describe('two sections', () => {
  const ANCHORAGE = section('0', 'Anchorage', ['Same.']);
  /** Two texts that share one section and have some of their own. */
  const between = async (lists: Lists, old: ParsedSection[], newer: ParsedSection[]) => {
    await startTools(lists([ANCHORAGE, ...old], [ANCHORAGE, ...newer]));
    return await compare({ old: lists === rfcs ? 'RFC 1' : 'WCAG 2.1' });
  };

  // Each pairs with the same words, which is no row, and with one word that differs, which is one.
  it.each<[string, Lists, ParsedSection[], (words: string) => ParsedSection[], string]>([
    [
      'publisher',
      rfcs,
      [section('6', 'Name', ['Some words.'], { replacedBy: [{ document: 'RFC2', section: '9' }] })],
      (words) => [section('9', 'Name', [words])],
      'changed 6 9 publisher',
    ],
    [
      'identifier',
      wcag,
      [section('1.4.3', 'Contrast', ['Some words.'], { conformanceLevel: 'A' })],
      (words) => [section('1.4.3', 'Contrast', [words], { conformanceLevel: 'A' })],
      'changed 1.4.3 1.4.3 identifier',
    ],
    [
      'anchor',
      wcag,
      [section('5', 'Conformance', ['Some words.'], { anchor: 'conformance' })],
      (words) => [section('6', 'Conformance', [words], { anchor: 'conformance' })],
      'changed 5 6 anchor',
    ],
    [
      'heading',
      rfcs,
      [section('6', 'The Client\u2019s Methods', ['Some words.'])],
      (words) => [section('9', "the client's methods", [words])],
      'changed 6 9 heading',
    ],
    [
      'heading_path',
      rfcs,
      [
        section('6', 'Requests', ['Same.']),
        section('6.1', 'Examples', ['Some words.']),
        section('7', 'Responses', ['Same.']),
        section('7.1', 'Examples', ['Same.']),
      ],
      (words) => [
        section('8', 'Responses', ['Same.']),
        section('8.4', 'Examples', ['Same.']),
        section('9', 'Requests', ['Same.']),
        section('9.4', 'Examples', [words]),
      ],
      'changed 6.1 9.4 heading_path',
    ],
  ])('pair by %s, and are a row only when they differ', async (_rule, lists, old, newer, row) => {
    const same = await between(lists, old, newer('Some words.'));
    expect(same.s.counts).toEqual({
      added: 0,
      removed: 0,
      changed: 0,
      unpaired: 0,
      unchanged: old.length + 1,
    });
    expect(same.notice[0]).toBe(`No section differs in the ${old.length + 1} pairs compared.`);
    await stopTools();
    const differ = await between(lists, old, newer('Other words.'));
    expect(changes(differ)).toEqual([row]);
    expect(differ.s.counts).toMatchObject({ changed: 1, unchanged: old.length });
  });

  it('differ by their heading, their level, or because the publisher withdrew one', async () => {
    const said = async (old: Partial<ParsedSection>, newer: Partial<ParsedSection>) => {
      const criterion = (more: Partial<ParsedSection>) => [
        section('4.1.1', 'Parsing', ['Words.'], { conformanceLevel: 'A', ...more }),
      ];
      const got = await between(wcag, criterion(old), criterion(newer));
      await stopTools();
      const [row] = got.s.rows;
      return [changes(got), row?.old?.level, row?.new?.level, row?.new?.withdrawn, got.notice[0]];
    };
    const row = ['changed 4.1.1 4.1.1 identifier'];
    const other = 'The publisher has not replaced WCAG21. A later version exists: WCAG22.';
    expect(await said({}, {})).toEqual([
      [],
      undefined,
      undefined,
      undefined,
      'No section differs in the 2 pairs compared.',
    ]);
    expect(await said({}, { heading: 'Parse' })).toEqual([row, 'A', 'A', false, other]);
    expect(await said({}, { conformanceLevel: 'AA' })).toEqual([row, 'A', 'AA', false, other]);
    expect(await said({}, { withdrawn: true })).toEqual([
      row,
      'A',
      'A',
      true,
      '1 section was withdrawn and keeps its number. It is among the changed rows.',
    ]);
    // It was withdrawn before, and is so still.
    expect((await said({ withdrawn: true }, { withdrawn: true }))[0]).toEqual([]);
    const gone = await said({ withdrawn: true }, { withdrawn: true, blocks: [] });
    expect(gone).toEqual([row, 'A', 'A', true, other]);
  });

  it('are counted when several were withdrawn, and the number of one that is gone is not', async () => {
    const criteria = (more: Partial<ParsedSection>, ...ids: string[]) =>
      ids.map((id) =>
        section(id, `Criterion ${id}`, ['Words.'], { conformanceLevel: 'A', ...more }),
      );
    const got = await between(
      wcag,
      criteria({}, '4.1.1', '4.1.2', '4.1.3'),
      criteria({ withdrawn: true }, '4.1.1', '4.1.2'),
    );
    expect(changes(got)).toEqual([
      'changed 4.1.1 4.1.1 identifier',
      'changed 4.1.2 4.1.2 identifier',
      'removed 4.1.3 -',
    ]);
    expect(got.notice.slice(0, 2)).toEqual([
      RENAMED,
      '2 sections were withdrawn and keep their numbers. They are among the changed rows.',
    ]);
  });
});

describe('changes', () => {
  const COUNTS = { added: 1, removed: 1, changed: 1, unpaired: 4, unchanged: 2 };

  it.each<[string[], string[]]>([
    [['added'], ['added - 1']],
    [['removed'], ['removed 3 -']],
    [['changed'], ['changed 2 3 heading']],
    [['unpaired'], ['unpaired 4.1 -', 'unpaired 5 -', 'unpaired - 4.1', 'unpaired - 4.2']],
    [
      ['removed', 'added'],
      ['added - 1', 'removed 3 -'],
    ],
  ])('%j picks those rows, and counts has them all', async (wanted, rows) => {
    await startTools(rfcs(OLD(), NEW()));
    const got = await compare({ old: 'RFC 1', changes: wanted as Input['changes'] });
    expect(changes(got)).toEqual(rows);
    expect(got.s.total).toBe(rows.length);
    expect(got.s.counts).toEqual(COUNTS);
    // Only where a row could be read as more than it says.
    const hasLoss = wanted.some((change) => change === 'added' || change === 'removed');
    expect(got.notice.includes(RENAMED)).toBe(hasLoss);
  });

  it('that no row has are named, and there are others', async () => {
    const [first] = OLD();
    const texts = [first, section('2', 'Methods', ['Two.'])] as ParsedSection[];
    await startTools(rfcs([...texts, ...OLD().slice(2, 3)], texts));
    const said = async (wanted: Input['changes']) => {
      const got = await compare({ old: 'RFC 1', changes: wanted });
      expect(got.s).toMatchObject({ total: 0, counts: { removed: 1, unchanged: 2 } });
      return got.notice[0];
    };
    expect(await said(['added'])).toBe('No row is added. counts gives the others.');
    expect(await said(['added', 'changed', 'unpaired'])).toBe(
      'No row is added, changed, or unpaired. counts gives the others.',
    );
  });

  it('that are blank or all four leave nothing out', async () => {
    await startTools(rfcs(OLD(), NEW()));
    for (const wanted of [
      [],
      '',
      'Added, REMOVED,changed, unpaired',
      '["changed","added","removed","unpaired"]',
    ]) {
      const got = await compare({ old: 'RFC 1', changes: wanted as Input['changes'] });
      expect(got.s.total).toBe(7);
    }
  });
});

describe('sections', () => {
  const texts = (got: Got) => got.s.rows.map((row) => [row.old?.text, row.new?.text]);

  it('narrow the rows and the counts, and bring both texts', async () => {
    const lists = rfcs(OLD(), NEW());
    await startTools(lists);
    const got = await compare({ old: 'RFC 1', sections: ['Methods', '4'] });
    expect(changes(got)).toEqual([
      'changed 2 3 heading',
      'unpaired 4.1 -',
      'unpaired - 4.1',
      'unpaired - 4.2',
    ]);
    expect(texts(got)).toEqual([
      ['A client MUST send one.\n\nIt is so.', 'A client MUST send two.\n\nIt is so.'],
      ['Of the notes.', undefined],
      [undefined, 'Of all the notes.'],
      [undefined, 'More of them.'],
    ]);
    expect(got.s.counts).toEqual({ added: 0, removed: 0, changed: 1, unpaired: 3, unchanged: 1 });
    // Without them no row has a text.
    expect(
      texts(await compare({ old: 'RFC 1' }))
        .flat()
        .filter((text) => text !== undefined),
    ).toEqual([]);
  });

  it('say of a heading without a text that it is one', async () => {
    const heading = section('4', 'Notes', []);
    await startTools(rfcs([heading], [section('4', 'Notes', ['Now with words.'])]));
    const got = await compare({ old: 'RFC 1', sections: ['4'] });
    expect(texts(got)).toEqual([['', 'Now with words.']]);
    expect(got.text).toContain('old text: none, this is only a heading.');
  });

  it('can be of either side, and those of one side bring what they pair with', async () => {
    await startTools(rfcs(OLD(), NEW()));
    const rows = async (...sections: string[]) =>
      changes(await compare({ old: 'RFC 1', sections }));
    // 3 is Trailers in the older text and Methods in the newer one.
    expect(await rows('RFC 1 §3')).toEqual(['removed 3 -']);
    expect(await rows('RFC 2 §3')).toEqual(['changed 2 3 heading']);
    expect(await rows('RFC 2 Section 3', 'RFC 1 §3')).toEqual([
      'changed 2 3 heading',
      'removed 3 -',
    ]);
    expect(changes(await compare({ old: 'RFC 1 §3' }))).toEqual(['removed 3 -']);
    expect(changes(await compare({ old: 'RFC 1', new: 'RFC 2 §3' }))).toEqual([
      'changed 2 3 heading',
    ]);
    expect(changes(await compare({ old: 'RFC 1 §3', new: 'RFC 2 §1' }))).toEqual([
      'added - 1',
      'removed 3 -',
    ]);
    expect(await rows('trailers')).toEqual(['removed 3 -']);
    expect(await rows('Status')).toEqual(['added - 1']);
  });

  it('that are one thing here and another there give both, and say so', async () => {
    await startTools(rfcs(OLD(), NEW()));
    const got = await compare({ old: 'RFC 1', sections: ['3'] });
    expect(changes(got)).toEqual(['changed 2 3 heading', 'removed 3 -']);
    expect(got.notice).toEqual([
      RENAMED,
      '3 is one section in RFC1 and another in RFC2. The rows of both are here.',
      'RFC1 was replaced by RFC2.',
    ]);
    // Under one number, and one thing.
    const same = await compare({ old: 'RFC 1', sections: ['4'] });
    expect(same.notice.join()).not.toContain('is one section');
  });

  it('that neither side has are named with close ones on either', async () => {
    await startTools(rfcs(OLD(), NEW()));
    const got = await compare({ old: 'RFC 1', sections: ['Methods', '4.3', 'Zebras'] });
    expect(changes(got)).toEqual(['changed 2 3 heading']);
    expect(got.s.not_found.map(({ reason, section: given }) => [given, reason])).toEqual([
      ['4.3', 'not_in_document'],
      ['Zebras', 'not_in_document'],
    ]);
    expect(got.notice[0]).toBe('2 of the sections were not found; not_found names them.');
    const near = got.s.not_found[0]?.nearest.map((each) => each.section) ?? [];
    expect(near).toContain('4.2');
    expect((await compare({ old: 'RFC 1', sections: near })).s.not_found).toEqual([]);

    // With none of them there, nothing was compared, and nobody is told that nothing differs.
    const none = await compare({ old: 'RFC 1', sections: ['4.3'] });
    expect(none.s).toMatchObject({ total: 0, counts: { changed: 0, unchanged: 0 } });
    expect(none.notice).toEqual([
      '1 of the sections was not found; not_found names it.',
      'RFC1 was replaced by RFC2.',
    ]);
  });

  it.each(['“”', '""', '()', '§'])(
    'that name nothing are not taken for the whole: %s',
    async (address) => {
      await startTools(rfcs(OLD(), NEW()));
      const got = await compare({ old: 'RFC 1', sections: [address, 'Methods'] });
      expect(got.s.not_found).toMatchObject([{ section: address, reason: 'not_in_document' }]);
      expect(changes(got)).toEqual(['changed 2 3 heading']);
      expect((await compare({ old: 'RFC 1', sections: [address] })).s.rows).toEqual([]);
    },
  );

  it('that are the same on both sides are counted and have no row', async () => {
    await startTools(rfcs(OLD(), NEW()));
    const got = await compare({ old: 'RFC 1', sections: ['Introduction'], changes: ['changed'] });
    expect(got.s).toMatchObject({ total: 0, counts: { changed: 0, unchanged: 1 } });
    expect(got.notice[0]).toBe('No section differs in the 1 pair compared.');
  });

  it.each([
    ['a sign and a full stop', '§ 2.'],
    ['an en dash', 'Client\u2013Server Methods'],
    ['a curly apostrophe', 'the client\u2019s part'],
    ['accents of the other form', 'Zu\u0308rich'],
    ['a link', 'https://www.rfc-editor.org/rfc/rfc1#section-2'],
  ])('are found when they are pasted with %s', async (_what, address) => {
    const text = (words: string) => [
      section('1', 'Introduction', ['Same.']),
      section('2', 'Client-Server Methods', [words]),
      section('3', "The Client's Part", [words]),
      section('4', 'Zürich', [words]),
    ];
    await startTools(rfcs(text('One.'), text('Two.')));
    const got = await compare({ old: 'RFC 1', sections: [address] });
    expect(got.s.not_found).toEqual([]);
    expect(got.s.rows).toHaveLength(1);
  });
});

describe('statements', () => {
  const FIRST = () => [
    section('1', 'Sending', ['A client MUST send one.', 'It SHOULD wait (Section 3.1).']),
    section('2', 'Moving', ['A proxy MUST NOT move.']),
    section('3', 'Steps', ['Let x be 1.']),
    section('4', 'Leaving', ['A server MAY leave.', 'A server MUST say so.']),
  ];
  const SECOND = () => [
    section('1', 'Sending', ['A client MUST send two.', 'It SHOULD wait (Section 4.7).']),
    section('2', 'Moving', ['See below.']),
    section('3', 'Steps', ['Let x be 2.']),
    section('5', 'Elsewhere', ['A proxy MUST NOT move.', 'A server MUST say so.', 'It MAY sing.']),
  ];
  const sentences = (got: Got) =>
    got.s.rows.map((row) => [
      row.old?.section ?? row.new?.section,
      row.statements_removed?.map(({ text }) => text),
      row.statements_added?.map(({ text }) => text),
    ]);
  const SILENT = (count: string) =>
    `${count} no requirement sentence that only one side has. Steps of algorithms, code, and other text without a keyword can still differ there: compare the two texts.`;

  it('are those that only one of the two texts has, wherever in the other one they could be', async () => {
    await startTools(rfcs(FIRST(), SECOND()));
    const got = await compare({ old: 'RFC 1', detail: 'statements' });
    expect(sentences(got)).toEqual([
      ['1', ['A client MUST send one.'], ['A client MUST send two.']],
      ['4', ['A server MAY leave.'], undefined],
      ['5', undefined, ['It MAY sing.']],
    ]);
    expect(got.s.rows[0]?.statements_removed).toEqual([
      { text: 'A client MUST send one.', context: [], strength: 'must', keywords: ['MUST'] },
    ]);
    // Two differ in other words. They are counted, and have no row.
    expect(got.s).toMatchObject({ total: 3, counts: { changed: 3, removed: 1, added: 1 } });
    expect(got.notice).toContain(
      '2 more sections differ (2 changed) and have no row here, since no requirement sentence of them is on one side only. Steps of algorithms, code, and other text without a keyword can differ there: detail sections lists them.',
    );
    // Each is a requirement of its text.
    const listed = await call(standardsListRequirements, { document: 'RFC 2', contains: 'sing' });
    expect(listed.s.statements.map(({ text }) => text)).toEqual(['It MAY sing.']);
    // Nobody asked for them here.
    expect(sentences(await compare({ old: 'RFC 1' }))[0]).toEqual(['1', undefined, undefined]);
  });

  it('go by the whole of both texts also where the call names a section', async () => {
    await startTools(rfcs(FIRST(), SECOND()));
    const got = await compare({ old: 'RFC 1', sections: ['2'], detail: 'statements' });
    expect(sentences(got)).toEqual([['2', [], []]]);
    expect(got.notice).toContain(SILENT('1 changed section on this page has'));
  });

  it('decide which sections have a row, and the notice counts the others', async () => {
    await startTools(rfcs(OLD(), NEW()));
    // Status and Trailers have none, and are on one side only.
    const alone = await compare({
      old: 'RFC 1',
      detail: 'statements',
      changes: ['added', 'removed'],
    });
    expect(alone.s).toMatchObject({ rows: [], total: 0, counts: { added: 1, removed: 1 } });
    expect(alone.notice.join()).toContain('2 more sections differ (1 added and 1 removed)');
    expect(alone.notice.join()).not.toContain('No row is');
    await stopTools();
    const rule = (words: string) => [section('1', 'Rules', [words])];
    await startTools(rfcs(rule('You MUST go.'), rule('You go.')));
    const lost = await compare({ old: 'RFC 1', detail: 'statements' });
    expect(sentences(lost)).toEqual([['1', ['You MUST go.'], []]]);
    expect(lost.notice.join()).not.toContain('no requirement sentence');
  });

  it('come from a PDF on the side that is one', async () => {
    const pdf = [section('1', 'Rules', [{ text: 'You MUST go.', page: 3 }])];
    await startTools(rfcs(pdf, [section('1', 'Rules', ['You MUST stay.'])]));
    for (const more of [{ detail: 'statements' }, { sections: ['1'] }] as const) {
      const got = await compare({ old: 'RFC 1', ...more } as Input);
      expect(got.s.documents.map((card) => card.extracted_from)).toEqual(['pdf', undefined]);
      expect(got.notice.filter((it) => it.includes('PDF'))).toHaveLength(1);
    }
  });

  it('have their number, their page, and what introduces them', async () => {
    const text = (word: string) => [
      section('1', 'Connecting', [
        {
          text: `A Client MUST ${word}.`,
          requirements: [{ id: `MQTT-${word}`, text: `A Client MUST ${word}.` }],
          page: 12,
        },
        { text: 'Servers SHOULD:', page: 13 },
        { kind: 'list_item', text: `${word};`, depth: 1, page: 14 },
      ]),
    ];
    await startTools(rfcs(text('wait'), text('go')));
    const got = await compare({ old: 'RFC 1', detail: 'statements' });
    expect(got.s.rows[0]?.statements_added).toEqual([
      {
        text: 'A Client MUST go.',
        context: [],
        strength: 'must',
        keywords: ['MUST'],
        requirement_id: 'MQTT-go',
        page: 12,
      },
      {
        text: 'go;',
        context: ['Servers SHOULD:'],
        strength: 'should',
        keywords: ['SHOULD'],
        page: 14,
      },
    ]);
    const PDF = (id: string, pages: string) =>
      `The text of ${id} was extracted from a PDF. Check ${pages} of the file before quoting a table, a formula, or a line break.`;
    expect(got.notice).toEqual(
      expect.arrayContaining([PDF('RFC1', 'pages 12 and 14'), PDF('RFC2', 'pages 12 and 14')]),
    );
    expect(got.s.documents.map((card) => card.extracted_from)).toEqual(['pdf', 'pdf']);
    // Both texts are shown whole, and then nothing of either.
    const whole = await compare({ old: 'RFC 1', sections: ['1'] });
    expect(whole.notice).toContain(PDF('RFC1', 'pages 12 to 14'));
    const none = await compare({ old: 'RFC 1' });
    expect(none.s.documents.map((card) => card.extracted_from)).toEqual([undefined, undefined]);
    expect(none.notice.join()).not.toContain('PDF');
  });
});

describe('several successors', () => {
  const SHARED = section('1', 'Introduction', ['Same.']);
  /** RFC 10, which three documents replaced. The rows go by the order in which it names them. */
  const three = (): FakeLists => {
    const entry = (n: number, title: string, supersededBy: string[] = []) =>
      listed('ietf', `RFC${n}`, title, {
        aliases: [`RFC ${n}`],
        published: `20${n}-01`,
        supersededBy,
      });
    return {
      'ietf-rfc': {
        bodies: ['ietf'],
        ids: /^RFC\d+$/i,
        entries: [
          entry(13, 'Caching'),
          entry(12, 'Semantics'),
          entry(11, 'Messaging'),
          entry(10, 'All of It', ['RFC12', 'RFC11', 'RFC13']),
        ],
        texts: {
          RFC10: textOf('', [
            SHARED,
            section('2', 'Methods', ['Get.']),
            section('3', 'Chunks', ['Cut.']),
            section('4', 'Freshness', ['Old.']),
            section('5', 'Gopher', ['Gone.']),
          ]),
          RFC11: textOf('', [section('1', 'Chunks', ['Cut again.'])]),
          RFC12: textOf('', [section('1', 'Methods', ['Get it.'])]),
          RFC13: textOf('', [section('1', 'Freshness', ['Old.']), section('2', 'Vary', ['New.'])]),
        },
      },
    };
  };

  it('are compared as one text, and each row names the one it pairs with', async () => {
    await startTools(three());
    const got = await compare({ old: 'RFC 10' });
    expect(got.s.relation).toBe('replaced_by');
    expect(got.s.new.map(({ document }) => document)).toEqual(['RFC12', 'RFC11', 'RFC13']);
    expect(
      got.s.rows.map(({ change, new: to, old }) => [change, old?.section, to?.document]),
    ).toEqual([
      ['removed', '1', undefined],
      ['changed', '2', 'RFC12'],
      ['changed', '3', 'RFC11'],
      ['removed', '5', undefined],
      ['added', undefined, 'RFC13'],
    ]);
    expect(got.s.counts.unchanged).toBe(1);
    expect(got.notice).toEqual([
      'RFC10 was replaced by 3 documents. Each row names the one it pairs with.',
      RENAMED,
      'RFC10 was replaced by RFC12, RFC11, and RFC13.',
    ]);
    // One of them can be named, and it is then all there is of the newer text.
    const one = await compare({ old: 'RFC 10', new: 'RFC 13' });
    expect(one.s.counts).toMatchObject({ added: 1, removed: 4, unchanged: 1 });
    expect(one.notice.join()).not.toContain('3 documents');
  });

  it('take a section of any of them, and say of a number that several have which it is', async () => {
    await startTools(three());
    const rows = async (...sections: string[]) => {
      const { notice, s } = await compare({ old: 'RFC 10', sections });
      return [
        s.rows.map((row) => row.new?.document ?? 'gone'),
        notice.filter((it) => it.includes('is one')),
      ];
    };
    expect(await rows('RFC 11 §1')).toEqual([['RFC11'], []]);
    expect(await rows('Methods')).toEqual([['RFC12'], []]);
    expect(await rows('1')).toEqual([
      ['gone', 'RFC12', 'RFC11'],
      [
        '1 is one section in RFC10 and another in RFC12, RFC11, and RFC13. The rows of both are here.',
      ],
    ]);
  });

  it('end a walk when one of them has changed, and when there is one more or one less', async () => {
    const lists = three();
    const rfc = lists['ietf-rfc'];
    const old = rfc?.entries?.at(-1);
    await startTools(lists);
    const input: Input = { old: 'RFC 10', limit: 1 };
    const cursor = (await compare(input)).s.next_cursor;
    expect(changes(await compare({ ...input, cursor }))).toEqual(['changed 2 1 heading']);
    const refused = (id: string) => ({
      code: JsonRpcErrorCode.InvalidParams,
      reason: 'invalid_cursor',
      message: `${id} has changed since the first page.`,
      hint: GENERAL_HINTS.invalid_cursor,
    });

    let days = 0;
    /** The publisher's list says something else of RFC 10 from the next day on. */
    const relist = async (more: Partial<ListedEntry>) => {
      Object.assign(rfc ?? {}, {
        entries: [...(rfc?.entries?.slice(0, -1) ?? []), { ...old, ...more }],
      });
      const isRead = new Promise<void>((resolve) => {
        const stop = getServices().catalog.onListChange(() => {
          stop();
          resolve();
        });
      });
      days += 2;
      vi.setSystemTime(NOW + days * DAY_MS);
      // The call that finds the list old has it read again, and doesn't wait for that.
      await compare({ old: 'RFC 10', new: 'RFC 12' });
      await isRead;
    };
    await relist({ supersededBy: ['RFC12', 'RFC11'] });
    expect(await refusal(standardsCompareVersions, { ...input, cursor })).toEqual(refused('RFC13'));
    const two = (await compare(input)).s.next_cursor;
    await relist({ supersededBy: ['RFC12', 'RFC11', 'RFC13'] });
    expect(await refusal(standardsCompareVersions, { ...input, cursor: two })).toEqual(
      refused('RFC13'),
    );
    // The cursor is good again with the documents it was made for.
    expect(changes(await compare({ ...input, cursor }))).toEqual(['changed 2 1 heading']);
  });

  it('are each checked against the text that the walk began with', async () => {
    const texts: Record<string, ParsedDocument> = {
      'whatwg-old': textOf('', [SHARED, section('2', 'Fetch', ['Old.'])]),
      'whatwg-one': textOf('', [section('1', 'Fetch', ['New.'])]),
      'whatwg-two': textOf('', [section('1', 'Vary', ['Words.'])]),
    };
    const [old, ...newer] = Object.keys(texts);
    const entry = (id: string, supersededBy: string[] = []) =>
      listed('whatwg', id, `Standard ${id}`, { supersededBy });
    await startTools({
      whatwg: {
        bodies: ['whatwg'],
        entries: [entry(old ?? '', newer), ...newer.map((id) => entry(id))],
        texts,
      },
    });
    const input: Input = { old: 'whatwg-old', limit: 1 };
    let cursor = (await compare(input)).s.next_cursor;
    let days = 0;
    for (const id of ['whatwg-two', 'whatwg-one', 'whatwg-old']) {
      const was = texts[id]?.sections ?? [];
      texts[id] = textOf('', [...was, section('9', `New in ${id}`, ['Words.'])]);
      days += 2;
      vi.setSystemTime(NOW + days * DAY_MS);
      expect(await refusal(standardsCompareVersions, { ...input, cursor })).toMatchObject({
        reason: 'invalid_cursor',
        message: `${id} has changed since the first page.`,
      });
      cursor = (await compare(input)).s.next_cursor;
    }
    expect(changes(await compare({ ...input, cursor }))).toHaveLength(1);
  });
});

/** Seventeen sections that differ, of four kinds, with one between any two that doesn't. */
const MANY = (count = 17) => {
  const kinds = ['added', 'removed', 'changed', 'withdrawn'] as const;
  const ids = Array.from({ length: count }, (_, i) => `${i + 1}`);
  const side = (words: string, only: (typeof kinds)[number], without: (typeof kinds)[number]) =>
    ids.flatMap((id, i) => {
      const kind = kinds[i % 4];
      const same = section(`${id}.0`, `Same ${id}`, ['Same.'], { level: 1 });
      if (kind === without) return [same];
      const isWithdrawn = kind === 'withdrawn' && only === 'added';
      return [
        section(id, `Part ${id}`, [kind === 'changed' ? words : 'Words.'], {
          anchor: `part-${id}`,
          conformanceLevel: 'A',
          ...(isWithdrawn && { withdrawn: true }),
        }),
        same,
      ];
    });
  return wcag(side('Old.', 'removed', 'added'), side('New.', 'added', 'removed'));
};

describe('a walk', () => {
  it.each([
    [1, 17],
    [7, 3],
    [16, 2],
    [17, 1],
  ])('with a limit of %d takes %d pages and gives each row once', async (limit, pages) => {
    await startTools(MANY());
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 1; page <= pages; page++) {
      const got = await compare({ old: 'WCAG 2.1', limit, cursor });
      expect(got.s.total).toBe(17);
      expect(got.s.counts).toEqual({
        added: 5,
        removed: 4,
        changed: 8,
        unpaired: 0,
        unchanged: 17,
      });
      seen.push(...changes(got));
      cursor = got.s.next_cursor;
      expect(cursor === undefined, `page ${page}`).toBe(page === pages);
    }
    const expected = Array.from({ length: 17 }, (_, i) => i + 1).map(
      (n) =>
        [
          `changed ${n} ${n} identifier`,
          `added - ${n}`,
          `removed ${n} -`,
          `changed ${n} ${n} identifier`,
        ][n % 4],
    );
    expect(seen).toEqual(expected);
  });

  it('goes on under the arguments it began with, with another limit and blanks for the rest', async () => {
    await startTools(MANY());
    const input: Input = { old: 'WCAG 2.1', changes: ['changed'], limit: 2 };
    const first = await compare(input);
    const second = await compare({
      ...input,
      cursor: ` ${first.s.next_cursor}\n`,
      limit: 3,
      new: ' ',
      sections: [],
      detail: '' as 'sections',
    });
    expect([...changes(first), ...changes(second)].map((row) => row.split(' ')[1])).toEqual([
      '3',
      '4',
      '7',
      '8',
      '11',
    ]);
  });

  it('is refused with a cursor that is not its own', async () => {
    await startTools(MANY());
    const input: Input = { old: 'WCAG 2.1', limit: 5 };
    const cursor = (await compare(input)).s.next_cursor ?? '';
    const requirements = await call(standardsListRequirements, { document: 'WCAG 2.1', limit: 5 });
    const flipped = `${cursor.slice(0, 20)}${cursor[20] === 'A' ? 'B' : 'A'}${cursor.slice(21)}`;
    const damaged = 'The cursor is damaged: it is not as an earlier result gave it.';
    const other = 'The cursor was made with other arguments. Only limit can change between pages.';
    const cases: [Partial<Input>, string][] = [
      [{ cursor: 'abc' }, damaged],
      [{ cursor: flipped }, damaged],
      [
        { cursor: requirements.s.next_cursor },
        'The cursor was made by another tool, not by standards_compare_versions.',
      ],
      [{ cursor, old: 'WCAG21' }, other],
      [{ cursor, new: 'WCAG 2.2' }, other],
      [{ cursor, sections: ['1'] }, other],
      [{ cursor, detail: 'statements' }, other],
      [{ cursor, changes: ['added'] }, other],
    ];
    expect(requirements.s.next_cursor).toBeDefined();
    for (const [change, message] of cases) {
      expect(await refusal(standardsCompareVersions, { ...input, ...change })).toEqual({
        code: JsonRpcErrorCode.InvalidParams,
        reason: 'invalid_cursor',
        message,
        hint: GENERAL_HINTS.invalid_cursor,
      });
    }
    expect(changes(await compare(input))[0]).toBe('added - 1');
  });
});

describe('limit', () => {
  it('is 25 unless given, and 300 at most', async () => {
    await startTools(MANY(301));
    const size = async (limit?: unknown) => {
      const { notice, s } = await compare({ old: 'WCAG 2.1', limit: limit as number });
      expect(s.total).toBe(301);
      return [
        s.rows.length,
        s.next_cursor !== undefined,
        notice.filter((it) => it.startsWith('limit')),
      ];
    };
    const lowered = (asked: string) => [
      `limit ${asked} was lowered to 300, the most one call returns.`,
    ];
    expect(await size()).toEqual([25, true, []]);
    expect(await size('')).toEqual([25, true, []]);
    expect(await size('7')).toEqual([7, true, []]);
    expect(await size(300)).toEqual([300, true, []]);
    expect(await size(301)).toEqual([300, true, lowered('301')]);
    expect(await size(1e20)).toEqual([300, true, lowered('100000000000000000000')]);
  });

  it.each([0, -3, 1.5, Number.NaN, 'many'])('cannot be %j', async (limit) => {
    const world = await startTools(rfcs(OLD(), NEW()));
    const input = { old: 'RFC 1', limit } as unknown as Input;
    const { code, message } = await refusal(standardsCompareVersions, input);
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(message).toContain('limit');
    expect(world.asked).toEqual([]);
  });
});
