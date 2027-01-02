/**
 * @fileoverview The definitions table on a real file: which spellings of a term find it, one definition where a list and its document both have it, the order and the walk of the results, other terms with the same words, and what a new copy changes.
 * @module tests/services/store/definition-store.test
 */

import { beforeEach, describe, expect, it } from 'vitest';
import type { Walk } from '../../../src/domain/cursor.js';
import type { Definition } from '../../../src/domain/model.js';
import type { ListedEntry } from '../../../src/services/sources/source-adapter.js';
import { CatalogStore } from '../../../src/services/store/catalog-store.js';
import type { Database } from '../../../src/services/store/database.js';
import {
  type DefinitionPage,
  type DefinitionScope,
  DefinitionStore,
} from '../../../src/services/store/definition-store.js';
import { type DocumentScope, DocumentStore } from '../../../src/services/store/document-store.js';
import { listed, watchLog } from '../index/fill-world.js';
import { section } from '../search/search-world.js';
import { openFile, rowsWritten } from './store-file.js';

const READ_AT = '2026-12-24T12:00:00.000Z';

/** Entries 1 to 6, in this order. */
const ENTRIES: ListedEntry[] = [
  listed('whatwg', 'fetch', { published: '2026-11-02' }),
  listed('w3c', 'old-spec', { published: '2015-01-01' }),
  listed('ietf', 'RFC1', { published: '2022-06' }),
  listed('ietf', 'RFC2', { published: '2014-06' }),
  listed('nist', 'SP800-63', { published: '2025-07' }),
  listed('w3c', 'undated'),
];
/** `RFC2` and `old-spec` are no longer current. */
const REPLACED = new Set(['old-spec', 'RFC2']);

let database: Database;
let store: DefinitionStore;
beforeEach(async () => {
  database = await openFile();
  store = new DefinitionStore(database);
  await catalog(ENTRIES);
});

/** Makes these the entries of the catalog. One that was there before keeps its number. */
async function catalog(entries: readonly ListedEntry[]): Promise<void> {
  const entryStore = new CatalogStore(database, ({ id }) => ({
    keys: [],
    urls: [],
    tier: 1,
    isCurrent: !REPLACED.has(id),
    isDraft: id === 'new-draft',
  }));
  const prepared = await entryStore.prepareList({
    state: 'loaded',
    stamp: { readAt: READ_AT },
    entries: entries.map((entry) => {
      const { published, ...rest } = entry;
      return entry.id === 'undated' ? rest : { ...rest, ...(published && { published }) };
    }),
  });
  await database.write(() => entryStore.replaceList({ id: 'all', bodies: [] }, prepared));
}

const define = (term: string, more: Partial<Definition> = {}): Definition => ({
  term,
  basis: 'marked',
  url: 'https://text.test/#dfn',
  ...more,
});

const putList = (origin: string, ...definitions: Definition[]) =>
  database.write(() => store.replaceList(origin, definitions));

/** Stores a document's text with the definitions it has. */
const putDocument = (id: string, scope: DocumentScope, ...definitions: Definition[]) =>
  database.write(() => {
    const stored = new DocumentStore(database).put(
      {
        entryId: id,
        isLatest: true,
        partial: false,
        sections: [section('1', 'Terms', ['A text.'])],
        stamp: { readAt: READ_AT },
        version: '1',
      },
      { scope, parser: 1 },
    );
    if (!stored) throw new Error(`${id} has no entry.`);
    store.replaceDocument(stored.entry, definitions);
  });

const EVERYWHERE: DefinitionScope = { includeSuperseded: true, includeUncatalogued: true };
const find = (term: string, scope: DefinitionScope = EVERYWHERE, limit = 50, after?: Walk) =>
  store.find(term, scope, { limit, after });
/** Terms as printed, in order. */
const terms = ({ definitions }: DefinitionPage) =>
  definitions.map(({ definition }) => definition.term);
const entries = ({ definitions }: DefinitionPage) => definitions.map(({ entry }) => entry);
/** Every row, by its number. */
const stored = () =>
  database.read(() =>
    database
      .prepare('SELECT rowid, term, text, origin FROM definitions ORDER BY rowid')
      .all()
      .map((row) => [Number(row.rowid), row.term, row.text, row.origin]),
  );

