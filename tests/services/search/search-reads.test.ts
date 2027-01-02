/**
 * @fileoverview What a search reads before it runs, and its account of it: which documents, for how long, why one was not searched, and how much of each publisher was.
 * @module tests/services/search/search-reads
 */

import { JsonRpcErrorCode, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, onTestFinished } from 'vitest';
import { CatalogService } from '../../../src/services/catalog/catalog-service.js';
import { entryFacts } from '../../../src/services/catalog/entry-facts.js';
import { LibraryService } from '../../../src/services/library/library-service.js';
import {
  type NotSearched,
  nothingSearched,
  SearchReads,
} from '../../../src/services/search/search-reads.js';
import { CatalogStore } from '../../../src/services/store/catalog-store.js';
import { Database } from '../../../src/services/store/database.js';
import { DefinitionStore } from '../../../src/services/store/definition-store.js';
import { DocumentStore } from '../../../src/services/store/document-store.js';
import { SearchStore } from '../../../src/services/store/search-store.js';
import { FakeClock, listed, newFolder, numbered, refusal, silence } from '../index/fill-world.js';
import {
  isWaiting,
  linesOf,
  lockStore,
  type SearchWorld,
  type Served,
  searchWorld,
  section,
  until,
} from './search-world.js';

const reads = ({ asked }: SearchWorld) =>
  asked.filter((each) => each.startsWith('read ')).map((each) => each.slice(5));

/** What was not searched, with the id of each document in place of its entry. */
const reasons = (notSearched: readonly NotSearched[]) =>
  notSearched.map((missed) =>
    'entry' in missed && missed.entry ? { ...missed, entry: missed.entry.id } : missed,
  );

describe('the documents that are read for a search which names none', () => {
  it('are the likeliest four: every word before some, and titles before keywords and abstracts', async () => {
    const title = 'About nothing at all';
    // In the reverse of the order they are wanted in.
    const entries = [
      listed('ietf', 'RFC1', { title }),
      listed('ietf', 'RFC2', { title, abstract: 'How to retry.' }),
      listed('ietf', 'RFC3', { title, keywords: ['retry'] }),
      listed('ietf', 'RFC4', { title: 'Retry about nothing' }),
      listed('ietf', 'RFC5', { title, abstract: 'Budgets to retry.' }),
      listed('ietf', 'RFC6', { title: 'Budgets for a retry' }),
      listed('ietf', 'RFC7', { title: 'Retry budgets', indexable: false }),
      listed('ietf', 'RFC8', { title: 'Retry budgets', supersededBy: ['RFC6'] }),
      listed('ietf', 'RFC9', { title: 'Retry budgets' }),
    ];
    const ids = entries.map(({ id }) => id);
    const world = await searchWorld({ ietf: { bodies: ['ietf'], entries } }, linesOf(...ids));
    await world.list();
    await world.store('RFC9', [section('1', 'Scope', ['Stored before.'])]);

    await world.sections({ query: 'retry budgets' });

    expect(reads(world)).toEqual(['RFC6', 'RFC5', 'RFC4', 'RFC3']);
  });

  /** Of five documents, one has the word in its title. In the order they are listed, none is where it is wanted. */
  const mixed = () => {
    const title = 'OpenAPI Specification';
    const entries = [
      listed('openapi', 'old', { title, published: '2010', supersededBy: ['new'] }),
      listed('openapi', 'late', { title, published: '2022', supersededBy: ['new'] }),
      listed('openapi', 'first', { title, published: '2005' }),
      listed('openapi', 'new', { title, published: '2020' }),
      listed('openapi', 'walrus', { title: 'Walrus Overlay', published: '2001' }),
    ];
    return searchWorld(
      { openapi: { bodies: ['openapi'], entries } },
      linesOf('old', 'late', 'first', 'new', 'walrus'),
    );
  };

  it('go on with the rest of a small publisher that is named: current ones, the newest first', async () => {
    const world = await mixed();
    await world.sections({ query: 'walrus', bodies: ['openapi'] });
    expect(reads(world)).toEqual(['walrus', 'new', 'first']);
  });

  it('go on to those no longer current when the call wants them, however new they are', async () => {
    const world = await mixed();
    await world.sections({ query: 'walrus', bodies: ['openapi'], includeSuperseded: true });
    expect(reads(world)).toEqual(['walrus', 'new', 'first', 'late']);
  });

  it('do not go on without the name of a publisher', async () => {
    const world = await mixed();
    await world.sections({ query: 'walrus' });
    expect(reads(world)).toEqual(['walrus']);
  });

  it.each([
    [12, ['doc13', 'doc12', 'doc11', 'doc10']],
    [13, []],
  ])(
    'go on while %i of the publisher are unread, not counting those that are stored',
    async (unread, expected) => {
      const ids = numbered('doc', 14);
      const entries = ids.map((id, i) => listed('openapi', id, { published: `${2001 + i}` }));
      const world = await searchWorld(
        { openapi: { bodies: ['openapi'], entries } },
        linesOf(...ids),
      );
      await world.list();
      const stored = unread === 12 ? ['doc1', 'doc14'] : ['doc14'];
      for (const id of stored) await world.store(id, [section('1', 'Scope', ['Words.'])]);

      await world.sections({ query: 'zebra', bodies: ['openapi'] });

      expect(reads(world)).toEqual(expected);
    },
  );

  it('are searched in the same call, and not read again by the next', async () => {
    const entries = [listed('ietf', 'RFC1', { title: 'Retry' })];
    const text = [section('1', 'Scope', ['Wait before a retry.'])];
    const world = await searchWorld({ ietf: { bodies: ['ietf'], entries } }, { RFC1: text });

    const first = await world.sections({ query: 'wait retry' });
    const second = await world.sections({ query: 'wait retry' });

    expect(reads(world)).toEqual(['RFC1']);
    for (const { results, notSearched } of [first, second]) {
      expect(results.map(({ passage }) => passage?.text)).toEqual(['Wait before a retry.']);
      expect(notSearched).toEqual([]);
    }
    const covered = { body: 'ietf', documents: 1, indexed: 1, isComplete: true, isListed: true };
    expect(first.coverage).toEqual([{ ...covered, readNow: 1, unreadable: 0 }]);
    expect(second.coverage).toEqual([{ ...covered, readNow: 0, unreadable: 0 }]);
  });
});

