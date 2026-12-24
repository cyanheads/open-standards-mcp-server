/**
 * @fileoverview How much a search went through, and which documents it could not: the fields themselves, and what a search says while the index fills.
 * @module tests/mcp-server/tools/wire/coverage
 */

import '../tool-env.js';

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry } from '../../../../src/domain/model.js';
import {
  coverageRow,
  coverageSchema,
  notSearchedRow,
  notSearchedSchema,
} from '../../../../src/mcp-server/tools/wire/coverage.js';
import type { IndexState } from '../../../../src/services/index/fill-service.js';
import type {
  BodyCoverage,
  NotSearched,
  NotSearchedReason,
} from '../../../../src/services/search/search-reads.js';
import { getServices } from '../../../../src/services/services.js';
import { call } from '../read-back.js';
import {
  type FakeLists,
  listed,
  NOW,
  type Served,
  section,
  startTools,
  textOf,
} from '../tool-world.js';

/** The volume of the store, as the system describes it. */
const volume = vi.hoisted(() => ({ bavail: 1e7, bsize: 4096 }));
vi.mock(import('node:fs/promises'), async (original) => {
  const statfs = async () => volume;
  return {
    ...(await original()),
    statfs: statfs as unknown as typeof import('node:fs/promises').statfs,
  };
});

// Defining a tool reads the configuration, so this comes before the tools are loaded.
process.env.STANDARDS_INDEX = 'on';
const { standardsListReference } = await import(
  '../../../../src/mcp-server/tools/definitions/standards-list-reference.tool.js'
);
const { standardsSearchSections } = await import(
  '../../../../src/mcp-server/tools/definitions/standards-search-sections.tool.js'
);

const entry = (id: string): CatalogEntry => ({
  id,
  aliases: [],
  body: 'ietf',
  currency: {
    checkedAt: '2026-12-24T06:00:00.000Z',
    isCurrent: true,
    isDraft: false,
    newerInSeries: [],
    status: `Status of ${id}`,
    supersededBy: [],
    updatedBy: [],
  },
  indexable: true,
  title: `Title of ${id}`,
  url: `https://x.test/${id}`,
});

describe('the coverage of one publisher', () => {
  const covered: BodyCoverage = {
    body: 'w3c',
    documents: 7,
    indexed: 5,
    isComplete: false,
    isListed: true,
    readNow: 3,
    unreadable: 1,
  };

  it('has every count under its own name', () => {
    const row = coverageRow(covered);
    expect(row).toEqual({
      body: 'w3c',
      documents: 7,
      indexed: 5,
      read_now: 3,
      unreadable: 1,
      complete: false,
    });
    expect(coverageSchema.strict().parse(row)).toEqual(row);
    expect(coverageRow({ ...covered, isComplete: true }).complete).toBe(true);
  });

  it('has no number of documents until the list was read, which is not the same as none', () => {
    expect(Object.entries(coverageRow({ ...covered, isListed: false }))).toEqual([
      ['body', 'w3c'],
      ['indexed', 5],
      ['read_now', 3],
      ['unreadable', 1],
      ['complete', false],
    ]);
    expect(coverageRow({ ...covered, documents: 0 }).documents).toBe(0);
  });
});