describe('NIST definitions also in the glossary', () => {
  const entryId = 'SP800-63';
  const listedTerm = define('round key', { entryId, basis: 'glossary', text: 'A word.' });
  const own = define('Round key', {
    entryId,
    basis: 'terminology_section',
    sectionId: 'B',
    text: 'Round key\nA   word.',
  });

  it('keeps a named-only document out of an index search and prefers it in a named search', async () => {
    await putDocument(entryId, 'named', own);
    await putList('nist-glossary', listedTerm);
    expect(find('round key').definitions).toEqual([{ entry: 5, definition: listedTerm }]);
    const page = find('Round keys', { entries: [5] }, 1);
    expect(page.definitions).toEqual([{ entry: 5, definition: own }]);
    expect(page.total).toBe(1);
    expect(page.next).toBeUndefined();
  });

  it('counts both row numbers in the walk and leaves a second location on the next page', async () => {
    await putList('nist-glossary', listedTerm);
    await putDocument(entryId, 'index', own, { ...own, sectionId: 'C' });
    const page = find('round key', EVERYWHERE, 1);
    expect(page).toMatchObject({ total: 2, rowSum: 6, next: { returned: [1, 2] } });
    await putList('nist-glossary', { ...listedTerm, text: 'New.' });
    const next = find('round key', EVERYWHERE, 1, page.next);
    expect(next.definitions[0]?.definition.sectionId).toBe('C');
    expect(next.next).toBeUndefined();
  });

  it.each([
    { text: 'A word' },
    { text: 'A Word.' },
    { text: 'Aword.' },
    { text: 'A $word$.' },
    { definedFor: 'key' },
    { term: 'round-key' },
    { sourceStatus: 'Withdrawn' as const },
  ])('preserves distinct readings %j', async (change) => {
    await putDocument(entryId, 'index', own);
    await putList('nist-glossary', { ...listedTerm, ...change });
    expect(find('round key').total).toBe(2);
    expect(find('round key', { ...EVERYWHERE, includeSuperseded: false }).supersededMatches).toBe(
      'sourceStatus' in change ? 1 : 0,
    );
  });
});

describe('the spelling of a term', () => {
  it.each<[string, { stored: string; asked: string[]; not: string[] }]>([
    [
      'case, joined words, and the number of the last word',
      {
        stored: 'CORS-preflight request',
        asked: ['cors preflight requests', 'CORS\u2011preflight Request', 'cors–preflight request'],
        not: ['CORS preflight', 'preflight request', 'cor preflight request'],
      },
    ],
    [
      'accents and apostrophes',
      {
        stored: 'Bézier curve’s point',
        asked: ["bezier curve's point", 'Be\u0301zier curve’s points'],
        not: ['bezier curve point'],
      },
    ],
    [
      'an article in front, and quotes around it',
      { stored: 'realm', asked: ['the realm', '“realm”', '"realms"', ' Realm. '], not: ['re alm'] },
    ],
    [
      'words that a title could lose',
      { stored: 'module map', asked: ['Module Maps', 'module-map'], not: ['map', 'modules map'] },
    ],
  ])('makes no difference in %s', async (_, { stored: term, asked, not }) => {
    await putList('webref', define(term, { entryId: 'fetch' }), define('decoy', { source: 'X' }));
    expect(asked.map((each) => [each, terms(find(each))])).toEqual(
      asked.map((each) => [each, [term]]),
    );
    expect(not.map((each) => [each, find(each).total])).toEqual(not.map((each) => [each, 0]));
  });

  it('decides the order: as it was asked for, then the newest of equal documents, then the row', async () => {
    await putList(
      'webref',
      define('Nonces', { entryId: 'undated', anchor: 'a' }),
      define('Nonces', { entryId: 'RFC2', anchor: 'b' }),
      define('Nonces', { entryId: 'fetch', anchor: 'c' }),
      define('Nonces', { entryId: 'fetch', anchor: 'd' }),
      define('nonce', { entryId: 'old-spec', anchor: 'e' }),
      define('nonce', { entryId: 'RFC1', anchor: 'f' }),
    );
    const anchors = (term: string) =>
      find(term).definitions.map(({ definition }) => definition.anchor);
    expect(anchors('nonce')).toEqual(['f', 'e', 'c', 'd', 'b', 'a']);
    expect(anchors('Nonces')).toEqual(['c', 'd', 'b', 'a', 'f', 'e']);
    // By date alone: 2026-11-02 twice, 2022-06, 2015-01-01, 2014-06, and none.
    expect(anchors('NONCE')).toEqual(['c', 'd', 'f', 'e', 'b', 'a']);
  });
});