describe('coverage', () => {
  it('has a row for each publisher in scope, in one order, and is complete only where nothing is left', async () => {
    const world = await searchWorld({
      // In another order than the result.
      oasis: { bodies: ['oasis'], entries: [listed('oasis', 'mqtt')] },
      nist: { bodies: ['nist'], entries: [listed('nist', 'SP1'), listed('nist', 'SP2')] },
      drafts: {
        bodies: ['w3c'],
        entries: [listed('w3c', 'note', { indexable: false })],
        load: () => Promise.reject(silence('w3c.test')),
      },
      w3c: { bodies: ['w3c'], entries: [listed('w3c', 'css')] },
      ietf: {
        bodies: ['ietf'],
        entries: [
          ...['RFC1', 'RFC2', 'RFC3', 'RFC4'].map((id) => listed('ietf', id)),
          listed('ietf', 'draft-x', { indexable: false }),
          listed('ietf', 'RFC0', { supersededBy: ['RFC1'] }),
        ],
      },
      glossary: { bodies: ['ecma'], gives: ['definitions'], definitions: [] },
    });
    await world.list();
    const text = [section('1', 'Scope', ['Zebra.'])];
    for (const id of ['mqtt', 'SP1', 'SP2', 'css', 'RFC0', 'RFC1']) await world.store(id, text);
    await world.store('RFC2', text, { partial: true });
    await world.store('draft-x', text, { scope: 'named' });
    await world.database.write(() =>
      world.documents.markUnreadable(world.rowOf('RFC3'), {
        why: 'no_text',
        scope: 'index',
        parser: 1,
        at: '2026-12-24T12:00:00Z',
      }),
    );
    world.waiting.set('nist', 1);

    const all = await world.sections({ query: 'zebra' });

    const row = { readNow: 0, unreadable: 0 };
    const whole = { ...row, isComplete: true, isListed: true };
    const part = { ...row, isComplete: false, isListed: true };
    const ietf = { ...part, body: 'ietf', documents: 5, indexed: 2, unreadable: 1 };
    const nist = { ...part, body: 'nist', documents: 2, indexed: 2 };
    expect(all.coverage).toEqual([
      ietf,
      { ...part, body: 'w3c', documents: 1, indexed: 1, isListed: false },
      nist,
      { ...whole, body: 'oasis', documents: 1, indexed: 1 },
    ]);
    const some = await world.sections({ query: 'zebra', bodies: ['oci', 'nist', 'ietf'] });
    expect(some.coverage).toEqual([
      ietf,
      nist,
      { ...part, body: 'oci', documents: 0, indexed: 0, isListed: false },
    ]);
  });

  it('counts, for a call that names documents, those it names', async () => {
    const entries = ['RFC1', 'RFC2', 'RFC3', 'RFC4', 'RFC5'].map((id) => listed('ietf', id));
    const world = await searchWorld(
      {
        w3c: { bodies: ['w3c'], entries: [listed('w3c', 'css')] },
        ietf: { bodies: ['ietf'], entries },
      },
      {
        ...linesOf('css', 'RFC2'),
        RFC3: { state: 'unreadable', why: 'no_text' },
        RFC4: () => Promise.reject(silence('ietf.test')),
      },
    );
    await world.list();
    await world.store('RFC1', [section('1', 'Scope', ['Zebra.'])]);

    const { coverage } = await world.sections({
      query: 'zebra',
      documents: ['css', 'RFC 1', 'RFC 2', 'RFC 3', 'RFC 4'],
    });

    expect(coverage).toEqual([
      {
        body: 'ietf',
        documents: 4,
        indexed: 2,
        isComplete: false,
        isListed: true,
        readNow: 1,
        unreadable: 1,
      },
      {
        body: 'w3c',
        documents: 1,
        indexed: 1,
        isComplete: true,
        isListed: true,
        readNow: 1,
        unreadable: 0,
      },
    ]);
  });
});

