/**
 * @fileoverview The search over the catalog: documents whose name is just what was asked for, or that people know by it, whether a text can be read, and what to try when nothing matched.
 * @module tests/services/search/document-search
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, onTestFinished } from 'vitest';
import { CatalogService } from '../../../src/services/catalog/catalog-service.js';
import { entryFacts } from '../../../src/services/catalog/entry-facts.js';
import { LibraryService } from '../../../src/services/library/library-service.js';
import {
  type DocumentResults,
  DocumentSearch,
  type TextAccess,
  textAccess,
} from '../../../src/services/search/document-search.js';
import type { ListedEntry } from '../../../src/services/sources/source-adapter.js';
import { CatalogStore } from '../../../src/services/store/catalog-store.js';
import { Database } from '../../../src/services/store/database.js';
import { DefinitionStore } from '../../../src/services/store/definition-store.js';
import { DocumentStore } from '../../../src/services/store/document-store.js';
import { SearchStore } from '../../../src/services/store/search-store.js';
import { DAY, FakeClock, listed, newFolder, silence } from '../index/fill-world.js';
import { isWaiting, type SearchWorld, searchWorld, section, until } from './search-world.js';

/** A row whose publisher leaves something out. */
function without(field: 'published' | 'textUrl', entry: ListedEntry): ListedEntry {
  const { [field]: _, ...rest } = entry;
  return rest;
}

const idsOf = ({ results }: DocumentResults) => results.map(({ entry }) => entry.id);

it('boosts the named SD-JWT VC draft only when drafts are included', async () => {
  const world = await searchWorld({
    ietf: {
      bodies: ['ietf'],
      entries: [
        listed('ietf', 'RFC10100', { title: 'Token Status List', abstract: 'SD-JWT VC' }),
        listed('ietf', 'draft-ietf-oauth-sd-jwt-vc', {
          title: 'SD-JWT-based Verifiable Digital Credentials',
          adopted: true,
          status: 'Active',
          indexable: false,
        }),
      ],
    },
  });
  await world.list();
  expect(idsOf(await world.find({ query: 'SD-JWT VC' }))).toEqual([
    'draft-ietf-oauth-sd-jwt-vc',
    'RFC10100',
  ]);
  expect(idsOf(await world.find({ query: 'SD-JWT VC', includeDrafts: false }))).toEqual([
    'RFC10100',
  ]);
});

