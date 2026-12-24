/**
 * @fileoverview Walks through all pages of the three searches while documents are stored, replaced, and removed between the pages.
 * @module tests/services/search/search-walks
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../src/domain/model.js';
import { listed, numbered } from '../index/fill-world.js';
import { type SearchWorld, searchWorld, section } from './search-world.js';

interface Page {
  /** One for each result, and no two alike. */
  keys: string[];
  nextCursor?: string | undefined;
  total: number;
}

/** Follows the cursors for as many pages as there have to be. `limits` are taken in turn. */
async function walk(
  read: (page: { cursor?: string; limit: number }) => Promise<Page>,
  { limits, pages }: { limits: readonly number[]; pages: number },
  between: (page: number) => Promise<void> = async () => {},
): Promise<Page[]> {
  const seen: Page[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < pages; i += 1) {
    if (i > 0) await between(i);
    const limit = limits[i % limits.length] ?? 0;
    const page = await read({ limit, ...(cursor !== undefined && { cursor }) });
    seen.push(page);
    cursor = page.nextCursor;
    if (cursor === undefined && i < pages - 1) throw new Error(`The walk ended at page ${i + 1}.`);
  }
  expect(cursor).toBeUndefined();
  return seen;
}

const sizes = (pages: readonly Page[]) => pages.map(({ keys }) => keys.length);
const keysOf = (pages: readonly Page[]) => pages.flatMap(({ keys }) => keys);

const changed = {
  code: JsonRpcErrorCode.InvalidParams,
  data: { reason: 'invalid_cursor', problem: 'changed_document' },
};

/** For 22 results: every one by itself, seven at a time, and a page size that changes on the way. */
const WALKS_OF_22: {
  /** For the search over sections. */
  documents?: string[];
  /** How many results each page has. */
  expected: number[];
  limits: number[];
  pages: number;
}[] = [
  { limits: [1], pages: 22, expected: Array(22).fill(1) },
  { limits: [7], pages: 4, expected: [7, 7, 7, 1] },
  { limits: [1, 7], pages: 6, expected: [1, 7, 1, 7, 1, 5] },
];

