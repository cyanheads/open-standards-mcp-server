/**
 * @fileoverview The publishers' lists as rows: what is read back, what a new copy changes and what it leaves alone, and what is known of a list that could not be read.
 * @module tests/services/store/catalog-store.test
 */

import { beforeEach, describe, expect, it } from 'vitest';
import type { Erratum } from '../../../src/domain/model.js';
import type {
  ListedEntry,
  ListId,
  ListLoad,
} from '../../../src/services/sources/source-adapter.js';
import {
  CatalogStore,
  type EntryFacts,
  type ListChange,
} from '../../../src/services/store/catalog-store.js';
import type { Database } from '../../../src/services/store/database.js';
import { watchLog } from '../index/fill-world.js';
import { checkIndexes, everything, openFile, rowsWith, rowsWritten } from './store-file.js';

type Loaded = Extract<ListLoad, { state: 'loaded' }>;

const READ_AT = '2026-12-24T12:00:00.000Z';
const LATER = '2026-12-25T12:00:00.000Z';

const TIERS = { Current: 1, Adopted: 2, Old: 3, Draft: 4 } as const;
const isStatus = (status: string): status is keyof typeof TIERS => Object.hasOwn(TIERS, status);

/** Facts that follow from the entry's own fields in the plainest way, so that a test sets each of them by hand. */
function facts(entry: ListedEntry): EntryFacts {
  const { aliases, status, textUrl, title, url, version } = entry;
  return {
    ...(status !== 'Draft' && { isCurrent: status === 'Current' }),
    ...(status !== 'Old' && { isDraft: status === 'Draft' }),
    keys: [title, ...aliases].map((name) => name.toLowerCase()),
    tier: isStatus(status) ? TIERS[status] : 4,
    urls: [
      { url, ...(version !== undefined && { version }) },
      ...(textUrl === undefined ? [] : [{ url: textUrl }]),
    ],
  };
}

const entry = (id: string, more: Partial<ListedEntry> = {}): ListedEntry => ({
  id,
  aliases: [],
  body: 'ietf',
  indexable: true,
  status: 'Current',
  title: `Title of ${id}`,
  url: `example.org/${id}`,
  ...more,
});
const erratum = (id: string, entryId: string, more: Partial<Erratum> = {}): Erratum => ({
  id,
  entryId,
  sections: [],
  status: 'verified',
  url: `https://example.org/errata/${id}`,
  ...more,
});

let database: Database;
let store: CatalogStore;
beforeEach(async () => {
  database = await openFile();
  store = new CatalogStore(database, facts);
});

/** Puts a new copy of a list in place, and checks that the index still holds what the table does. */
async function put(
  list: ListId,
  entries: readonly ListedEntry[],
  more: Partial<Loaded> = {},
): Promise<ListChange> {
  const load: Loaded = {
    state: 'loaded',
    stamp: { readAt: READ_AT },
    entries: [...entries],
    ...more,
  };
  const prepared = await store.prepareList(load);
  const change = await database.write(() =>
    store.replaceList({ id: list, bodies: ['ietf'] }, prepared),
  );
  checkIndexes(database);
  return change;
}
const readPage = async (list: ListId, page: ListedEntry, at = READ_AT) => {
  const rowid = await database.write(() => store.putDetail(list, page, at));
  checkIndexes(database);
  return rowid;
};

const idsOf = (stored: readonly { entry: ListedEntry }[]) => stored.map(({ entry: { id } }) => id);
const found = (word: string) => rowsWith(database, 'entries_fts', word);

describe('an entry', () => {
  /** Every field an entry can have. */
  const full: Required<ListedEntry> = {
    id: 'w3c-example',
    abstract: 'Two lines,\nand “quotes”, 𝔘nicode, a non-breaking\u00a0space.',
    adopted: true,
    aliases: ['Example', 'EX "1.0"', ''],
    authors: ['Zoë Ångström', "D. O'Brien"],
    body: 'w3c',
    editionInForce: 'w3c-example-2',
    expiresOn: '2027-06-01',
    group: 'example-wg',
    indexable: false,
    keywords: ['naïve', 'a, b'],
    newerInSeries: ['w3c-example-2', 'w3c-example-3'],
    otherUrls: ['https://www.w3.org/TR/example/'],
    pages: [
      { id: 'start', path: 'index.html' },
      { id: 'more', path: 'more/', was: ['old.html', ''] },
    ],
    published: '2026-06',
    publisherNote: 'Not for use.',
    series: 'example',
    seriesDefault: false,
    status: 'Old',
    supersededBy: ['w3c-example-2', { title: 'Another', url: 'https://example.org/another' }],
    textUrl: 'example.org/example/text',
    title: 'An Example',
    updatedBy: [],
    url: 'example.org/example',
    version: '2026-06-01',
    withdrawnOn: '2026-07-01',
  };

  it('comes back as the list gave it, with every field it can have or with the fewest', async () => {
    const bare = entry('RFC1', { status: 'Draft' });
    await put('w3c', [full, bare]);
    expect(store.byId('w3c-example')).toStrictEqual({
      rowid: 1,
      list: 'w3c',
      listed: true,
      isCurrent: false,
      entry: full,
    });
    expect(store.byId('RFC1')).toStrictEqual({
      rowid: 2,
      list: 'w3c',
      listed: true,
      isDraft: true,
      entry: bare,
    });
    // An unchanged copy finds nothing to change in either.
    expect(await put('w3c', [full, bare])).toEqual({
      added: [],
      changed: [],
      removed: [],
      unmatched: [],
    });
  });

  it('is searched by its title, names, abstract, and keywords', async () => {
    await put('w3c', [entry('RFC1'), full]);
    for (const word of ['An Example', 'EX', 'quotes', 'naive'])
      expect(found(word), word).toEqual([2]);
    expect(found('Angstrom')).toEqual([]);
  });
});