describe('a likely document that was not searched', () => {
  const only = async (served: Served) => {
    const entries = [listed('ietf', 'RFC1', { title: 'Zebra' }), listed('ietf', 'RFC2')];
    const world = await searchWorld({ ietf: { bodies: ['ietf'], entries } }, { RFC1: served });
    await world.list();
    // So that something could be searched.
    await world.store('RFC2', [section('1', 'Scope', ['A zebra.'])]);
    return world;
  };

  it('is unavailable when its publisher fails, and the fill is not told', async () => {
    const world = await only(() => Promise.reject(refusal('ietf.test', 500)));
    const { notSearched, total } = await world.sections({ query: 'zebra' });
    expect(reasons(notSearched)).toEqual([
      {
        reason: 'unavailable',
        reference: 'RFC1',
        body: 'ietf',
        entry: 'RFC1',
        error: expect.objectContaining({
          message: 'ietf.test answered HTTP 500.',
          data: { reason: 'source_unavailable', host: 'ietf.test', status: 500, body: 'ietf' },
        }),
      },
    ]);
    expect(total).toBe(1);
    expect(world.wanted).toEqual([]);
  });

  it('is link_only when it has no text, and why', async () => {
    const world = await only({ state: 'unreadable', why: 'too_large' });
    const { coverage, notSearched } = await world.sections({ query: 'zebra' });
    expect(reasons(notSearched)).toEqual([
      { reason: 'link_only', reference: 'RFC1', entry: 'RFC1', why: 'too_large' },
    ]);
    expect(coverage).toMatchObject([{ documents: 2, indexed: 1, readNow: 0, unreadable: 1 }]);
    expect(world.wanted).toEqual([]);
  });

  it('is out_of_time after 10 seconds, goes to the fill, and is found once it has arrived', async () => {
    const world: SearchWorld = await only(async ({ signal }) => {
      signal.throwIfAborted();
      await world.gate.wait('RFC1', signal);
      return [section('1', 'Scope', ['Another zebra.'])];
    });
    const call = world.sections({ query: 'zebra' });
    await until(() => world.gate.held.length === 1);
    world.clock.jump(9_999);
    expect(await isWaiting(call)).toBe(true);
    world.clock.jump(1);

    const { notSearched, total } = await call;
    expect(reasons(notSearched)).toEqual([
      { reason: 'out_of_time', reference: 'RFC1', body: 'ietf', entry: 'RFC1', isReading: true },
    ]);
    expect(total).toBe(1);
    expect(world.wanted).toEqual([['RFC1']]);

    world.gate.open('RFC1');
    await until(() => world.stored('RFC1')?.hash !== undefined);
    expect((await world.sections({ query: 'zebra' })).total).toBe(2);
    expect(reads(world)).toEqual(['RFC1']);
    expect(world.gate.cut.size).toBe(0);
  });

  it('is out_of_time sooner when the call itself has less time', async () => {
    const world: SearchWorld = await only(async ({ signal }) => {
      await world.gate.wait('RFC1', signal);
      return [];
    });
    const call = world.sections({ query: 'zebra' }, world.call({ ms: 3_000 }));
    await until(() => world.gate.held.length === 1);
    world.clock.jump(2_999);
    expect(await isWaiting(call)).toBe(true);
    world.clock.jump(1);
    expect((await call).notSearched).toMatchObject([{ reason: 'out_of_time' }]);
    world.gate.open('RFC1');
  });

  it('is not_stored while another process holds the index, and goes to the fill', async () => {
    const world = await only([section('1', 'Scope', ['Another zebra.'])]);
    lockStore(world);
    const { coverage, notSearched, total } = await world.sections({ query: 'zebra' });
    expect(reasons(notSearched)).toEqual([
      { reason: 'not_stored', reference: 'RFC1', entry: 'RFC1' },
    ]);
    expect(total).toBe(1);
    expect(coverage).toMatchObject([{ documents: 2, indexed: 1, readNow: 0 }]);
    expect(world.wanted).toEqual([['RFC1']]);
  });
});