describe('a walk through sections', () => {
  const both = (id: string, more = '') => section(id, 'Rule', [`A zebra and a walrus. ${more}`]);
  const one = (id: string, more = '') => section(id, 'Rule', [`A zebra by itself. ${more}`]);
  const none = (id: string) => section(id, 'Rule', ['Nothing of the kind.']);

  /** Two documents with 13 sections of both words and 9 of one, and others that are still to come. */
  const startSections = async () => {
    const old = ['RFC1', 'RFC2', 'RFC3', 'RFC4'];
    const world = await searchWorld({
      ietf: {
        bodies: ['ietf'],
        entries: [...old, ...numbered('RFC90', 30)].map((id) => listed('ietf', id)),
      },
    });
    await world.list();
    const texts = {
      RFC1: Array.from({ length: 12 }, (_, i) => (i % 3 === 0 ? one : both)(`${i + 1}`)),
      RFC2: Array.from({ length: 12 }, (_, i) => (i < 5 ? both : i < 10 ? one : none)(`${i + 1}`)),
    };
    await world.store('RFC1', texts.RFC1);
    await world.store('RFC2', texts.RFC2);
    await world.store('RFC3', [none('1')]);
    return { texts, world };
  };

  const reader =
    (world: SearchWorld, more: Parameters<SearchWorld['sections']>[0]) =>
    async (page: { cursor?: string; limit: number }) => {
      const { nextCursor, results, total, totalSomeWords } = await world.sections({
        ...more,
        ...page,
      });
      return {
        nextCursor,
        total: total * 100 + totalSomeWords,
        keys: results.map(
          ({ document, missing, section: { id } }) =>
            `${missing.length} ${document.entry.id} ${id}`,
        ),
      };
    };
  const query = 'zebra walrus';

  it.each(WALKS_OF_22)('is the one long page in pieces: $limits', async ({ expected, ...how }) => {
    const { world } = await startSections();
    const whole = await reader(world, { query })({ limit: 500 });
    expect(whole).toMatchObject({ total: 1309, nextCursor: undefined });
    expect(new Set(whole.keys).size).toBe(22);

    const pages = await walk(reader(world, { query }), how);
    expect(sizes(pages)).toEqual(expected);
    expect(keysOf(pages)).toEqual(whole.keys);
    expect(world.asked).toEqual([]);
  });

  it.each([
    ...WALKS_OF_22,
    ...WALKS_OF_22.map((each) => ({ ...each, documents: ['RFC 1', 'RFC 2'] })),
  ])(
    'repeats and skips nothing while others are stored, reworded, and removed: $limits $documents',
    async ({ documents, expected, ...how }) => {
      const { texts, world } = await startSections();
      const read = reader(world, { query, ...(documents && { documents }) });
      const before = await read({ limit: 500 });

      const pages = await walk(read, how, async (page) => {
        await world.store(`RFC90${page}`, [
          both('1'),
          one('2'),
          both('3', 'Zebra walrus. '.repeat(9)),
        ]);
        await world.store(
          'RFC2',
          texts.RFC2.map(({ id }, i) =>
            (i < 5 ? both : i < 10 ? one : none)(id, `Words of page ${page}. `.repeat(page)),
          ),
        );
        if (page === 1) await world.remove('RFC3');
        if (page === 2) await world.store('RFC4', [both('1')], { scope: 'named' });
      });

      expect(sizes(pages)).toEqual(expected);
      expect(keysOf(pages).sort()).toEqual(before.keys.sort());
      // Every page gives the counts of the first, and those with every word come before the others.
      expect(new Set(pages.map(({ total }) => total))).toEqual(new Set([1309]));
      const missing = keysOf(pages).map((key) => key.slice(0, 1));
      expect(missing).toEqual(['0'.repeat(13), '1'.repeat(9)].flatMap((half) => [...half]));
      // The others were there to be found.
      const after = await reader(world, { query })({ limit: 500 });
      expect(after.keys).toHaveLength(22 + 3 * (how.pages - 1));
    },
  );

  type Texts = Record<'RFC1' | 'RFC2', ParsedSection[]>;
  it.each<[string, (world: SearchWorld, texts: Texts) => Promise<void>]>([
    [
      'a section loses the words',
      (world, { RFC2 }) => world.store('RFC2', RFC2.with(9, none('10'))),
    ],
    ['a section gets them', (world, { RFC2 }) => world.store('RFC2', RFC2.with(10, one('11')))],
    [
      'one section loses them and another gets them',
      (world, { RFC2 }) => world.store('RFC2', RFC2.with(9, none('10')).with(10, one('11'))),
    ],
    [
      'one gets every word and another keeps only some',
      (world, { RFC2 }) => world.store('RFC2', RFC2.with(4, one('5')).with(5, both('6'))),
    ],
    ['a document is removed', (world) => world.remove('RFC2')],
    [
      'a document is no longer current',
      (world) =>
        world.relist('ietf', [
          listed('ietf', 'RFC1'),
          listed('ietf', 'RFC2', { supersededBy: ['RFC1'] }),
          ...['RFC3', 'RFC4', ...numbered('RFC90', 30)].map((id) => listed('ietf', id)),
        ]),
    ],
  ])('is refused when %s', async (_, change) => {
    const { texts, world } = await startSections();
    const { nextCursor } = await world.sections({ query, limit: 3 });
    expect(nextCursor).toBeDefined();
    await change(world, texts);
    await expect(world.sections({ query, cursor: nextCursor })).rejects.toMatchObject(changed);
    // A new search has what is there now.
    expect((await world.sections({ query })).results).toHaveLength(10);
  });
});

