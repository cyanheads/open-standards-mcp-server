/**
 * @fileoverview What standards_get_documents reads for a call and what it says when that doesn't work: ten documents at most, its deadlines, what `include` adds, and the caller's cancellation.
 * @module tests/mcp-server/tools/definitions/standards-get-documents.reads
 */

import '../tool-env.js';

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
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
