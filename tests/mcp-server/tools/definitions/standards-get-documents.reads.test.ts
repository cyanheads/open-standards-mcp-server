/**
 * @fileoverview What standards_get_documents reads for a call and what it says when that doesn't work: ten documents at most, its deadlines, what `include` adds, and the caller's cancellation.
 * @module tests/mcp-server/tools/definitions/standards-get-documents.reads
 */

import '../tool-env.js';

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { type Meter, type MeterProvider, metrics } from '@opentelemetry/api';
import { describe, expect, it, vi } from 'vitest';
import type { Erratum } from '../../../../src/domain/model.js';
import { standardsGetDocuments } from '../../../../src/mcp-server/tools/definitions/standards-get-documents.tool.js';
import { type Input, lookUp, outcomes } from '../look-up.js';
import { edition, onPage } from '../paged.js';
import { refusal } from '../read-back.js';
import { shelf } from '../shelf.js';
import {
  type FakeList,
  type FakeLists,
  forever,
  listed,
  section,
  silence,
  startTools,
  stock,
  textOf,
} from '../tool-world.js';

const rfcs = (count: number, more: Partial<FakeList> = {}): FakeLists => ({
  'ietf-rfc': {
    bodies: ['ietf'],
    ids: /^RFC\d+$/i,
    entries: Array.from({ length: count }, (_, i) => listed('ietf', `RFC${i + 1}`, `No. ${i + 1}`)),
    ...more,
  },
});
const cited = (count: number) => Array.from({ length: count }, (_, i) => `RFC ${i + 1} §1`);