describe('a walk through documents', () => {
  const zebras = (count: number) =>
    numbered('rest-', count).map((id) => listed('w3c', id, { title: `The zebra of ${id}` }));
  /** Three with just the title that is asked for, a draft that nobody has taken on with the same, and 18 others. */
  const entries = () => ({
    ietf: [
      listed('ietf', 'draft-zebra', {
        title: 'Zebra',
        status: 'Active',
        adopted: false,
        indexable: false,
      }),
      listed('ietf', 'RFC1', { title: 'Zebra', supersededBy: ['RFC2'], published: '2024-01-01' }),
      listed('ietf', 'RFC2', { title: 'Something else' }),
    ],
    w3c: [
      ...zebras(18),
      listed('w3c', 'exact-old', { title: 'Zebra', published: '2001-01-01' }),
      listed('w3c', 'exact-new', { title: 'Zebra', published: '2011-01-01' }),
    ],
  });
  const startDocuments = async () => {
    const { ietf, w3c } = entries();
    const world = await searchWorld({
      ietf: { bodies: ['ietf'], entries: ietf },
      w3c: { bodies: ['w3c'], entries: w3c },
    });
    await world.list();
    return world;
  };
  const reader =
    (world: SearchWorld, more: Parameters<SearchWorld['find']>[0]) =>
    async (page: { cursor?: string; limit: number }) => {
      const { nextCursor, results, total } = await world.find({ ...more, ...page });
      return { nextCursor, total, keys: results.map(({ entry }) => entry.id) };
    };

  it.each(WALKS_OF_22)(
    'has the exact titles first and each document once, while a list grows: $limits',
    async ({ expected, ...how }) => {
      const world = await startDocuments();
      const { ietf, w3c } = entries();
      const read = reader(world, { query: 'zebra' });
      const before = await read({ limit: 500 });
      expect(before.keys.slice(0, 3)).toEqual(['exact-new', 'exact-old', 'RFC1']);
      expect(before.keys.at(-1)).toBe('draft-zebra');
      expect([...before.keys].sort()).toEqual(
        [...ietf, ...w3c]
          .map(({ id }) => id)
          .filter((id) => id !== 'RFC2')
          .sort(),
      );

      const pages = await walk(read, how, (page) =>
        world.relist('w3c', [
          ...w3c,
          ...numbered('new-', page).map((id) => listed('w3c', id, { title: 'Zebra' })),
        ]),
      );

      expect(sizes(pages)).toEqual(expected);
      expect(keysOf(pages).slice(0, 3)).toEqual(before.keys.slice(0, 3));
      expect(keysOf(pages).at(-1)).toBe('draft-zebra');
      expect(keysOf(pages).sort()).toEqual(before.keys.sort());
      expect(new Set(pages.map(({ total }) => total))).toEqual(new Set([22]));
      expect((await read({ limit: 500 })).keys).toHaveLength(22 + how.pages - 1);
    },
  );

  it.each(WALKS_OF_22)(
    'keeps to the dates when the newest are wanted: $limits',
    async ({ expected, ...how }) => {
      // Two of each date, and of these the later one in the list comes first.
      const dated = numbered('doc-', 22).map((id, i) =>
        listed('w3c', id, { published: `${2001 + Math.floor(i / 2)}` }),
      );
      const world = await searchWorld({ w3c: { bodies: ['w3c'], entries: dated } });
      await world.list();
      const read = reader(world, { bodies: ['w3c'] });
      const pages = await walk(read, how, (page) =>
        world.relist('w3c', [...dated, listed('w3c', `new-${page}`, { published: '2026' })]),
      );
      expect(sizes(pages)).toEqual(expected);
      expect(keysOf(pages)).toEqual(dated.map(({ id }) => id).reverse());
    },
  );

  it.each<[string, (list: ReturnType<typeof zebras>) => ReturnType<typeof zebras>]>([
    ['a document leaves its list', (list) => list.slice(1)],
    [
      'one title loses the word and another gets it',
      ([first, second, ...rest]) => [
        listed('w3c', first?.id ?? '', { title: 'Something else' }),
        listed('w3c', second?.id ?? '', { title: 'Zebra now' }),
        ...rest,
      ],
    ],
  ])('is refused when %s', async (_, change) => {
    const start = [...zebras(18).with(1, listed('w3c', 'rest-2', { title: 'Something else' }))];
    const world = await searchWorld({ w3c: { bodies: ['w3c'], entries: start } });
    await world.list();
    const { nextCursor, total } = await world.find({ query: 'zebra', limit: 3 });
    expect(total).toBe(17);
    await world.relist('w3c', change(start));
    await expect(world.find({ query: 'zebra', cursor: nextCursor })).rejects.toMatchObject(changed);
  });
});

