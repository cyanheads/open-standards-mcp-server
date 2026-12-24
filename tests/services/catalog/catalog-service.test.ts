/**
 * @fileoverview What a citation means and what is known of a document beside its list: its own page, its versions, and its publisher's list of changes. Above all what is said when one of them could not be read.
 * @module tests/services/catalog/catalog-service.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentVersion, Erratum } from '../../../src/domain/model.js';
import type { ListedEntry } from '../../../src/services/sources/source-adapter.js';
import {
  at,
  caller,
  DAY,
  FakeClock,
  isSettled,
  listed,
  MINUTE,
  newFolder,
  numbered,
  Owed,
  openWorld,
  type Publisher,
  publisher,
  SECOND,
  silence,
  textOf,
  until,
  type World,
  watchLog,
} from './catalog-world.js';

const rfc = (more: Partial<Publisher> = {}) =>
  publisher('ietf-rfc', 'ietf', numbered('ietf', 'RFC', 3), {
    ids: /^(?:RFC|BCP|STD|FYI)\d+$/i,
    ...more,
  });
const neverIssued = (...ids: string[]): Publisher => ({
  id: 'ietf-never-issued',
  bodies: ['ietf'],
  gives: ['never_issued'],
  ids: /^RFC\d+$/i,
  isNamed: false,
  load: () => ({ state: 'loaded', stamp: { readAt: at(0) }, entries: [], neverIssued: ids }),
});
const DRAFT = listed('ietf', 'draft-ietf-foo', {
  published: '2026-05-01',
  status: 'Active',
  version: '05',
});
const drafts = (more: Partial<Publisher> = {}) =>
  publisher('ietf-draft', 'ietf', [DRAFT], { ids: /^draft-/i, isNamed: false, ...more });
const URL_STANDARD = listed('whatwg', 'whatwg-url', {
  published: '2026-12-01',
  series: 'url',
  title: 'URL Standard',
  version: `f${'0'.repeat(39)}`,
});
const whatwg = (more: Partial<Publisher> = {}) =>
  publisher('whatwg', 'whatwg', [URL_STANDARD], more);
const w3c = (more: Partial<Publisher> = {}) =>
  publisher('w3c', 'w3c', [listed('w3c', 'w3c-xml', { title: 'Extensible Markup' })], more);

const refuse = () => Promise.reject(silence());

const resolve = (world: World, reference: string, who = caller(world.clock)) =>
  world.catalog.resolve(reference, who.scope);

/** A world whose lists are all stored. */
async function stocked(...publishers: Publisher[]): Promise<World> {
  const world = await openWorld(publishers);
  await world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
  world.requests.length = 0;
  return world;
}

const version = (name: string, published?: string, isLatest = false): DocumentVersion => ({
  version: name,
  isLatest,
  url: `https://versions.test/${name}`,
  ...(published !== undefined && { published }),
});

describe('resolve() asks only the lists that can have the answer', () => {
  it('needs the RFC index for an RFC, and the numbers never issued only when that lacks it', async () => {
    const world = await openWorld([rfc(), neverIssued('RFC26'), drafts(), w3c(), whatwg()]);
    expect(await resolve(world, 'RFC 2')).toMatchObject({
      outcome: 'found',
      alsoNamed: [],
      entries: [{ id: 'RFC2' }],
      unread: [],
    });
    expect(world.asked()).toEqual(['list ietf-rfc']);
    expect(await resolve(world, 'RFC 26')).toEqual({
      outcome: 'never_issued',
      body: undefined,
      near: [],
      unread: [],
    });
    expect(world.asked()).toEqual(['list ietf-rfc', 'list ietf-never-issued']);
    expect(await resolve(world, 'RFC 99999')).toMatchObject({
      outcome: 'not_found',
      highestRfc: 3,
      unread: [],
    });
  });

  it('asks nobody for a publisher outside the catalog, or for no words at all', async () => {
    const world = await openWorld([rfc(), w3c()]);
    expect(await resolve(world, 'ISO 27001')).toMatchObject({
      outcome: 'not_covered',
      body: 'ISO',
    });
    expect(await resolve(world, '  ')).toEqual({ outcome: 'not_found', near: [], unread: [] });
    expect(world.asked()).toEqual([]);
  });

  it('takes an id copied from an answer without waiting for the other lists', async () => {
    const world = await openWorld([rfc(), w3c(), whatwg({ load: (io) => new Owed<[]>().for(io) })]);
    await world.catalog.load({ gives: 'entries', bodies: ['w3c'] }, caller(world.clock).scope);
    expect(await resolve(world, 'w3c-xml')).toMatchObject({
      outcome: 'found',
      entries: [{ id: 'w3c-xml' }],
      unread: [],
    });
    expect(world.asked()).toEqual(['list w3c']);
  });

  describe.each([
    ['a line of a bibliography', 'RFC 7636 (January 2020)'],
    ['a name with an answer of its own', 'PKCE'],
  ])('settles %s in the one list it leads to', (_, reference) => {
    const settle = async () => {
      const pkce = rfc({ load: () => [listed('ietf', 'RFC7636')] });
      const world = await openWorld([pkce, neverIssued(), w3c({ load: refuse })]);
      return { world, answer: await resolve(world, reference) };
    };

    it('and asks no other', async () => {
      const { answer, world } = await settle();
      expect(answer).toMatchObject({ outcome: 'found', entries: [{ id: 'RFC7636' }] });
      expect(world.asked()).toEqual(['list ietf-rfc']);
    });

    // A list that nobody asked for, because the answer was there before its turn, is not one that could not be read.
    it('and names none as unread', async () => {
      expect((await settle()).answer.unread).toEqual([]);
    });
  });

  it.each([
    ['as printed', 'Résumé Format – the Author’s “Guide”'],
    ['with straight quotes and a hyphen', `Résumé Format - the Author's "Guide"`],
    ['with its accents apart', 'Résumé Format – the Author’s “Guide”'.normalize('NFD')],
    ['in capitals', 'RÉSUMÉ FORMAT – THE AUTHOR’S “GUIDE”'],
    ['with other spaces', ' Résumé\u00a0Format –  the Author’s “Guide” '],
  ])('finds a title however it is typed: %s', async (_, typed) => {
    const title = 'Résumé Format – the Author’s “Guide”';
    const world = await openWorld([w3c({ load: () => [listed('w3c', 'w3c-resume', { title })] })]);
    expect(await resolve(world, typed)).toMatchObject({
      outcome: 'found',
      entries: [{ id: 'w3c-resume' }],
    });
  });

  it('looks a word up everywhere even when it is some document’s whole id', async () => {
    const html = publisher('whatwg', 'whatwg', [listed('whatwg', 'Fetch', { title: 'Fetch' })]);
    const world = await openWorld([rfc(), html]);
    await world.catalog.load({ gives: 'entries', bodies: ['whatwg'] }, caller(world.clock).scope);
    await resolve(world, 'Fetch');
    expect(world.asked()).toEqual(['list whatwg', 'list ietf-rfc']);
  });
});