describe('reads', () => {
  it('are ten at most, in the order of the references, and the others can be asked alone', async () => {
    const world = await startTools(rfcs(12));
    const got = await lookUp({ references: cited(12) });

    expect(outcomes(got).map(([outcome]) => outcome)).toEqual([
      ...Array(10).fill('found'),
      ...Array(2).fill('section_not_checked'),
    ]);
    expect(got.s.references[10]?.guidance).toBe('Call again with this reference alone.');
    expect(world.asked.filter((what) => what.startsWith('read ')).toSorted()).toEqual(
      Array.from({ length: 10 }, (_, i) => `read RFC${i + 1}`).toSorted(),
    );
    expect(outcomes(await lookUp({ references: ['RFC 11 §1'] }))).toEqual([['found', 'RFC11']]);
  });

  it('are not needed for what is stored or cited without a section', async () => {
    const world = await startTools(rfcs(12));
    await stock('RFC1', 'RFC2');
    const got = await lookUp({ references: [...cited(12), 'RFC 3'] });
    expect(new Set(outcomes(got).map(([outcome]) => outcome))).toEqual(new Set(['found']));
    expect(world.asked.filter((what) => what.startsWith('read '))).toHaveLength(12);
  });

  it('end after 20 seconds, and go on for the next call', async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const slow = async () => {
      await promise;
      return textOf('RFC1', [section('1', 'Scope', ['Late.'])]);
    };
    const world = await startTools(rfcs(2, { texts: { RFC1: slow } }), { isTimeHeld: true });
    const isAsked = world.until('read RFC1');
    let isDone = false;
    const pending = lookUp({ references: cited(2) }).finally(() => {
      isDone = true;
    });
    await isAsked;
    await vi.advanceTimersByTimeAsync(19_999);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const got = await pending;
    expect(outcomes(got)).toEqual([
      ['section_not_checked', 'RFC1'],
      ['found', 'RFC2'],
    ]);
    expect(got.s.references[0]?.guidance).toBe('It is still being read. Call again in a minute.');

    resolve();
    expect(outcomes(await lookUp({ references: cited(2) }))).toEqual([
      ['found', 'RFC1'],
      ['found', 'RFC2'],
    ]);
    expect(world.asked.filter((what) => what === 'read RFC1')).toHaveLength(1);
  });

  it('that fail say whose text it was, and that there is nothing to read says where to look', async () => {
    const fails = () => {
      throw silence('RFC1');
    };
    await startTools(
      rfcs(2, { texts: { RFC1: fails, RFC2: { state: 'unreadable', why: 'too_large' } } }),
    );
    const { notice, s } = await lookUp({ references: cited(2) });
    expect(s.references.map(({ guidance, outcome }) => [outcome, guidance])).toEqual([
      ['section_not_checked', 'It could not be read from IETF. Call again in a minute.'],
      [
        'section_not_checked',
        'RFC2 has no text this server can read. Open https://ietf.test/RFC2.',
      ],
    ]);
    expect(notice).toEqual([
      'RFC2 has no text this server can read: the file is larger than this server takes. Open the link.',
    ]);
  });

  it('of some pages do not show that a section is missing, wherever its card is', async () => {
    const pages = [
      onPage('basic', 'Overview', ['One.']),
      onPage('server', 'Server', ['Two.']),
      onPage('client', 'Client', ['Three.']),
    ];
    let isDown = true;
    const { entry, text } = edition('2025-11-25', pages, () =>
      textOf('', isDown ? pages.slice(1) : pages, { partial: isDown }),
    );
    await startTools({
      mcp: { bodies: ['mcp'], entries: [entry], texts: { [entry.id]: text } },
    });
    const rowsFor = async (include?: Input['include']) =>
      (await lookUp({ references: ['MCP 2025-11-25 Teapots'], include })).s.references.map(
        ({ guidance, outcome }) => [outcome, guidance],
      );
    const UNREAD = [
      'section_not_checked',
      'It could not be read from MCP. Call again in a minute.',
    ];
    expect(await rowsFor()).toEqual([UNREAD]);
    // The whole text was asked for, and came without a page.
    expect(await rowsFor(['outline'])).toEqual([UNREAD]);
    // One that is on a page that came is found.
    const { s } = await lookUp({ references: ['MCP 2025-11-25 client'] });
    expect(s.references[0]).toMatchObject({ outcome: 'found', section: { section: 'client' } });
    isDown = false;
    expect((await rowsFor(['outline'])).map(([outcome]) => outcome)).toEqual(['section_not_found']);
  });

  it('of a list that fails make a reference unavailable and not unfound', async () => {
    const lists = shelf();
    Object.assign(lists.w3c ?? {}, { fails: 'error' });
    await startTools(lists);
    const { notice, s } = await lookUp({ references: ['WCAG 2.2', 'HTTP Semantics', 'RFC 99999'] });
    expect(s.references.map(({ guidance, outcome }) => [outcome, guidance])).toEqual([
      ['unavailable', 'The W3C list could not be read. Call again in a minute.'],
      ['found', undefined],
      ['not_found', expect.stringContaining('has no RFC 99999')],
    ]);
    expect(notice).toEqual([
      'The W3C list could not be read. It may hold another document with this name.',
    ]);
  });
});

describe('where a cited text is now', () => {
  const LATE =
    'RFC9110 could not be read, so where this text went was not checked. Call again in a minute.';

  it('is looked for within the ten reads, and the next call has room for it', async () => {
    const lists = shelf();
    const list = lists['ietf-rfc'] as FakeList;
    const others = Array.from({ length: 9 }, (_, i) => `RFC${i + 1}`);
    list.entries = [...(list.entries ?? []), ...others.map((id) => listed('ietf', id, id))];
    const world = await startTools(lists);
    const references = ['RFC 2616 §10.5.4', ...others.map((id) => `${id} §1`)];

    // `lookUp()` finds "current_sections: not checked." in the text of such a row.
    const got = await lookUp({ references });
    expect(got.s.references[0]?.section).not.toHaveProperty('current_sections');
    expect(got.notice).toEqual([LATE]);
    expect(world.asked).not.toContain('read RFC9110');

    const again = await lookUp({ references });
    expect(again.s.references[0]?.section?.current_sections).toMatchObject([{ section: '15.6.4' }]);
    expect(again.notice).toEqual([]);
  });

  it('is waited for 10 seconds and no longer', async () => {
    const lists = shelf();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC9110: (_: unknown, io: Parameters<typeof forever>[0]) => forever(io),
    });
    const world = await startTools(lists, { isTimeHeld: true });
    const isAsked = world.until('read RFC9110');
    let isDone = false;
    const pending = lookUp({ references: ['RFC 2616 §10.5.4'] }).finally(() => {
      isDone = true;
    });
    await isAsked;
    await vi.advanceTimersByTimeAsync(9_999);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await pending).notice).toEqual([LATE]);
  });
});