describe('the order of definitions spelled the same way', () => {
  const anchors = (term: string) =>
    find(term).definitions.map(({ definition }) => definition.anchor);

  it('is given without the colon that a section of terms prints after it, and one that is marked as it is', async () => {
    const term = (printed: string) => define(printed, { basis: 'terminology_section' });
    await putDocument('RFC1', 'index', term('JWT access token:'), term('access token :'));
    await putDocument('fetch', 'index', define('access token'), define('about:'));
    expect(find('access token').definitions.map(({ definition }) => definition.term)).toEqual([
      'access token',
      'access token',
    ]);
    expect(find('about').definitions[0]?.definition.term).toBe('about:');
    expect(store.similar('access token', EVERYWHERE, 5).terms).toEqual(['JWT access token']);
  });

  it('has a published document before a newer draft', async () => {
    await catalog([
      ...ENTRIES,
      listed('w3c', 'new-draft', { published: '2026-12-23', status: 'Working Draft' }),
    ]);
    await putList(
      'webref',
      define('origin', { entryId: 'new-draft', anchor: 'draft' }),
      define('origin', { entryId: 'RFC2', anchor: 'published' }),
    );
    expect(anchors('origin')).toEqual(['published', 'draft']);
  });

  it('has a term that stands by itself before one that belongs to an interface, whatever their dates', async () => {
    await putList(
      'webref',
      define('origin', { entryId: 'fetch', anchor: 'member', definedFor: 'Request' }),
      define('origin', { entryId: 'RFC1', anchor: 'concept' }),
    );
    expect(anchors('origin')).toEqual(['concept', 'member']);
  });

  it('has a place that only names the term after every place that says what it is', async () => {
    await putDocument(
      'fetch',
      'index',
      define('origin', { anchor: 'imported', text: 'Origin' }),
      define('origin', { anchor: 'defined', text: 'origin\nWhere a request is from.' }),
    );
    await putDocument(
      'old-spec',
      'index',
      define('origin', { anchor: 'old', text: 'An origin is one of these.' }),
    );
    expect(anchors('origin')).toEqual(['defined', 'old', 'imported']);
  });
});