describe('resolve() when a list can’t be read', () => {
  const error = { data: { reason: 'source_unavailable', body: 'w3c' } };

  it('finds a name in another, and names the one that could hold it too', async () => {
    const world = await openWorld([rfc(), whatwg(), w3c({ load: refuse })]);
    const answer = await resolve(world, 'URL Standard');
    expect(answer).toMatchObject({ outcome: 'found', entries: [{ id: 'whatwg-url' }] });
    expect(answer.unread).toHaveLength(1);
    expect(answer.unread[0]).toMatchObject({ what: 'list', body: 'w3c', error });
  });

  it('says “not found” only once it has been read', async () => {
    const world = await openWorld([
      rfc(),
      whatwg(),
      w3c({ load: (_, { times }) => (times === 1 ? refuse() : []) }),
    ]);
    const first = await resolve(world, 'Extensible Markup');
    expect(first).toMatchObject({ outcome: 'unavailable', body: 'W3C', near: [] });
    expect(first.unread).toHaveLength(1);
    expect(first.unread[0]).toMatchObject({ what: 'list', body: 'w3c', error });
    // The lists that were read are not asked again, and neither is this one for 30 seconds.
    expect(await resolve(world, 'Extensible Markup')).toMatchObject({ outcome: 'unavailable' });
    expect(world.asked()).toHaveLength(3);
    world.clock.pass(30 * SECOND);
    expect(await resolve(world, 'Extensible Markup')).toMatchObject({
      outcome: 'not_found',
      unread: [],
    });
    expect(world.asked()).toHaveLength(4);
  });

  it('gives no reason for one that is still being read', async () => {
    const slow = new Owed<ListedEntry[]>();
    const world = await openWorld([rfc(), w3c({ load: (io) => slow.for(io) })]);
    const stored = world.stored('ietf-rfc');
    const call = resolve(world, 'Extensible Markup');
    await Promise.all([slow.asked, stored]);
    world.clock.pass(15 * SECOND);
    const answer = await call;
    expect(answer.outcome).toBe('unavailable');
    expect(answer.unread).toStrictEqual([{ what: 'list', body: 'w3c' }]);
    slow.give([listed('w3c', 'w3c-xml', { title: 'Extensible Markup' })]);
    await world.clock.idle();
    expect(await resolve(world, 'Extensible Markup')).toMatchObject({
      outcome: 'found',
      entries: [{ id: 'w3c-xml' }],
      unread: [],
    });
  });

  it('answers from the RFC index alone when only the numbers never issued are missing', async () => {
    const world = await openWorld([rfc(), { ...neverIssued(), load: refuse }]);
    for (const reference of ['RFC 99999', 'RFC 26']) {
      expect(await resolve(world, reference)).toMatchObject({
        outcome: 'not_found',
        highestRfc: 3,
        unread: [],
      });
    }
    expect(world.asked()).toEqual(['list ietf-rfc', 'list ietf-never-issued']);

    const without = await openWorld([rfc({ load: refuse }), neverIssued('RFC26')]);
    const answer = await resolve(without, 'RFC 99999');
    expect(answer).toMatchObject({ outcome: 'unavailable', body: 'IETF' });
    expect(answer.unread).toHaveLength(1);
    expect(answer.unread[0]).toMatchObject({ what: 'list', body: 'ietf' });
  });

  it('rejects with the caller’s own reason when it cancels', async () => {
    const slow = new Owed<ListedEntry[]>();
    const world = await openWorld([rfc(), w3c({ load: (io) => slow.for(io) })]);
    const one = caller(world.clock);
    const call = resolve(world, 'Extensible Markup', one);
    await slow.asked;
    const reason = one.cancel();
    await expect(call).rejects.toBe(reason);
    slow.give([]);
    await world.clock.idle();
  });
});