describe('a look-up', () => {
  it('by id takes any case, and answers under the id as it was asked for', async () => {
    await put('ietf-draft', [entry('draft-ietf-oauth-v2-1'), entry('RFC9110')]);
    const asked = ['Draft-IETF-OAuth-V2-1', 'rfc9110', 'RFC9110', 'RFC911'];
    const answers = [...store.byIds(asked)].map(([id, { rowid }]) => [id, rowid]);
    expect(answers).toEqual([
      ['Draft-IETF-OAuth-V2-1', 1],
      ['rfc9110', 2],
      ['RFC9110', 2],
    ]);
    expect(store.byId('rfc9110')?.entry.id).toBe('RFC9110');
    expect(store.byId('RFC911')).toBeUndefined();
    expect(
      [...store.byRowids([2, 7])].map(
        ([
          row,
          {
            entry: { id },
          },
        ]) => [row, id],
      ),
    ).toEqual([[2, 'RFC9110']]);
  });

  it('by series gives the newest first', async () => {
    const of = (id: string, published: string | undefined, series: string) =>
      entry(id, { series, ...(published !== undefined && { published }) });
    await put('w3c', [
      of('a', '2018-06-05', 'webauthn'),
      of('b', undefined, 'webauthn'),
      of('c', '2021-04', 'webauthn'),
      of('d', '2021-04-08', 'webauthn'),
      of('e', '2026-01-01', 'webauthn-2'),
    ]);
    expect(idsOf(store.bySeries('WebAuthn'))).toEqual(['d', 'c', 'a', 'b']);
    expect(store.bySeries('web')).toEqual([]);
  });

  it('by a title that two entries share gives both, the current one first', async () => {
    await put('ietf-draft', [
      entry('draft-ietf-httpbis-semantics', { title: 'HTTP Semantics', status: 'Draft' }),
    ]);
    await put('ietf-rfc', [
      entry('RFC7231', { title: 'HTTP Semantics', status: 'Old' }),
      entry('RFC9110', { title: 'HTTP Semantics', aliases: ['http semantics'] }),
      entry('RFC9111', { title: 'HTTP Caching' }),
    ]);
    expect(idsOf(store.byKey('http semantics'))).toEqual([
      'RFC9110',
      'RFC7231',
      'draft-ietf-httpbis-semantics',
    ]);
    expect(store.byKey('http')).toEqual([]);
  });

  it('by address gives the version that the address names', async () => {
    await put('w3c', [
      entry('w3c-a', {
        url: 'example.org/a-20260601',
        version: '2026-06-01',
        textUrl: 'example.org/a',
      }),
    ]);
    expect(store.byUrl('example.org/a-20260601')).toEqual({
      entry: store.byId('w3c-a'),
      version: '2026-06-01',
    });
    expect(store.byUrl('example.org/a')).toStrictEqual({ entry: store.byId('w3c-a') });
    expect(store.byUrl('example.org/')).toBeUndefined();
    const next = { url: 'example.org/a-20260601', version: '2026-06-02', textUrl: 'example.org/a' };
    await put('w3c', [entry('w3c-a', next)]);
    expect(store.byUrl('example.org/a-20260601')?.version).toBe('2026-06-02');
  });

  it('finds the highest number of a kind of id', async () => {
    const ids = ['RFC999', 'RFC10', 'rfc9843', 'RFC-editor', 'RFCX99999', 'BCP240', 'SP 800-53A'];
    await put(
      'ietf-rfc',
      ids.map((id) => entry(id)),
    );
    expect(store.highestNumber('RFC')).toBe(9843);
    expect(store.highestNumber('SP 800-')).toBe(53);
    // `BCP240` begins with `BC`, and no number follows that.
    expect([store.highestNumber('BC'), store.highestNumber('STD')]).toEqual([undefined, undefined]);
  });

  it('knows the numbers that were never given to a document', async () => {
    await put('ietf-never-issued', [], { neverIssued: ['RFC14', 'RFC26', 'rfc26'] });
    expect(['RFC14', 'rfc26', 'RFC2'].map((id) => store.wasNeverIssued(id))).toEqual([
      true,
      true,
      false,
    ]);
    // A list that says nothing about them leaves them as they are.
    await put('ietf-rfc', [entry('RFC1')]);
    expect(store.wasNeverIssued('RFC14')).toBe(true);
    await put('ietf-never-issued', [], { neverIssued: ['RFC26'] });
    expect(store.wasNeverIssued('RFC14')).toBe(false);
  });

  it('counts what the lists name', async () => {
    await put('ietf-rfc', [entry('RFC1'), entry('RFC2')]);
    await put('w3c', [entry('w3c-a', { body: 'w3c' })]);
    await readPage('ietf-rfc', entry('draft-a'));
    expect([store.count('ietf-rfc'), store.count('w3c'), store.count('ecma')]).toEqual([2, 1, 0]);
    expect(store.countByBody()).toEqual(
      new Map([
        ['ietf', 2],
        ['w3c', 1],
      ]),
    );
  });
});