describe('a place that a list and the document both define', () => {
  const listRow = define('fetch', {
    entryId: 'fetch',
    anchor: 'concept-fetch',
    definedFor: 'Window',
    url: 'https://list.test/#concept-fetch',
  });
  const ownRow = define('fetch', {
    entryId: 'fetch',
    anchor: 'concept-fetch',
    basis: 'terminology_section',
    sectionId: '4',
    heading: 'Fetching',
    text: 'To fetch is to get.',
    url: 'https://text.test/#concept-fetch',
  });
  const merged = {
    entry: 1,
    definition: { ...ownRow, basis: 'marked', definedFor: 'Window' },
  };

  it('is one definition, with the words of the document and the owner that the list names', async () => {
    await putList('webref', listRow);
    expect(find('fetch').definitions).toEqual([{ entry: 1, definition: listRow }]);
    await putDocument('fetch', 'index', ownRow);
    expect(find('fetch')).toEqual({
      definitions: [merged],
      total: 1,
      supersededMatches: 0,
      rowSum: 1 + 2,
    });
  });

  it('is two where the anchor differs, or the entry, or there is none', async () => {
    await putList('webref', listRow);
    await putDocument('fetch', 'index', { ...ownRow, anchor: 'other' });
    await putDocument('RFC1', 'index', { ...ownRow, entryId: 'RFC1' });
    expect(find('fetch').total).toBe(3);
    const { anchor: _, ...nowhere } = ownRow;
    await putDocument('RFC1', 'index', nowhere, nowhere);
    expect(find('fetch').total).toBe(4);
    // Sources outside the catalog are not one document because neither has an entry.
    const { entryId: __, ...book } = listRow;
    await putList('nist-glossary', { ...book, source: 'A book' }, { ...book, source: 'Another' });
    expect(find('fetch').total).toBe(6);
  });

  it('gets its words and its owner even when the two call it differently', async () => {
    await putList('webref', { ...listRow, term: 'main fetch' });
    await putDocument('fetch', 'index', ownRow);
    expect(find('main fetch').definitions).toEqual([
      { entry: 1, definition: { ...merged.definition, term: 'main fetch' } },
    ]);
    expect(find('fetch').definitions).toEqual([
      { entry: 1, definition: { ...ownRow, definedFor: 'Window' } },
    ]);
  });

  it('has the words of a document that is stored for a call, which finds nothing by itself', async () => {
    await putDocument('fetch', 'named', ownRow, define('named alone', { entryId: 'fetch' }));
    expect(find('fetch').total).toBe(0);
    expect(find('named alone').total).toBe(0);
    expect(find('named alone', { entries: [1] }).total).toBe(1);
    await putList('webref', listRow);
    expect(find('fetch')).toMatchObject({ definitions: [merged], total: 1, rowSum: 3 });
  });

  it('is as it was asked for when either of them spells it that way', async () => {
    const at = { entryId: 'RFC1', anchor: 'a' };
    await putList('webref', define('Fetches', at), define('FETCH', { entryId: 'fetch' }));
    await putDocument('RFC1', 'index', define('fetch', at));
    // The other is of a newer document, so only the spelling can bring this one before it.
    expect(entries(find('Fetches'))).toEqual([3, 1]);
    expect(entries(find('fetch'))).toEqual([3, 1]);
    expect(entries(find('FETCH'))).toEqual([1, 3]);
    expect(entries(find('Fetch'))).toEqual([1, 3]);
  });

  it('has the words and the owner of the term that was asked for, where a place has several', async () => {
    const at = { entryId: 'fetch', anchor: 'a' };
    await putList(
      'webref',
      define('get', { ...at, definedFor: 'Reader' }),
      define('fetch', { ...at, definedFor: 'Window' }),
      define('load', at),
    );
    await putDocument(
      'fetch',
      'index',
      define('Fetches', { ...at, text: 'Of fetches.' }),
      define('fetch', { ...at, text: 'Of a fetch.' }),
      define('get', { ...at, text: 'Of getting.' }),
    );
    const given = (term: string) => {
      const [first, ...others] = find(term).definitions;
      expect(others).toEqual([]);
      return [first?.definition.term, first?.definition.text, first?.definition.definedFor];
    };
    expect(given('fetch')).toEqual(['fetch', 'Of a fetch.', 'Window']);
    expect(given('Fetches')).toEqual(['Fetches', 'Of fetches.', 'Window']);
    expect(given('get')).toEqual(['get', 'Of getting.', 'Reader']);
    // The document has no such term, so the place has what comes first there.
    expect(given('load')).toEqual(['load', 'Of fetches.', 'Reader']);
  });

  it('is not current when either of them says so', async () => {
    const at = { entryId: 'RFC1', anchor: 'a' };
    await putList('nist-glossary', define('fetch', { ...at, sourceStatus: 'Superseded' }));
    await putDocument('RFC1', 'index', define('fetch', at));
    const current: DefinitionScope = { includeSuperseded: false, includeUncatalogued: false };
    expect(find('fetch', current)).toMatchObject({ total: 0, supersededMatches: 1 });
    expect(find('fetch')).toMatchObject({ total: 1, supersededMatches: 0 });
  });

  it('is counted once when an older version of the document is stored too', async () => {
    await putDocument('fetch', 'index', ownRow, define('fetch', { entryId: 'fetch' }));
    const older = new DocumentStore(database);
    await database.write(() =>
      older.put(
        {
          entryId: 'fetch',
          isLatest: false,
          partial: false,
          sections: [section('1', 'Terms', ['A text.'])],
          stamp: { readAt: READ_AT },
          version: '0',
        },
        { scope: 'named', parser: 1 },
      ),
    );
    expect(older.find(1, '0')).toMatchObject({ latest: false });
    for (const scope of [EVERYWHERE, { entries: [1] }]) {
      expect(find('fetch', scope)).toMatchObject({ total: 2, rowSum: 1 + 2 });
    }
  });
});