describe('resolve() asks the publisher’s own page for a document that no list has', () => {
  const OLD = listed('nist', 'FIPS186-4', {
    published: '2013-07-19',
    series: 'FIPS186',
    status: 'Withdrawn',
    version: '4',
  });
  const nist = (detail: NonNullable<Publisher['detail']>) =>
    publisher(
      'nist',
      'nist',
      [listed('nist', 'FIPS186-5', { series: 'FIPS186', seriesDefault: true, version: '5' })],
      { detail, refreshHours: 168 },
    );

  it('stores what it finds, and answers from that', async () => {
    const world = await openWorld([nist(async () => OLD)]);
    const answer = await resolve(world, 'FIPS 186-4');
    expect(answer).toMatchObject({
      outcome: 'found',
      entries: [
        { id: 'FIPS186-4', detailReadAt: at(0), currency: { isCurrent: false, checkedAt: at(0) } },
      ],
      unread: [],
    });
    expect(await resolve(world, 'FIPS 186-4')).toMatchObject({ outcome: 'found' });
    expect(world.asked()).toEqual(['list nist', 'page FIPS186-4']);
    // It is no part of the list.
    expect(world.catalog.documentCounts()).toEqual(new Map([['nist', 1]]));
  });

  it('takes a page that isn’t there for “not found”', async () => {
    const world = await openWorld([nist(async () => undefined)]);
    expect(await resolve(world, 'FIPS 186-4')).toMatchObject({
      outcome: 'not_found',
      near: [{ id: 'FIPS186-5' }],
      unread: [],
    });
  });

  it('says that a page can’t be read, and asks again the next time', async () => {
    let isDown = true;
    const world = await openWorld([nist(async () => (isDown ? refuse() : OLD))]);
    const answer = await resolve(world, 'FIPS 186-4');
    expect(answer).toMatchObject({
      outcome: 'unavailable',
      body: 'NIST',
      near: [{ id: 'FIPS186-5' }],
    });
    expect(answer.unread).toHaveLength(1);
    expect(answer.unread[0]).toMatchObject({
      what: 'page',
      body: 'nist',
      error: { data: { reason: 'source_unavailable', body: 'nist' } },
    });
    isDown = false;
    expect(await resolve(world, 'FIPS 186-4')).toMatchObject({ outcome: 'found' });
  });

  it('gives no reason when the time runs out, and lets the page arrive', async () => {
    const slow = new Owed<ListedEntry>();
    const world = await openWorld([nist((_, io) => slow.for(io))]);
    const call = resolve(world, 'FIPS 186-4');
    await slow.asked;
    // It waits for as long as the call has, since there is nothing else to say.
    world.clock.pass(45 * SECOND - 1);
    expect(await isSettled(call)).toBe(false);
    world.clock.pass(1);
    const answer = await call;
    expect(answer.outcome).toBe('unavailable');
    expect(answer.unread).toStrictEqual([{ what: 'page', body: 'nist' }]);
    slow.give(OLD);
    await world.clock.idle();
    expect(await resolve(world, 'FIPS 186-4')).toMatchObject({ outcome: 'found' });
    expect(world.times('page FIPS186-4')).toBe(1);
  });
});