describe('include', () => {
  const ERRATUM: Erratum = {
    id: '1',
    entryId: 'RFC1',
    status: 'rejected',
    sections: [],
    original: '```\n<b>',
    url: 'https://errata.test/1',
  };

  it('adds to the first five documents, and errata are counted for all', async () => {
    const abstract = 'What it is *about*.\n\n```\ncode\n```';
    const lists = rfcs(6, { errata: { list: [ERRATUM] } });
    for (const entry of lists['ietf-rfc']?.entries ?? []) Object.assign(entry, { abstract });
    await startTools(lists);
    const { notice, s } = await lookUp({
      references: ['RFC 1', 'RFC 2', 'RFC 3', 'RFC 4', 'RFC 5', 'RFC 6'],
      include: ['outline', 'versions', 'abstract', 'errata'],
    });
    expect(notice).toEqual([
      'What include asked for was added to the first 5 documents. Name the others in another call.',
    ]);
    const names = ['outline', 'versions', 'abstract', 'errata', 'errata_counts'];
    expect(s.documents.map((card) => names.filter((name) => name in card))).toEqual([
      ...Array(5).fill(names),
      ['errata_counts'],
    ]);
    expect(s.documents[0]).toMatchObject({
      abstract,
      outline: [{ section: '1', heading: 'Scope', depth: 1, role: 'body', subsections: 0 }],
      versions: [{ version: '2020-01-01', published: '2020-01-01', url: 'https://ietf.test/RFC1' }],
      errata: [{ id: '1', status: 'rejected', original: '```\n<b>' }],
      errata_counts: { verified: 0, held: 0, reported: 0, rejected: 1 },
    });
    expect(s.documents[1]?.errata).toEqual([]);
    expect((await lookUp({ references: ['RFC 1'] })).s.documents[0]).not.toHaveProperty('abstract');
  });

  it('says none were reported when a document has zero errata, and omits errata for a publisher with no list', async () => {
    await startTools({
      ...rfcs(1, { errata: { list: [] } }),
      w3c: shelf().w3c as FakeList,
    });
    const { notice, s, text } = await lookUp({
      references: ['RFC 1', 'WCAG 2.2'],
      include: ['errata'],
    });
    expect(notice).toEqual([]);
    expect(s.documents[0]).toMatchObject({
      id: 'RFC1',
      errata: [],
      errata_counts: { verified: 0, held: 0, reported: 0, rejected: 0 },
    });
    expect(text).toContain('errata: none were reported.');
    expect(s.documents[1]).not.toHaveProperty('errata');
    expect(s.documents[1]).not.toHaveProperty('errata_counts');
  });

  it.each([
    [1, ['1', '2']],
    [undefined, ['1', '1.1', '2']],
    ['3', ['1', '1.1', '1.1.1', '2']],
    [1e20, ['1', '1.1', '1.1.1', '2']],
  ])('has the outline down to a depth of %s', async (depth, expected) => {
    const sections = ['1', '1.1', '1.1.1', '2'].map((id) => section(id, `Part ${id}`, []));
    await startTools(rfcs(1, { texts: { RFC1: textOf('RFC1', sections) } }));
    const { s } = await lookUp({
      references: ['RFC 1'],
      include: ['outline'],
      ...(depth !== undefined && { outline_depth: depth as number }),
    });
    const outline = s.documents[0]?.outline ?? [];
    expect(outline.map((row) => row.section)).toEqual(expected);
    expect(outline[0]?.subsections).toBe(2);
  });

  it('advertises a whole number for the depth and refuses another', () => {
    const { properties } = z.toJSONSchema(standardsGetDocuments.input, { io: 'input' });
    expect(properties?.outline_depth).toEqual({
      default: 2,
      description:
        'How many levels of headings the outline has. 2 unless given. A number above the depth of the document returns every section.',
      minimum: 1,
      type: 'integer',
    });
    const sent = (outline_depth: unknown) =>
      standardsGetDocuments.input.safeParse({ references: ['RFC 1'], outline_depth });
    expect(sent(2.5).error?.issues).toMatchObject([
      { message: 'Send a whole number.', path: ['outline_depth'] },
    ]);
    expect(sent('2.5').success).toBe(false);
    expect(sent(0).success).toBe(false);
  });

  it('says what could not be read', async () => {
    const fails = () => {
      throw silence('it');
    };
    const lists = rfcs(3, {
      errata: { list: [], fails: 'error' },
      texts: { RFC1: fails, RFC2: fails, RFC3: { state: 'unreadable', why: 'no_text' } },
      versions: {
        get RFC1(): never {
          throw silence('versions');
        },
      },
    });
    await startTools(lists);
    const { notice, s } = await lookUp({
      references: ['RFC 1', 'RFC 2', 'RFC 3'],
      include: ['outline', 'versions', 'errata'],
    });
    expect(notice).toEqual([
      'RFC1 and RFC2 could not be read in time, so they have no outline here. Call again in a minute with them alone.',
      'The versions of RFC1 could not be read. Call again in a minute.',
      'The errata of IETF documents could not be read, so none are counted. Call again in a minute.',
      'RFC3 has no text this server can read: the publisher offers none in a form it reads. Open the link.',
    ]);
    expect(s.documents.map(({ versions }) => versions)).toEqual([undefined, [], []]);
    expect(s.documents[0]).not.toHaveProperty('errata');
    expect(s.documents[0]).not.toHaveProperty('errata_counts');
  });

  // The design adds to the first five documents of the result, whatever other references came before them.
  it('counts documents and not the members of a group that lack the section', async () => {
    const lists = rfcs(7, {
      groups: [{ id: 'BCP1', members: ['RFC1', 'RFC2', 'RFC3', 'RFC4', 'RFC5', 'RFC6'] }],
      ids: /^(?:RFC|BCP)\d+$/i,
      texts: { RFC1: textOf('RFC1', [section('7', 'Only here', ['Words.'])]) },
    });
    await startTools(lists);
    const { notice, s } = await lookUp({
      references: ['BCP 1 §7', 'RFC 7'],
      include: ['outline'],
    });
    expect(s.documents.map(({ id }) => id)).toEqual(['RFC1', 'RFC7']);
    expect(notice).toEqual([]);
    expect(s.documents.map((card) => 'outline' in card)).toEqual([true, true]);
  });

  it('lists the present version of a text that always changes, and a day gives another', async () => {
    const lists: FakeLists = {
      whatwg: {
        bodies: ['whatwg'],
        entries: [listed('whatwg', 'whatwg-url', 'URL Standard', { published: '2026-12-20' })],
        versions: {
          'whatwg-url': [{ version: 'a1a1a1a', url: 'https://url.test/', isLatest: true }],
        },
        versionAt: async () => ({
          version: 'b2b2b2b',
          published: '2026-05-30',
          url: 'https://url.test/b',
          isLatest: false,
        }),
      },
    };
    await startTools(lists);
    const { notice, s } = await lookUp({ references: ['whatwg-url'], include: ['versions'] });
    expect(s.documents[0]?.versions).toEqual([{ version: 'a1a1a1a', url: 'https://url.test/' }]);
    expect(notice).toEqual([
      'whatwg-url has a version for every change, so only the current one is listed. Give a date, as in whatwg-url as of 2026-06-01.',
    ]);
    const day = await lookUp({ references: ['whatwg-url as of 2026-06-01'] });
    expect(day.s.references[0]).toMatchObject({ outcome: 'found', version: 'b2b2b2b' });
  });
});