describe('a new copy of a list', () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => entry(`RFC${i + 1}`));
  const rows = () => {
    const { lists: _lists, meta: _meta, ...rest } = everything(database);
    return rest;
  };

  it('writes next to nothing when it is the same, in whatever order it comes', async () => {
    await put('ietf-rfc', many(300));
    const before = rows();
    const prepared = await store.prepareList({
      state: 'loaded',
      stamp: { readAt: LATER },
      entries: many(300).reverse(),
    });
    const written = await rowsWritten(database, () =>
      database.write(() => store.replaceList({ id: 'ietf-rfc', bodies: ['ietf'] }, prepared)),
    );
    // The list's own row, and the count of row numbers given out.
    expect(written).toBeLessThanOrEqual(2);
    expect(rows()).toEqual(before);
    expect(store.lists().get('ietf-rfc')?.stamp).toEqual({ readAt: LATER });
  });

  it('that differs in one entry changes that one', async () => {
    const list = many(300);
    await put('ietf-rfc', list);
    const before = rows();
    const next = list.with(
      140,
      entry('RFC141', { title: 'Renamed', status: 'Old', url: 'example.org/moved' }),
    );
    const change = await put('ietf-rfc', next);
    expect(change).toEqual({ added: [], changed: [141], removed: [], unmatched: [] });
    const after = rows();
    const changedIn = (table: string) =>
      after[table]?.filter((row) => !before[table]?.some((old) => isEqual(old, row)));
    expect(changedIn('entries')).toEqual([
      expect.objectContaining({ rowid: 141, title: 'Renamed', tier: 3, is_current: 0 }),
    ]);
    expect(changedIn('aliases')).toEqual([{ key: 'renamed', entry: 141 }]);
    expect(changedIn('urls')).toEqual([{ url: 'example.org/moved', entry: 141, version: null }]);
    expect(Object.values(after).map((table) => table.length)).toEqual(
      Object.values(before).map((table) => table.length),
    );
    expect(found('Renamed')).toEqual([141]);
    expect(found('Title')).toHaveLength(299);
    expect(store.byUrl('example.org/RFC141')).toBeUndefined();
    expect(store.byKey('title of rfc141')).toEqual([]);
  });

  it('that only spells an id another way keeps the entry', async () => {
    await put('ietf-draft', [entry('draft-a'), entry('Draft-B')]);
    expect(await put('ietf-draft', [entry('draft-a'), entry('draft-b')])).toMatchObject({
      added: [],
      changed: [2],
      removed: [],
    });
    expect(store.byId('DRAFT-B')?.entry.id).toBe('draft-b');
  });

  it('takes an entry it lacks away with all that led to it, and never gives its number out again', async () => {
    const groups = [{ id: 'BCP14', members: ['RFC2119', 'RFC8174'] }];
    const errata = [erratum('1', 'RFC2119'), erratum('2', 'RFC8174')];
    const kept = entry('RFC2119');
    const gone = entry('RFC8174', { title: 'Ambiguity' });
    expect(await put('ietf-rfc', [kept, gone], { groups, errata })).toMatchObject({
      added: [1, 2],
    });
    expect(await put('ietf-rfc', [kept], { groups, errata })).toEqual({
      added: [],
      changed: [],
      removed: [2],
      unmatched: ['RFC8174'],
    });
    expect(store.byId('RFC8174')).toBeUndefined();
    expect(store.byRowids([2]).size).toBe(0);
    expect(store.byKey('ambiguity')).toEqual([]);
    expect(store.byUrl(gone.url)).toBeUndefined();
    expect(store.errata(2)).toEqual([]);
    expect(found('Ambiguity')).toEqual([]);
    expect(idsOf(store.inGroup('BCP14'))).toEqual(['RFC2119']);
    const { aliases, urls, groups: members } = rows();
    expect([aliases, urls, members].map((table) => table?.length)).toEqual([1, 1, 1]);

    expect(await put('ietf-rfc', [kept, entry('RFC9999')])).toMatchObject({ added: [3] });
    // The same document is a new row when it comes back.
    expect(await put('ietf-rfc', [kept, entry('RFC9999'), gone])).toMatchObject({ added: [4] });
    expect(found('Ambiguity')).toEqual([4]);
  });

  it('takes an entry over from another list, which then can’t remove it', async () => {
    await put('w3c', [entry('a'), entry('b')]);
    expect(await put('w3c-superseded', [entry('A', { status: 'Old' })])).toEqual({
      added: [],
      changed: [1],
      removed: [],
      unmatched: [],
    });
    expect(await put('w3c', [entry('b')])).toMatchObject({ changed: [], removed: [] });
    expect(store.byId('a')).toMatchObject({ rowid: 1, list: 'w3c-superseded', isCurrent: false });
    expect([store.count('w3c'), store.count('w3c-superseded')]).toEqual([1, 1]);
  });

  it('leaves everything as it was when it can’t be stored', async () => {
    const groups = [{ id: 'BCP14', members: ['RFC1'] }];
    await put('ietf-rfc', [entry('RFC1'), entry('RFC2')], { groups });
    const before = everything(database);
    // The same group twice, which no table takes, after its entries have been written.
    const twice = [groups, groups].flat();
    const failed = put('ietf-rfc', [entry('RFC1', { title: 'New' }), entry('RFC3')], {
      groups: twice,
    });
    await expect(failed).rejects.toThrow(/UNIQUE/);
    expect(everything(database)).toEqual(before);
    checkIndexes(database);
    expect(found('New')).toEqual([]);
    expect(await put('ietf-rfc', [entry('RFC1'), entry('RFC3')], { groups })).toMatchObject({
      added: [3],
    });
  });

  it('is prepared a thousand entries at a time, and not to the end for a server that stops', async () => {
    const cancel = new AbortController();
    const reason = new Error('the server stops');
    let described = 0;
    const counting = new CatalogStore(database, (listed) => {
      described += 1;
      if (described === 1500) cancel.abort(reason);
      return facts(listed);
    });
    const load: Loaded = { state: 'loaded', stamp: { readAt: READ_AT }, entries: many(3500) };
    await expect(counting.prepareList(load, cancel.signal)).rejects.toBe(reason);
    expect(described).toBe(2000);
  });
});