describe('resolve() with a version', () => {
  const REVISIONS = [version('05', '2026-05-01', true), version('03', '2025-11-02')];

  it('finds it in the publisher’s record', async () => {
    const world = await openWorld([rfc(), drafts({ versions: async () => REVISIONS })]);
    expect(await resolve(world, 'draft-ietf-foo-03')).toMatchObject({
      outcome: 'found',
      entries: [{ id: 'draft-ietf-foo' }],
      version: REVISIONS[1],
      unread: [],
    });
    // The list itself has the latest one.
    const latest = await resolve(world, 'draft-ietf-foo-05');
    expect(latest).toMatchObject({ outcome: 'found' });
    expect(latest).not.toHaveProperty('version');
    expect(world.asked()).toEqual(['list ietf-draft', 'versions draft-ietf-foo']);
  });

  it('gives those there are when it isn’t one of them', async () => {
    const world = await openWorld([drafts({ versions: async () => REVISIONS })]);
    const answer = await resolve(world, 'draft-ietf-foo-04');
    expect(answer).toMatchObject({
      outcome: 'not_found',
      missingVersion: '04',
      near: [{ id: 'draft-ietf-foo' }],
      unread: [],
    });
    expect(answer).toHaveProperty('versions', REVISIONS);
  });

  it('doesn’t take a record it couldn’t read for an empty one', async () => {
    const world = await openWorld([drafts({ versions: refuse })]);
    const answer = await resolve(world, 'draft-ietf-foo-04');
    expect(answer).toMatchObject({
      outcome: 'unavailable',
      body: 'IETF',
      missingVersion: '04',
      near: [{ id: 'draft-ietf-foo' }],
    });
    expect(answer).not.toHaveProperty('versions');
    expect(answer.unread).toHaveLength(1);
    expect(answer.unread[0]).toMatchObject({
      what: 'versions',
      body: 'ietf',
      error: { data: { reason: 'source_unavailable', body: 'ietf' } },
    });
  });

  const commit = (start: string) => version(start.padEnd(40, '0'));
  const snapshot = (id: string) => `https://url.spec.whatwg.org/commit-snapshots/${id}/`;

  it('finds a commit by its beginning when only one has it', async () => {
    const commits = [commit('abcdef01'), commit('abcdef02'), commit('1234567')];
    const world = await openWorld([whatwg({ versions: async () => commits })]);
    expect(await resolve(world, snapshot('1234567'))).toMatchObject({
      outcome: 'found',
      version: commits[2],
    });
    expect(await resolve(world, snapshot('ABCDEF02'))).toMatchObject({
      outcome: 'found',
      version: commits[1],
    });
    expect(await resolve(world, snapshot('abcdef0'))).toMatchObject({
      outcome: 'not_found',
      missingVersion: 'abcdef0',
    });
  });

  it('leaves a commit to be read when the publisher lists only some', async () => {
    const world = await openWorld([
      whatwg({ versions: async () => [commit('1234567')], versionAt: async () => undefined }),
    ]);
    expect(await resolve(world, snapshot('abcdef0'))).toMatchObject({
      outcome: 'found',
      version: { version: 'abcdef0', url: URL_STANDARD.url, isLatest: false },
    });
  });

  it('finds the text of a day', async () => {
    const asked = commit('1234567');
    const world = await openWorld([
      whatwg({ versionAt: async (_, date) => (date >= '2012-01-01' ? asked : undefined) }),
    ]);
    expect(await resolve(world, 'URL Standard @2024-05-01')).toMatchObject({
      outcome: 'found',
      version: asked,
    });
    expect(world.asked()).toEqual(['list whatwg', 'date whatwg-url 2024-05-01']);
    expect(await resolve(world, 'URL Standard @2011-12-31')).toMatchObject({
      outcome: 'not_found',
      missingVersion: '2011-12-31',
      versions: [],
      unread: [],
    });
  });

  it('hands on a version that only the text can show', async () => {
    const world = await openWorld([
      publisher('nist', 'nist', [
        listed('nist', 'SP800-53r5', { series: 'SP800-53', seriesDefault: true, version: '5' }),
      ]),
    ]);
    const answer = await resolve(world, 'SP 800-53 Rev. 5.2.0');
    expect(answer).toMatchObject({ outcome: 'found', textVersion: '5.2.0' });
    expect(answer).not.toHaveProperty('version');
  });
});