describe('a document whose name is just what was asked for', () => {
  /** In the reverse of the order they are wanted in, each named "Zebra" unless its id says otherwise. */
  const start = async () => {
    const title = 'Zebra';
    const draft = { title, status: 'Active', indexable: false };
    const world = await searchWorld({
      ietf: {
        bodies: ['ietf'],
        entries: [
          listed('ietf', 'draft-anyone', { ...draft, adopted: false, published: '2026-01-01' }),
          listed('ietf', 'RFC1', { title, published: '2025-01-01', supersededBy: ['RFC2'] }),
          listed('ietf', 'draft-group', { ...draft, adopted: true, published: '2024-01-01' }),
          listed('ietf', 'RFC2', { title: 'Animals', published: '1999-01-01' }),
        ],
      },
      w3c: {
        bodies: ['w3c'],
        entries: [
          listed('w3c', 'long', {
            title: 'Zebra, zebra, and another zebra',
            keywords: ['zebra'],
            abstract: 'Zebra zebra zebra.',
          }),
          without('published', listed('w3c', 'undated', { title })),
          listed('w3c', 'old', { title, published: '2001-01-01' }),
          listed('w3c', 'short', { title: 'Of animals', aliases: ['Zebra'], published: '2010' }),
        ],
      },
    });
    await world.list();
    return world;
  };
  /** Those in force, then what is being worked on, then what was replaced, and by date in each. */
  const named = ['short', 'old', 'undated', 'draft-group', 'RFC1'];

  it.each(['Zebra', ' zebra. ', '"ZEBRA"', 'the zebra'])('comes first for %j', async (query) => {
    const world = await start();
    const page = await world.find({ query });
    expect(idsOf(page)).toEqual([...named, 'long', 'draft-anyone']);
    expect(page.total).toBe(7);
  });

  it.each([1, 2, 5, 6])(
    'comes first on a page of %i, which has as many rows as that',
    async (limit) => {
      const world = await start();
      const all = [...named, 'long', 'draft-anyone'];
      const page = await world.find({ query: 'zebra', limit });
      expect(idsOf(page)).toEqual(all.slice(0, limit));
      const rest = await world.find({ query: 'zebra', limit: 500, cursor: page.nextCursor });
      expect(idsOf(rest)).toEqual(all.slice(limit));
      expect(rest).not.toHaveProperty('nextCursor');
    },
  );

  it.each<[string, Parameters<SearchWorld['find']>[0], string[]]>([
    ['another publisher', { bodies: ['ietf'] }, ['draft-group', 'RFC1', 'draft-anyone']],
    ['another status', { statuses: ['active'] }, ['draft-group', 'draft-anyone']],
    ['another date', { publishedBefore: '2009' }, ['old']],
    ['drafts', { includeDrafts: false }, ['short', 'old', 'undated', 'RFC1', 'long']],
    ['more words', { query: 'zebra animals' }, ['short']],
  ])('stays out when a filter is against it: %s', async (_, filter, expected) => {
    const world = await start();
    // A page of one shows whether it is asked for past what the page itself has.
    const first = await world.find({ query: 'zebra', ...filter, limit: 1 });
    expect(idsOf(first)).toEqual(expected.slice(0, 1));
    expect(first.total).toBe(expected.length);
    expect(idsOf(await world.find({ query: 'zebra', ...filter }))).toEqual(expected);
  });

  it('has no place of its own when the newest are wanted', async () => {
    const world = await start();
    const page = await world.find({ query: 'zebra', sort: 'newest' });
    expect(idsOf(page)).toEqual([
      'draft-anyone',
      'RFC1',
      'draft-group',
      'long',
      'short',
      'old',
      'undated',
    ]);
    // Without words there is nothing to rank by.
    const all = await world.find({ bodies: ['w3c'], sort: 'relevance' });
    expect(idsOf(all)).toEqual(['long', 'short', 'old', 'undated']);
    expect(all).not.toHaveProperty('query');
  });

  it('does not boost out-of-force Internet-Drafts (including status RFC) above their published RFC', async () => {
    const world = await searchWorld({
      ietf: {
        bodies: ['ietf'],
        entries: [
          listed('ietf', 'draft-ietf-quux-protocol', {
            title: 'Quick Uniform User Exchange (QUUX)',
            status: 'RFC',
            adopted: true,
            published: '2024-04-04',
            supersededBy: ['RFC9901'],
          }),
          listed('ietf', 'draft-acme-quux', {
            title: 'Quick Uniform User Exchange (QUUX)',
            status: 'Expired',
            adopted: false,
            published: '2020-01-01',
          }),
          listed('ietf', 'RFC9901', {
            title: 'Quick Uniform User Exchange (QUUX): Core Specification',
            status: 'Proposed Standard',
            published: '2025-05-01',
          }),
        ],
      },
    });
    await world.list();
    // With drafts included: published RFC ranks #1 ahead of status "RFC" draft; expired draft stays out.
    const withDrafts = await world.find({ query: 'QUUX', includeDrafts: true });
    expect(idsOf(withDrafts)).toEqual(['RFC9901', 'draft-ietf-quux-protocol']);
    expect(withDrafts.withoutStaleDrafts).toBe(1);
    // Without drafts: status "RFC" draft is excluded too.
    const withoutDrafts = await world.find({ query: 'QUUX', includeDrafts: false });
    expect(idsOf(withoutDrafts)).toEqual(['RFC9901']);
  });
});

