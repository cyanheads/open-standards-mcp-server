/**
 * @fileoverview The full-text queries on a real file: what a caller's words find in whatever form they are typed, the order of the results, walks to the end while the index grows, the filters of a document search, and what is still unread.
 * @module tests/services/store/search-store.test
 */

import { beforeEach, describe, expect, it } from 'vitest';
import type { Walk } from '../../../src/domain/cursor.js';
import type { ParsedDocument, ParsedSection } from '../../../src/domain/model.js';
import type { ListedEntry } from '../../../src/services/sources/source-adapter.js';
import { CatalogStore, type EntryFacts } from '../../../src/services/store/catalog-store.js';
import type { Database } from '../../../src/services/store/database.js';
import { type DocumentScope, DocumentStore } from '../../../src/services/store/document-store.js';
import {
  blockMatches,
  type DocumentFilter,
  SearchStore,
  type SectionPage,
  type SectionScope,
} from '../../../src/services/store/search-store.js';
import { listed, watchLog } from '../index/fill-world.js';
import { section } from '../search/search-world.js';
import { openFile } from './store-file.js';

const READ_AT = '2026-12-24T12:00:00.000Z';
const NOW = Date.parse(READ_AT);
const HOUR = 3_600_000;

/** An entry, what the catalog makes of it, and its text. */
interface Made extends Partial<Omit<EntryFacts, 'keys' | 'urls'>> {
  body?: ListedEntry['body'];
  /** One whose `published` is undefined has no date. */
  entry?: Partial<Omit<ListedEntry, 'published'>> & { published?: string | undefined };
  id: string;
  partial?: boolean;
  scope?: DocumentScope;
  /** Absent: the document isn't stored. */
  sections?: ParsedSection[];
}

function entryOf({ id, body = 'w3c', entry = {} }: Made): ListedEntry {
  const { published, ...rest } = { published: '2020-01-01', ...entry };
  const { published: _, ...one } = listed(body, id, rest);
  return { ...one, ...(published !== undefined && { published }) };
}

let database: Database;
let documents: DocumentStore;
let search: SearchStore;
/** Everything that was added so far: the catalog takes whole lists. */
let made: Made[];
beforeEach(async () => {
  database = await openFile();
  documents = new DocumentStore(database);
  search = new SearchStore(database);
  made = [];
});

/** Adds documents in one transaction. Entries, documents, and sections are each numbered from 1 in the order in which they first come. */
async function add(...more: Made[]): Promise<void> {
  made.push(...more);
  const facts = new Map(
    made.map(({ id, tier = 1, isCurrent, isDraft }) => [
      id,
      {
        keys: [],
        urls: [],
        tier,
        ...(isCurrent !== undefined && { isCurrent }),
        ...(isDraft !== undefined && { isDraft }),
      } satisfies EntryFacts,
    ]),
  );
  const catalog = new CatalogStore(database, ({ id }) => {
    const known = facts.get(id);
    if (!known) throw new Error(`Nothing is known of ${id}.`);
    return known;
  });
  const prepared = await catalog.prepareList({
    state: 'loaded',
    stamp: { readAt: READ_AT },
    entries: made.map(entryOf),
  });
  await database.write(() => {
    catalog.replaceList({ id: 'all', bodies: [] }, prepared);
    for (const { id, partial = false, scope = 'index', sections } of more) {
      if (!sections) continue;
      const document: ParsedDocument = {
        entryId: id,
        isLatest: true,
        partial,
        sections,
        stamp: { readAt: READ_AT },
        version: '1',
      };
      if (!documents.put(document, { scope, parser: 1 })) throw new Error(`${id} has no entry.`);
    }
  });
}

/** One document with a section for each text, so that text and row number go together from 1. */
const lines = (id: string, ...texts: string[]): Made => ({
  id,
  sections: texts.map((text, i) => section(`${i + 1}`, 'Part', [text])),
});

const INDEX: SectionScope = { includeSuperseded: false };
const find = (query: string, limit = 50, scope: SectionScope = INDEX, after?: Walk) =>
  search.sections(search.query(query), scope, { limit, after });
const rows = ({ hits }: Pick<SectionPage, 'hits'>) => hits.map(({ rowid }) => rowid);
/** Rows with every word, in ascending order. */
const allWith = (query: string) =>
  rows({ hits: find(query).hits.filter(({ missing }) => missing.length === 0) }).sort(
    (a, b) => a - b,
  );
const wordsOf = (query: string) => search.query(query).terms.map(({ text }) => text);