describe('an address that two entries claim', () => {
  const claim = (id: string, status: string) =>
    entry(id, { status, textUrl: 'example.org/latest' });
  const owner = () => store.byUrl('example.org/latest')?.entry.entry.id;

  it.each([
    ['in the order of their standing', ['a', 'b']],
    ['the other way round', ['b', 'a']],
  ])('goes to the more current one, listed %s', async (_, order) => {
    const claims = [claim('a', 'Current'), claim('b', 'Old')];
    await put(
      'w3c',
      order.flatMap((id) => claims.filter((one) => one.id === id)),
    );
    expect(owner()).toBe('a');
    await put('w3c', [claim('a', 'Old'), claim('b', 'Current')]);
    expect(owner()).toBe('b');
  });

  it('stays with the one that came first when they are alike, also when another list has the other', async () => {
    await put('w3c', [claim('a', 'Current'), claim('b', 'Current')]);
    expect(owner()).toBe('a');
    await put('w3c', [{ ...claim('a', 'Current'), title: 'Renamed' }, claim('b', 'Current')]);
    expect(owner()).toBe('a');
    await put('w3c-superseded', [claim('c', 'Current')]);
    expect(owner()).toBe('a');
    await put('w3c-superseded', [claim('c', 'Adopted')]);
    expect(owner()).toBe('a');
  });

  it('passes to the other when the first one goes', async () => {
    await put('w3c', [claim('a', 'Current'), claim('b', 'Current')]);
    await put('w3c', [claim('b', 'Current')]);
    expect(owner()).toBe('b');
  });

  // The address goes to the one entry that still claims it.
  it('passes to the other when the first one no longer claims it', async () => {
    await put('w3c', [claim('a', 'Current'), claim('b', 'Current')]);
    await put('w3c', [entry('a'), claim('b', 'Current')]);
    expect(owner()).toBe('b');
  });

  it('takes the version its owner gives it now, whichever of the two the list left alone', async () => {
    const url = 'example.org/shared';
    const at = (id: string, version: string) => entry(id, { url, version });
    await put('w3c', [at('a', '1.0'), at('b', '2.0')]);
    await put('w3c', [at('a', '1.1'), at('b', '2.0')]);
    expect(store.byUrl(url)).toMatchObject({ entry: { entry: { id: 'a' } }, version: '1.1' });
  });
});