describe('a document that people know by another name', () => {
  const start = async () => {
    const world = await searchWorld({
      ietf: {
        bodies: ['ietf'],
        entries: [
          listed('ietf', 'RFC5321', { title: 'Simple Mail Transfer Protocol', published: '2008' }),
          listed('ietf', 'RFC6455', { title: 'The WebSocket Protocol', published: '2011' }),
          listed('ietf', 'RFC8307', {
            title: 'WebSocket WebSocket',
            abstract: 'A web socket for WebSocket.',
            published: '2018',
          }),
          listed('ietf', 'RFC3885', { title: 'SMTP and SMTP', published: '2004' }),
          listed('ietf', 'RFC6749', { title: 'An Authorization Framework', published: '2012' }),
          listed('ietf', 'RFC6750', { title: 'OAuth OAuth', published: '2013' }),
          listed('ietf', 'RFC9700', { title: 'Best Practice', published: '2025' }),
        ],
      },
    });
    await world.list();
    return world;
  };

  it.each([
    ['its title has none of it', 'SMTP', ['RFC5321', 'RFC3885']],
    ['the name is one word and the query two', 'web socket', ['RFC6455', 'RFC8307']],
    ['the name stands for several, in their order', 'oauth', ['RFC6749', 'RFC6750', 'RFC9700']],
    ['the query is its number', 'RFC 5321', ['RFC5321']],
    ['the query only mentions it', 'SMTP after RFC 6455', []],
  ])('is found, before all others: %s', async (_, query, expected) => {
    const world = await start();
    const page = await world.find({ query });
    expect(idsOf(page).slice(0, page.total)).toEqual(expected);
    expect(page.total).toBe(expected.length);
    const first = await world.find({ query, limit: 1 });
    expect(idsOf(first).slice(0, first.total)).toEqual(expected.slice(0, 1));
  });

  it('is counted and paged with the others, and filters hold for it', async () => {
    const world = await start();
    const { nextCursor } = await world.find({ query: 'smtp', limit: 1 });
    const rest = await world.find({ query: 'smtp', limit: 1, cursor: nextCursor });
    expect([idsOf(rest), rest.total, rest.nextCursor]).toEqual([['RFC3885'], 2, undefined]);
    expect(idsOf(await world.find({ query: 'smtp', publishedBefore: '2005' }))).toEqual([
      'RFC3885',
    ]);
    expect(idsOf(await world.find({ query: 'oauth', sort: 'newest' }))).toEqual([
      'RFC9700',
      'RFC6750',
      'RFC6749',
    ]);
  });

  it('ranks IGMPv1, SNMPv2c, HTTP/1.0, MIME 1.0, OAuth 1.0, BGP-4, and DTLS 1.0/1.2 first without boosting unknown versions', async () => {
    const world = await searchWorld({
      ietf: {
        bodies: ['ietf'],
        entries: [
          listed('ietf', 'RFC1112', {
            title: 'Host extensions for IP multicasting',
            status: 'Internet Standard',
            published: '1989-08',
          }),
          listed('ietf', 'RFC1901', {
            title: 'Introduction to Community-based SNMPv2',
            status: 'Historic',
            published: '1996-01',
          }),
          listed('ietf', 'RFC1420', {
            title: 'SNMP over IPX',
            abstract: 'SNMP v2c notes and SNMPv2 overview',
            published: '1993-03',
          }),
          listed('ietf', 'RFC1945', {
            title: 'Hypertext Transfer Protocol -- HTTP/1.0',
            status: 'Informational',
            published: '1996-05',
          }),
          listed('ietf', 'RFC2045', {
            title: 'Multipurpose Internet Mail Extensions (MIME) Part One',
            status: 'Draft Standard',
            published: '1996-11',
          }),
          listed('ietf', 'RFC2046', {
            title: 'Multipurpose Internet Mail Extensions (MIME) Part Two',
            status: 'Draft Standard',
            published: '1996-11',
          }),
          listed('ietf', 'RFC2047', {
            title: 'MIME (Multipurpose Internet Mail Extensions) Part Three',
            status: 'Draft Standard',
            published: '1996-11',
          }),
          listed('ietf', 'RFC2048', {
            title: 'Multipurpose Internet Mail Extensions (MIME) Part Four',
            status: 'Best Current Practice',
            supersededBy: ['RFC4289'],
            published: '1996-11',
          }),
          listed('ietf', 'RFC2049', {
            title: 'Multipurpose Internet Mail Extensions (MIME) Part Five',
            status: 'Draft Standard',
            published: '1996-11',
          }),
          listed('ietf', 'RFC2565', {
            title: 'Internet Printing Protocol/1.0: Encoding and Transport',
            abstract: 'MIME 1.0 transport framing',
            published: '1999-04',
          }),
          listed('ietf', 'RFC3416', {
            title: 'Version 2 of the Protocol Operations for SNMP',
            status: 'Internet Standard',
            published: '2002-12',
          }),
          listed('ietf', 'RFC3411', {
            title: 'An Architecture for Describing SNMP Management Frameworks',
            status: 'Internet Standard',
            published: '2002-12',
          }),
          listed('ietf', 'RFC5849', {
            title: 'The OAuth 1.0 Protocol',
            status: 'Informational',
            supersededBy: ['RFC6749'],
            published: '2010-04-20',
          }),
          listed('ietf', 'RFC6749', {
            title: 'The OAuth 2.0 Authorization Framework',
            published: '2012-10-13',
          }),
          listed('ietf', 'draft-ietf-oauth-v2-1', {
            title: 'The OAuth 2.1 Authorization Framework',
            adopted: true,
            status: 'Active',
            indexable: false,
            published: '2026-12-11',
          }),
          listed('ietf', 'RFC4271', {
            title: 'A Border Gateway Protocol 4 (BGP-4)',
            status: 'Draft Standard',
            published: '2006-01-13',
          }),
          listed('ietf', 'RFC4347', {
            title: 'Datagram Transport Layer Security',
            status: 'Historic',
            supersededBy: ['RFC6347'],
            published: '2006-04-26',
          }),
          listed('ietf', 'RFC6347', {
            title: 'Datagram Transport Layer Security Version 1.2',
            status: 'Proposed Standard',
            supersededBy: ['RFC9147'],
            published: '2012-01-20',
          }),
          listed('ietf', 'RFC9147', {
            title: 'The Datagram Transport Layer Security (DTLS) Protocol Version 1.3',
            published: '2022-04',
          }),
        ],
        groups: [{ id: 'STD62', members: ['RFC3411', 'RFC3416'] }],
      },
      w3c: {
        bodies: ['w3c'],
        entries: [
          listed('w3c', 'REC-WebCGM', {
            title: 'WebCGM 1.0',
            abstract: 'MIME 1.0 media type registration',
            published: '2001-12-17',
          }),
        ],
      },
    });
    await world.list();
    expect(idsOf(await world.find({ query: 'IGMPv1' }))[0]).toBe('RFC1112');
    expect(idsOf(await world.find({ query: 'SNMPv2c' }))[0]).toBe('RFC1901');
    expect(idsOf(await world.find({ query: 'SNMP v2c' }))[0]).toBe('RFC1901');
    expect(idsOf(await world.find({ query: 'HTTP/1.0' }))[0]).toBe('RFC1945');
    const mimeResults = idsOf(await world.find({ query: 'MIME 1.0' }));
    expect(mimeResults.slice(0, 4)).toEqual(['RFC2045', 'RFC2046', 'RFC2047', 'RFC2049']);
    expect(mimeResults).not.toContain('RFC2048');
    expect(idsOf(await world.find({ query: 'OAuth 1.0' }))[0]).toBe('RFC5849');
    expect(idsOf(await world.find({ query: 'BGP-4' }))[0]).toBe('RFC4271');
    expect(idsOf(await world.find({ query: 'DTLS 1.0' }))[0]).toBe('RFC4347');
    expect(idsOf(await world.find({ query: 'DTLS 1.2' }))[0]).toBe('RFC6347');
    // Unlisted versions of multi-RFC/STD hand names stay unboosted in search.
    expect((await world.find({ query: 'SNMPv99' })).total).toBe(0);
    expect((await world.find({ query: 'MIME 2.0' })).total).toBe(0);
    expect((await world.find({ query: 'HTTP/0.9' })).total).toBe(0);
    expect(idsOf(await world.find({ query: 'SNMPv2' }))).toEqual(['RFC1420', 'RFC1901']);
  });
});