describe('a walk through definitions', () => {
  /** In the reverse of the order they are wanted in. */
  const ids = numbered('spec-', 22);
  const text = (id: string, words = `A zebra of ${id}.`) => [
    section('1', 'Terminology', [
      { kind: 'definition', anchor: 'zebra', terms: ['zebra'], text: `zebra\n${words}` },
      { kind: 'definition', anchor: 'okapi', terms: ['okapi'], text: 'okapi\nNo zebra.' },
    ]),
  ];
  const startDefinitions = async () => {
    const entries = [
      ...ids.map((id, i) => listed('w3c', id, { published: `${2001 + i}-01-01` })),
      ...numbered('new-', 30).map((id) => listed('w3c', id, { published: '2026-01-01' })),
    ];
    const world = await searchWorld({
      w3c: { bodies: ['w3c'], entries },
      // It knows the same places of the first ten, and has no words.
      webref: {
        bodies: ['w3c'],
        gives: ['definitions'],
        needs: ['w3c'],
        definitions: ids.slice(0, 10).map((entryId) => ({
          term: 'zebra',
          basis: 'marked' as const,
          entryId,
          anchor: 'zebra',
          definedFor: 'animals',
          url: `https://w3c.test/${entryId}#zebra`,
        })),
      },
    });
    await world.list();
    // The text of the first is still to come: a list alone knows its definition.
    for (const id of ids.slice(1)) await world.store(id, text(id));
    return world;
  };
  const reader =
    (world: SearchWorld, more: Parameters<SearchWorld['define']>[0]) =>
    async (page: { cursor?: string; limit: number }) => {
      const { definitions, nextCursor, total } = await world.define({ ...more, ...page });
      return {
        nextCursor,
        total,
        keys: definitions.map(({ definition: { entryId = '' } }) => entryId),
      };
    };

  it.each(WALKS_OF_22)(
    'has each place once, the newest first, while others are stored: $limits',
    async ({ expected, ...how }) => {
      const world = await startDefinitions();
      const pages = await walk(reader(world, { term: 'Zebras' }), how, async (page) => {
        await world.store(`new-${page}`, text(`new-${page}`));
        await world.store('spec-5', text('spec-5', `Reworded ${page} times.`));
        // Now its own words stand beside the list's entry for the same place.
        if (page === 1) await world.store('spec-1', text('spec-1'));
      });
      expect(sizes(pages)).toEqual(expected);
      expect(keysOf(pages)).toEqual([...ids].reverse());
      expect(new Set(pages.map(({ total }) => total))).toEqual(new Set([22]));
      expect(world.asked).toEqual([]);
      const after = await world.define({ term: 'zebra', limit: 500 });
      expect(after.total).toBe(22 + how.pages - 1);
    },
  );

  it.each<[string, (world: SearchWorld) => Promise<void>]>([
    ['a document is removed', (world) => world.remove('spec-22')],
    [
      'a document no longer defines the term',
      (world) => world.store('spec-22', [section('1', 'Terminology', ['No zebra.'])]),
    ],
  ])('is refused when %s', async (_, change) => {
    const world = await startDefinitions();
    const { nextCursor } = await world.define({ term: 'zebra', limit: 3 });
    expect(nextCursor).toBeDefined();
    await change(world);
    await expect(world.define({ term: 'zebra', cursor: nextCursor })).rejects.toMatchObject(
      changed,
    );
  });
});