describe('groups and errata', () => {
  it('keep the publisher’s order, and name the ids that no entry has', async () => {
    const list = [entry('RFC8174'), entry('RFC2119'), entry('RFC3')];
    const change = await put('ietf-rfc', list, {
      groups: [
        { id: 'BCP14', members: ['rfc2119', 'RFC7', 'RFC8174'] },
        { id: 'STD1', members: ['RFC7'] },
        { id: 'STD2', members: ['RFC3'] },
      ],
      errata: [erratum('10', 'RFC9'), erratum('11', 'RFC8')],
    });
    expect(change.unmatched).toEqual(['RFC7', 'RFC9', 'RFC8']);
    expect(idsOf(store.inGroup('bcp14'))).toEqual(['RFC2119', 'RFC8174']);
    expect(store.inGroup('STD1')).toEqual([]);
    expect(everything(database).errata).toEqual([]);

    const groups = [{ id: 'BCP14', members: ['RFC8174', 'RFC2119'] }];
    await put('ietf-rfc', list, { groups });
    expect(idsOf(store.inGroup('BCP14'))).toEqual(['RFC8174', 'RFC2119']);
    // A group that the list no longer names is gone.
    expect(store.inGroup('STD2')).toEqual([]);
    // One of another list isn't its business.
    await put('nist', [entry('SP1')], { groups: [{ id: 'SP', members: ['SP1'] }] });
    await put('ietf-rfc', list);
    expect(store.inGroup('BCP14')).toEqual([]);
    expect(idsOf(store.inGroup('SP'))).toEqual(['SP1']);
  });

  it('are read back whole, in the order they were reported, and replaced for the list’s own publishers', async () => {
    const full: Required<Erratum> = {
      id: '9',
      entryId: 'RFC1',
      corrected: 'a\n  b',
      notes: 'Verified by “X”.',
      original: 'a b',
      sections: ['3.1', 'A.2'],
      sectionText: '3.1 and A.2',
      status: 'held',
      submitted: '2020-02-02',
      type: 'Technical',
      url: 'https://example.org/errata/9',
    };
    await put('ietf-rfc', [entry('RFC1'), entry('RFC2')]);
    await put('oasis', [entry('OASIS-1', { body: 'oasis' })]);
    const prepared = await store.prepareList({
      state: 'loaded',
      stamp: { readAt: READ_AT },
      entries: [],
      errata: [erratum('o1', 'OASIS-1')],
    });
    await database.write(() =>
      store.replaceList({ id: 'oasis-errata', bodies: ['oasis'] }, prepared),
    );
    await put('ietf-errata', [], {
      errata: [full, erratum('10', 'rfc1'), erratum('8', 'RFC1'), erratum('7', 'RFC2')],
    });
    expect(store.errata(1)[0]).toStrictEqual(full);
    expect(store.errata(1).map(({ id }) => id)).toEqual(['9', '10', '8']);

    const rejected = { ...full, status: 'rejected' as const };
    await put('ietf-errata', [], { errata: [rejected, erratum('8', 'RFC2')] });
    expect(store.errata(1)).toEqual([rejected]);
    expect(store.errata(2).map(({ id }) => id)).toEqual(['8']);
    expect(everything(database).errata).toContainEqual(
      expect.objectContaining({ id: '9', entry: 1, status: 'rejected' }),
    );
    expect(store.errata(3).map(({ id }) => id)).toEqual(['o1']);
    // A list without errata says nothing about them.
    await put('ietf-rfc', [entry('RFC1'), entry('RFC2')]);
    expect(store.errata(1)).toEqual([rejected]);
  });
});