describe('the text of a document', () => {
  const text = 'https://w3c.test/css';
  type Stored = Parameters<typeof textAccess>[1];
  const none: Stored = { scope: 'index', state: 'pending' };
  it.each<[string, TextAccess, Parameters<typeof textAccess>]>([
    ['stored for the index', 'indexed', [{}, { ...none, hash: 'h', state: 'stored' }, false]],
    ['stored for a call', 'live', [{}, { hash: 'h', scope: 'named', state: 'stored' }, false]],
    [
      'stored, though its publisher has it no longer',
      'indexed',
      [{ textUrl: text }, { ...none, hash: 'h', state: 'unreadable' }, false],
    ],
    ['found to be none', 'link_only', [{ textUrl: text }, { ...none, state: 'unreadable' }, true]],
    [
      'found to be none, and to be tried again later',
      'link_only',
      [{ textUrl: text }, { ...none, state: 'pending', error: 'too_large' }, true],
    ],
    [
      'not read yet, since its publisher failed',
      'live',
      [{ textUrl: text }, { ...none, state: 'pending', error: 'HTTP 503' }, true],
    ],
    ['queued', 'live', [{ textUrl: text }, none, false]],
    ['never asked for', 'live', [{ textUrl: text }, undefined, false]],
    ['without an address', 'link_only', [{}, undefined, false]],
    ['perhaps on a page of its own', 'live', [{}, undefined, true]],
    ['not on that page either', 'link_only', [{ detailReadAt: '2026-12-24' }, undefined, true]],
  ])('%s is %s', (_, expected, given) => {
    expect(textAccess(...given)).toBe(expected);
  });

  it('is told of each result', async () => {
    const world = await searchWorld({
      nist: {
        bodies: ['nist'],
        detail: async () => undefined,
        entries: [without('textUrl', listed('nist', 'SP1', { published: '2003' }))],
      },
      w3c: {
        bodies: ['w3c'],
        entries: [
          listed('w3c', 'css', { published: '2002' }),
          without('textUrl', listed('w3c', 'note', { published: '2001' })),
        ],
      },
    });
    await world.list();
    await world.store('css', [section('1', 'Scope', ['Words.'])]);
    const { results } = await world.find({ sort: 'newest', publishedAfter: '1990' });
    expect(results.map(({ entry, text: access }) => [entry.id, access])).toEqual([
      ['SP1', 'live'],
      ['css', 'indexed'],
      ['note', 'link_only'],
    ]);
  });
});