describe('what a query is read as', () => {
  /** Fourteen words of which no two have a stem in common. */
  const FOURTEEN =
    'alfa bravo charlie delta echo foxtrot golf hotel india juliett kilo lima mike november';

  it('has room for the sixteenth word, and names the seventeenth', () => {
    const sixteen = `${FOURTEEN} oscar papa`;
    expect(search.query(sixteen)).toMatchObject({ leftOut: [], unsearchable: [] });
    expect(wordsOf(sixteen)).toEqual(sixteen.split(' '));

    const seventeen = search.query(`${sixteen} quebec romeo`);
    expect(seventeen.terms.map(({ text }) => text)).toEqual(sixteen.split(' '));
    expect(seventeen.leftOut).toEqual(['quebec', 'romeo']);
  });

  it('counts spellings that the index reads alike as one word, and keeps the first', () => {
    // 14 and these two make 16, however many ways each is written.
    const folded = `café clients ${FOURTEEN} CAFE cafe\u0301 client Client's`;
    const { terms, leftOut } = search.query(folded);
    expect(terms.map(({ text }) => text)).toEqual(['café', 'clients', ...FOURTEEN.split(' ')]);
    expect(terms.slice(0, 2).map(({ stems }) => stems)).toEqual([['cafe'], ['client']]);
    expect(leftOut).toEqual([]);

    expect(search.query(`${folded} oscar`).leftOut).toEqual(['oscar']);
  });

  it('counts each word of a phrase, repeats too, and cuts one that runs past the limit', () => {
    const cut = search.query(`${FOURTEEN} “retry after a client” oscar`);
    expect(cut.terms).toHaveLength(15);
    expect(cut.terms.at(-1)).toEqual({
      text: 'retry after',
      words: ['retry', 'after'],
      stems: ['retri', 'after'],
    });
    expect(cut.leftOut).toEqual(['a client', 'oscar']);

    const again = search.query(`"${'nonce '.repeat(17)}" oscar`);
    expect(again.terms).toEqual([
      expect.objectContaining({ stems: Array.from({ length: 16 }, () => 'nonc') }),
    ]);
    expect(again.leftOut).toEqual(['nonce', 'oscar']);
  });

  it('counts a word that the index splits as what it splits into', () => {
    // A Devanagari sign that is part of a word to Unicode and a gap to the index.
    const split = 'alef\u0903bet';
    const whole = search.query(`${FOURTEEN} ${split} oscar`);
    expect(whole.terms).toHaveLength(15);
    expect(whole.terms.at(-1)).toEqual({ text: split, words: [split], stems: ['alef', 'bet'] });
    expect(whole.leftOut).toEqual(['oscar']);
    // With room for one word more, it doesn't fit, and the next one does.
    const cut = search.query(`${FOURTEEN} oscar ${split} papa`);
    expect(cut.leftOut).toEqual([split]);
    expect(cut.terms.at(-1)?.text).toBe('papa');
  });

  it('names what was past the 128th spelling as well', () => {
    const many = Array.from({ length: 131 }, (_, i) => `w${i + 1}`);
    const { terms, leftOut } = search.query(many.join(' '));
    expect(terms.map(({ text }) => text)).toEqual(many.slice(0, 16));
    expect(leftOut).toEqual(many.slice(16));
  });

  it('has the words in which the index sees no letter apart, and searches for the rest', async () => {
    const query = search.query('nonce \u0301');
    expect(query.terms.map(({ text }) => text)).toEqual(['nonce']);
    expect(query.unsearchable).toEqual(['\u0301']);
  });

  it.each(['', '§ — …', '“”', '* ( ) "', '\u0301'])(
    'finds nothing anywhere when nothing in it can be searched for: %j',
    async (text) => {
      await add({ ...lines('doc-1', 'A § sign.'), body: 'ietf' }, { id: 'doc-2', body: 'ietf' });
      const query = search.query(text);
      expect(query.terms).toEqual([]);
      const page = { limit: 10 };
      const none = { rowSum: 0, total: 0 };
      expect(search.sections(query, INDEX, page)).toEqual({
        ...none,
        hits: [],
        totalSomeTerms: 0,
        supersededMatches: 0,
      });
      const filter: DocumentFilter = { includeDrafts: true, sort: 'relevance' };
      expect(search.documents({ ...filter, query }, page)).toEqual({
        ...none,
        entries: [],
        withoutStaleDrafts: 0,
      });
      expect(search.documents(filter, page).total).toBe(2);
      expect(search.unread(query, { includeSuperseded: false }, { limit: 4, now: NOW })).toEqual(
        [],
      );
      expect(search.matching(query, ['A § sign.', ''])).toEqual([]);
    },
  );
});