describe('a document that was not searched', () => {
  const quota = serviceUnavailable('No more.', { retryAt: '2026-12-24T12:30:20.000Z' });
  const url = 'https://x.test/RFC1';
  const candidates = [
    { id: 'RFC2', title: 'Title of RFC2', status: 'Status of RFC2', url: 'https://x.test/RFC2' },
    { id: 'RFC3', title: 'Title of RFC3', status: 'Status of RFC3', url: 'https://x.test/RFC3' },
  ];
  const near = [entry('RFC2'), entry('RFC3')];
  const LATER = 'It is still being read. Call again in a minute.';
  const ALONE = 'The time ran out before it was read. Pass it alone in another call.';
  const NO_ANSWER = 'It could not be read from its publisher. Call again in a minute.';

  it.each<[name: string, why: NotSearchedReason, rest: object]>([
    [
      'names nothing',
      { reason: 'not_found', answer: { outcome: 'not_found', near: [], unread: [] } },
      { guidance: 'Search by title with standards_search_documents.' },
    ],
    [
      'names nothing, with others near',
      { reason: 'not_found', answer: { outcome: 'not_found', near, unread: [] } },
      { guidance: 'Pass one of the candidate ids if it is the one meant.', candidates },
    ],
    [
      'is of a publisher that is not covered',
      {
        reason: 'not_found',
        answer: { outcome: 'not_covered', body: 'ISO', near: [], unread: [] },
      },
      {
        guidance:
          'This server does not carry ISO documents. standards_list_reference with topic bodies lists what it covers.',
      },
    ],
    [
      'names several',
      { reason: 'ambiguous', candidates: near },
      { guidance: 'Pass one of the candidate ids.', candidates },
    ],
    [
      'has no text',
      { reason: 'link_only', entry: entry('RFC1'), why: 'no_text' },
      { guidance: 'This document has no text this server can read. Open its url.', url },
    ],
    [
      'did not come, with a reason',
      { reason: 'unavailable', entry: entry('RFC1'), error: serviceUnavailable('Down.') },
      { guidance: NO_ANSWER, url },
    ],
    ['did not come, and was not identified', { reason: 'unavailable' }, { guidance: NO_ANSWER }],
    [
      'is of a site whose limit is used up',
      { reason: 'unavailable', entry: entry('RFC1'), error: quota },
      {
        guidance: 'The site takes no more requests until 2026-12-24 12:31 UTC. Call again then.',
        url,
      },
    ],
    [
      'is still being read',
      { reason: 'out_of_time', entry: entry('RFC1'), isReading: true },
      { guidance: LATER, url },
    ],
    [
      'is of a list that is still being read',
      { reason: 'out_of_time', body: 'ietf', isReading: true },
      { guidance: LATER },
    ],
    [
      'was not begun in time',
      { reason: 'out_of_time', entry: entry('RFC1'), isReading: false },
      { guidance: ALONE, url },
    ],
    [
      'could not be stored',
      { reason: 'not_stored', entry: entry('RFC1') },
      { guidance: 'It was read, but the index was locked. Call again in a minute.', url },
    ],
    [
      'is an older version, for definitions',
      {
        reason: 'older_version',
        entry: entry('RFC1'),
        version: { version: '1', url: 'https://x.test/old', isLatest: false },
      },
      {
        guidance:
          'Definitions are kept for the latest text. Read this version with standards_get_sections.',
        url,
      },
    ],
    ['is one too many', { reason: 'over_the_cap' }, { guidance: 'Pass it in another call.' }],
  ])('since it %s', (_, why, rest) => {
    const missed: NotSearched = { ...why, reference: 'as the call has it' };
    const row = notSearchedRow(missed);
    // `toStrictEqual` also tells a field that is absent from one that is undefined.
    expect(row).toStrictEqual({
      reference: 'as the call has it',
      reason: why.reason,
      ...rest,
    });
    expect(notSearchedSchema.strict().parse(row)).toEqual(row);
  });
});