describe('a named document that was not searched', () => {
  const latest = {
    isLatest: true,
    published: '2024-01-01',
    url: 'https://w3c.test/css',
    version: '2024-01-01',
  };
  const older = {
    isLatest: false,
    published: '2020-02-02',
    url: 'https://w3c.test/css-1',
    version: '2020-02-02',
  };

  it('is told with its citation as it was written, in the order of the citations', async () => {
    const world = await searchWorld(
      {
        ietf: {
          bodies: ['ietf'],
          entries: [...['RFC1', 'RFC2', 'RFC3'].map((id) => listed('ietf', id))],
          groups: [{ id: 'BCP14', members: ['RFC2', 'RFC3'] }],
        },
        w3c: {
          bodies: ['w3c'],
          entries: [
            listed('w3c', 'css', { published: '2024-01-01' }),
            listed('w3c', 'zoo-1', { title: 'Zoo' }),
            listed('w3c', 'zoo-2', { title: 'Zoo' }),
          ],
          versions: { css: [latest, older] },
        },
      },
      {
        ...linesOf('RFC1'),
        RFC2: () => Promise.reject(refusal('ietf.test', 404)),
        RFC3: { state: 'unreadable', why: 'too_long' },
        'css@2020-02-02': { state: 'no_such_version' },
      },
    );

    const { notSearched, results } = await world.sections({
      query: 'words',
      documents: ['Zoo', 'ISO 27001', 'css @2020-02-02', 'BCP 14', 'rfc 1', 'css @1999-09-09', '?'],
    });

    expect(results).toHaveLength(1);
    expect(reads(world)).toContain('css@2020-02-02');
    const [zoo, iso, gone, ...others] = notSearched;
    expect(zoo).toMatchObject({ reason: 'ambiguous', reference: 'Zoo' });
    expect(zoo?.reason === 'ambiguous' && zoo.candidates.map(({ id }) => id).sort()).toEqual([
      'zoo-1',
      'zoo-2',
    ]);
    expect(iso).toMatchObject({
      reason: 'not_found',
      reference: 'ISO 27001',
      answer: { outcome: 'not_covered', body: 'ISO' },
    });
    expect(gone).toMatchObject({
      reason: 'not_found',
      reference: 'css @2020-02-02',
      answer: { outcome: 'not_found', near: [{ id: 'css' }], unread: [] },
    });
    expect(reasons(others)).toMatchObject([
      {
        reason: 'unavailable',
        reference: 'RFC2',
        body: 'ietf',
        entry: 'RFC2',
        error: { message: 'ietf.test answered HTTP 404.' },
      },
      { reason: 'link_only', reference: 'RFC3', entry: 'RFC3', why: 'too_long' },
      {
        reason: 'not_found',
        reference: 'css @1999-09-09',
        answer: { outcome: 'not_found', missingVersion: '1999-09-09', versions: [latest, older] },
      },
      { reason: 'not_found', reference: '?', answer: { outcome: 'not_found', near: [] } },
    ]);
    expect(others).toHaveLength(4);
    expect(world.wanted).toEqual([]);
  });

  it('is unavailable without an entry when the list that would have it fails', async () => {
    const error = silence('ietf.test');
    const world = await searchWorld(
      {
        ietf: { bodies: ['ietf'], load: () => Promise.reject(error) },
        w3c: { bodies: ['w3c'], entries: [listed('w3c', 'css')] },
      },
      linesOf('css'),
    );
    const { notSearched } = await world.sections({ query: 'words', documents: ['RFC 1', 'css'] });
    expect(notSearched).toMatchObject([
      {
        reason: 'unavailable',
        reference: 'RFC 1',
        body: 'ietf',
        error: { message: error.message },
      },
    ]);
    expect(notSearched[0]).not.toHaveProperty('entry');
  });

  it('is out_of_time when that list takes more than 15 seconds', async () => {
    const world: SearchWorld = await searchWorld(
      {
        ietf: { bodies: ['ietf'], load: ({ signal }) => world.gate.wait('ietf', signal) },
        w3c: { bodies: ['w3c'], entries: [listed('w3c', 'css')] },
      },
      linesOf('css'),
    );
    const call = world.sections({ query: 'words', documents: ['RFC 1', 'css'] });
    await until(() => world.gate.held.length === 1);
    world.clock.jump(14_999);
    expect(await isWaiting(call)).toBe(true);
    world.clock.jump(1);
    const { notSearched, total } = await call;
    expect(notSearched).toEqual([
      { reason: 'out_of_time', reference: 'RFC 1', body: 'ietf', isReading: true },
    ]);
    expect(total).toBe(1);
    world.gate.open('ietf');
  });

  it('is out_of_time when the record of its versions takes as long', async () => {
    const world: SearchWorld = await searchWorld(
      {
        w3c: {
          bodies: ['w3c'],
          entries: [listed('w3c', 'css', { published: '2024-01-01' }), listed('w3c', 'dom')],
          versions: async (_, { signal }) => {
            await world.gate.wait('versions', signal);
            return [latest, older];
          },
        },
      },
      linesOf('dom'),
    );
    const call = world.sections({ query: 'words', documents: ['css @2020-02-02', 'dom'] });
    await until(() => world.gate.held.length === 1);
    world.clock.jump(14_999);
    expect(await isWaiting(call)).toBe(true);
    world.clock.jump(1);
    const { notSearched, total } = await call;
    expect(notSearched).toEqual([
      { reason: 'out_of_time', reference: 'css @2020-02-02', body: 'w3c', isReading: true },
    ]);
    expect(total).toBe(1);
    world.gate.open('versions');
  });

  it('is out_of_time after 20 seconds, and goes to the fill unless it is an older version', async () => {
    const hold =
      (id: string): Served =>
      async ({ signal }) => {
        signal.throwIfAborted();
        await world.gate.wait(id, signal);
        return [section('1', 'Scope', ['Late words.'])];
      };
    const world: SearchWorld = await searchWorld(
      {
        ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1'), listed('ietf', 'RFC2')] },
        w3c: {
          bodies: ['w3c'],
          entries: [listed('w3c', 'css', { published: '2024-01-01' })],
          versions: { css: [latest, older] },
        },
      },
      { ...linesOf('RFC2'), RFC1: hold('RFC1'), 'css@2020-02-02': hold('css') },
    );
    const documents = ['css @2020-02-02', 'RFC 1', 'RFC 2'];
    const call = world.sections({ query: 'words', documents });
    await until(() => world.gate.held.length === 2 && world.stored('RFC2') !== undefined);
    world.clock.jump(19_999);
    expect(await isWaiting(call)).toBe(true);
    world.clock.jump(1);

    const { coverage, notSearched, total } = await call;
    const late = { reason: 'out_of_time', isReading: true };
    expect(reasons(notSearched)).toEqual([
      { ...late, reference: 'css @2020-02-02', body: 'w3c', entry: 'css' },
      { ...late, reference: 'RFC 1', body: 'ietf', entry: 'RFC1' },
    ]);
    expect(total).toBe(1);
    expect(coverage).toMatchObject([
      { body: 'ietf', documents: 2, indexed: 1, readNow: 1, isComplete: false },
      { body: 'w3c', documents: 1, indexed: 0, readNow: 0, isComplete: false },
    ]);
    expect(world.wanted).toEqual([['RFC1']]);

    for (const id of ['RFC1', 'css']) world.gate.open(id);
    await until(() => world.stored('RFC1')?.hash !== undefined);
  });

  it('is not being read when its turn never came, and a stored one is searched all the same', async () => {
    const ids = numbered('RFC', 10);
    const world: SearchWorld = await searchWorld(
      { ietf: { bodies: ['ietf'], entries: ids.map((id) => listed('ietf', id)) } },
      Object.fromEntries(
        ids.map((id): [string, Served] => [
          id,
          async ({ signal }) => {
            await world.gate.wait(id, signal);
            return [section('1', 'Scope', ['Late words.'])];
          },
        ]),
      ),
    );
    await world.list();
    await world.store('RFC10', [section('1', 'Scope', ['Early words.'])]);
    const call = world.sections({ query: 'words', documents: ids });
    await until(() => world.gate.held.length === 8);
    world.clock.jump(20_000);

    const { notSearched, total } = await call;
    expect(
      notSearched.map((missed) => [missed.reference, 'isReading' in missed && missed.isReading]),
    ).toEqual([...ids.slice(0, 8).map((id) => [id, true]), ['RFC9', false]]);
    expect(total).toBe(1);
    expect(world.wanted).toEqual([ids.slice(0, 9)]);
    expect(reads(world)).toEqual(ids.slice(0, 8));

    for (const id of ids.slice(0, 8)) world.gate.open(id);
    await until(() => world.stored('RFC8')?.hash !== undefined);
  });

  it('is not_stored while another process holds the index, and goes to the fill', async () => {
    const world = await searchWorld(
      { ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1'), listed('ietf', 'RFC2')] } },
      linesOf('RFC1'),
    );
    await world.list();
    await world.store('RFC2', [section('1', 'Scope', ['Words.'])]);
    lockStore(world);
    const { notSearched, total } = await world.sections({
      query: 'words',
      documents: ['RFC 1', 'RFC 2'],
    });
    expect(reasons(notSearched)).toEqual([
      { reason: 'not_stored', reference: 'RFC 1', entry: 'RFC1' },
    ]);
    expect(total).toBe(1);
    expect(world.wanted).toEqual([['RFC1']]);
  });

  it('is an older version when definitions are wanted, and is not read for them', async () => {
    const world = await searchWorld(
      {
        w3c: {
          bodies: ['w3c'],
          entries: [listed('w3c', 'css', { published: '2024-01-01' }), listed('w3c', 'dom')],
          versions: { css: [latest, older] },
        },
      },
      linesOf('css', 'dom'),
    );
    const { notSearched } = await world.define({
      term: 'box',
      documents: ['css @2020-02-02', 'css @2024-01-01', 'dom'],
    });
    expect(reasons(notSearched)).toEqual([
      { reason: 'older_version', reference: 'css @2020-02-02', entry: 'css', version: older },
    ]);
    expect(reads(world).sort()).toEqual(['css', 'dom']);
  });
});

describe('two citations of one text', () => {
  const zebra = [section('1', 'Scope', ['A zebra.'])];
  const dated = (version: string, isLatest = false) => ({
    isLatest,
    published: version,
    url: `https://w3c.test/${version}`,
    version,
  });

  it('are one document, when a day after the last version means that', async () => {
    const world = await searchWorld(
      {
        w3c: {
          bodies: ['w3c'],
          entries: [listed('w3c', 'css', { published: '2024-01-01' })],
          versions: { css: [dated('2024-01-01', true), dated('2020-02-02')] },
        },
      },
      { css: zebra },
    );
    const { coverage, results } = await world.sections({
      query: 'zebra',
      documents: ['css @2025-06-01', 'css'],
    });
    expect(coverage).toMatchObject([{ documents: 1, indexed: 1, readNow: 1, isComplete: true }]);
    expect(results).toHaveLength(1);
    expect(results[0]?.document).not.toHaveProperty('version');
    const { notSearched } = await world.define({ term: 'zebra', documents: ['css @2025-06-01'] });
    expect(notSearched).toEqual([]);
    expect(reads(world)).toEqual(['css']);
  });

  it('are one document, when its publisher has a name of its own for the last version', async () => {
    const versions = { core: [{ ...dated('final', true), published: '2024-01-01' }] };
    const world = await searchWorld(
      { openid: { bodies: ['openid'], entries: [listed('openid', 'core')], versions } },
      { core: zebra },
    );
    const documents = ['core @final', 'core'];
    const { coverage } = await world.sections({ query: 'zebra', documents });
    expect(coverage).toMatchObject([{ body: 'openid', documents: 1, indexed: 1, readNow: 1 }]);
    // Definitions are kept for that text.
    expect((await world.define({ term: 'zebra', documents })).notSearched).toEqual([]);
    expect(world.asked).toEqual(['list openid', 'versions core', 'read core', 'versions core']);
  });

  it('are one document, when only its text shows that it is the one of that number', async () => {
    const id = 'SP800-53r5';
    const world = await searchWorld(
      { nist: { bodies: ['nist'], entries: [listed('nist', id, { version: '5' })] } },
      {},
    );
    await world.list();
    await world.store(id, zebra, { version: '5.2.0' });
    const { coverage, notSearched, results } = await world.sections({
      query: 'zebra',
      documents: [id, `${id} @5.2.0`],
    });
    expect(results).toHaveLength(1);
    expect(coverage).toMatchObject([{ body: 'nist', documents: 1, indexed: 1 }]);
    expect(notSearched).toEqual([]);
  });

  it('are of the latest text when a commit that nobody lists is the one that is stored', async () => {
    const commit = 'a6bf6049c21a475a4eb11e747021201174f1d683';
    const world = await searchWorld({
      whatwg: {
        bodies: ['whatwg'],
        entries: [listed('whatwg', 'whatwg-url')],
        versionAt: async () => undefined,
        versions: {},
      },
    });
    await world.list();
    await world.store('whatwg-url', zebra, { version: commit });
    const { results } = await world.sections({
      query: 'zebra',
      documents: [`whatwg-url @${commit}`],
    });
    expect(results).toHaveLength(1);
    expect(results[0]?.document.currency.isCurrent).toBe(true);
    expect(results[0]?.document).not.toHaveProperty('version');
    // Beside a citation of the latest text it is still one document, which nothing has replaced.
    const both = await world.sections({
      query: 'zebra',
      documents: [`whatwg-url @${commit}`, 'whatwg-url'],
    });
    expect(both.results).toHaveLength(1);
    expect(both.coverage).toMatchObject([{ documents: 1, indexed: 1, readNow: 0 }]);
    expect(reads(world)).toEqual([]);
  });

  /** The list has moved past the text that is stored, and one call names both. */
  const movedOn = async (served: Parameters<typeof searchWorld>[1]) => {
    const lists = {
      w3c: {
        bodies: ['w3c' as const],
        entries: [listed('w3c', 'css', { published: '2020-02-02' })],
        versions: { css: [dated('2026-12-25', true), dated('2020-02-02')] },
      },
    };
    const world = await searchWorld(lists, {
      css: [section('1', 'Scope', ['The new zebra.'])],
      ...served,
    });
    await world.list();
    await world.store('css', [section('1', 'Scope', ['The old zebra.'])]);
    await world.relist('w3c', [listed('w3c', 'css', { published: '2026-12-25' })]);

    const page = await world.sections({
      query: 'zebra',
      documents: ['css @2020-02-02', 'css'],
    });
    return { page, world };
  };

  it('are two when one names the version that is stored and the list has a later one', async () => {
    const { page, world } = await movedOn({
      'css@2020-02-02': [section('1', 'Scope', ['The old zebra.'])],
    });
    const texts = page.results.map(({ document, passage }) => [document.version, passage?.text]);
    expect(texts).toHaveLength(2);
    expect(texts).toEqual(
      expect.arrayContaining([
        [undefined, 'The new zebra.'],
        [expect.objectContaining({ version: '2020-02-02' }), 'The old zebra.'],
      ]),
    );
    expect(page.notSearched).toEqual([]);
    expect(page.coverage).toMatchObject([
      { body: 'w3c', documents: 2, indexed: 2, isComplete: true, readNow: 2 },
    ]);
    // The new text took the place of the old one, which is read once more and kept beside it.
    expect(reads(world)).toEqual(['css', 'css@2020-02-02']);
  });

  it('are one and a miss when the older of the two can no longer be read', async () => {
    const { page } = await movedOn({});
    expect(page.results.map(({ passage }) => passage?.text)).toEqual(['The new zebra.']);
    expect(page.notSearched).toMatchObject([
      { reason: 'unavailable', reference: 'css @2020-02-02' },
    ]);
    expect(page.coverage).toMatchObject([{ documents: 2, indexed: 1, isComplete: false }]);
  });
});

describe('the 25 documents a call can name', () => {
  const ids = numbered('RFC', 30);
  const thirty = () =>
    searchWorld(
      {
        ietf: {
          bodies: ['ietf'],
          entries: ids.map((id) => listed('ietf', id)),
          groups: [{ id: 'STD1', members: ['RFC24', 'RFC25', 'RFC26'] }],
        },
        w3c: { bodies: ['w3c'], entries: [listed('w3c', 'css')] },
      },
      linesOf(...ids, 'css'),
    );

  it('count the members of a group one by one, and a document that is cited again once', async () => {
    const world = await thirty();
    const cited = ids.slice(0, 23).map((id) => id.replace('RFC', 'RFC '));
    const { coverage, notSearched, total } = await world.sections({
      query: 'words',
      documents: ['RFC1', ...cited, 'STD 1', 'rfc 25', 'RFC 7', 'RFC 27'],
      limit: 1,
    });
    expect(notSearched).toEqual([
      { reason: 'over_the_cap', reference: 'RFC26' },
      { reason: 'over_the_cap', reference: 'RFC 27' },
    ]);
    expect(total).toBe(25);
    expect(coverage).toMatchObject([{ body: 'ietf', documents: 25, indexed: 25, readNow: 25 }]);
  });

  it('are taken from as many citations as it needs, when some name nothing', async () => {
    const world = await thirty();
    const wrong = ['RFC 9999', '?', 'ISO 9001'];
    const { notSearched, total } = await world.sections({
      query: 'words',
      documents: [...wrong, ...ids.slice(0, 26)],
    });
    expect(total).toBe(25);
    expect(notSearched.map(({ reason, reference }) => [reference, reason])).toEqual([
      ['RFC 9999', 'not_found'],
      ['?', 'not_found'],
      ['ISO 9001', 'not_found'],
      ['RFC26', 'over_the_cap'],
    ]);
  });

  it('leave a citation past them to the store, so that no list is asked for it', async () => {
    const world = await thirty();
    const { notSearched } = await world.sections({
      query: 'words',
      documents: [...ids.slice(0, 25), 'css', 'RFC 26'],
    });
    expect(notSearched).toEqual([
      { reason: 'over_the_cap', reference: 'css' },
      { reason: 'over_the_cap', reference: 'RFC 26' },
    ]);
    expect(world.asked).not.toContain('list w3c');
    expect(world.asked).not.toContain('read RFC26');
  });
});

describe('a search with nothing to go through', () => {
  const unavailable = {
    code: JsonRpcErrorCode.ServiceUnavailable,
    data: { reason: 'source_unavailable', isReading: false },
  };

  it('names the document whose publisher failed', async () => {
    const world = await searchWorld(
      { ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1', { title: 'Zebra' })] } },
      { RFC1: () => Promise.reject(refusal('ietf.test', 500)) },
    );
    const message = 'Nothing could be searched: RFC1 could not be read.';
    await expect(world.sections({ query: 'zebra' })).rejects.toMatchObject({
      ...unavailable,
      message,
      cause: { message: 'ietf.test answered HTTP 500.' },
    });
    await expect(world.sections({ query: 'zebra', documents: ['RFC1'] })).rejects.toMatchObject({
      ...unavailable,
      message,
    });
  });

  it('is no failure while there is any text that was searched, though it has none of the words', async () => {
    const world = await searchWorld(
      {
        ietf: {
          bodies: ['ietf'],
          entries: [listed('ietf', 'RFC1', { title: 'Zebra' }), listed('ietf', 'RFC2')],
        },
      },
      { RFC1: () => Promise.reject(silence('ietf.test')) },
    );
    await world.list();
    await world.store('RFC2', [section('1', 'Scope', ['Words.'])]);
    const page = await world.sections({ query: 'zebra' });
    expect(page).toMatchObject({ total: 0, totalSomeWords: 0 });
    expect(page.notSearched).toMatchObject([{ reason: 'unavailable', reference: 'RFC1' }]);
  });

  it('is no failure when a citation names nothing, which the caller has to hear', async () => {
    const world = await searchWorld(
      { ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1')] } },
      { RFC1: () => Promise.reject(silence('ietf.test')) },
    );
    const { notSearched, total } = await world.sections({
      query: 'zebra',
      documents: ['RFC 1', 'RFC 2'],
    });
    expect(total).toBe(0);
    expect(notSearched.map(({ reason }) => reason)).toEqual(['unavailable', 'not_found']);
  });

  it('says that a read goes on, and its caller finds the text a minute later', async () => {
    const world: SearchWorld = await searchWorld(
      { ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1')] } },
      {
        RFC1: async ({ signal }) => {
          await world.gate.wait('RFC1', signal);
          return [section('1', 'Scope', ['Zebra.'])];
        },
      },
    );
    const call = world.sections({ query: 'zebra', documents: ['RFC 1'] });
    await until(() => world.gate.held.length === 1);
    world.clock.jump(20_000);
    await expect(call).rejects.toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      message: 'Nothing could be searched: RFC 1 did not arrive in time.',
      data: {
        reason: 'source_unavailable',
        isReading: true,
        recovery: { hint: 'It is still being read. Call again in a minute.' },
      },
    });
    world.gate.open('RFC1');
    await until(() => world.stored('RFC1')?.hash !== undefined);
    expect((await world.sections({ query: 'zebra', documents: ['RFC 1'] })).total).toBe(1);
  });

  it('does not say that a document is being read when no read has begun', async () => {
    const world = await searchWorld(
      { ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1')] } },
      linesOf('RFC1'),
    );
    await world.list();
    const spent = { ...world.call(), deadlineAt: world.clock.now() };
    const call = world.sections({ query: 'zebra', documents: ['RFC 1'] }, spent);
    await expect(call).rejects.toMatchObject(unavailable);
  });

  it('says what became of each when they differ, and does not promise a text beside a failure', () => {
    const entry = { id: 'RFC9' } as never;
    const [first, second] = [silence('ietf.test'), silence('w3c.test')];
    const missed: NotSearched[] = [
      { reason: 'out_of_time', reference: 'RFC 1', isReading: true },
      { reason: 'unavailable', reference: 'RFC 2', error: first },
      { reason: 'not_stored', reference: 'RFC 9', entry },
      { reason: 'over_the_cap', reference: 'RFC 3' },
      { reason: 'out_of_time', reference: 'RFC 1', isReading: true },
    ];
    const unread = [
      { list: 'w3c', bodies: ['w3c' as const, 'whatwg' as const], error: second },
      { list: 'nist', bodies: ['nist' as const] },
    ];
    const error = nothingSearched(missed, unread);
    expect(error?.message).toBe(
      'Nothing could be searched: the list of W3C and WHATWG and RFC 2 could not be read; RFC9 could not be stored; the list of NIST and RFC 1 did not arrive in time.',
    );
    expect(error?.data).toEqual({ reason: 'source_unavailable', isReading: false });
    expect(error?.cause).toBe(second);
  });

  it('says when a site takes requests again', () => {
    const closed = serviceUnavailable('api.github.com takes no more requests.', {
      reason: 'source_unavailable',
      retryAt: '2026-12-24T13:07:20.000Z',
    });
    const mcp = { list: 'mcp', bodies: ['mcp' as const], error: closed };
    const other = { list: 'w3c', bodies: ['w3c' as const], error: silence('w3c.test') };
    expect(nothingSearched([], [other, mcp])?.data).toMatchObject({
      recovery: {
        hint: 'The site takes no more requests until 2026-12-24 13:08 UTC. Call again then.',
      },
    });
  });

  it.each<[string, NotSearched]>([
    ['link_only', { reason: 'link_only', reference: 'x', entry: {} as never, why: 'no_text' }],
    ['ambiguous', { reason: 'ambiguous', reference: 'x', candidates: [] }],
    ['older_version', { reason: 'older_version', reference: 'x', entry: {}, version: {} } as never],
  ])('is no failure beside a document that is %s', (_, missed) => {
    const failed: NotSearched = { reason: 'unavailable', reference: 'y' };
    expect(nothingSearched([failed], [])).toBeDefined();
    expect(nothingSearched([failed, missed], [])).toBeUndefined();
    expect(nothingSearched([{ reason: 'over_the_cap', reference: 'z' }], [])).toBeUndefined();
  });

  it('ignores deferred unread lists in nothingSearched and treats OASIS as listed in coverage once approvals are read', async () => {
    expect(
      nothingSearched([], [{ list: 'oasis-committee', bodies: ['oasis'], deferred: true }]),
    ).toBeUndefined();
    expect(
      nothingSearched(
        [],
        [
          {
            list: 'oasis-committee',
            bodies: ['oasis'],
            deferred: true,
            error: silence('docs.oasis-open.org'),
          },
        ],
      ),
    ).toBeUndefined();
    // Non-deferred unread list beside a deferred one still fails.
    expect(
      nothingSearched(
        [],
        [
          { list: 'oasis-committee', bodies: ['oasis'], deferred: true },
          { list: 'oasis', bodies: ['oasis'], error: silence('www.oasis-open.org') },
        ],
      )?.message,
    ).toBe('Nothing could be searched: the list of OASIS could not be read.');

    /** Coverage marks OASIS listed when approvals are stored and only deferred oasis-committee is unread, and unlisted when oasis approvals themselves are unread. */
    const clock = new FakeClock();
    const database = await Database.open(newFolder());
    const entries = new CatalogStore(database, entryFacts);
    const definitions = new DefinitionStore(database);
    const documents = new DocumentStore(database);
    const search = new SearchStore(database);
    let failApprovals = false;
    const noHttp = {
      bytes: () => Promise.reject(new Error('no http')),
      json: () => Promise.reject(new Error('no http')),
      text: () => Promise.reject(new Error('no http')),
    };
    const catalog = new CatalogService({
      adapters: [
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
          async loadList(id, _have, io) {
            if (id === 'oasis') {
              if (failApprovals) throw silence('www.oasis-open.org');
              return {
                state: 'loaded',
                stamp: { readAt: '2026-12-24T12:00:00.000Z' },
                entries: [listed('oasis', 'MQTT-5.0')],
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
    const reads = new SearchReads({
      catalog,
      clock,
      documents,
      fill: { waiting: () => 0, want: () => undefined },
      library,
      search,
    });

    // Before oasis approvals load, OASIS is unlisted.
    failApprovals = true;
    await catalog.load(
      { gives: 'entries', bodies: ['oasis'] },
      { deadlineAt: clock.now() + 5000, priority: 'call', signal: new AbortController().signal },
    );
    expect(reads.coverage(['oasis'], new Map())).toEqual([
      {
        body: 'oasis',
        documents: 0,
        indexed: 0,
        isComplete: false,
        isListed: false,
        readNow: 0,
        unreadable: 0,
      },
    ]);

    // After oasis approvals load (with oasis-committee still unread/loading), OASIS is listed.
    failApprovals = false;
    clock.jump(31_000);
    await catalog.load(
      { gives: 'entries', bodies: ['oasis'] },
      { deadlineAt: clock.now() + 5000, priority: 'call', signal: new AbortController().signal },
    );
    expect(reads.coverage(['oasis'], new Map())).toEqual([
      {
        body: 'oasis',
        documents: 1,
        indexed: 0,
        isComplete: false,
        isListed: true,
        readNow: 0,
        unreadable: 0,
      },
    ]);
  });
});