describe('whose definitions are searched', () => {
  beforeEach(async () => {
    await putList(
      'webref',
      define('zebra', { entryId: 'fetch' }),
      define('zebra', { entryId: 'old-spec' }),
    );
    await putList(
      'nist-glossary',
      define('zebra', { entryId: 'SP800-63', basis: 'glossary' }),
      define('zebra', { source: 'A book', basis: 'glossary' }),
      define('zebra', { source: 'A lost book', sourceStatus: 'Withdrawn', basis: 'glossary' }),
      // The catalog doesn't know that this one is no longer good, and the glossary does.
      define('zebra', { entryId: 'RFC1', sourceStatus: 'Superseded', basis: 'glossary' }),
    );
    await putDocument('RFC2', 'index', define('zebra', { entryId: 'RFC2' }));
  });

  it.each<[string, DefinitionScope, { found: (number | undefined)[]; superseded: number }]>([
    ['all of them', EVERYWHERE, { found: [1, 5, 3, 2, 4, undefined, undefined], superseded: 0 }],
    [
      'the current ones',
      { includeSuperseded: false, includeUncatalogued: true },
      { found: [1, 5, undefined], superseded: 4 },
    ],
    [
      'those in the catalog',
      { includeSuperseded: false, includeUncatalogued: false },
      { found: [1, 5], superseded: 3 },
    ],
    [
      'one publisher',
      { bodies: ['ietf'], includeSuperseded: true, includeUncatalogued: false },
      { found: [3, 4], superseded: 0 },
    ],
    [
      'one publisher, with sources outside the catalog',
      { bodies: ['nist'], includeSuperseded: false, includeUncatalogued: true },
      { found: [5, undefined], superseded: 1 },
    ],
    [
      'no publisher',
      { bodies: [], includeSuperseded: true, includeUncatalogued: false },
      { found: [], superseded: 0 },
    ],
    [
      'documents by their rows, current or not',
      { entries: [4, 2] },
      { found: [2, 4], superseded: 0 },
    ],
    ['no document', { entries: [] }, { found: [], superseded: 0 }],
  ])('%s', (_, scope, { found, superseded }) => {
    const page = find('zebra', scope);
    expect(entries(page)).toEqual(found);
    expect(page).toMatchObject({ total: found.length, supersededMatches: superseded });
  });

  it('gives a source outside the catalog by its printed name', () => {
    const { definitions } = find('zebra');
    expect(definitions.slice(-2)).toEqual([
      { definition: define('zebra', { source: 'A book', basis: 'glossary' }) },
      {
        definition: define('zebra', {
          source: 'A lost book',
          sourceStatus: 'Withdrawn',
          basis: 'glossary',
        }),
      },
    ]);
  });

  it('skips those of an entry that has left the catalog', async () => {
    await catalog(ENTRIES.filter(({ id }) => id !== 'fetch'));
    expect(entries(find('zebra'))).toEqual([5, 3, 2, 4, undefined, undefined]);
  });
});