describe('the words of a query as people type and paste them', () => {
  /** What the texts hold, by row, and queries that all have to find the same rows. */
  it.each<[string, { texts: string[]; queries: string[]; expected: number[] }]>([
    [
      'accents in either Unicode form, or none',
      {
        texts: ['Une café.', 'Une cafe\u0301.', 'A CAFE.', 'A cage.'],
        queries: ['café', 'cafe\u0301', 'cafe', 'CAFÉ', 'cafés'],
        expected: [1, 2, 3],
      },
    ],
    [
      'apostrophes, curly and straight',
      {
        texts: ['The client’s nonce.', "The client's nonce.", 'The clients.', 'A nonce.'],
        queries: ['client’s nonce', "client's nonce", '“client’s nonce”', '"client\'s nonce"'],
        expected: [1, 2],
      },
    ],
    [
      'any dash, and a word joined by one',
      {
        texts: ['The Retry-After field.', 'Retry–After it.', 'Retry after it.', 'After a retry.'],
        queries: ['Retry-After', 'retry–after', 'RETRY—AFTER', 'Retry\u2011After', '"retry after"'],
        expected: [1, 2, 3],
      },
    ],
    [
      'an underscore',
      {
        texts: ['An id_token.', 'An ID token.', 'A token id.', 'An id.'],
        queries: ['id_token', '"id token"', 'ID_TOKEN', 'id_tokens'],
        expected: [1, 2],
      },
    ],
    [
      'a media type',
      {
        texts: ['Send application/problem+json.', 'A problem in application json.', 'A problem.'],
        queries: ['application/problem+json', '"application/problem+json"'],
        expected: [1],
      },
    ],
    [
      'a section sign, joined to its number or not',
      {
        texts: ['See §15.6.4.', 'See § 15.6.4 of it.', 'Section 15.6.4.', 'See 4.15.6.', '15.6.40'],
        queries: ['§15.6.4', '§ 15.6.4', '15.6.4', '§\u00a015.6.4', '“§ 15.6.4”'],
        expected: [1, 2, 3],
      },
    ],
    [
      'the operators of the index',
      {
        texts: ['Zebra and walrus.', 'A walrus, or a zebra.', 'A zebra.', 'Zebras near walrus.'],
        queries: [
          'zebra walrus',
          'zebra AND walrus',
          'zebra OR walrus',
          'zebra* walrus*',
          '^zebra "walrus',
          '{zebra} : walrus',
          '-zebra +walrus',
        ],
        expected: [1, 2, 4],
      },
    ],
  ])('%s', async (_, { texts, queries, expected }) => {
    await add(lines('doc-1', ...texts));
    expect(queries.map((query) => [query, allWith(query)])).toEqual(
      queries.map((query) => [query, expected]),
    );
    for (const query of queries) expect(find(query).total).toBe(expected.length);
  });

  it.each<[string, number[]]>([
    // `NOT` is a word, and one that a standard can hold.
    ['zebra NOT walrus', [2]],
    // The text beside a bracket is one phrase with what stands before it.
    ['NEAR(zebra walrus, 2)', [3]],
    // The asterisk doesn't ask for the beginnings of words.
    ['zeb*', []],
    ['body:zebra', []],
  ])('has no operator in %j', async (query, expected) => {
    await add(
      lines('doc-1', 'Zebra, walrus.', 'Zebra, not walrus.', 'Near zebra: 2 walrus.', 'A 2.'),
    );
    expect(allWith(query)).toEqual(expected);
  });
});