describe('detail()', () => {
  const LISTED = listed('nist', 'SP800-1', { published: '2020-01', title: 'As listed' });
  const PAGE = { ...LISTED, abstract: 'From its page.', published: '2020-01-15' };

  /** NIST’s list, which gives `copies[0]` first and the last one from then on, and its pages. */
  const nist = (detail: NonNullable<Publisher['detail']>, ...copies: ListedEntry[][]) =>
    publisher('nist', 'nist', [], {
      detail,
      load: (_, { times }) => copies[Math.min(times, copies.length) - 1] ?? [LISTED],
    });
  const detail = (world: World, who = caller(world.clock), waitMs?: number) =>
    world.catalog.detail(world.entry('SP800-1'), who.scope, waitMs);

  it('completes the entry, and reads the page again after the list’s interval', async () => {
    const world = await stocked(
      nist(async () => ({ ...PAGE, title: `Read at ${world.clock.now()}` })),
    );
    const first = await detail(world);
    expect(first).toMatchObject({
      isChecked: true,
      entry: { abstract: 'From its page.', published: '2020-01-15', detailReadAt: at(0) },
    });
    world.clock.pass(DAY - 1);
    expect(await detail(world)).toEqual(first);
    expect(world.times('page SP800-1')).toBe(1);
    world.clock.pass(1);
    expect(await detail(world)).toMatchObject({ entry: { detailReadAt: at(DAY) } });
    expect(world.times('page SP800-1')).toBe(2);
  });

  it('has nothing to ask a publisher without such pages, or for an entry that is gone', async () => {
    const world = await stocked(rfc());
    const entry = world.entry('RFC1');
    const { scope } = caller(world.clock);
    expect(await world.catalog.detail(entry, scope)).toEqual({ entry, isChecked: true });
    const gone = { ...entry, id: 'RFC9' };
    expect(await world.catalog.detail(gone, scope)).toEqual({ entry: gone, isChecked: false });
    expect(world.asked()).toEqual([]);
  });

  it('waits five seconds, says that the page wasn’t checked, and has it the next time', async () => {
    const slow = new Owed<ListedEntry>();
    const world = await stocked(nist((_, io) => slow.for(io)));
    const call = detail(world);
    await slow.asked;
    world.clock.pass(5 * SECOND - 1);
    expect(await isSettled(call)).toBe(false);
    world.clock.pass(1);
    const late = await call;
    expect(late).toStrictEqual({ entry: world.entry('SP800-1'), isChecked: false });
    expect(late.entry.title).toBe('As listed');
    expect(late.entry).not.toHaveProperty('detailReadAt');
    slow.give(PAGE);
    await world.clock.idle();
    expect(await detail(world)).toMatchObject({
      isChecked: true,
      entry: { published: '2020-01-15' },
    });
    expect(world.asked()).toEqual(['page SP800-1']);
  });

  it('waits as long as it is told to, but no longer than the call has', async () => {
    const slow = new Owed<ListedEntry>();
    const world = await stocked(nist((_, io) => slow.for(io)));
    const patient = detail(
      world,
      caller(world.clock, { ms: 30 * SECOND }),
      Number.POSITIVE_INFINITY,
    );
    await slow.asked;
    world.clock.pass(30 * SECOND - 1);
    expect(await isSettled(patient)).toBe(false);
    world.clock.pass(1);
    expect(await patient).toMatchObject({ isChecked: false });
    slow.give(PAGE);
    await world.clock.idle();
  });

  it('gives the stored entry with the reason when the page can’t be read', async () => {
    const world = await stocked(nist(refuse));
    const answer = await detail(world);
    expect(answer).toMatchObject({
      isChecked: false,
      entry: { title: 'As listed' },
      error: { data: { reason: 'source_unavailable', body: 'nist' } },
    });
    // It isn't remembered as an answer.
    await detail(world);
    expect(world.times('page SP800-1')).toBe(2);
  });

  it('gives what the page says although it could not be stored, which the log has', async () => {
    const world = await stocked(nist(async () => PAGE));
    const log = watchLog();
    world.database.prepare('PRAGMA query_only = 1').get();
    const answer = await detail(world);
    expect(answer).toStrictEqual({
      entry: {
        ...world.entry('SP800-1'),
        abstract: 'From its page.',
        detailReadAt: at(0),
        published: '2020-01-15',
      },
      isChecked: true,
    });
    expect(world.entry('SP800-1')).not.toHaveProperty('abstract');
    expect(log).toEqual([
      'warning: The page of SP800-1 was read and could not be stored: The local database could not be used.',
    ]);
    // Once it can be, it is.
    world.database.prepare('PRAGMA query_only = 0').get();
    await detail(world);
    expect(world.entry('SP800-1').abstract).toBe('From its page.');
  });

  it('doesn’t take a mistake made while storing the page for trouble with the store', async () => {
    const world = await stocked(nist(async () => PAGE));
    const log = watchLog();
    const mistake = new TypeError('x is not a function');
    vi.spyOn(world.entries, 'putDetail').mockImplementationOnce(() => {
      throw mistake;
    });
    expect(await detail(world)).toMatchObject({ isChecked: false, error: mistake });
    expect(log).toEqual(['error: The page of SP800-1 could not be read: x is not a function']);
  });

  it('logs a status that the server doesn’t know once, however often the page has it', async () => {
    const world = await stocked(nist(async () => ({ ...PAGE, status: 'Mysterious' })));
    const log = watchLog();
    await detail(world);
    world.clock.pass(DAY);
    await detail(world);
    expect(world.times('page SP800-1')).toBe(2);
    expect(log).toEqual([
      'error: "Mysterious" is not a status this server knows, so documents of NIST that have it are shown without saying whether they are current.',
    ]);
  });

  it('says that a page that isn’t there wasn’t checked, without an error', async () => {
    const world = await stocked(nist(async () => undefined));
    expect(await detail(world)).toStrictEqual({
      entry: world.entry('SP800-1'),
      isChecked: false,
      isGone: true,
    });
  });

  it('is one request for two callers, which ends when both have cancelled', async () => {
    const slow = new Owed<ListedEntry>();
    const world = await stocked(nist((_, io) => slow.for(io)));
    const [one, two] = [caller(world.clock), caller(world.clock)];
    const calls = [detail(world, one), detail(world, two)];
    await slow.asked;
    const first = one.cancel();
    await expect(calls[0]).rejects.toBe(first);
    expect(slow.signal?.aborted).toBe(false);
    const second = two.cancel();
    await expect(calls[1]).rejects.toBe(second);
    expect(slow.signal?.reason).toBe(second);
    await until(() => world.clock.timers === 0);
    expect(world.asked()).toEqual(['page SP800-1']);
    expect(world.entry('SP800-1')).not.toHaveProperty('detailReadAt');
  });

  it('ends with the server', async () => {
    const slow = new Owed<ListedEntry>();
    const world = await stocked(nist((_, io) => slow.for(io)));
    const call = detail(world);
    await slow.asked;
    const closed = world.close();
    await expect(call).rejects.toMatchObject({ code: JsonRpcErrorCode.RequestCancelled });
    await closed;
    expect(slow.signal?.reason).toMatchObject({ code: JsonRpcErrorCode.RequestCancelled });
  });

  it('keeps what the page said through a refresh, but not where the list itself has changed', async () => {
    const changed = { ...LISTED, title: 'Listed anew' };
    const world = await stocked(nist(async () => PAGE, [LISTED], [changed], [changed]));
    await detail(world);
    world.clock.pass(DAY);
    const stored = world.stored('nist');
    await world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
    await stored;
    expect(world.entry('SP800-1')).toMatchObject({
      abstract: 'From its page.',
      detailReadAt: at(0),
      published: '2020-01-15',
      title: 'Listed anew',
    });
  });

  it('keeps an entry that leaves its list when its page was read, and no other', async () => {
    const other = listed('nist', 'SP800-2');
    const rest = numbered('nist', 'SP800-10', 20);
    const world = await stocked(nist(async () => PAGE, [LISTED, other, ...rest], rest));
    await detail(world);
    world.clock.pass(DAY);
    const stored = world.stored('nist');
    await world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
    await stored;
    expect(world.catalog.entry('SP800-2')).toBeUndefined();
    // Its page is now the only thing that vouches for it.
    expect(world.entry('SP800-1')).toMatchObject({
      title: 'As listed',
      currency: { checkedAt: at(0) },
    });
    expect(world.entry('SP800-101').currency.checkedAt).toBe(at(DAY));
    expect(world.catalog.documentCounts()).toEqual(new Map([['nist', 20]]));
  });

  it('doesn’t undo what the list changed while the page was being read', async () => {
    const slow = new Owed<ListedEntry>();
    const world = await stocked(
      nist(
        (_, io) => slow.for(io),
        [LISTED],
        [{ ...LISTED, status: 'Withdrawn', title: 'Listed anew' }],
      ),
    );
    world.clock.pass(DAY);
    const call = detail(world);
    await slow.asked;
    const stored = world.stored('nist');
    await world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
    await stored;
    slow.give(PAGE);
    expect((await call).entry).toMatchObject({
      abstract: 'From its page.',
      currency: { status: 'Withdrawn', isCurrent: false },
      title: 'Listed anew',
    });
  });

  it('gives way to another process that has read the page later', async () => {
    const [clock, folder] = [new FakeClock(), newFolder()];
    const slow = new Owed<void>();
    // It takes the time as the read ends, so only a clock that is behind can bring the older one last.
    const late = await openWorld(
      [
        nist(async (_, io) => {
          await slow.for(io);
          clock.set(clock.now() - MINUTE);
          return { ...PAGE, abstract: 'Older.' };
        }),
      ],
      { clock, folder },
    );
    const quick = await openWorld([nist(async () => ({ ...PAGE, abstract: 'Newer.' }))], {
      clock,
      folder,
    });
    await late.catalog.load({ gives: 'entries' }, caller(clock).scope);
    const call = detail(late);
    await slow.asked;
    expect((await detail(quick)).entry.abstract).toBe('Newer.');
    slow.give();
    expect(await call).toMatchObject({
      isChecked: true,
      entry: { abstract: 'Newer.', detailReadAt: at(0) },
    });
  });
});