describe('a new copy of a list', () => {
  const three = [
    define('alfa', { entryId: 'fetch', anchor: 'a', text: 'One.' }),
    define('bravo', { entryId: 'fetch', anchor: 'b', text: 'Two.' }),
    define('charlie', { entryId: 'fetch', anchor: 'c', text: 'Three.' }),
  ];
  const [alfa, bravo, charlie] = three as [Definition, Definition, Definition];

  it('keeps the rows of what is still there, reworded, moved, or not', async () => {
    await putList('webref', ...three);
    await putList(
      'webref',
      define('delta', { entryId: 'fetch', anchor: 'd', text: 'Four.' }),
      { ...charlie, heading: 'Elsewhere', sectionId: '9', url: 'https://text.test/2#c' },
      { ...alfa, text: 'One, in other words.' },
    );
    expect(stored()).toEqual([
      [1, 'alfa', 'One, in other words.', 'webref'],
      [3, 'charlie', 'Three.', 'webref'],
      [4, 'delta', 'Four.', 'webref'],
    ]);
    // A number is never given to another definition, though its row is gone.
    await putList('webref', bravo);
    expect(stored()).toEqual([[5, 'bravo', 'Two.', 'webref']]);
  });

  it('tells two definitions at one place apart by their words before it pairs them by place', async () => {
    const same = (text: string) => define('alfa', { entryId: 'fetch', anchor: 'a', text });
    await putList('webref', same('First.'), same('Second.'), same('Third.'));
    await putList('webref', same('Third.'), same('First.'), same('Another.'));
    expect(stored().map(([row, , text]) => [row, text])).toEqual([
      [1, 'First.'],
      [2, 'Another.'],
      [3, 'Third.'],
    ]);
  });

  it('writes nothing when nothing changed', async () => {
    await putList('webref', ...three);
    const before = stored();
    // The one row that holds the last number given out is counted up by none.
    expect(await rowsWritten(database, () => putList('webref', ...three.toReversed()))).toBe(1);
    expect(stored()).toEqual(before);
  });

  it('leaves other lists and the documents alone, and a document leaves the lists', async () => {
    await putList('webref/fetch', alfa);
    await putList('webref/other', bravo);
    await putDocument('fetch', 'index', charlie);
    await putDocument('RFC1', 'index', { ...charlie, entryId: 'RFC1' });
    await putList('webref/fetch');
    await putDocument('fetch', 'index');
    expect(stored().map(([row, term, , origin]) => [row, term, origin])).toEqual([
      [2, 'bravo', 'webref/other'],
      [4, 'charlie', 'document'],
    ]);
  });

  it('names the ids that no entry has, and keeps what has a printed source', async () => {
    const unknown = await putList(
      'nist-glossary',
      define('alfa', { entryId: 'SP0', source: 'NIST SP 0' }),
      define('bravo', { entryId: 'SP0' }),
      define('charlie', { entryId: 'sp800-63', source: 'NIST SP 800-63' }),
      define('delta', { entryId: 'SP1' }),
    );
    expect(unknown).toEqual(['SP0', 'SP1']);
    expect(find('alfa').definitions).toEqual([
      { definition: define('alfa', { source: 'NIST SP 0' }) },
    ]);
    expect(find('bravo').total).toBe(0);
    // One that is in the catalog is named by its entry alone, in the catalog's spelling.
    expect(find('charlie').definitions).toEqual([
      { entry: 5, definition: define('charlie', { entryId: 'SP800-63' }) },
    ]);
  });

  it('gives back every field it was given', async () => {
    const full: Required<Omit<Definition, 'source' | 'entryId'>> = {
      term: 'Néw “term”',
      basis: 'glossary',
      url: 'https://text.test/?a=1#b',
      anchor: 'dfn-new',
      definedFor: 'Interface',
      heading: 'Terms & definitions',
      sectionId: 'B.2',
      sourceStatus: 'Superseded',
      text: 'Line one\n\nline “two” \u{1F600}',
    };
    await putList('webref', { ...full, entryId: 'fetch' }, { ...full, source: 'A book' });
    expect(find('new term').definitions).toEqual([
      { entry: 1, definition: { ...full, entryId: 'fetch' } },
      { definition: { ...full, source: 'A book' } },
    ]);
  });
});

