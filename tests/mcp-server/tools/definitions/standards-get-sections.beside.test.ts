/**
 * @fileoverview What standards_get_sections says beside a text: its errata, where a replaced text is now, and which version was read.
 * @module tests/mcp-server/tools/definitions/standards-get-sections.beside
 */

import '../tool-env.js';

import { JsonRpcErrorCode, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import type { Erratum } from '../../../../src/domain/model.js';
import { standardsGetDocuments } from '../../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsSearchSections } from '../../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js';
import { call, refusal } from '../read-back.js';
import { alone, type Got, type Input, type Row, read, texts } from '../read-sections.js';
import { SERVICE_UNAVAILABLE, shelf } from '../shelf.js';
import {
  type FakeList,
  type FakeLists,
  forever,
  listed,
  section,
  silence,
  startTools,
  textOf,
} from '../tool-world.js';

/** Errata of RFC 7231. 4452, 4180, and 4072 are the RFC Editor's, their words cut to what differs. The others are made up. */
const ERRATA: Erratum[] = [
  {
    id: '4452',
    entryId: 'RFC7231',
    status: 'held',
    type: 'Editorial',
    sectionText: '6.4',
    sections: ['6.4'],
    original: 'Automatic redirection needs to done with\n   care',
    corrected: 'Automatic redirection needs to be done with\n   care',
    notes: 'A simple typo ("needs to _be_ done")',
    url: 'https://www.rfc-editor.org/errata/eid4452',
  },
  {
    id: '4180',
    entryId: 'RFC7231',
    status: 'rejected',
    type: 'Technical',
    sectionText: '6.4',
    sections: ['6.4'],
    url: 'https://www.rfc-editor.org/errata/eid4180',
  },
  {
    id: '5000',
    entryId: 'RFC7231',
    status: 'verified',
    sectionText: 'Sections 6.4 and 6.4.1',
    sections: ['6.4', '6.4.1'],
    corrected: 'both',
    url: 'https://www.rfc-editor.org/errata/eid5000',
  },
  {
    id: '5001',
    entryId: 'RFC7231',
    status: 'reported',
    sections: ['6.4'],
    url: 'https://www.rfc-editor.org/errata/eid5001',
  },
  {
    id: '4072',
    entryId: 'RFC7231',
    status: 'held',
    type: 'Editorial',
    sectionText: 'TOC',
    sections: [],
    url: 'https://www.rfc-editor.org/errata/eid4072',
  },
  {
    id: '5002',
    entryId: 'RFC7231',
    status: 'reported',
    sectionText: '9.9',
    sections: ['9.9'],
    url: 'https://www.rfc-editor.org/errata/eid5002',
  },
];

const withErrata = (list: Erratum[] = ERRATA, fails?: 'error' | 'hang') =>
  alone(
    textOf('RFC7231', [
      section('6.4', 'Redirection 3xx', ['One.', 'Two.', 'Three.']),
      section('6.4.1', '300 Multiple Choices', ['Four.']),
      section('6.5', 'Client Error 4xx', ['Five.']),
    ]),
    { errata: { list, ...(fails && { fails }) } },
  );

describe('errata', () => {
  const shown = ({ s }: Got) =>
    s.sections.map((row) => [
      row.section,
      row.errata?.map((erratum) => erratum.id),
      row.errata_not_shown,
    ]);
  const none = { verified: 0, held: 0, reported: 0, rejected: 0 };

  it('stand beside each section that they name when the publisher accepted them', async () => {
    await startTools(withErrata());
    const got = await read({ document: 'RFC 7231' });

    expect(shown(got)).toEqual([
      ['6.4', ['4452', '5000'], { ...none, reported: 1, rejected: 1 }],
      ['6.4.1', ['5000'], none],
      ['6.5', [], none],
    ]);
    expect(got.s.sections[0]?.errata).toEqual([
      {
        id: '4452',
        status: 'held',
        type: 'Editorial',
        section_text: '6.4',
        original: 'Automatic redirection needs to done with\n   care',
        corrected: 'Automatic redirection needs to be done with\n   care',
        notes: 'A simple typo ("needs to _be_ done")',
        url: 'https://www.rfc-editor.org/errata/eid4452',
      },
      {
        id: '5000',
        status: 'verified',
        section_text: 'Sections 6.4 and 6.4.1',
        corrected: 'both',
        url: 'https://www.rfc-editor.org/errata/eid5000',
      },
    ]);
    expect(got.notice).toEqual([
      '1 accepted erratum names no section of RFC7231. standards_get_documents with include: ["errata"] lists them.',
      '2 more errata were reported and not accepted. Set errata to all to see them.',
    ]);
    // Both hints lead to the rest.
    const { s } = await call(standardsGetDocuments, {
      references: ['RFC7231'],
      include: ['errata'],
    });
    expect(s.documents[0]?.errata?.map(({ id }) => id)).toEqual([
      '5000',
      '4072',
      '4452',
      '5001',
      '5002',
      '4180',
    ]);
    const all = await read({ document: 'RFC 7231 §6.4', errata: 'all' });
    expect(shown(all)).toEqual([['6.4', ['4452', '4180', '5000', '5001'], none]]);
  });

  it('are counted one by one in the notice', async () => {
    const more = { ...(ERRATA[4] as Erratum), id: '4073' };
    await startTools(withErrata([ERRATA[1] as Erratum, ERRATA[4] as Erratum, more]));
    expect((await read({ document: 'RFC 7231 §6.4' })).notice).toEqual([
      '2 accepted errata name no section of RFC7231. standards_get_documents with include: ["errata"] lists them.',
      '1 more erratum was reported and not accepted. Set errata to all to see it.',
    ]);
  });

  it('come with the first block of a section, and what names no section is said once', async () => {
    await startTools(withErrata());
    const input: Input = { document: 'RFC 7231', limit: 2 };
    const first = await read(input);
    const second = await read({ ...input, cursor: first.s.next_cursor });
    expect(first.notice).toHaveLength(2);
    expect(shown(second)).toEqual([
      ['6.4', undefined, undefined],
      ['6.4.1', ['5000'], none],
    ]);
    expect(second.notice).toEqual([]);

    // A block in the middle of a section begins its own row.
    const middle = await read({ document: 'RFC 7231', sections: ['6.4'], limit: 1 });
    expect(shown(middle)).toHaveLength(1);
  });

  it('are absent when nobody wants them and when the publisher keeps no list', async () => {
    const world = await startTools({ ...withErrata(), w3c: shelf().w3c as FakeList });
    const unwanted = await read({ document: 'RFC 7231 §6.4', errata: 'none' });
    expect(shown(unwanted)).toEqual([['6.4', undefined, undefined]]);
    expect(unwanted.notice).toEqual([]);
    expect(world.asked).not.toContain('list ietf-rfc-errata');

    const elsewhere = await read({ document: 'WCAG 2.2 SC 1.4.11', errata: 'all' });
    expect(shown(elsewhere)).toEqual([['1.4.11', undefined, undefined]]);
    expect(elsewhere.notice).toEqual([]);
  });

  it('are absent for a document that the list is not kept for', async () => {
    const lists = withErrata();
    Object.assign(lists['ietf-rfc'] ?? {}, { errata: { list: [], ids: /^RFC9/ } });
    const world = await startTools(lists);
    expect(shown(await read({ document: 'RFC 7231 §6.4' }))).toEqual([
      ['6.4', undefined, undefined],
    ]);
    expect(world.asked).not.toContain('list ietf-rfc-errata');
  });

  const UNREAD =
    'The errata of IETF documents could not be read, so none are shown. Call again in a minute.';

  it('are said to be missing when their list cannot be read', async () => {
    const lists = withErrata(ERRATA, 'error');
    await startTools(lists);
    const got = await read({ document: 'RFC 7231 §6.4' });
    expect(shown(got)).toEqual([['6.4', undefined, undefined]]);
    expect(got.notice).toEqual([UNREAD]);
  });

  it('hold up the text for 12 seconds at most', async () => {
    const world = await startTools(withErrata(ERRATA, 'hang'), { isTimeHeld: true });
    const isAsked = world.until('list ietf-rfc-errata');
    let isDone = false;
    const pending = read({ document: 'RFC 7231 §6.4' }).finally(() => {
      isDone = true;
    });
    await isAsked;
    await vi.advanceTimersByTimeAsync(11_999);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const { notice, s } = await pending;
    expect(notice).toEqual([UNREAD]);
    expect(s.sections[0]?.blocks).toHaveLength(3);
  });
});

describe('where a text is now', () => {
  const current = ({ s }: Got) => s.sections.map((row) => [row.section, row.current_sections]);
  const SERVICE_NOW = {
    document: 'RFC9110',
    section: '15.6.4',
    heading: '503 Service Unavailable',
    url: 'https://text.test/#section-15.6.4',
    matched_by: 'heading',
  };

  it('is said of a document that was replaced, and can be read there', async () => {
    await startTools(shelf());
    const got = await read({ document: 'RFC 2616 §10.5.4' });

    expect(current(got)).toEqual([['10.5.4', [SERVICE_NOW]]]);
    expect(got.notice).toEqual([
      'RFC2616 was replaced by RFC9110.',
      'current_sections shows where this text is now.',
    ]);
    const now = await read({ document: SERVICE_NOW.document, sections: [SERVICE_NOW.section] });
    expect(texts(now)[0]).toBe(SERVICE_UNAVAILABLE);
    // Nothing took the place of this one, so nothing is said.
    expect(now.s.sections[0]).not.toHaveProperty('current_sections');
  });

  it('is an empty list when nothing pairs, which leads to a search', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC2616: textOf('RFC2616', [
        section('1', 'Purpose', ['Old words.']),
        section('2', 'Notation', ['More old words.']),
        section('10.5.4', '503 Service Unavailable', ['Known words.']),
      ]),
    });
    await startTools(lists);

    const one = await read({ document: 'RFC 2616 §1' });
    expect(current(one)).toEqual([['1', []]]);
    expect(one.notice).toEqual([
      'RFC2616 was replaced by RFC9110.',
      'No section of RFC9110 pairs with this one. Look for the subject there with standards_search_sections and documents set to RFC9110.',
    ]);
    const { s } = await call(standardsSearchSections, { query: 'retry', documents: ['RFC9110'] });
    expect(s.results.length).toBeGreaterThan(0);

    const two = await read({ document: 'RFC 2616', sections: ['1', '2'] });
    expect(two.notice[1]).toMatch(/^No section of RFC9110 pairs with these\. /);
    // With one that pairs, the empty lists beside it speak for themselves.
    const three = await read({ document: 'RFC 2616', sections: ['1', '10.5.4'] });
    expect(current(three)).toEqual([
      ['1', []],
      ['10.5.4', [SERVICE_NOW]],
    ]);
    expect(three.notice.slice(1)).toEqual(['current_sections shows where this text is now.']);
  });

  it('comes with the first block of a section', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC2616: textOf('RFC2616', [section('10.5.4', '503 Service Unavailable', ['One.', 'Two.'])]),
    });
    await startTools(lists);
    const input: Input = { document: 'RFC 2616', limit: 1 };
    const first = await read(input);
    const second = await read({ ...input, cursor: first.s.next_cursor });
    expect(current(first)).toEqual([['10.5.4', [SERVICE_NOW]]]);
    expect(current(second)).toEqual([['10.5.4', undefined]]);
    expect(second.notice).toEqual(['RFC2616 was replaced by RFC9110.']);
  });

  /** RFC 2616 with two successors, of which RFC 9110 has the section. */
  const replacedByTwo = (other: NonNullable<FakeList['texts']>[string]) => {
    const lists = shelf();
    const rfcs = lists['ietf-rfc'] as FakeList;
    rfcs.entries = [
      ...(rfcs.entries ?? []).filter(({ id }) => id !== 'RFC2616'),
      listed('ietf', 'RFC2616', 'HTTP/1.1', {
        aliases: ['RFC 2616'],
        supersededBy: ['RFC9110', 'RFC9112'],
      }),
      listed('ietf', 'RFC9112', 'HTTP/1.1', { aliases: ['RFC 9112'] }),
    ];
    Object.assign(rfcs.texts ?? {}, { RFC9112: other });
    return lists;
  };
  const LATE =
    'RFC9112 could not be read, so where this text went was not checked. Call again in a minute.';

  it('is not said at all when one of the later documents cannot be read', async () => {
    const lists = replacedByTwo(() => {
      throw silence('RFC9112');
    });
    await startTools(lists);

    const got = await read({ document: 'RFC 2616 §10.5.4' });
    expect(current(got)).toEqual([['10.5.4', undefined]]);
    expect(got.notice).toEqual(['RFC2616 was replaced by RFC9110 and RFC9112.', LATE]);

    // The hint: a minute later both are there, and the heading is in one of them alone.
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9112: textOf('RFC9112', [section('1', 'Message Syntax', ['Words.'])]),
    });
    const again = await read({ document: 'RFC 2616 §10.5.4' });
    expect(current(again)).toEqual([['10.5.4', [SERVICE_NOW]]]);
    expect(again.notice).not.toContain(LATE);
  });

  it('is waited for 12 seconds and no longer', async () => {
    const lists = replacedByTwo((_, io) => forever(io));
    const world = await startTools(lists, { isTimeHeld: true });
    const isAsked = world.until('read RFC9112');
    let isDone = false;
    const pending = read({ document: 'RFC 2616 §10.5.4' }).finally(() => {
      isDone = true;
    });
    await isAsked;
    await vi.advanceTimersByTimeAsync(11_999);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await pending).notice).toContain(LATE);
  });

  it('is not checked against a later document that nobody can read', async () => {
    await startTools(replacedByTwo({ state: 'unreadable', why: 'no_text' }));
    const { notice, s } = await read({ document: 'RFC 2616 §10.5.4' });
    expect(s.sections[0]).not.toHaveProperty('current_sections');
    expect(notice).toEqual([
      'RFC2616 was replaced by RFC9110 and RFC9112.',
      'RFC9112 has no text this server can read, so where this text went was not checked.',
    ]);
  });

  /** Controls of a standard that is in force, as NIST keeps those it withdrew. */
  const controls = (...sections: ReturnType<typeof section>[]): FakeLists => {
    const entry = listed('nist', 'SP800-53r5', 'Security and Privacy Controls', {
      series: 'SP800-53',
      seriesDefault: true,
      version: '5',
    });
    return {
      nist: {
        bodies: ['nist'],
        entries: [entry],
        detail: async () => entry,
        texts: { 'SP800-53r5': textOf('SP800-53r5', sections, { version: '5.2.0' }) },
      },
    };
  };
  const control = (id: string, heading: string, to: string[] = []) =>
    section(id, heading, to.length > 0 ? [] : [`${heading} is needed.`], {
      ...(to.length > 0 && {
        withdrawn: true,
        replacedBy: to.map((at) => ({ document: 'SP800-53r5', section: at })),
      }),
    });

  it('is where the publisher says it moved to, also in the same document', async () => {
    await startTools(
      controls(
        control('ac-3.6', 'Protection of User Information', ['mp-4', 'sc-28']),
        control('mp-4', 'Media Storage'),
        control('sc-28', 'Protection of Information at Rest'),
        control('ac-3.5', 'Old', ['ac-3.6']),
      ),
    );

    const got = await read({ document: 'SP 800-53', sections: ['AC-3(6)', 'MP-4', 'AC-3(5)'] });

    const places = (row: Row | undefined) =>
      row?.current_sections?.map((to) => [to.document, to.section, to.matched_by]);
    const ends = [
      ['SP800-53r5', 'mp-4', 'publisher'],
      ['SP800-53r5', 'sc-28', 'publisher'],
    ];
    expect(got.s.sections.map((row) => [row.section, row.withdrawn, places(row)])).toEqual([
      ['ac-3.6', true, ends],
      ['mp-4', false, undefined],
      // A pointer to a section that was moved itself is followed to the end.
      ['ac-3.5', true, ends],
    ]);
    expect(got.notice).toEqual(['current_sections shows where this text is now.']);
  });
});