describe('a search that finds nothing', () => {
  const lists = () => ({
    ietf: {
      bodies: ['ietf' as const],
      entries: [
        listed('ietf', 'RFC1', { title: 'Zebra', group: 'animals', published: '2001' }),
        listed('ietf', 'RFC2', { title: 'Zebra', published: '2001' }),
        listed('ietf', 'draft-x', { title: 'Okapi', status: 'Active', published: '2020' }),
      ],
    },
    w3c: {
      bodies: ['w3c' as const],
      entries: [
        ...['a', 'b', 'c'].map((id) => listed('w3c', id, { title: 'Zebra', published: '2020' })),
      ],
    },
  });

  it.each<[string, Parameters<SearchWorld['find']>[0], DocumentResults['relaxed']]>([
    [
      'the publisher',
      { query: 'zebra', bodies: ['ietf'], publishedAfter: '2010' },
      { without: 'bodies', total: 3 },
    ],
    [
      'the date after',
      { query: 'zebra', bodies: ['ietf'], publishedAfter: '2010', statuses: ['Proposed Standard'] },
      { without: 'publishedAfter', total: 2 },
    ],
    [
      'the date before',
      { query: 'zebra', bodies: ['w3c'], publishedBefore: '2010' },
      { without: 'publishedBefore', total: 3 },
    ],
    ['the words', { query: 'okapi', bodies: ['w3c'] }, { without: 'query', total: 3 }],
    [
      'the status',
      { query: 'zebra', bodies: ['ietf'], statuses: ['Historic'] },
      { without: 'statuses', total: 2 },
    ],
    [
      'the group',
      { query: 'zebra', publishedAfter: '2010', group: 'animals' },
      { without: 'group', total: 3 },
    ],
    [
      'drafts left out',
      { query: 'okapi', bodies: ['ietf'], statuses: ['Active'], includeDrafts: false },
      { without: 'includeDrafts', total: 1 },
    ],
  ])('names the one argument without which the most is found: %s', async (_, request, expected) => {
    const world = await searchWorld(lists());
    await world.list();
    const page = await world.find(request);
    expect(page.total).toBe(0);
    expect(page.relaxed).toEqual(expected);
    // The number is what that search finds.
    const { includeDrafts = true, ...rest } = request;
    const wider =
      expected?.without === 'includeDrafts'
        ? { ...rest, includeDrafts: true }
        : { ...rest, includeDrafts, [expected?.without ?? '']: undefined };
    expect((await world.find(wider)).total).toBe(expected?.total);
  });

  it('names none when it has only one, when none helps, and when it did find something', async () => {
    const world = await searchWorld(lists());
    await world.list();
    expect(await world.find({ query: 'gnu' })).not.toHaveProperty('relaxed');
    const both = { query: 'gnu', group: 'gnus' };
    expect(await world.find(both)).not.toHaveProperty('relaxed');
    const some = await world.find({ query: 'zebra', group: 'animals' });
    expect(idsOf(some)).toEqual(['RFC1']);
    expect(some).not.toHaveProperty('relaxed');
  });

  it('does not count other publishers while the list of one is missing', async () => {
    const world = await searchWorld({
      ...lists(),
      nist: { bodies: ['nist'], load: () => Promise.reject(silence('nist.test')) },
    });
    await world.list();
    const page = await world.find({ query: 'zebra', bodies: ['ietf'], publishedAfter: '2010' });
    // Without the publisher there are three that are known of, and nobody knows how many more.
    expect(page.relaxed).toEqual({ without: 'publishedAfter', total: 2 });
    expect(page.unread).toEqual([]);
  });
});