describe('versions()', () => {
  const versions = (world: World, id: string, who = caller(world.clock)) =>
    world.catalog.versions(world.entry(id), who.scope);

  it('is the one text of an entry whose publisher keeps no others', async () => {
    const { published: _, textUrl: __, ...bare } = listed('ietf', 'RFC3');
    const world = await stocked(
      publisher('ietf-rfc', 'ietf', [
        listed('ietf', 'RFC1'),
        listed('ietf', 'RFC2', { version: '2nd' }),
        bare,
      ]),
    );
    expect(await versions(world, 'RFC1')).toEqual({
      state: 'read',
      isPartial: false,
      versions: [
        {
          isLatest: true,
          published: '2020-01-01',
          status: 'Proposed Standard',
          textUrl: 'https://ietf.test/RFC1',
          url: 'https://ietf.test/RFC1',
          version: '2020-01-01',
        },
      ],
    });
    expect(await versions(world, 'RFC2')).toMatchObject({ versions: [{ version: '2nd' }] });
    expect(await versions(world, 'RFC3')).toEqual({
      state: 'read',
      isPartial: false,
      versions: [],
    });
  });

  it('says when a publisher has more than it lists', async () => {
    const all = [version('b', '2024-02-02', true), version('a', '2023-01-01')];
    const world = await stocked(
      whatwg({ versions: async () => all, versionAt: async () => undefined }),
      drafts({ versions: async () => all }),
    );
    expect(await versions(world, 'whatwg-url')).toEqual({
      state: 'read',
      isPartial: true,
      versions: all,
    });
    expect(await versions(world, 'draft-ietf-foo')).toEqual({
      state: 'read',
      isPartial: false,
      versions: all,
    });
  });

  it('is one request for two callers, and another for the next', async () => {
    const slow = new Owed<DocumentVersion[]>();
    const world = await stocked(drafts({ versions: (_, io) => slow.for(io) }));
    const both = [versions(world, 'draft-ietf-foo'), versions(world, 'draft-ietf-foo')];
    await slow.asked;
    slow.give([version('05')]);
    const [first, second] = await Promise.all(both);
    expect(first).toEqual({ state: 'read', isPartial: false, versions: [version('05')] });
    expect(second).toEqual(first);
    await versions(world, 'draft-ietf-foo');
    expect(world.asked()).toEqual(Array(2).fill('versions draft-ietf-foo'));
  });

  it('is unread, and never empty, when the record can’t be read or doesn’t come', async () => {
    const slow = new Owed<DocumentVersion[]>();
    const world = await stocked(
      drafts({ versions: refuse }),
      whatwg({ versions: (_, io) => slow.for(io) }),
    );
    const failed = await versions(world, 'draft-ietf-foo');
    expect(failed).toMatchObject({
      state: 'unread',
      error: { data: { reason: 'source_unavailable', body: 'ietf' } },
    });
    expect(failed).not.toHaveProperty('versions');
    const call = versions(world, 'whatwg-url');
    await slow.asked;
    world.clock.pass(45 * SECOND);
    expect(await call).toStrictEqual({ state: 'unread' });
    // It goes on for two minutes in all, and no longer.
    world.clock.pass(75 * SECOND - 1);
    expect(slow.signal?.aborted).toBe(false);
    world.clock.pass(1);
    expect(slow.signal?.reason).toMatchObject({ name: 'TimeoutError' });
  });

  it('rejects for a caller who cancels and for the server’s stop, and for nothing else', async () => {
    const slow = new Owed<DocumentVersion[]>();
    const world = await stocked(drafts({ versions: (_, io) => slow.for(io) }));
    const one = caller(world.clock);
    const left = versions(world, 'draft-ietf-foo', one);
    const waiting = versions(world, 'draft-ietf-foo');
    await slow.asked;
    const reason = one.cancel();
    await expect(left).rejects.toBe(reason);
    expect(slow.signal?.aborted).toBe(false);
    const closed = world.close();
    await expect(waiting).rejects.toMatchObject({ code: JsonRpcErrorCode.RequestCancelled });
    await closed;
    expect(slow.signal?.aborted).toBe(true);
  });
});