describe('a version', () => {
  const dated = (day: string, words: string) =>
    textOf(
      'WCAG22',
      [section('1.4.11', 'Non-text Contrast', [words], { conformanceLevel: 'AA' })],
      { version: day },
    );
  const wcag = () => {
    const lists = shelf();
    Object.assign(lists.w3c?.texts ?? {}, {
      WCAG22: dated('2024-12-12', 'New words.'),
      'WCAG22@2023-10-05': dated('2023-10-05', 'Old words.'),
      WCAG21: textOf('WCAG21', [section('1', 'Perceivable', ['Of 2.1.'])]),
    });
    return lists;
  };

  it.each<[string, Input]>([
    ['by its name', { document: 'WCAG 2.2', version: '2023-10-05' }],
    ['by a day on which it was in force', { document: 'WCAG 2.2', version: '2024-12-11' }],
    ['by a month', { document: 'WCAG 2.2', version: 'November 2024' }],
    ['in the reference', { document: 'WCAG 2.2 as of 2024-11' }],
    ['by its address', { document: 'https://www.w3.org/TR/2023/REC-WCAG22-20231005/' }],
  ])('is read %s', async (_name, input) => {
    await startTools(wcag());
    const got = await read(input);

    expect(texts(got)).toEqual(['Old words.']);
    expect(got.s.version).toBe('2023-10-05');
    expect(got.s.documents[0]).toMatchObject({
      id: 'WCAG22',
      version: '2023-10-05',
      published: '2023-10-05',
      url: 'https://www.w3.org/TR/2023/REC-WCAG22-20231005/',
      currency: {
        is_current: false,
        newer_in_series: [{ document: 'WCAG22', version: '2024-12-12', in_force: true }],
      },
    });
    expect(got.s.sections[0]?.current_sections).toMatchObject([
      { document: 'WCAG22', section: '1.4.11', matched_by: 'identifier' },
    ]);
    expect(got.notice).toEqual([
      'WCAG22@2023-10-05 is not the edition in force. WCAG22 (version 2024-12-12) is.',
      'current_sections shows where this text is now.',
    ]);
  });

  it('that is the latest is read as the document itself', async () => {
    const world = await startTools(wcag());
    const latest = await read({ document: 'WCAG 2.2', version: '2026-01-01' });
    expect(latest.s.version).toBe('2024-12-12');
    expect(latest.s.documents[0]?.currency.is_current).toBe(true);
    expect(latest.notice).toEqual([]);
    expect(world.asked).toContain('read WCAG22');
  });

  it('goes before the one in the reference, and says so', async () => {
    await startTools(wcag());
    const said = async (document: string, version: string) => {
      const { notice, s } = await read({ document, version });
      return [s.document, s.version, notice.find((each) => each.startsWith('Read version'))];
    };
    expect(await said('WCAG 2.1', '2.2')).toEqual([
      'WCAG22',
      '2024-12-12',
      'Read version 2.2. The reference said 2.1.',
    ]);
    expect(await said('WCAG 2.2 as of 2024-01-01', '2024-12-12')).toEqual([
      'WCAG22',
      '2024-12-12',
      'Read version 2024-12-12. The reference said 2023-10-05.',
    ]);
    // These name one version twice, or a specification and a version of it.
    expect(await said('WCAG 2.2', '2.2')).toEqual(['WCAG22', '2024-12-12', undefined]);
    expect(await said('WCAG 2.2', '2023-10-05')).toEqual(['WCAG22', '2023-10-05', undefined]);
    expect(await said('WCAG', '2.1')).toEqual(['WCAG21', '2.1', undefined]);
    expect(await said('WCAG 2.2 as of 2024-01-01', '2023-10-05')).toEqual([
      'WCAG22',
      '2023-10-05',
      undefined,
    ]);
  });

  it('that is written like the edition in the reference is another edition, and not a day of that one', async () => {
    const edition = (day: string, more: object = {}) =>
      listed('mcp', `MCP-${day}`, 'Model Context Protocol', {
        published: day,
        series: 'MCP',
        status: 'Final',
        version: day,
        ...more,
      });
    await startTools({
      mcp: {
        bodies: ['mcp'],
        entries: [edition('2025-11-25', { seriesDefault: true }), edition('2025-06-18')],
      },
    });
    const { notice, s } = await read({ document: 'MCP 2025-06-18', version: '2025-11-25' });
    expect([s.document, notice[0]]).toEqual([
      'MCP-2025-11-25',
      'Read version 2025-11-25. The reference said 2025-06-18.',
    ]);
  });

  it('that does not exist fails with those that do', async () => {
    await startTools(wcag());
    const input: Input = { document: 'WCAG 2.2', version: '2022-01-01' };
    expect(await refusal(standardsGetSections, input)).toEqual({
      code: JsonRpcErrorCode.NotFound,
      reason: 'document_not_found',
      message: 'Nothing matches "WCAG 2.2". This server lists no version 2022-01-01.',
      hint: 'Pass one of these as version: 2024-12-12, 2023-10-05.',
    });
    expect((await read({ ...input, version: '2023-10-05' })).s.version).toBe('2023-10-05');
  });

  it('that no list has can still be shown by the text itself', async () => {
    const entry = listed('nist', 'SP800-53r5', 'Security and Privacy Controls', {
      series: 'SP800-53',
      seriesDefault: true,
      version: '5',
    });
    await startTools({
      nist: {
        bodies: ['nist'],
        entries: [entry],
        detail: async () => entry,
        texts: {
          'SP800-53r5': textOf('SP800-53r5', [section('ac-1', 'Policy', ['Words.'])], {
            version: '5.2.0',
          }),
        },
      },
    });

    const named = await read({ document: 'SP 800-53 Rev. 5.2.0 AC-1' });
    expect([named.s.version, named.notice]).toEqual(['5.2.0', []]);
    expect(
      await refusal(standardsGetSections, { document: 'SP 800-53', version: '5.1.1' }),
    ).toEqual({
      code: JsonRpcErrorCode.NotFound,
      reason: 'document_not_found',
      message: 'Nothing matches "SP 800-53". This server lists no version 5.1.1.',
      hint: 'Pass one of these as version: 5.2.0.',
    });
    expect((await read({ document: 'SP 800-53', version: '5.2.0' })).s.version).toBe('5.2.0');
  });

  it('whose address is dead is a document without a text', async () => {
    const lists = wcag();
    Object.assign(lists.w3c?.texts ?? {}, { 'WCAG22@2023-10-05': { state: 'no_such_version' } });
    await startTools(lists);
    const { notice, s } = await read({ document: 'WCAG 2.2 §1.4.11', version: '2023-10-05' });
    expect(s).toMatchObject({ document: 'WCAG22', total_blocks: 0, sections: [], not_found: [] });
    expect(s).not.toHaveProperty('version');
    expect(s.documents[0]).toMatchObject({ version: '2023-10-05', text: 'link_only' });
    expect(notice).toEqual([
      'WCAG22@2023-10-05 is not the edition in force. WCAG22 (version 2024-12-12) is.',
      "WCAG22 has no text this server can read: the publisher's link is broken. Its url may still lead to it.",
    ]);
  });

  /** A specification with a version for every change, of which its publisher lists the present one. */
  const fetchStandard = (more: Partial<FakeList> = {}): FakeLists => ({
    whatwg: {
      bodies: ['whatwg'],
      entries: [
        listed('whatwg', 'whatwg-fetch', 'Fetch Standard', {
          aliases: ['fetch'],
          published: '2026-12-20',
          series: 'whatwg-fetch',
          seriesDefault: true,
          version: 'aaaaaaa1111111',
        }),
      ],
      versions: {
        'whatwg-fetch': [{ version: 'aaaaaaa1111111', url: 'https://fetch.test/', isLatest: true }],
      },
      versionAt: async (_, date) =>
        date < '2017-01-01'
          ? undefined
          : {
              version: 'bbbbbbb2222222',
              published: '2026-05-30',
              status: 'Living Standard',
              url: 'https://fetch.test/b',
              isLatest: false,
            },
      texts: {
        'whatwg-fetch@bbbbbbb2222222': textOf('whatwg-fetch', [section('1', 'Goals', ['May.'])]),
        'whatwg-fetch@c0c0c0c': textOf('whatwg-fetch', [section('1', 'Goals', ['A commit.'])]),
        'whatwg-fetch@d0d0d0d': { state: 'no_such_version' },
      },
      ...more,
    },
  });

  it('of a text that is always changing is found by a day or a commit', async () => {
    await startTools(fetchStandard());
    const dayed = await read({ document: 'Fetch Standard', version: '2026-06-01' });
    expect([texts(dayed), dayed.s.version]).toEqual([['May.'], 'bbbbbbb2222222']);
    const commit = await read({ document: 'Fetch Standard @c0c0c0c' });
    expect([texts(commit), commit.s.version]).toEqual([['A commit.'], 'c0c0c0c']);
    expect(commit.s.documents[0]?.currency.is_current).toBe(false);

    expect(await refusal(standardsGetSections, { document: 'Fetch Standard @d0d0d0d' })).toEqual({
      code: JsonRpcErrorCode.NotFound,
      reason: 'document_not_found',
      message: 'Nothing matches "Fetch Standard @d0d0d0d". This server lists no version d0d0d0d.',
      hint: 'Pass one of these ids: whatwg-fetch.',
    });
    expect((await read({ document: 'whatwg-fetch' })).s.document).toBe('whatwg-fetch');
  });

  it('cannot be found while the site that knows its day takes no more requests', async () => {
    await startTools(
      fetchStandard({
        versionAt: () =>
          Promise.reject(
            serviceUnavailable('GitHub takes no more requests.', {
              reason: 'source_unavailable',
              retryAt: '2026-12-24T12:41:07.000Z',
            }),
          ),
      }),
    );
    expect(
      await refusal(standardsGetSections, { document: 'whatwg-fetch', version: '2026-06-01' }),
    ).toEqual({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'source_unavailable',
      message:
        'The versions of whatwg-fetch could not be read, so "whatwg-fetch" could not be looked up.',
      hint: 'Name a commit or a Review Draft in place of the date, such as URL Standard @2026-07, or call again after 2026-12-24 12:42 UTC.',
      retryable: true,
    });
    // The way round it: a commit needs no request there.
    expect(texts(await read({ document: 'whatwg-fetch', version: 'c0c0c0c' }))).toEqual([
      'A commit.',
    ]);
  });
});