describe('what a document’s own page said', () => {
  const listed = entry('draft-a', { status: 'Draft', version: '03', expiresOn: '2027-01-01' });
  const page = {
    ...listed,
    abstract: 'Only on the page.',
    expiresOn: '2027-01-15',
    supersededBy: ['RFC9999'],
  };

  it('lies over what the list says, and outlasts a refresh', async () => {
    await put('ietf-draft', [listed]);
    expect(await readPage('ietf-draft', page)).toBe(1);
    const both = { rowid: 1, list: 'ietf-draft', listed: true, detailReadAt: READ_AT, entry: page };
    expect(store.byId('draft-a')).toMatchObject(both);
    expect(found('Only on the page')).toEqual([1]);
    await put('ietf-draft', [listed]);
    expect(store.byId('draft-a')).toStrictEqual({ ...both, isDraft: true });
  });

  // A list that says what it said before has changed nothing, whatever the page added.
  it('is no change of the list, which would have a document that failed tried again', async () => {
    await put('ietf-draft', [listed]);
    await readPage('ietf-draft', page);
    expect(await put('ietf-draft', [listed])).toMatchObject({ changed: [] });
  });

  it('gives way where the list itself has changed, and only there', async () => {
    await put('ietf-draft', [listed]);
    await readPage('ietf-draft', page);
    const { version: _version, ...withoutVersion } = listed;
    const next = { ...withoutVersion, expiresOn: '2027-06-30', group: 'oauth' };
    expect(await put('ietf-draft', [next])).toMatchObject({ changed: [1] });
    const merged = { ...next, abstract: page.abstract, supersededBy: page.supersededBy };
    expect(store.byId('draft-a')?.entry).toStrictEqual(merged);
    // What the list said last is what the next copy is compared with.
    await put('ietf-draft', [{ ...next, expiresOn: '2027-01-01' }]);
    expect(store.byId('draft-a')?.entry.expiresOn).toBe('2027-01-01');
  });

  it('is replaced by a later look at the page, down to what the list says', async () => {
    await put('ietf-draft', [listed]);
    await readPage('ietf-draft', page);
    expect(await readPage('ietf-draft', { ...listed, id: 'DRAFT-A', title: 'New' }, LATER)).toBe(1);
    expect(store.byId('draft-a')).toMatchObject({ detailReadAt: LATER });
    expect(store.byId('draft-a')?.entry).toStrictEqual({ ...listed, id: 'DRAFT-A', title: 'New' });
    expect(found('Only on the page')).toEqual([]);
    expect(store.byKey('new')).toHaveLength(1);
    expect(store.byKey('title of draft-a')).toEqual([]);
  });

  it('keeps an entry that its list drops, and one that no list has', async () => {
    await put('ietf-draft', [listed, entry('draft-b')], { errata: [erratum('1', 'draft-a')] });
    await readPage('ietf-draft', page);
    const onItsPage = { ...entry('draft-c'), abstract: 'Only on the page.' };
    expect(await readPage('ietf-draft', onItsPage)).toBe(3);
    expect(store.byId('draft-c')).toMatchObject({ listed: false, detailReadAt: READ_AT });

    expect(await put('ietf-draft', [entry('draft-b')])).toEqual({
      added: [],
      changed: [1],
      removed: [],
      unmatched: [],
    });
    expect(store.byId('draft-a')).toMatchObject({ rowid: 1, listed: false, entry: page });
    expect(store.byKey('title of draft-a')).toHaveLength(1);
    expect(store.byUrl(listed.url)?.entry.rowid).toBe(1);
    expect(store.errata(1)).toHaveLength(1);
    expect(store.count('ietf-draft')).toBe(1);
    // The next copy without it finds nothing to change.
    expect(await put('ietf-draft', [entry('draft-b')])).toMatchObject({ changed: [], removed: [] });

    expect(await put('ietf-draft', [listed, entry('draft-b'), entry('draft-c')])).toMatchObject({
      added: [],
      changed: [1, 3],
    });
    expect(store.byId('draft-a')).toMatchObject({ rowid: 1, listed: true, entry: page });
    expect(store.byId('draft-c')).toMatchObject({ rowid: 3, listed: true, entry: onItsPage });
    expect(store.count('ietf-draft')).toBe(3);
  });

  // The list has changed the version since it last named the entry, so its new word holds.
  it('gives way to a list that names the entry again with another version', async () => {
    await put('ietf-draft', [listed]);
    await readPage('ietf-draft', page);
    await put('ietf-draft', []);
    await put('ietf-draft', [{ ...listed, version: '04' }]);
    expect(store.byId('draft-a')?.entry).toMatchObject({ version: '04', abstract: page.abstract });
  });

  it('stays with its entry when that moves to another list', async () => {
    await put('w3c', [listed]);
    await readPage('w3c', page);
    await put('w3c-superseded', [listed]);
    await readPage('w3c', page, LATER);
    expect(store.byId('draft-a')).toMatchObject({
      list: 'w3c-superseded',
      listed: true,
      detailReadAt: LATER,
      entry: page,
    });
  });
});

describe('the state of a list', () => {
  const state = () => store.lists().get('ietf-rfc');
  const at = (hour: number) => `2026-12-24T${hour}:00:00.000Z`;
  const fail = (hour: number) =>
    database.write(() => store.failList('ietf-rfc', 'No answer.', at(hour)));
  const refuse = (hour: number) =>
    database.write(() => store.rejectList('ietf-rfc', 'Too few entries.', at(hour)));
  const stamp = { readAt: READ_AT, etag: 'W/"1"', lastModified: 'Thu, 24 Dec 2026 11:00:00 GMT' };
  const clean = { list: 'ietf-rfc', rejected: 0, isRefusal: false };

  it('counts refusals until a copy is taken, and tells a refusal from a failure', async () => {
    expect(state()).toBeUndefined();
    await fail(10);
    const failure = { error: 'No answer.', isRefusal: false };
    const refusal = { error: 'Too few entries.', isRefusal: true };
    expect(state()).toStrictEqual({ ...clean, ...failure, errorAt: at(10) });
    expect(await refuse(11)).toBe(1);
    expect(state()).toStrictEqual({ ...clean, ...refusal, rejected: 1, errorAt: at(11) });
    expect(await refuse(12)).toBe(2);
    expect(state()).toStrictEqual({ ...clean, ...refusal, rejected: 2, errorAt: at(12) });
    await fail(13);
    expect(state()).toStrictEqual({ ...clean, ...failure, rejected: 2, errorAt: at(13) });
    expect(await refuse(14)).toBe(3);
    expect(state()).toMatchObject({ rejected: 3, isRefusal: true });
    await put('ietf-rfc', [entry('RFC1')], { stamp });
    expect(state()).toStrictEqual({ ...clean, stamp });
    expect(await refuse(15)).toBe(1);
  });

  it('keeps the stamp of the stored copy through a failure, and is cleared by a check', async () => {
    await put('ietf-rfc', [entry('RFC1')], { stamp });
    await refuse(13);
    expect(state()).toStrictEqual({
      ...clean,
      rejected: 1,
      isRefusal: true,
      error: 'Too few entries.',
      errorAt: at(13),
      stamp,
    });
    await database.write(() => store.checkList('ietf-rfc', { readAt: LATER }));
    expect(state()).toStrictEqual({ ...clean, stamp: { readAt: LATER } });
    expect(store.count('ietf-rfc')).toBe(1);
  });

  it('has a row for each part that the list names, most useful first', async () => {
    const parts = ['webref/ed/fetch', 'webref/ed/dom', 'webref/ed/url'];
    await put('webref', [], { parts });
    await put('webrefs', []);
    const named = () => store.parts('webref').map(({ list }) => list);
    expect(named()).toEqual(parts);
    expect(store.parts('webref')[0]).toStrictEqual({ ...clean, list: 'webref/ed/fetch' });

    await put('webref/ed/fetch', [], { stamp });
    await put('webref/ed/dom', [], { stamp });
    const define = database.prepare(
      "INSERT INTO definitions (key, term, source, basis, url, origin) VALUES ('node', 'node', 'DOM', 'marked', 'https://dom.spec.whatwg.org/', ?)",
    );
    await database.write(() => {
      define.run('webref/ed/fetch');
      define.run('webref/ed/dom');
    });
    // Reading one part says nothing about the others.
    expect(named()).toEqual(parts);
    await put('webref', [], { parts: ['webref/ed/fetch', 'webref/ed/url', 'webref/ed/svg'] });
    expect(named()).toEqual(['webref/ed/fetch', 'webref/ed/url', 'webref/ed/svg']);
    expect(store.lists().get('webref/ed/fetch')?.stamp).toEqual(stamp);
    expect(everything(database).definitions).toEqual([
      expect.objectContaining({ origin: 'webref/ed/fetch' }),
    ]);
    expect(store.lists().has('webrefs')).toBe(true);
  });
});

function isEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

describe('forward compatibility and unreadable rows', () => {
  it('ignores and strips unknown future JSON keys in every CatalogStore schema', async () => {
    const rich = entry('RFC9110', {
      pages: [{ id: 'p1', path: 'p1.html' }],
      supersededBy: [{ title: 'Future', url: 'https://example.org/future' }],
    });
    await put('ietf-rfc', [rich], {
      errata: [erratum('7138', 'RFC9110', { sections: ['1'] })],
    });
    await readPage('ietf-rfc', { ...rich, abstract: 'From page.' });
    await store.noteVersion('0.2.2', READ_AT);

    await database.write(() => {
      const eRow = database.prepare("SELECT json, detail FROM entries WHERE id = 'RFC9110'").get();
      const eJson = JSON.parse(String(eRow?.json)) as {
        pages: Record<string, unknown>[];
        supersededBy: Record<string, unknown>[];
        [k: string]: unknown;
      };
      eJson.futureEntryKey = 1;
      eJson.pages[0] = { ...eJson.pages[0], futurePageKey: true };
      eJson.supersededBy[0] = { ...eJson.supersededBy[0], futureRelKey: 'x' };
      const detailJson = {
        ...(JSON.parse(String(eRow?.detail)) as Record<string, unknown>),
        futureDetailKey: 2,
      };
      database
        .prepare("UPDATE entries SET json = ?, detail = ? WHERE id = 'RFC9110'")
        .run(JSON.stringify(eJson), JSON.stringify(detailJson));

      const errRow = database.prepare("SELECT json FROM errata WHERE id = '7138'").get();
      const errJson = {
        ...(JSON.parse(String(errRow?.json)) as Record<string, unknown>),
        futureErratumKey: 'extra',
      };
      database.prepare("UPDATE errata SET json = ? WHERE id = '7138'").run(JSON.stringify(errJson));

      const srvRow = database.prepare("SELECT value FROM meta WHERE key = 'server'").get();
      const srvJson = {
        ...(JSON.parse(String(srvRow?.value)) as Record<string, unknown>),
        futureServerKey: true,
      };
      database
        .prepare("UPDATE meta SET value = ? WHERE key = 'server'")
        .run(JSON.stringify(srvJson));
    });

    const log = watchLog();
    expect(store.byId('RFC9110')?.entry).toStrictEqual({ ...rich, abstract: 'From page.' });
    expect(store.byRowids([1]).get(1)?.entry).toStrictEqual({ ...rich, abstract: 'From page.' });
    expect(store.fromList('ietf-rfc')).toStrictEqual([{ ...rich, abstract: 'From page.' }]);
    expect(store.erratum('7138')).toStrictEqual(erratum('7138', 'RFC9110', { sections: ['1'] }));
    expect(store.errata(1)).toStrictEqual([erratum('7138', 'RFC9110', { sections: ['1'] })]);
    expect(store.server()).toStrictEqual({ since: READ_AT, version: '0.2.2' });
    // putDetail and replaceList decode entries.detail cleanly too.
    expect(await readPage('ietf-rfc', { ...rich, abstract: 'Updated.' }, LATER)).toBe(1);
    await put('ietf-rfc', [rich]);
    expect(log).toEqual([]);
  });

  it('degrades cleanly and repairs unreadable meta.server, entries.detail, entries.json, and errata.json', async () => {
    const first = entry('RFC1');
    const second = entry('RFC2');
    await put('ietf-rfc', [first, second], {
      errata: [erratum('1', 'RFC1'), erratum('2', 'RFC1')],
    });
    await readPage('ietf-rfc', { ...first, abstract: 'Page 1.' });
    await store.noteVersion('0.2.2', READ_AT);

    // Unreadable meta.server
    await database.write(() =>
      database.prepare("UPDATE meta SET value = '{bad' WHERE key = 'server'").run(),
    );
    const log = watchLog();
    expect(store.server()).toBeUndefined();
    await store.noteVersion('0.2.2', LATER);
    expect(store.server()).toStrictEqual({ since: LATER, version: '0.2.2' });

    // Unreadable entries.detail
    await database.write(() =>
      database.prepare("UPDATE entries SET detail = '{bad' WHERE id = 'RFC1'").run(),
    );
    expect(store.byId('RFC1')?.entry.abstract).toBe('Page 1.');
    expect(await readPage('ietf-rfc', { ...first, abstract: 'Repaired.' }, LATER)).toBe(1);
    expect(store.byId('RFC1')?.entry.abstract).toBe('Repaired.');

    // Unreadable entries.json (repaired in place by replaceList keeping rowid 1)
    await database.write(() =>
      database.prepare("UPDATE entries SET json = '{bad' WHERE id = 'RFC1'").run(),
    );
    expect(store.byId('RFC1')).toBeUndefined();
    expect(store.byRowids([1, 2]).size).toBe(1);
    expect(store.fromList('ietf-rfc').map(({ id }) => id)).toEqual(['RFC2']);
    await put('ietf-rfc', [first, second]);
    expect(store.byId('RFC1')).toMatchObject({ rowid: 1, entry: first });

    // Unreadable errata.json (malformed and unknown status enum)
    await database.write(() => {
      database.prepare("UPDATE errata SET json = '{bad' WHERE id = '1'").run();
      database
        .prepare(
          `UPDATE errata SET json = '{"id":"2","entryId":"RFC1","sections":[],"status":"future","url":"https://example.org/2"}' WHERE id = '2'`,
        )
        .run();
    });
    expect(store.erratum('1')).toBeUndefined();
    expect(store.erratum('2')).toBeUndefined();
    expect(store.errata(1)).toEqual([]);
    expect(log.some((line) => line.startsWith('warning: '))).toBe(true);
  });

  it('stores, reads, clears, strips unknown future keys, and degrades cleanly on unreadable scan checkpoints in meta', async () => {
    const checkpoint = {
      startedAt: READ_AT,
      roots: [
        {
          root: 'https://docs.oasis-open.org/virtio/virtio/',
          latest: '1.2',
          entries: [
            entry('VIRTIO-1.4', {
              body: 'oasis',
              series: 'VIRTIO',
              version: '1.4',
              status: 'Committee Specification 01',
              indexable: false,
            }),
          ],
        },
        {
          root: 'https://docs.oasis-open.org/mqtt/mqtt/',
          latest: '5.0',
          entries: [],
        },
      ],
    };

    expect(store.scanCheckpoint('oasis-committee')).toBeUndefined();
    await database.write(() => store.putScanCheckpoint('oasis-committee', checkpoint));
    expect(store.scanCheckpoint('oasis-committee')).toStrictEqual(checkpoint);

    // Stored under meta key `oasis-committee:scan` with no schema change.
    const raw = database.prepare("SELECT value FROM meta WHERE key = 'oasis-committee:scan'").get();
    expect(typeof raw?.value).toBe('string');

    // Unknown future keys on checkpoint, root, and nested entry are stripped with no warning.
    const mutated = JSON.parse(String(raw?.value)) as {
      roots: Array<{ entries: Array<Record<string, unknown>>; [k: string]: unknown }>;
      [k: string]: unknown;
    };
    mutated.futureCheckpointKey = 1;
    if (mutated.roots[0]) {
      mutated.roots[0].futureRootKey = true;
      if (mutated.roots[0].entries[0]) mutated.roots[0].entries[0].futureEntryKey = 'x';
    }
    await database.write(() =>
      database
        .prepare("UPDATE meta SET value = ? WHERE key = 'oasis-committee:scan'")
        .run(JSON.stringify(mutated)),
    );
    const log = watchLog();
    expect(store.scanCheckpoint('oasis-committee')).toStrictEqual(checkpoint);
    expect(log).toEqual([]);

    // Corrupt JSON and invalid shapes log a warning and return undefined instead of throwing store_damaged.
    for (const bad of ['{not-json', '{"startedAt":123,"roots":[]}', '{"startedAt":"2026-12-24"}']) {
      await database.write(() =>
        database.prepare("UPDATE meta SET value = ? WHERE key = 'oasis-committee:scan'").run(bad),
      );
      expect(store.scanCheckpoint('oasis-committee')).toBeUndefined();
    }
    expect(log.filter((line) => line.startsWith('warning: ')).length).toBeGreaterThanOrEqual(3);

    // Overwrite and clear cleanly.
    await database.write(() => store.putScanCheckpoint('oasis-committee', checkpoint));
    expect(store.scanCheckpoint('oasis-committee')).toStrictEqual(checkpoint);
    await database.write(() => store.clearScanCheckpoint('oasis-committee'));
    expect(store.scanCheckpoint('oasis-committee')).toBeUndefined();
  });
});