describe('a status', () => {
  it('is unknown when no publisher in scope is known to use it and no document has it', async () => {
    const world = await searchWorld({
      w3c: { bodies: ['w3c'], entries: [listed('w3c', 'css', { status: 'Brand New' })] },
      ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1')] },
    });
    await world.list();
    const unknown = async (statuses: string[], bodies?: ['w3c' | 'ietf']) =>
      (await world.find({ statuses, bodies })).unknownStatuses;
    // Nothing has the status `Historic`, which the IETF gives, and `Brand New` is on one document alone.
    expect(await unknown(['historic', 'brand new', ' Nonsense ', 'Gone'])).toEqual([
      'Nonsense',
      'Gone',
    ]);
    expect(await unknown(['historic', 'brand new'], ['w3c'])).toEqual(['historic']);
    expect(await unknown(['historic', 'brand new'], ['ietf'])).toEqual(['brand new']);
  });
});

it('goes on when its filters are written in another case and order', async () => {
  const world = await searchWorld({
    ietf: {
      bodies: ['ietf'],
      entries: ['RFC1', 'RFC2'].map((id) => listed('ietf', id, { group: 'httpbis' })),
    },
  });
  await world.list();
  const statuses = ['Proposed Standard', 'Active'];
  const first = await world.find({ group: 'HTTPbis', statuses, limit: 1 });
  expect(first.total).toBe(2);
  const next = await world.find({
    group: ' httpbis',
    statuses: ['active', 'PROPOSED  STANDARD', 'active'],
    cursor: first.nextCursor,
  });
  expect([...idsOf(first), ...idsOf(next)].sort()).toEqual(['RFC1', 'RFC2']);
});