describe('versionOn()', () => {
  const ALL = [
    version('undated'),
    version('3', '2024-05-01', true),
    version('2', '2023-06-15'),
    version('1', '2020-01-10'),
  ];
  const on = (world: World, id: string, date: string, who = caller(world.clock)) =>
    world.catalog.versionOn(world.entry(id), date, who.scope);

  it.each([
    ['the day itself', '2023-06-15', '2'],
    ['the day before', '2023-06-14', '1'],
    ['between two', '2024-04-30', '2'],
    ['after the last', '2026-12-24', '3'],
    ['the first day', '2020-01-10', '1'],
  ])('is the version in force on a day: %s', async (_, date, name) => {
    const world = await stocked(drafts({ versions: async () => ALL }));
    expect(await on(world, 'draft-ietf-foo', date)).toEqual({
      state: 'read',
      version: ALL.find((each) => each.version === name),
    });
  });

  it('is none before the first, with those there are', async () => {
    const world = await stocked(drafts({ versions: async () => ALL }));
    expect(await on(world, 'draft-ietf-foo', '2020-01-09')).toEqual({
      state: 'none',
      versions: ALL,
    });
  });

  it('is unread when the record can’t be read', async () => {
    const world = await stocked(drafts({ versions: refuse }));
    expect(await on(world, 'draft-ietf-foo', '2023-06-15')).toMatchObject({
      state: 'unread',
      error: { data: { body: 'ietf' } },
    });
  });

  it('asks a publisher with a version for every change about the day, each day by itself', async () => {
    const slow = new Owed<DocumentVersion | undefined>();
    const world = await stocked(
      whatwg({
        versions: async () => ALL,
        versionAt: (_, date, io) => {
          if (date === '2024-01-01') return slow.for(io);
          return date === '2024-01-02' ? refuse() : Promise.resolve(undefined);
        },
      }),
    );
    const [first, second] = [
      on(world, 'whatwg-url', '2024-01-01'),
      on(world, 'whatwg-url', '2024-01-01'),
    ];
    await slow.asked;
    expect(await on(world, 'whatwg-url', '2000-01-01')).toEqual({ state: 'none', versions: [] });
    expect(await on(world, 'whatwg-url', '2024-01-02')).toMatchObject({
      state: 'unread',
      error: { data: { reason: 'source_unavailable', body: 'whatwg' } },
    });
    slow.give(version('abc'));
    expect(await Promise.all([first, second])).toEqual(
      Array(2).fill({ state: 'read', version: version('abc') }),
    );
    expect(world.asked()).toEqual([
      'date whatwg-url 2024-01-01',
      'date whatwg-url 2000-01-01',
      'date whatwg-url 2024-01-02',
    ]);
  });

  it('is unread without an error when the time runs out, and ends with the server', async () => {
    const slow = new Owed<DocumentVersion | undefined>();
    const world = await stocked(whatwg({ versionAt: (_, __, io) => slow.for(io) }));
    const call = on(world, 'whatwg-url', '2024-01-01');
    await slow.asked;
    world.clock.pass(45 * SECOND);
    expect(await call).toStrictEqual({ state: 'unread' });
    expect(slow.signal?.aborted).toBe(false);
    await world.close();
    expect(slow.signal?.reason).toMatchObject({ code: JsonRpcErrorCode.RequestCancelled });
  });
});