describe('the order and the counts of sections', () => {
  it('has those with every word first, then those with some, and counts each', async () => {
    await add(
      lines(
        'doc-1',
        'Zebra zebra zebra zebra.',
        'Nothing of the kind.',
        'A walrus, at the end of a long text that has much else to say about it all, and a zebra.',
        'Walrus.',
        'Zebra and walrus.',
      ),
    );
    const page = find('zebra walrus');
    expect(rows(page).slice(0, 2)).toEqual([5, 3]);
    expect(rows(page).slice(2).sort()).toEqual([1, 4]);
    expect(page.hits.map(({ rowid, missing }) => [rowid, missing]).sort()).toEqual([
      [1, [1]],
      [3, []],
      [4, [0]],
      [5, []],
    ]);
    expect(page).toMatchObject({ total: 2, totalSomeTerms: 2, supersededMatches: 0 });
    // Rows 3 and 5 are in both lists, and 1 and 4 in the second one.
    expect(page.rowSum).toBe(3 + 5 + (1 + 3 + 4 + 5));
    expect(page).not.toHaveProperty('next');
  });

  it('fills up a page with those that have some words, and no page beyond its limit', async () => {
    await add(lines('doc-1', 'Zebra, walrus.', 'Zebra.', 'Zebra.', 'Walrus and zebra, both.'));
    expect(rows(find('zebra walrus', 1))).toEqual([1]);
    expect(rows(find('zebra walrus', 2))).toEqual([1, 4]);
    expect(find('zebra walrus', 3).hits).toHaveLength(3);
    expect(find('zebra walrus', 3).next).toEqual({ watermark: 4, returned: [1, 4, 2] });
    expect(find('zebra walrus', 4)).not.toHaveProperty('next');
  });

  it('puts the heading before the headings above it, and those before the text', async () => {
    const guide = (id: string, title: string, heading: string, text: string): Made => ({
      id,
      entry: { title },
      sections: [section('1', heading, [text])],
    });
    await add(
      guide('doc-1', 'Some guide', 'Some part', 'The zebra.'),
      guide('doc-2', 'Zebra guide', 'Some part', 'The thing.'),
      guide('doc-3', 'Some guide', 'Zebra part', 'The thing.'),
      guide('doc-4', 'Some guide', 'Some part', 'The thing.'),
    );
    const page = find('zebra');
    expect(rows(page)).toEqual([3, 2, 1]);
    // Only a text has places, and what matched above it isn't missing.
    expect(page.hits).toEqual([
      { rowid: 3, missing: [], matches: [] },
      { rowid: 2, missing: [], matches: [] },
      { rowid: 1, missing: [], matches: [{ start: 4, end: 9, terms: [0] }] },
    ]);
    expect(page.totalSomeTerms).toBe(0);
  });

  it('puts equal matches in the order of their rows', async () => {
    await add(lines('doc-1', ...Array.from({ length: 6 }, () => 'The zebra.')));
    expect(rows(find('zebra'))).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('which sections are searched', () => {
  const zebras = (id: string, more: Partial<Made> = {}): Made => ({
    ...lines(id, 'Zebra, walrus.', 'Zebra.'),
    ...more,
  });
  /** Rows 1 and 2, 3 and 4, and so on. */
  const FIVE = [
    zebras('current', { body: 'ietf', isCurrent: true }),
    zebras('unknown', { body: 'w3c' }),
    zebras('replaced', { body: 'ietf', isCurrent: false }),
    zebras('named', { body: 'ietf', isCurrent: true, scope: 'named' }),
    zebras('replaced-w3c', { body: 'w3c', isCurrent: false }),
  ];

  it.each<[string, SectionScope, { all: number[]; superseded: number }]>([
    ['the index', { includeSuperseded: false }, { all: [1, 3], superseded: 2 }],
    ['all of the index', { includeSuperseded: true }, { all: [1, 3, 5, 9], superseded: 0 }],
    ['one publisher', { bodies: ['ietf'], includeSuperseded: false }, { all: [1], superseded: 1 }],
    [
      'two publishers',
      { bodies: ['w3c', 'ietf'], includeSuperseded: true },
      { all: [1, 3, 5, 9], superseded: 0 },
    ],
    ['no publisher', { bodies: [], includeSuperseded: true }, { all: [], superseded: 0 }],
    ['named documents, whatever they are', { documents: [3, 4] }, { all: [5, 7], superseded: 0 }],
    ['no document', { documents: [] }, { all: [], superseded: 0 }],
  ])('in %s', async (_, scope, { all, superseded }) => {
    await add(...FIVE);
    const page = find('zebra walrus', 50, scope);
    expect(rows(page).slice(0, all.length)).toEqual(all);
    // Each document's second section has one word of the two, and the row after the first.
    expect(rows(page).slice(all.length)).toEqual(all.map((row) => row + 1));
    expect(page).toMatchObject({
      total: all.length,
      totalSomeTerms: all.length,
      supersededMatches: superseded,
    });
  });
});

describe('the places of the matches', () => {
  const placesOf = (query: string, text: string) => {
    const [hit] = find(query).hits;
    return hit?.matches.map(({ start, end, terms }) => [text.slice(start, end), terms]);
  };

  it.each<[string, { text: string; query: string; expected: [string, number[]][] }]>([
    [
      'in characters of two units, and in text that looks like marks',
      {
        text: '\u{1F600} <b>Zebra</b> \u0002 zebras <zebra>',
        query: 'zebra',
        expected: [
          ['Zebra', [0]],
          ['zebras', [0]],
          ['zebra', [0]],
        ],
      },
    ],
    [
      'of a phrase as one, and of its words alone as none',
      {
        text: 'After a retry, the Retry-After field, and retry.',
        query: 'Retry-After',
        expected: [['Retry-After', [0]]],
      },
    ],
    [
      'of phrases that overlap as one, with both',
      {
        text: 'The red zebra walrus and the red zebra.',
        query: '"red zebra" "zebra walrus"',
        expected: [
          ['red zebra walrus', [0, 1]],
          ['red zebra', [0]],
        ],
      },
    ],
    [
      'by the place of the term in the query',
      {
        text: 'A walrus and a zebra.',
        query: 'zebra walrus',
        expected: [
          ['walrus', [1]],
          ['zebra', [0]],
        ],
      },
    ],
  ])('are %s', async (_, { text, query, expected }) => {
    await add(lines('doc-1', text));
    expect(placesOf(query, text)).toEqual(expected);
  });

  it('are not those of a phrase whose words are there in other company', async () => {
    await add(lines('doc-1', 'A red zebra walrus.'));
    const [hit] = find('"red zebra" "zebra walrus" "red walrus"').hits;
    expect(hit).toEqual({
      rowid: 1,
      missing: [2],
      matches: [{ start: 2, end: 18, terms: [0, 1] }],
    });
  });

  it('go to the block they are in, and to both when a phrase runs from one into the next', async () => {
    const blocks = ['The zebra', '', 'walrus.', 'Zebra walrus'];
    await add({ id: 'doc-1', sections: [section('1', 'Part', blocks)] });
    const [hit] = find('"zebra walrus"').hits;
    const [stored] = documents.sections([1]);
    if (!hit || !stored) throw new Error('The section is missing.');
    expect(hit.matches).toHaveLength(2);
    const term = { terms: [0] };
    expect(blockMatches(stored.section, hit.matches)).toEqual([
      [{ start: 4, end: 9, ...term }],
      [],
      [{ start: 0, end: 6, ...term }],
      [{ start: 0, end: 12, ...term }],
    ]);
  });

  it('are none in blocks that have none, before and after', () => {
    const blocks = [section('1', 'Part', ['ab', 'cd', 'ef'])].flatMap((made) => made.blocks);
    const match = (start: number, end: number) => ({ start, end, terms: [0] });
    // The second block begins at 4 and ends before 6.
    expect(blockMatches({ blocks }, [match(4, 6)])).toEqual([[], [match(0, 2)], []]);
    expect(blockMatches({ blocks }, [match(0, 1), match(1, 2), match(8, 10)])).toEqual([
      [match(0, 1), match(1, 2)],
      [],
      [match(0, 2)],
    ]);
    expect(blockMatches({ blocks }, [])).toEqual([[], [], []]);
  });
});

/** Goes from page to page until there is no next one, and lets something happen in between. */
async function walk<P extends { next?: Walk }>(
  page: (after: Walk | undefined) => P,
  between: (pages: number) => Promise<void> = async () => {},
): Promise<P[]> {
  const pages: P[] = [];
  let after: Walk | undefined;
  do {
    if (pages.length === 100) throw new Error('The walk goes on without an end.');
    const next = page(after);
    pages.push(next);
    after = next.next;
    if (after) await between(pages.length);
  } while (after);
  return pages;
}

describe('a walk through sections', () => {
  /** Row `n` has both words, or one, or the other, or neither, as `n` leaves 1, 2, 3, or 0 when it is divided by four. */
  const TEXTS = ['Zebra and walrus.', 'One zebra here.', 'One walrus here.', 'Neither of them.'];
  const ROWS = 40;
  const rowsWhere = (isWanted: (rest: number) => boolean) =>
    Array.from({ length: ROWS }, (_, i) => i + 1).filter((row) => isWanted(row % 4));
  const both = rowsWhere((rest) => rest === 1);
  const one = rowsWhere((rest) => rest === 2 || rest === 3);
  beforeEach(async () => {
    // Texts of different lengths, so that the rank isn't the order of the rows.
    const texts = Array.from(
      { length: ROWS },
      (_, i) => `${TEXTS[i % 4]}${' And so on.'.repeat((i * 7) % 10)}`,
    );
    await add(...[0, 1, 2, 3].map((i) => lines(`doc-${i}`, ...texts.slice(i * 10, i * 10 + 10))));
  });

  it.each([1, 3, 10, 29, 30, 31])(
    'is the one long page in pieces of %i, while nothing is added',
    async (limit) => {
      const long = find('zebra walrus');
      expect(long.hits).toHaveLength(30);
      const pages = await walk((after) => find('zebra walrus', limit, INDEX, after));
      expect(pages.flatMap(rows)).toEqual(rows(long));
      expect(pages).toHaveLength(Math.ceil(30 / limit));
      expect(pages.slice(0, -1).every(({ hits }) => hits.length === limit)).toBe(true);
    },
  );

  it.each([1, 2, 7, 25])(
    'gives each match once, %i at a time, while better ones are added after every page',
    async (limit) => {
      const pages = await walk(
        (after) => find('zebra walrus', limit, INDEX, after),
        (count) =>
          add({
            id: `new-${count}`,
            sections: [
              section('1', 'Zebra walrus', ['Zebra walrus.']),
              section('2', 'Zebra', ['A zebra.']),
              section('3', 'Other', ['Neither.']),
            ],
          }),
      );
      const found = pages.flatMap(rows);
      expect(found).toHaveLength(30);
      expect(found.slice(0, both.length).sort((a, b) => a - b)).toEqual(both);
      expect(found.slice(both.length).sort((a, b) => a - b)).toEqual(one);
      expect(pages).toHaveLength(Math.ceil(30 / limit));
      const first = { total: both.length, totalSomeTerms: one.length, rowSum: pages[0]?.rowSum };
      expect(
        pages.map(({ total, totalSomeTerms, rowSum }) => ({ total, totalSomeTerms, rowSum })),
      ).toEqual(pages.map(() => first));

      // A new search has the ones that were added, and before the others.
      const added = pages.length - 1;
      const now = find('zebra walrus', 1);
      expect(now).toMatchObject({ total: 10 + added, totalSomeTerms: 20 + added });
      expect(rows(now)[0]).toBe(added === 0 ? rows(pages[0] ?? now)[0] : ROWS + 1);
    },
  );

  it('ends at once when what it left is no longer there', async () => {
    const { next } = find('zebra walrus', 29);
    expect(next?.returned).toHaveLength(29);
    const [left] = [...both, ...one].filter((row) => !next?.returned.includes(row));
    const stored = documents.find(Math.ceil((left ?? 0) / 10));
    await database.write(() => documents.remove(stored?.rowid ?? 0));
    const page = find('zebra walrus', 29, INDEX, next);
    expect(page.hits).toEqual([]);
    expect(page).not.toHaveProperty('next');
  });
});

describe('a search for documents', () => {
  const filter = (more: Partial<DocumentFilter> & { words?: string } = {}): DocumentFilter => {
    const { words, ...rest } = more;
    return {
      includeDrafts: true,
      sort: 'relevance',
      ...(words !== undefined && { query: search.query(words) }),
      ...rest,
    };
  };
  const found = (more: Parameters<typeof filter>[0], limit = 50, after?: Walk) =>
    search.documents(filter(more), { limit, after });

  it('ranks title and names over keywords, and those over the abstract', async () => {
    // Each has one word more in each field, so that only the field of the match differs.
    const about = (id: string, field: 'title' | 'abstract' | 'keywords' | 'aliases'): Made => {
      const word = (name: string) => (name === field ? 'zebra' : 'other');
      return {
        id,
        entry: {
          title: `A ${word('title')}`,
          abstract: `A ${word('abstract')}`,
          keywords: [word('keywords')],
          aliases: [word('aliases')],
        },
      };
    };
    await add(
      about('E1', 'abstract'),
      about('E2', 'keywords'),
      about('E3', 'aliases'),
      about('E4', 'title'),
      { id: 'E5' },
    );
    expect(found({ words: 'zebra' })).toEqual({
      entries: [3, 4, 2, 1],
      rowSum: 10,
      total: 4,
      withoutStaleDrafts: 0,
    });
  });

  it('puts the order of standing before the rank, and has every word or nothing', async () => {
    const titled = (id: string, title: string, tier: Made['tier']): Made => ({
      id,
      entry: { title, abstract: 'Some zebra.' },
      ...(tier && { tier }),
    });
    await add(
      titled('E1', 'Zebra zebra zebra', 4),
      titled('E2', 'Zebra zebra zebra', 3),
      titled('E3', 'Zebra zebra', 2),
      titled('E4', 'Some long title of an animal', 1),
      titled('E5', 'Zebra', 1),
    );
    expect(found({ words: 'zebra' }).entries).toEqual([5, 4, 3, 2, 1]);
    expect(found({ words: 'zebra animal' })).toMatchObject({ entries: [4], total: 1 });
    expect(found({ words: 'zebra walrus' })).toMatchObject({ entries: [], total: 0 });
  });

  it('has the newest first, and of two with one date the one listed later', async () => {
    const dates = ['2020-05-01', '2024', undefined, '2020-05-01', '2021-12', '2021-11-30'];
    await add(
      ...dates.map(
        (published, i): Made => ({ id: `E${i + 1}`, entry: { title: 'Zebra', published } }),
      ),
    );
    const newest = [2, 5, 6, 4, 1, 3];
    expect(found({ sort: 'newest' }).entries).toEqual(newest);
    expect(found({ sort: 'newest', words: 'zebra' }).entries).toEqual(newest);
    // There is nothing to rank by without words.
    expect(found({ sort: 'relevance' }).entries).toEqual(newest);
  });

  describe('with a filter', () => {
    /** In order: rows 1 to 8. */
    const EIGHT: Made[] = [
      { id: 'old', body: 'ietf', entry: { published: '1801', status: 'Historic', group: 'quic' } },
      { id: 'may', body: 'ietf', entry: { published: '2020-05', status: 'Internet Standard' } },
      { id: 'day', body: 'w3c', entry: { published: '2020-05-20', status: 'Working Draft' } },
      { id: 'undated', body: 'w3c', entry: { status: 'Note', group: 'QUIC' } },
      // Drafts by what the catalog makes of them, and one that became an RFC of its own.
      { id: 'live', body: 'ietf', isDraft: true, isCurrent: true, entry: { status: 'Active' } },
      { id: 'stale', body: 'ietf', isDraft: true, isCurrent: false, entry: { status: 'Expired' } },
      { id: 'done', body: 'ietf', isDraft: false, isCurrent: false, entry: { status: 'RFC' } },
      { id: 'ed', body: 'w3c', isDraft: true, isCurrent: false, entry: { status: 'Retired' } },
    ];
    beforeEach(() =>
      add(
        ...EIGHT.map((one) => ({
          ...one,
          entry: { published: undefined, title: 'Zebra', ...one.entry },
        })),
      ),
    );

    it.each<[string, Parameters<typeof filter>[0], number[], stale?: number]>([
      ['nothing but the stale draft left out', {}, [1, 2, 3, 4, 5, 7, 8], 1],
      ['no drafts, nor the one that is an RFC now', { includeDrafts: false }, [1, 2, 3, 4]],
      ['one publisher', { bodies: ['w3c'] }, [3, 4, 8]],
      ['one publisher with a stale draft', { bodies: ['ietf'] }, [1, 2, 5, 7], 1],
      ['no publisher', { bodies: [] }, []],
      ['a status in another case', { statuses: ['internet standard'] }, [2]],
      ['two statuses', { statuses: ['note', 'HISTORIC'] }, [1, 4]],
      ['the status of stale drafts, which has them', { statuses: ['expired'] }, [6]],
      ['that status without drafts', { statuses: ['expired'], includeDrafts: false }, []],
      ['a group in another case', { group: 'Quic' }, [1, 4]],
      ['words and a group', { words: 'zebra', group: 'quic', bodies: ['ietf'] }, [1]],
      // An entry with a year alone can be of any day in it.
      ['days in the year', { publishedAfter: '1801-03-10', publishedBefore: '1801-03-20' }, [1]],
      ['from the last day of a month', { publishedAfter: '2020-05-31' }, [2]],
      ['from the day itself', { publishedAfter: '2020-05-20' }, [2, 3]],
      ['from the next month', { publishedAfter: '2020-06' }, []],
      ['to the day itself', { publishedBefore: '2020-05-20' }, [1, 2, 3]],
      ['to the day before', { publishedBefore: '2020-05-19' }, [1, 2]],
      ['to the month', { publishedBefore: '2020-05' }, [1, 2, 3]],
      ['to the year', { publishedBefore: '2020' }, [1, 2, 3]],
      ['to the year before', { publishedBefore: '2019' }, [1]],
      ['from the year', { publishedAfter: '2020' }, [2, 3]],
    ])('has %s', (_, more, expected, stale = 0) => {
      const page = found(more);
      expect(page.entries.toSorted((a, b) => a - b)).toEqual(expected);
      expect(page.total).toBe(expected.length);
      expect(page.withoutStaleDrafts).toBe(stale);
      expect(page.rowSum).toBe(expected.reduce((sum, row) => sum + row, 0));
      // The same with words as without.
      expect(found({ words: 'zebra', ...more }).total).toBe(expected.length);
    });
  });

  it.each(
    [1, 2, 6, 13].flatMap((limit) => [
      { limit, words: 'zebra' },
      { limit, words: undefined },
    ]),
  )('gives each match once while entries are added: $limit at a time, $words', async (how) => {
    const { limit, words } = how;
    const entry = (i: number): Made => ({
      id: `E${i}`,
      entry: {
        title: i % 3 === 0 ? 'Some okapi' : `Zebra ${'of '.repeat(i % 4)}`,
        published: `20${10 + (i % 7)}`,
      },
    });
    await add(...Array.from({ length: 18 }, (_, i) => entry(i + 1)));
    const zebras = [1, 2, 4, 5, 7, 8, 10, 11, 13, 14, 16, 17];
    const expected = words ? zebras : Array.from({ length: 18 }, (_, i) => i + 1);

    const more = words === undefined ? {} : { words };
    const long = found(more);
    const still = await walk((after) => found(more, limit, after));
    expect(still.flatMap(({ entries }) => entries)).toEqual(long.entries);

    const pages = await walk(
      (after) => found(more, limit, after),
      // The newest there are, with nothing else in their title.
      (count) => add({ id: `new-${count}`, entry: { title: 'Zebra', published: '2026' } }),
    );
    const entries = pages.flatMap((page) => page.entries);
    expect(entries.toSorted((a, b) => a - b)).toEqual(expected);
    expect(pages).toHaveLength(Math.ceil(expected.length / limit));
    expect(pages.map(({ total, rowSum }) => [total, rowSum])).toEqual(
      pages.map(() => [expected.length, long.rowSum]),
    );
    expect(found(more).total).toBe(expected.length + pages.length - 1);
  });
});

describe('what is still unread', () => {
  const unread = (
    words: string,
    {
      limit = 4,
      now = NOW,
      ...scope
    }: Partial<Extract<SectionScope, { includeSuperseded: boolean }>> & {
      limit?: number;
      now?: number;
    } = {},
  ) => search.unread(search.query(words), { includeSuperseded: false, ...scope }, { limit, now });
  const titled = (id: string, title: string, more: Partial<Made> = {}): Made => ({
    id,
    ...more,
    entry: { title, ...more.entry },
  });
  const text = [section('1', 'Part', ['A text.'])];

  it('has entries with every word before entries with some, each by its rank', async () => {
    await add(
      titled('E1', 'Zebra zebra zebra zebra'),
      titled('E2', 'Okapi'),
      titled('E3', 'A long title that ends with a walrus and a zebra'),
      titled('E4', 'Zebra walrus'),
      titled('E5', 'Walrus among many other animals in the zoo'),
    );
    // The second has neither word, and nobody named its publisher.
    expect(unread('zebra walrus', { limit: 9 })).toEqual([4, 3, 1, 5]);
    expect(unread('zebra walrus', { limit: 3 })).toEqual([4, 3, 1]);
  });

  it('has an entry with every word first though another ranks higher by one of them', async () => {
    await add(
      titled('E1', 'Okapi okapi'),
      titled('E2', 'Some', { entry: { abstract: `A walrus ${'and more '.repeat(9)} okapi.` } }),
    );
    expect(unread('okapi')).toEqual([1, 2]);
    expect(unread('okapi walrus')).toEqual([2, 1]);
  });

  it('leaves out what is not for the index, what is stored whole, and what is no longer current', async () => {
    await add(
      titled('E1', 'Zebra', { sections: text }),
      titled('E2', 'Zebra', { sections: text, partial: true }),
      titled('E3', 'Zebra', { entry: { indexable: false } }),
      titled('E4', 'Zebra', { isCurrent: false }),
      titled('E5', 'Zebra', { body: 'ietf' }),
      titled('E6', 'Zebra'),
    );
    expect(unread('zebra')).toEqual([2, 5, 6]);
    expect(unread('zebra', { includeSuperseded: true })).toEqual([2, 4, 5, 6]);
    expect(unread('zebra', { bodies: ['ietf'] })).toEqual([5]);
  });

  it('leaves alone what failed until its time, and for good what has no text', async () => {
    await add(titled('E1', 'Zebra'), titled('E2', 'Zebra'), titled('E3', 'Zebra'));
    await database.write(() => {
      documents.enqueue([
        { entry: 1, priority: 1 },
        { entry: 2, priority: 1 },
      ]);
      documents.fail(1, 'broken', NOW);
      documents.markUnreadable(3, { why: 'no_text', scope: 'index', at: READ_AT, parser: 1 });
    });
    expect(unread('zebra')).toEqual([2]);
    expect(unread('zebra', { now: NOW + HOUR - 1 })).toEqual([2]);
    expect(unread('zebra', { now: NOW + HOUR })).toEqual([1, 2]);
  });

  /** `count` entries of a publisher, the first with the word, the best of the rest first. */
  const few = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      titled(`E${i + 1}`, i === 0 ? 'Zebra' : 'Okapi', {
        body: 'ecma',
        tier: i === 2 ? 2 : 1,
        entry: { published: `20${String(i + 10)}` },
      }),
    );

  it('goes on with the rest of a named publisher that has at most twelve left, newest first', async () => {
    await add(...few(12), titled('W1', 'Okapi', { body: 'w3c' }));
    expect(unread('zebra', { bodies: ['ecma'] })).toEqual([1, 12, 11, 10]);
    expect(unread('zebra', { bodies: ['ecma'], limit: 20 })).toEqual([
      1, 12, 11, 10, 9, 8, 7, 6, 5, 4, 2, 3,
    ]);
    expect(unread('zebra', { bodies: ['ecma'], limit: 1 })).toEqual([1]);
    // Nobody named them.
    expect(unread('zebra')).toEqual([1]);
  });

  it('does not when thirteen are left', async () => {
    await add(...few(13));
    expect(unread('zebra', { bodies: ['ecma'], limit: 20 })).toEqual([1]);
  });
});

describe('texts that are not in the index', () => {
  it('match in the word forms of a search, and only with every word', () => {
    const texts = ['Clients retry.', 'The client.', '', 'RETRIED by a client’s café', 'retry'];
    expect(search.matching(search.query('client retries'), texts)).toEqual([0, 3]);
    expect(search.matching(search.query('cafe\u0301'), texts)).toEqual([3]);
    expect(search.matching(search.query('"a client"'), texts)).toEqual([3]);
    // Nothing of one call is left for the next.
    expect(search.matching(search.query('client'), ['none'])).toEqual([]);
  });
});

describe('malformed and incompatible JSON in search queries', () => {
  it('guards json ->> in headed() and unread() against malformed or incompatible JSON', async () => {
    await add(
      {
        id: 'E1',
        entry: { title: 'Zebra spec' },
        sections: [section('1', 'Zebra', ['Body text.'])],
      },
      {
        id: 'E2',
        entry: { title: 'Zebra second' },
        sections: [section('1', 'Zebra', ['Second body.'])],
      },
    );
    await database.write(() => {
      database.prepare("UPDATE documents SET json = '{bad' WHERE rowid = 1").run();
      database.prepare('UPDATE documents SET json = \'{"partial":"yes"}\' WHERE rowid = 2').run();
      database.prepare("UPDATE sections SET json = '{bad' WHERE rowid = 1").run();
      database.prepare('UPDATE sections SET json = \'{"number":42}\' WHERE rowid = 2').run();
    });
    const log = watchLog();
    // Both malformed and non-boolean partial rows count as unread instead of crashing.
    expect(search.unread(search.query('zebra'), INDEX, { limit: 10, now: NOW })).toEqual([1, 2]);
    // Unreadable documents.json rows are excluded from section search total and hits.
    expect(search.sections(search.query('body'), INDEX, { limit: 10 })).toMatchObject({
      total: 0,
      hits: [],
    });
    // headed() does not throw malformed JSON or store_damaged on bad sections.json.
    expect(
      search.headed('zebra', { includeSuperseded: false, includeUncatalogued: false }, 10),
    ).toEqual([]);
    expect(log.some((line) => line.startsWith('warning: '))).toBe(true);
  });
});