describe('lists', () => {
  it('that failed are named on the first page, and the rest is searched', async () => {
    const world = await searchWorld({
      rfcs: {
        bodies: ['ietf'],
        entries: ['RFC1', 'RFC2'].map((id) => listed('ietf', id, { title: 'Zebra' })),
      },
      drafts: { bodies: ['ietf'], load: () => Promise.reject(silence('ietf.test')) },
      // A list of terms has no documents, so nobody waits for it.
      glossary: { bodies: ['ietf'], gives: ['definitions'], definitions: [] },
    });
    const first = await world.find({ query: 'zebra', limit: 1 });
    expect(first.unread).toMatchObject([{ list: 'drafts', bodies: ['ietf'] }]);
    expect(first.total).toBe(2);
    expect(world.asked.sort()).toEqual(['list drafts', 'list rfcs']);

    world.clock.jump(DAY);
    world.asked.length = 0;
    const next = await world.find({ query: 'zebra', cursor: first.nextCursor });
    expect(next.unread).toEqual([]);
    expect(idsOf(next)).toHaveLength(1);
    expect(world.asked).toEqual([]);
  });

  it('go on being read after their caller has gone, for the next call', async () => {
    const world: SearchWorld = await searchWorld({
      ietf: {
        bodies: ['ietf'],
        entries: [listed('ietf', 'RFC1', { title: 'Zebra' })],
        load: async ({ signal }) => {
          signal.throwIfAborted();
          await world.gate.wait('ietf', signal);
        },
      },
    });
    const controller = new AbortController();
    const reason = new Error('The caller has gone.');
    const call = world.find({ query: 'zebra' }, world.call({ signal: controller.signal }));
    await until(() => world.gate.held.length === 1);
    expect(await isWaiting(call)).toBe(true);
    controller.abort(reason);
    await expect(call).rejects.toBe(reason);
    expect(world.gate.cut.size).toBe(0);

    const next = world.find({ query: 'zebra' });
    world.gate.open('ietf');
    expect(idsOf(await next)).toEqual(['RFC1']);
    expect(world.asked).toEqual(['list ietf']);
  });

  it('that all failed leave nothing to search', async () => {
    const world = await searchWorld({
      ietf: { bodies: ['ietf'], load: () => Promise.reject(silence('ietf.test')) },
      w3c: { bodies: ['w3c'], entries: [listed('w3c', 'css', { title: 'Zebra' })] },
    });
    const failure = {
      code: JsonRpcErrorCode.ServiceUnavailable,
      message: 'Nothing could be searched: the list of IETF could not be read.',
      data: { reason: 'source_unavailable', isReading: false },
    };
    await expect(world.find({ query: 'zebra', bodies: ['ietf'] })).rejects.toMatchObject(failure);
    expect(idsOf(await world.find({ query: 'zebra', bodies: ['ietf', 'w3c'] }))).toEqual(['css']);
  });
});

it.each<[string, Parameters<SearchWorld['find']>[0]]>([
  ['nothing', {}],
  ['blanks alone', { query: ' ', bodies: [], statuses: [' '], group: ' ', publishedAfter: '' }],
  ['no word', { query: '—' }],
  ['a day that does not exist', { publishedBefore: '2026-02-30' }],
  ['no date', { publishedAfter: 'yesterday' }],
])('is refused before a list is asked for when it is given %s', async (_, request) => {
  const world = await searchWorld({ ietf: { bodies: ['ietf'], entries: [] } });
  await expect(world.find(request)).rejects.toMatchObject({
    code: JsonRpcErrorCode.ValidationError,
    data: { reason: 'invalid_input' },
  });
  expect(world.asked).toEqual([]);
});

describe('OpenTelemetry groups', () => {
  it('treats opentelemetry as a group-bearing publisher for scoped and unscoped unknownGroup checks', async () => {
    const world = await searchWorld({
      ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC9110', { group: 'httpbis' })] },
      opentelemetry: {
        bodies: ['opentelemetry'],
        load: () => Promise.reject(silence('otel.test')),
      },
    });
    // Unscoped search while opentelemetry (group-bearing) failed must NOT falsely claim 'trace' is unknown.
    const unscoped = await world.find({ group: 'trace' });
    expect(unscoped.unknownGroup).toBeUndefined();

    // Scoped search on loaded opentelemetry reports an unknown group cleanly.
    const loaded = await searchWorld({
      ietf: { bodies: ['ietf'], load: () => Promise.reject(silence('ietf.test')) },
      opentelemetry: {
        bodies: ['opentelemetry'],
        entries: [
          listed('opentelemetry', 'OTEL-TRACE-SDK', {
            title: 'OpenTelemetry Tracing SDK',
            group: 'trace',
          }),
        ],
      },
    });
    expect(
      (await loaded.find({ bodies: ['opentelemetry'], group: 'does-not-exist' })).unknownGroup,
    ).toEqual({ group: 'does-not-exist', scoped: true });
    expect(idsOf(await loaded.find({ bodies: ['opentelemetry'], group: 'trace' }))).toEqual([
      'OTEL-TRACE-SDK',
    ]);
  });
});