describe('a walk through definitions', () => {
  /** Twelve places in rows 1 to 12, of which the document has the first three as well, in rows 13 to 15. */
  const PLACES = 12;
  const place = (i: number) =>
    define(i % 3 === 0 ? 'zebra' : 'Zebras', {
      entryId: i % 2 === 0 ? 'RFC1' : 'old-spec',
      anchor: `z${i}`,
    });
  beforeEach(async () => {
    await putList('webref', ...Array.from({ length: PLACES }, (_, i) => place(i + 1)));
    const own = [2, 4, 6].map((i) => ({ ...place(i), text: `The words of ${i}.` }));
    await putDocument('RFC1', 'index', ...own);
  });

  /** Goes to the end, and lets something happen after each page. */
  async function walk(limit: number, between: (page: number) => Promise<unknown>) {
    const pages: DefinitionPage[] = [];
    let after: Walk | undefined;
    do {
      if (pages.length === 50) throw new Error('The walk goes on without an end.');
      const page = find('zebra', EVERYWHERE, limit, after);
      pages.push(page);
      after = page.next;
      if (after) await between(pages.length);
    } while (after);
    return pages;
  }
  const anchorsOf = (pages: readonly DefinitionPage[]) =>
    pages.flatMap(({ definitions }) => definitions.map(({ definition }) => definition.anchor));
  /** As it was asked for first, then the later document. */
  const ALL = ['z6', 'z12', 'z3', 'z9', 'z2', 'z4', 'z8', 'z10', 'z1', 'z5', 'z7', 'z11'];

  it.each([1, 2, 5, 11, 12, 13])('is the one long page in pieces of %i', async (limit) => {
    expect(anchorsOf([find('zebra')])).toEqual(ALL);
    const pages = await walk(limit, async () => {});
    expect(anchorsOf(pages)).toEqual(ALL);
    expect(pages).toHaveLength(Math.ceil(PLACES / limit));
  });

  it.each([1, 2, 5, 11])(
    'gives each place once, %i at a time, while better ones and words for the rest are added',
    async (limit) => {
      const pages = await walk(limit, async (page) => {
        await putList(
          `webref/new-${page}`,
          define('zebra', { entryId: 'fetch', anchor: `n${page}` }),
        );
        // Words for places of the second document, which the walk can have passed or not.
        await putDocument(
          'old-spec',
          'index',
          ...[1, 3, 5, 7, 9, 11].slice(0, page).map((i) => ({ ...place(i), text: 'Words.' })),
        );
      });
      expect(anchorsOf(pages)).toEqual(ALL);
      expect(pages.map(({ total, rowSum }) => [total, rowSum])).toEqual(
        // Rows 1 to 15.
        pages.map(() => [PLACES, 120]),
      );
      const added = pages.length - 1;
      expect(find('zebra').total).toBe(PLACES + added);
      expect(find('zebra').definitions[0]?.definition.anchor).toBe(added === 0 ? 'z6' : 'n1');
    },
  );

  it('has a place no second time when only one of its two rows is left, or one is added', async () => {
    const first = find('zebra', EVERYWHERE, 5);
    // The fifth is in the document as well.
    expect(anchorsOf([first])).toEqual(ALL.slice(0, 5));
    await putList('webref');
    expect(anchorsOf([find('zebra', EVERYWHERE, 50, first.next)])).toEqual(['z4']);

    await putDocument('fetch', 'named', define('okapi', { entryId: 'fetch', anchor: 'o' }));
    await putList('webref', define('okapi', { entryId: 'fetch', anchor: 'o' }));
    await putList('webref/2', define('okapi', { entryId: 'RFC1' }));
    const page = find('okapi', EVERYWHERE, 1);
    expect(entries(page)).toEqual([1]);
    // Now a search sees the document's row too, which was there when the walk began.
    await putDocument('fetch', 'index', define('okapi', { entryId: 'fetch', anchor: 'o' }));
    expect(entries(find('okapi', EVERYWHERE, 50, page.next))).toEqual([3]);
  });
});