describe('a search while the index fills', () => {
  const NAME_ONE = 'Name a document in documents to have it searched now.';
  const text = (id: string, words: string) => textOf(id, [section('1', 'Scope', [words])]);
  /** Three documents of one publisher, read newest first and one at a time. No title has the word that is searched for, so the search reads nothing itself. */
  const three = (second: Served): FakeLists => ({
    'ietf-rfc': {
      bodies: ['ietf'],
      entries: [
        listed('ietf', 'RFC1', 'First', { published: '2001-01' }),
        listed('ietf', 'RFC2', 'Second', { published: '2002-01' }),
        listed('ietf', 'RFC3', 'Third', { published: '2003-01' }),
      ],
      texts: {
        RFC1: text('RFC1', 'A zebra.'),
        RFC2: second,
        RFC3: text('RFC3', 'A zebra and a horse.'),
      },
    },
  });

  const search = async () => {
    const { notice, s } = await call(standardsSearchSections, { query: 'zebra' });
    return { coverage: s.coverage, found: s.results.map((row) => row.document).sort(), notice };
  };
  const covered = (indexed: number, complete = false) => [
    { body: 'ietf', documents: 3, indexed, read_now: 0, unreadable: 0, complete },
  ];
  const states = async () =>
    (await call(standardsListReference, { topic: 'bodies', bodies: ['ietf'] })).s.bodies?.map(
      ({ index_state }) => index_state,
    );

  /** Lets the background work go on until the index is in this state. */
  async function until(state: IndexState): Promise<void> {
    while (getServices().fill.state('ietf') !== state) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  afterEach(() => {
    volume.bavail = 1e7;
  });

  it('counts what there is while a document is being read, and is whole when all are', async () => {
    const second = Promise.withResolvers<void>();
    const world = await startTools(
      three(async () => {
        await second.promise;
        return text('RFC2', 'Another zebra.');
      }),
    );
    const isReading = world.until('read RFC2');
    await search();
    await isReading;

    expect(await states()).toEqual(['filling']);
    expect(await search()).toEqual({
      coverage: covered(1),
      found: ['RFC3'],
      notice: ['Searched 1 of 3 IETF documents.', NAME_ONE],
    });

    second.resolve();
    await until('complete');
    expect(await states()).toEqual(['complete']);
    expect(await search()).toEqual({
      coverage: covered(3, true),
      found: ['RFC1', 'RFC2', 'RFC3'],
      notice: [],
    });
    expect(world.asked).toEqual(['list ietf-rfc', 'read RFC3', 'read RFC2', 'read RFC1']);
  });

  it('counts what there is while the publisher wants to be left alone', async () => {
    const world = await startTools(
      three(() => {
        const data = { host: 'ietf.test', reason: 'source_unavailable', status: 429 };
        throw serviceUnavailable('ietf.test wants fewer requests.', data);
      }),
    );
    const isReading = world.until('read RFC2');
    await search();
    await isReading;
    await until('waiting');

    expect(await states()).toEqual(['waiting']);
    expect(await search()).toEqual({
      coverage: covered(1),
      found: ['RFC3'],
      notice: ['Searched 1 of 3 IETF documents.', NAME_ONE],
    });
    expect(world.asked).toEqual(['list ietf-rfc', 'read RFC3', 'read RFC2']);
  });

  it('counts what a call has read while the disk is nearly full', async () => {
    volume.bavail = 1.9e9 / volume.bsize;
    const world = await startTools(three(text('RFC2', 'Another zebra.')));
    const first = await call(standardsSearchSections, { query: 'zebra', documents: ['RFC1'] });
    expect(first.s.coverage).toEqual([
      { body: 'ietf', documents: 1, indexed: 1, read_now: 1, unreadable: 0, complete: true },
    ]);
    await until('paused');

    expect(await states()).toEqual(['paused']);
    expect(await search()).toEqual({
      coverage: covered(1),
      found: ['RFC1'],
      notice: ['Searched 1 of 3 IETF documents.', NAME_ONE],
    });
    expect(world.asked).toEqual(['list ietf-rfc', 'read RFC1']);
  });

  it('says that a document has changed, and finds its old words until it has read the new ones', async () => {
    let served = Promise.resolve(text('RFC2', 'Another zebra.'));
    const lists = three(() => served);
    const world = await startTools(lists, { isTimeHeld: true });
    await search();
    await until('complete');

    const changed = Promise.withResolvers<ReturnType<typeof text>>();
    served = changed.promise;
    const [first, , third] = lists['ietf-rfc']?.entries ?? [];
    Object.assign(lists['ietf-rfc'] ?? {}, {
      entries: [first, listed('ietf', 'RFC2', 'Second', { published: '2026-12' }), third],
    });
    const isReading = world.until('read RFC2');
    vi.setSystemTime(NOW + 25 * 3_600_000);
    await vi.advanceTimersByTimeAsync(15_000);
    await isReading;

    expect(await states()).toEqual(['filling']);
    expect(await search()).toEqual({
      coverage: covered(3),
      found: ['RFC1', 'RFC2', 'RFC3'],
      // Nothing is left out that naming a document would bring.
      notice: ['Searched 3 of 3 IETF documents. Some have changed and wait to be read again.'],
    });

    changed.resolve(text('RFC2', 'A horse.'));
    await until('complete');
    expect(await search()).toEqual({
      coverage: covered(3, true),
      found: ['RFC1', 'RFC3'],
      notice: [],
    });
  });
});