describe('deferred oasis-committee list in DocumentSearch', () => {
  it('treats OASIS as listed for unknownGroup and body relaxation once approvals are read, while still reporting unread deferred list', async () => {
    const clock = new FakeClock();
    const database = await Database.open(newFolder());
    const entries = new CatalogStore(database, entryFacts);
    const definitions = new DefinitionStore(database);
    const documents = new DocumentStore(database);
    const search = new SearchStore(database);
    const noHttp = {
      bytes: () => Promise.reject(new Error('no http')),
      json: () => Promise.reject(new Error('no http')),
      text: () => Promise.reject(new Error('no http')),
    };
    const stamp = { readAt: '2026-12-24T12:00:00.000Z' };
    const catalog = new CatalogService({
      adapters: [
        {
          parserVersion: 1,
          lists: [{ id: 'ietf-rfc', bodies: ['ietf'], refreshHours: 24 }],
          loadList: async () => ({
            state: 'loaded',
            stamp,
            entries: [listed('ietf', 'RFC9110', { title: 'HTTP Semantics', group: 'httpbis' })],
          }),
        },
        {
          parserVersion: 1,
          lists: [{ id: 'mcp', bodies: ['mcp'], refreshHours: 24 }],
          loadList: async () => ({
            state: 'loaded',
            stamp,
            entries: [listed('mcp', 'MCP-2025', { title: 'MCP', group: 'Standards Track' })],
          }),
        },
        {
          parserVersion: 1,
          lists: [{ id: 'opentelemetry', bodies: ['opentelemetry'], refreshHours: 24 }],
          loadList: async () => ({
            state: 'loaded',
            stamp,
            entries: [listed('opentelemetry', 'OTEL-1', { title: 'OTel Trace', group: 'trace' })],
          }),
        },
        {
          parserVersion: 1,
          lists: [
            { id: 'oasis', bodies: ['oasis'], refreshHours: 168 },
            {
              id: 'oasis-committee',
              bodies: ['oasis'],
              needs: ['oasis'],
              refreshHours: 168,
              deferred: true,
            },
          ],
          loadList: async (id, _have, io) => {
            if (id === 'oasis') {
              return {
                state: 'loaded',
                stamp,
                entries: [
                  listed('oasis', 'MQTT-5.0', { title: 'MQTT Version 5.0', group: 'mqtt' }),
                  listed('oasis', 'MQTT-3.1.1', { title: 'MQTT Version 3.1.1', group: 'mqtt' }),
                ],
              };
            }
            return await new Promise((_, reject) => {
              io.signal.addEventListener('abort', () => reject(io.signal.reason), { once: true });
            });
          },
        },
      ],
      clock,
      database,
      definitions,
      http: noHttp,
      store: entries,
    });
    const library = new LibraryService({
      catalog,
      clock,
      database,
      definitions,
      documents,
      entries,
      http: noHttp,
    });
    onTestFinished(async () => {
      await library.close();
      await catalog.close();
      database.close();
    });
    const docSearch = new DocumentSearch({
      catalog,
      clock,
      database,
      documents,
      entries,
      fill: { waiting: () => 0, want: () => undefined },
      library,
      search,
    });
    const scope = () => ({
      deadlineAt: clock.now() + 10_000,
      priority: 'call' as const,
      signal: new AbortController().signal,
    });

    // Unscoped group check fires unknownGroup even though oasis-committee is unread.
    const badGroup = await docSearch.find(
      { group: 'nonexistent', includeDrafts: true, limit: 20 },
      scope(),
    );
    expect(badGroup.unknownGroup).toEqual({ group: 'nonexistent', scoped: false });
    expect(badGroup.unread).toMatchObject([{ list: 'oasis-committee', deferred: true }]);

    // Relaxation without `bodies` works because all required lists are read (2 MQTT docs > 1 IETF doc).
    const relaxed = await docSearch.find(
      { bodies: ['ietf'], query: 'MQTT', includeDrafts: true, limit: 20 },
      scope(),
    );
    expect(relaxed.relaxed).toEqual({ without: 'bodies', total: 2 });
    expect(relaxed.unread).toEqual([]);
  });
});