describe('other terms with the same words', () => {
  const similar = (term: string, limit = 10, scope: DefinitionScope = EVERYWHERE) =>
    store.similar(term, scope, limit);
  beforeEach(() =>
    putList(
      'webref',
      define('client identifier', { entryId: 'fetch' }),
      define('Client Identifiers', { entryId: 'RFC1' }),
      define('identifiers of a client', { entryId: 'fetch' }),
      define('client', { entryId: 'fetch' }),
      define('public client', { entryId: 'RFC2' }),
      define('clients list', { source: 'A book' }),
      define('clientele', { entryId: 'fetch' }),
      define('server', { entryId: 'fetch' }),
    ),
  );

  it('are those with every word in any order and number, shortest first and each once', () => {
    expect(similar('client')).toEqual({
      terms: ['clients list', 'public client', 'client identifier', 'identifiers of a client'],
      total: 4,
    });
    expect(similar('Clients')).toEqual(similar('client'));
    expect(similar('identifier client')).toEqual({
      terms: ['client identifier', 'identifiers of a client'],
      total: 2,
    });
  });

  it('are at most as many as asked for, with the count of all', () => {
    expect(similar('client', 1)).toEqual({ terms: ['clients list'], total: 4 });
  });

  it('are those that a search of the same scope would find', () => {
    const current: DefinitionScope = { includeSuperseded: false, includeUncatalogued: false };
    expect(similar('client', 10, current).terms).toEqual([
      'client identifier',
      'identifiers of a client',
    ]);
    // Of a document that is named, whatever its standing.
    expect(similar('client', 10, { entries: [4] }).terms).toEqual(['public client']);
    // The term as that document prints it.
    expect(similar('client', 10, { entries: [3] }).terms).toEqual(['Client Identifiers']);
  });

  it.each(['walrus', 'client server', '', '§'])('are none for %j', (term) => {
    expect(similar(term)).toEqual({ terms: [], total: 0 });
  });

  it('offers joined and spaced spellings before longer terms, in both directions', async () => {
    await putList(
      'nist-glossary',
      define('multifactor authentication', { entryId: 'fetch' }),
      define('multi-factor authentication', { entryId: 'RFC1' }),
      define('multi-factor authentication (MFA)', { entryId: 'RFC1' }),
      define('ciphertext', { entryId: 'fetch' }),
      define('cipher text', { entryId: 'RFC1' }),
    );
    expect(similar('multifactor authentication')).toEqual({
      terms: ['multi-factor authentication'],
      total: 1,
    });
    expect(similar('multi-factor authentication')).toEqual({
      terms: ['multifactor authentication', 'multi-factor authentication (MFA)'],
      total: 2,
    });
    expect(similar('ciphertext')).toEqual({ terms: ['cipher text'], total: 1 });
    expect(similar('cipher text')).toEqual({ terms: ['ciphertext'], total: 1 });
  });

  it('ranks in_text definitions after marked, glossary, and terminology_section definitions', async () => {
    await putDocument(
      'RFC1',
      'index',
      define('idempotent', { entryId: 'RFC1', basis: 'in_text', anchor: 'r1', text: 'In text.' }),
      define('idempotent', {
        entryId: 'RFC1',
        basis: 'terminology_section',
        anchor: 'r2',
        text: 'In terminology.',
      }),
    );
    await putList(
      'nist-glossary',
      define('idempotent', {
        entryId: 'SP800-63',
        basis: 'glossary',
        anchor: 'g1',
        text: 'Glossary.',
      }),
    );
    const { definitions } = find('idempotent');
    expect(definitions.map(({ definition: { basis } }) => basis)).toEqual([
      'glossary',
      'terminology_section',
      'in_text',
    ]);
  });

  it('skips rows with an unknown future basis or source_status with a warning', async () => {
    await putList(
      'nist-glossary',
      define('widget', { entryId: 'SP800-63', basis: 'glossary', text: 'A real widget.' }),
      define('widget box', { entryId: 'SP800-63', basis: 'glossary', text: 'A real box.' }),
    );
    await database.write(() => {
      database
        .prepare(
          "INSERT INTO definitions (key, term, entry, basis, url, origin) VALUES ('widget', 'widget', 5, 'future_basis', 'https://text.test/#fut', 'future-list')",
        )
        .run();
      database
        .prepare(
          "INSERT INTO definitions (key, term, entry, basis, source_status, url, origin) VALUES ('widget', 'widget', 5, 'glossary', 'FutureStatus', 'https://text.test/#fut2', 'future-list')",
        )
        .run();
      database
        .prepare(
          "INSERT INTO definitions (key, term, entry, basis, url, origin) VALUES ('widget future', 'widget future', 5, 'future_basis', 'https://text.test/#fut3', 'future-list')",
        )
        .run();
    });
    const log = watchLog();
    expect(find('widget').definitions).toHaveLength(1);
    expect(find('widget').definitions[0]?.definition.text).toBe('A real widget.');
    expect(store.similar('widget', EVERYWHERE, 10)).toEqual({
      terms: ['widget box'],
      total: 1,
    });
    expect(log.some((line) => line.startsWith('warning: '))).toBe(true);
  });
});