describe('errata paging', () => {
  const makeErratum = (
    entryId: string,
    id: string,
    status: Erratum['status'] = 'verified',
  ): Erratum => ({
    id,
    entryId,
    status,
    sections: [],
    url: `https://errata.test/${entryId}/${id}`,
  });

  const manyErrata = (
    entryId: string,
    count: number,
    from = 1,
    status: Erratum['status'] = 'verified',
  ) => Array.from({ length: count }, (_, i) => makeErratum(entryId, `${from + i}`, status));

  it('sorts IETF errata by status priority then numeric id, without mutating store order', async () => {
    const raw: Erratum[] = [
      makeErratum('RFC1', '1102', 'rejected'),
      makeErratum('RFC1', '44', 'verified'),
      makeErratum('RFC1', '1146', 'held'),
      makeErratum('RFC1', '20', 'reported'),
      makeErratum('RFC1', '100', 'reported'),
      makeErratum('RFC1', '1132', 'held'),
      makeErratum('RFC1', '9', 'verified'),
      makeErratum('RFC1', '5', 'rejected'),
    ];
    const snapshot = raw.map(({ id }) => id);
    await startTools(rfcs(1, { errata: { list: raw } }));
    const { notice, s } = await lookUp({ references: ['RFC 1'], include: ['errata'] });
    expect(notice).toEqual([]);
    expect(s.documents[0]?.errata?.map(({ id, status }) => `${id}:${status}`)).toEqual([
      '9:verified',
      '44:verified',
      '1132:held',
      '1146:held',
      '20:reported',
      '100:reported',
      '5:rejected',
      '1102:rejected',
    ]);
    expect(s.documents[0]).not.toHaveProperty('errata_next_offset');
    expect(raw.map(({ id }) => id)).toEqual(snapshot);
  });

  it('sorts OASIS SAML errata numerically across E-numbers and pages past 25', async () => {
    const ids = [
      'SAMLCore-E10',
      'SAMLCore-E2',
      'SAMLCore-E100',
      'SAMLCore-E6',
      'SAMLCore-E0',
      ...Array.from({ length: 22 }, (_, i) => `SAMLCore-E${i + 11}`),
    ];
    await startTools({
      oasis: {
        bodies: ['oasis'],
        entries: [listed('oasis', 'SAML-CORE-2.0', 'Assertions and Protocols for SAML V2.0')],
        errata: { list: ids.map((id) => makeErratum('SAML-CORE-2.0', id, 'verified')) },
      },
    });
    const page1 = await lookUp({ references: ['SAML-CORE-2.0'], include: ['errata'] });
    expect(page1.s.documents[0]?.errata?.slice(0, 6).map(({ id }) => id)).toEqual([
      'SAMLCore-E0',
      'SAMLCore-E2',
      'SAMLCore-E6',
      'SAMLCore-E10',
      'SAMLCore-E11',
      'SAMLCore-E12',
    ]);
    expect(page1.s.documents[0]?.errata).toHaveLength(25);
    expect(page1.s.documents[0]?.errata_next_offset).toBe(25);
    expect(page1.text).toContain('errata_next_offset: 25');
    expect(page1.notice).toEqual([
      'SAML-CORE-2.0 has more errata. Pass errata_offset 25 to continue.',
    ]);

    const page2 = await lookUp({
      references: ['SAML-CORE-2.0'],
      include: ['errata'],
      errata_offset: 25,
    });
    expect(page2.s.documents[0]?.errata?.map(({ id }) => id)).toEqual([
      'SAMLCore-E32',
      'SAMLCore-E100',
    ]);
    expect(page2.s.documents[0]).not.toHaveProperty('errata_next_offset');
    expect(page2.notice).toEqual([]);
  });

  it('handles exact page boundary (25), last-item boundary (total - 1), and past-end (total and 0)', async () => {
    await startTools(
      rfcs(3, {
        errata: {
          list: [
            ...manyErrata('RFC1', 25, 1),
            ...manyErrata('RFC2', 26, 101),
            ...manyErrata('RFC3', 1, 201),
          ],
        },
      }),
    );

    const exact = await lookUp({ references: ['RFC 1'], include: ['errata'] });
    expect(exact.s.documents[0]?.errata).toHaveLength(25);
    expect(exact.s.documents[0]).not.toHaveProperty('errata_next_offset');
    expect(exact.notice).toEqual([]);

    const lastItem = await lookUp({
      references: ['RFC 2'],
      include: ['errata'],
      errata_offset: 25,
    });
    expect(lastItem.s.documents[0]?.errata?.map(({ id }) => id)).toEqual(['126']);
    expect(lastItem.s.documents[0]).not.toHaveProperty('errata_next_offset');
    expect(lastItem.notice).toEqual([]);

    const atEnd = await lookUp({
      references: ['RFC 2'],
      include: ['errata'],
      errata_offset: 26,
    });
    expect(atEnd.s.documents[0]?.errata).toEqual([]);
    expect(atEnd.s.documents[0]).not.toHaveProperty('errata_next_offset');
    expect(atEnd.text).toContain('errata: none at this offset.');
    expect(atEnd.text).not.toContain('errata: none were reported.');
    expect(atEnd.notice).toEqual(['RFC2 has 26 errata, so errata_offset 26 is past the end.']);

    const singular = await lookUp({
      references: ['RFC 3'],
      include: ['errata'],
      errata_offset: 1,
    });
    expect(singular.s.documents[0]?.errata).toEqual([]);
    expect(singular.text).toContain('errata: none at this offset.');
    expect(singular.text).not.toContain('errata: none were reported.');
    expect(singular.notice).toEqual(['RFC3 has 1 erratum, so errata_offset 1 is past the end.']);

    const huge = await lookUp({
      references: ['RFC 3'],
      include: ['errata'],
      errata_offset: 1e20,
    });
    expect(huge.s.documents[0]?.errata).toEqual([]);
    expect(huge.s.documents[0]).not.toHaveProperty('errata_next_offset');
    expect(huge.notice).toEqual([
      'RFC3 has 1 erratum, so errata_offset 100000000000000000000 is past the end.',
    ]);
  });

  it('pages multiple documents with mixed counts, outline_depth, and ignores documents past 5 or without lists', async () => {
    const sections = ['1', '1.1', '2'].map((id) => section(id, `Part ${id}`, []));
    const lists: FakeLists = {
      ...rfcs(6, {
        errata: {
          list: [
            ...manyErrata('RFC1', 5, 101),
            ...manyErrata('RFC2', 4, 201),
            ...manyErrata('RFC3', 1, 301),
            // RFC4 has 0 errata
            ...manyErrata('RFC5', 6, 501),
            ...manyErrata('RFC6', 30, 601),
          ],
        },
        texts: { RFC1: textOf('RFC1', sections) },
      }),
      w3c: shelf().w3c as FakeList,
    };
    await startTools(lists);

    const got = await lookUp({
      references: ['RFC 1', 'RFC 2', 'RFC 3', 'RFC 4', 'RFC 5', 'RFC 6'],
      include: ['outline', 'errata'],
      outline_depth: 1,
      errata_limit: '2' as unknown as number,
      errata_offset: '2' as unknown as number,
    });

    expect(got.s.documents[0]?.outline?.map((row) => row.section)).toEqual(['1', '2']);
    expect(
      got.s.documents.map(({ errata, errata_next_offset, id }) => [
        id,
        errata?.map(({ id: eid }) => eid),
        errata_next_offset,
      ]),
    ).toEqual([
      ['RFC1', ['103', '104'], 4],
      ['RFC2', ['203', '204'], undefined],
      ['RFC3', [], undefined],
      ['RFC4', [], undefined],
      ['RFC5', ['503', '504'], 4],
      ['RFC6', undefined, undefined],
    ]);
    expect(got.s.documents[5]?.errata_counts?.verified).toBe(30);
    expect(got.notice).toEqual([
      'What include asked for was added to the first 5 documents. Name the others in another call.',
      'RFC1 and RFC5 have more errata. Pass errata_offset 4 to continue.',
      'RFC3 has 1 erratum, so errata_offset 2 is past the end.',
      'RFC4 has 0 errata, so errata_offset 2 is past the end.',
    ]);

    // Publisher without an errata list emits no past-end notice when errata_offset > 0.
    const noList = await lookUp({
      references: ['WCAG 2.2'],
      include: ['errata'],
      errata_offset: 5,
    });
    expect(noList.notice).toEqual([]);
    expect(noList.s.documents[0]).not.toHaveProperty('errata');
  });

  it('emits only the unread notice when errata cannot be read with a nonzero errata_offset', async () => {
    await startTools(rfcs(1, { errata: { list: [], fails: 'error' } }));
    const unread = await lookUp({
      references: ['RFC 1'],
      include: ['errata'],
      errata_offset: 5,
    });
    expect(unread.notice).toEqual([
      'The errata of IETF documents could not be read, so none are counted. Call again in a minute.',
    ]);
    expect(unread.s.documents[0]).not.toHaveProperty('errata');
  });

  it('clamps errata_limit over 500 with metric and notice, and ignores errata args without errata in include', async () => {
    await startTools(rfcs(1, { errata: { list: manyErrata('RFC1', 501) } }));

    const recorded: { name: string; value: number }[] = [];
    const provider: MeterProvider = {
      getMeter: () =>
        ({
          createCounter: (name: string) => ({
            add: (value: number) => {
              recorded.push({ name, value });
            },
          }),
        }) as unknown as Meter,
    };
    metrics.setGlobalMeterProvider(provider);
    try {
      // Without errata in include: no clamping, no metric increment, no errata notices.
      const ignored = await lookUp({
        references: ['RFC 1'],
        errata_limit: 999,
        errata_offset: 50,
      });
      expect(ignored.notice).toEqual([]);
      expect(ignored.s.documents[0]).not.toHaveProperty('errata');
      expect(recorded).toEqual([]);

      // With include: ['outline'] only: still ignored.
      const outlineOnly = await lookUp({
        references: ['RFC 1'],
        include: ['outline'],
        errata_limit: 600,
        errata_offset: 1000,
      });
      expect(outlineOnly.notice).toEqual([]);
      expect(recorded).toEqual([]);

      // At exact cap (500): no clamping notice, no metric increment, continuation set.
      const atCap = await lookUp({
        references: ['RFC 1'],
        include: ['errata'],
        errata_limit: 500,
      });
      expect(atCap.s.documents[0]?.errata).toHaveLength(500);
      expect(atCap.s.documents[0]?.errata_next_offset).toBe(500);
      expect(atCap.notice).toEqual(['RFC1 has more errata. Pass errata_offset 500 to continue.']);
      expect(recorded).toEqual([]);

      // Over cap (501): clamped to 500, metric incremented once, notice names errata_limit.
      const overCap = await lookUp({
        references: ['RFC 1'],
        include: ['errata'],
        errata_limit: 501,
      });
      expect(overCap.s.documents[0]?.errata).toHaveLength(500);
      expect(overCap.s.documents[0]?.errata_next_offset).toBe(500);
      expect(overCap.notice).toEqual([
        'errata_limit 501 was lowered to 500, the most one call returns.',
        'RFC1 has more errata. Pass errata_offset 500 to continue.',
      ]);
      expect(recorded).toEqual([{ name: 'standards.limit.clamped', value: 1 }]);

      // Blanks and spaced digits parse per wire/limits.ts.
      const blanks = await lookUp({
        references: ['RFC 1'],
        include: ['errata'],
        errata_limit: ' \t ' as unknown as number,
        errata_offset: '' as unknown as number,
      });
      expect(blanks.s.documents[0]?.errata).toHaveLength(25);
      expect(blanks.s.documents[0]?.errata_next_offset).toBe(25);

      const spaced = await lookUp({
        references: ['RFC 1'],
        include: ['errata'],
        errata_limit: ' 3 ' as unknown as number,
        errata_offset: ' 0 ' as unknown as number,
      });
      expect(spaced.s.documents[0]?.errata?.map(({ id }) => id)).toEqual(['1', '2', '3']);
      expect(spaced.s.documents[0]?.errata_next_offset).toBe(3);
    } finally {
      metrics.disable();
    }
  });

  it.each<[Record<string, unknown>, string]>([
    [{ errata_limit: 0 }, 'errata_limit'],
    [{ errata_limit: -1 }, 'errata_limit'],
    [{ errata_limit: '-1' }, 'errata_limit'],
    [{ errata_limit: 2.5 }, 'errata_limit'],
    [{ errata_limit: '2.5' }, 'errata_limit'],
    [{ errata_limit: 'ten' }, 'errata_limit'],
    [{ errata_limit: '0x10' }, 'errata_limit'],
    [{ errata_limit: '1e3' }, 'errata_limit'],
    [{ errata_offset: -1 }, 'errata_offset'],
    [{ errata_offset: '-1' }, 'errata_offset'],
    [{ errata_offset: '-0' }, 'errata_offset'],
    [{ errata_offset: 2.5 }, 'errata_offset'],
    [{ errata_offset: '2.5' }, 'errata_offset'],
    [{ errata_offset: 'ten' }, 'errata_offset'],
    [{ errata_offset: '0x10' }, 'errata_offset'],
    [{ errata_offset: '1e3' }, 'errata_offset'],
  ])('refuses invalid paging input %j before I/O', async (bad, field) => {
    const world = await startTools(rfcs(1));
    const got = await refusal(standardsGetDocuments, {
      references: ['RFC 1'],
      include: ['errata'],
      ...(bad as Partial<Input>),
    });
    expect(got.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(got.message).toContain(field);
    expect(world.asked).toEqual([]);
  });
});

describe('the publisher’s own page', () => {
  it('is read for the standing it holds, and the notice says when it could not be', async () => {
    const lists = shelf();
    const list = lists.nist as FakeList;
    const detail = list.detail as NonNullable<FakeList['detail']>;
    let isDown = true;
    list.detail = async (target, io) => {
      if (isDown) throw silence('csrc.nist.gov');
      return await detail(target, io);
    };
    await startTools(lists);
    const down = await lookUp({ references: ['SP 800-207'] });
    expect(down.notice).toEqual([
      "The publisher's page for SP800-207 could not be read, so a replacement named there would not show. Call again in a minute.",
    ]);
    isDown = false;
    expect((await lookUp({ references: ['SP 800-207'] })).notice).toEqual([]);
  });
});

describe('the caller who gives up', () => {
  it.each(['read RFC2616', 'read RFC9110'])('ends the call and its read: %s', async (what) => {
    const lists = shelf();
    const stopped: unknown[] = [];
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      [what.slice(5)]: async (_: unknown, io: Parameters<typeof forever>[0]) => {
        io.signal.addEventListener('abort', () => stopped.push(io.signal.reason));
        return await forever(io);
      },
    });
    const world = await startTools(lists);
    const caller = new AbortController();
    const isAsked = world.until(what);
    const pending = refusal(
      standardsGetDocuments,
      { references: ['RFC 2616 §10.5.4'] },
      { context: { signal: caller.signal } },
    );
    await isAsked;
    const reason = new Error('The user pressed stop.');
    caller.abort(reason);
    expect(await pending).toEqual({
      code: JsonRpcErrorCode.RequestCancelled,
      message: 'The user pressed stop.',
    });
    expect(stopped).toEqual([reason]);
  });
});