describe('statedChanges()', () => {
  const change = { title: '1.2', text: 'Corrected.', url: 'https://changes.test/1' };
  const texts = ['1', '2', '3'].map((name) =>
    textOf({ id: 'RFC1', version: name }, at(0), { isLatest: name === '3' }),
  );
  const ask = (world: World, older = 0, newer = 1, who = caller(world.clock)) => {
    const [from, to] = [texts[older], texts[newer]];
    if (!from || !to) throw new Error('No such text.');
    return world.catalog.statedChanges(world.entry('RFC1'), from, to, who.scope);
  };

  it('is an empty list where the publisher keeps none', async () => {
    const world = await stocked(rfc());
    expect(await ask(world)).toEqual({ state: 'read', changes: [] });
  });

  it('is what the publisher says, with the address of the rest', async () => {
    const more = 'https://changes.test/all';
    const world = await stocked(rfc({ statedChanges: async () => ({ changes: [change], more }) }));
    expect(await ask(world)).toEqual({ state: 'read', changes: [change], more });
  });

  it('is asked for once by callers who compare the same two texts', async () => {
    const slow = new Owed<{ changes: (typeof change)[] }>();
    const world = await stocked(rfc({ statedChanges: (_, __, io) => slow.for(io) }));
    const calls = [ask(world), ask(world), ask(world, 1, 2), ask(world, 0, 2)];
    await slow.asked;
    slow.give({ changes: [change] });
    expect(await Promise.all(calls)).toEqual(Array(4).fill({ state: 'read', changes: [change] }));
    expect(world.asked()).toEqual(Array(3).fill('changes RFC1'));
  });

  it('is unread, and never empty, when it can’t be read or doesn’t come', async () => {
    const slow = new Owed<{ changes: (typeof change)[] }>();
    let isDown = true;
    const world = await stocked(
      rfc({ statedChanges: (_, __, io) => (isDown ? refuse() : slow.for(io)) }),
    );
    expect(await ask(world)).toMatchObject({
      state: 'unread',
      error: { data: { reason: 'source_unavailable', body: 'ietf' } },
    });
    isDown = false;
    const one = caller(world.clock);
    const [left, late] = [ask(world, 0, 1, one), ask(world)];
    await slow.asked;
    const reason = one.cancel();
    await expect(left).rejects.toBe(reason);
    world.clock.pass(45 * SECOND);
    expect(await late).toStrictEqual({ state: 'unread' });
    slow.give({ changes: [] });
    await world.clock.idle();
  });
});

describe('what the store has', () => {
  it('is counted by publisher and found by row number, and nothing is loaded for it', async () => {
    const world = await openWorld([rfc(), w3c(), whatwg()]);
    expect(world.catalog.documentCounts()).toEqual(new Map());
    expect(world.catalog.entry('RFC1')).toBeUndefined();
    expect(world.catalog.sourceOf('RFC1')).toBeUndefined();
    await world.catalog.load(
      { gives: 'entries', bodies: ['ietf', 'w3c'] },
      caller(world.clock).scope,
    );
    expect(world.catalog.documentCounts()).toEqual(
      new Map([
        ['ietf', 3],
        ['w3c', 1],
      ]),
    );
    const row = world.entries.byId('RFC2')?.rowid ?? 0;
    expect([...world.catalog.entries([row, 999])]).toEqual([[row, world.entry('RFC2')]]);
    expect(world.catalog.sourceOf('rfc1')?.refreshMs).toBe(DAY);
    expect(world.catalog.lists(['w3c', 'whatwg']).map(({ list }) => list)).toEqual([
      'w3c',
      'whatwg',
    ]);
    expect(world.asked()).toEqual(['list ietf-rfc', 'list w3c']);
  });

  it('has the errata of a document once their list was read', async () => {
    const erratum = (id: string, entryId: string): Erratum => ({
      id,
      entryId,
      sections: [],
      status: 'verified',
      url: `https://errata.test/${id}`,
    });
    const [first, second] = [erratum('7', 'RFC1'), erratum('3', 'RFC1')];
    const world = await stocked(rfc(), {
      id: 'ietf-errata',
      bodies: ['ietf'],
      gives: ['errata'],
      needs: ['ietf-rfc'],
      load: () => ({
        state: 'loaded',
        stamp: { readAt: at(0) },
        entries: [],
        errata: [first, erratum('9', 'RFC2'), second],
      }),
    });
    expect(world.catalog.errata('RFC1')).toEqual([]);
    expect(world.asked()).toEqual([]);
    await world.catalog.load({ gives: 'errata' }, caller(world.clock).scope);
    expect(world.catalog.errata('rfc1')).toEqual([first, second]);
    expect(world.catalog.errata('RFC3')).toEqual([]);
    expect(world.catalog.errata('RFC99')).toEqual([]);
  });

  it('follows another list as it is now for the standing of a document', async () => {
    const old = listed('ietf', 'RFC1', { supersededBy: ['RFC2'] });
    const world = await openWorld([
      publisher('ietf-rfc', 'ietf', [], {
        load: (_, { times }) => [
          old,
          listed('ietf', 'RFC2', times === 1 ? {} : { supersededBy: ['RFC3'] }),
          listed('ietf', 'RFC3', { title: 'The third' }),
        ],
      }),
    ]);
    await world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
    expect(world.entry('RFC1').currency).toMatchObject({
      checkedAt: at(0),
      isCurrent: false,
      supersededBy: [{ document: 'RFC2' }],
    });
    world.clock.pass(DAY);
    const stored = world.stored('ietf-rfc');
    await world.catalog.load({ gives: 'entries' }, caller(world.clock).scope);
    await stored;
    expect(world.entry('RFC1').currency).toMatchObject({
      checkedAt: at(DAY),
      supersededBy: [{ document: 'RFC3', title: 'The third', via: ['RFC2'] }],
    });
  });
});
