/**
 * @fileoverview Cursors of the three searches: what they carry, and that one which wasn't made for a call is refused before anybody is asked anything.
 * @module tests/services/search/walk-cursor
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import { encodeSearchCursor } from '../../../src/domain/cursor.js';
import {
  confirmCounts,
  decodeWalk,
  encodeWalk,
  type WalkStart,
} from '../../../src/services/search/walk-cursor.js';
import { listed, numbered } from '../index/fill-world.js';
import { type SearchWorld, searchWorld, section } from './search-world.js';

const TOOL = 'standards_search_sections';
const INDEX = 'index-1';
const refused = (problem: string) => ({
  code: JsonRpcErrorCode.InvalidParams,
  data: { reason: 'invalid_cursor', problem },
});

/** Three of everything that each search can find, under two words, and one more publisher whose list was never read. */
async function world() {
  const ids = numbered('RFC', 3);
  const made = await searchWorld({
    ietf: {
      bodies: ['ietf'],
      entries: ids.map((id) => listed('ietf', id, { title: `Zebra and walrus ${id}` })),
    },
    w3c: { bodies: ['w3c'], entries: [listed('w3c', 'css', { title: 'Zebra' })] },
  });
  await made.catalog.load({ bodies: ['ietf'], gives: 'entries' }, made.call());
  for (const id of ids) {
    await made.store(id, [
      section('1', 'Terminology', [
        {
          kind: 'definition',
          anchor: 'z',
          terms: ['zebra', 'walrus'],
          text: 'zebra\nwalrus\nOne.',
        },
      ]),
    ]);
  }
  made.asked.length = 0;
  return made;
}

/** Each search with the same two words to look for. */
const SEARCHES = {
  sections: (made: SearchWorld, word: string, more: object) =>
    made.sections({ query: word, bodies: ['ietf'], ...more }),
  find: (made: SearchWorld, word: string, more: object) =>
    made.find({ query: word, bodies: ['ietf'], ...more }),
  define: (made: SearchWorld, word: string, more: object) =>
    made.define({ term: word, bodies: ['ietf'], ...more }),
};
type Name = keyof typeof SEARCHES;
const names = Object.keys(SEARCHES) as Name[];

const cursorOf = async (made: SearchWorld, name: Name, word = 'zebra', more = {}) => {
  const { nextCursor } = await SEARCHES[name](made, word, { limit: 1, ...more });
  if (nextCursor === undefined) throw new Error('There is no second page.');
  return nextCursor;
};

describe('a cursor that is not from the same search', () => {
  it.each(names)('is refused by %s, and nobody is asked anything', async (name) => {
    const made = await world();
    const own = await cursorOf(made, name);
    const [another = name] = names.filter((each) => each !== name);
    const attempts: [string, string, object][] = [
      ['other_tool', 'zebra', { cursor: await cursorOf(made, another) }],
      ['other_arguments', 'zebra', { cursor: await cursorOf(made, name, 'walrus') }],
      ['other_arguments', 'walrus', { cursor: own }],
      // A publisher whose list was never read would be asked for it.
      ['other_arguments', 'zebra', { cursor: own, bodies: ['ietf', 'w3c'] }],
      ['other_arguments', 'zebra', { cursor: own, bodies: undefined }],
      ['damaged', 'zebra', { cursor: own.slice(0, -1) }],
      ['damaged', 'zebra', { cursor: own.slice(0, 20) }],
      ['damaged', 'zebra', { cursor: own.slice(own.indexOf('.')) }],
      ['damaged', 'zebra', { cursor: own.slice(0, own.indexOf('.')) }],
      ['damaged', 'zebra', { cursor: `${own}.${own}` }],
      ['damaged', 'zebra', { cursor: '…' }],
    ];
    if (name === 'find') {
      attempts.push(['other_arguments', 'zebra', { cursor: own, sort: 'newest' }]);
      attempts.push(['other_arguments', 'zebra', { cursor: own, includeDrafts: false }]);
      attempts.push(['other_arguments', 'zebra', { cursor: own, statuses: ['Final'] }]);
      attempts.push(['other_arguments', 'zebra', { cursor: own, group: 'http' }]);
      attempts.push(['other_arguments', 'zebra', { cursor: own, publishedAfter: '2001' }]);
    } else {
      attempts.push(['other_arguments', 'zebra', { cursor: own, includeSuperseded: true }]);
      attempts.push(['other_arguments', 'zebra', { cursor: own, documents: ['css'] }]);
      const documents = ['RFC 1', 'rfc 2'];
      const named = await cursorOf(made, name, 'zebra', { documents });
      attempts.push(['other_arguments', 'zebra', { cursor: named }]);
      attempts.push(['other_arguments', 'zebra', { cursor: named, documents: ['RFC 1', 'css'] }]);
      // The same ones in another order are the same search.
      const again = { cursor: named, documents: ['RFC 2', 'RFC 1', 'rfc 1'] };
      expect(await SEARCHES[name](made, 'zebra', again)).toMatchObject({ total: 2 });
    }
    made.asked.length = 0;

    for (const [problem, word, more] of attempts) {
      await expect(SEARCHES[name](made, word, more), JSON.stringify(more)).rejects.toMatchObject(
        refused(problem),
      );
    }

    expect(made.asked).toEqual([]);
    // The cursor itself is good.
    expect(await SEARCHES[name](made, 'zebra', { cursor: own })).toMatchObject({ total: 3 });
  });

  it('is refused where the rows are numbered otherwise', async () => {
    const [here, there] = [await world(), await world()];
    const cursor = await cursorOf(there, 'sections');
    await expect(SEARCHES.sections(here, 'zebra', { cursor })).rejects.toMatchObject(
      refused('other_index'),
    );
  });

  it.each(names)(
    'is from the same search in %s for a blank one, spaces around it, and other spellings',
    async (name) => {
      const made = await world();
      const own = await cursorOf(made, name);
      const first = await SEARCHES[name](made, 'zebra', { limit: 2, cursor: ' \n' });
      expect(first).toMatchObject({ total: 3 });
      expect(first.nextCursor).toBeDefined();
      for (const [word, more] of [
        [' ZEBRAS ', { cursor: ` ${own}\n` }],
        ['zebra', { cursor: own, bodies: ['ietf', 'ietf'], limit: 500 }],
      ] as const) {
        const last = await SEARCHES[name](made, word, more);
        expect(last).toMatchObject({ total: 3 });
        expect(last.nextCursor).toBeUndefined();
      }
    },
  );
});

describe('a start', () => {
  const args = { query: ['zebra'] };
  const walk = { returned: [3, 1], watermark: 9 };
  const start: WalkStart = {
    counts: [3, 0, 12],
    texts: [
      { rowid: 4 },
      { rowid: 7, version: { isLatest: false, url: 'https://w3c.test/é', version: '2020-02-02' } },
    ],
  };
  /** A cursor whose digests are right, whatever it starts with. */
  const forged = (head: string) => {
    const rest = encodeSearchCursor(TOOL, { ...args, start: head }, INDEX, walk);
    return `${head}.${rest}`;
  };
  const base64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

  it('comes back as it was sent, with the walk', () => {
    const cursor = encodeWalk(TOOL, args, INDEX, start, walk);
    expect(cursor).toBe(forged(base64(start)));
    expect(cursor).toMatch(/^[\w-]+\.[\w-]+$/);
    expect(decodeWalk(TOOL, args, INDEX, cursor ?? '')).toEqual({
      start,
      walk: { returned: [1, 3], watermark: 9 },
    });
  });

  it.each<[string, unknown]>([
    ['another key', { ...start, more: 1 }],
    ['another key of a text', { ...start, texts: [{ rowid: 4, scope: 'index' }] }],
    [
      'a version with another key',
      { ...start, texts: [{ rowid: 4, version: { ...start.texts?.[1]?.version, id: 1 } }] },
    ],
    [
      'a version without its address',
      { ...start, texts: [{ rowid: 4, version: { isLatest: true, version: '1' } }] },
    ],
    ['a row number that is negative', { ...start, texts: [{ rowid: -1 }] }],
    ['a row number that is broken', { ...start, texts: [{ rowid: 4.5 }] }],
    ['a row number that is text', { ...start, texts: [{ rowid: '4' }] }],
    ['a row number that is missing', { ...start, texts: [{}] }],
    ['no counts', { texts: [] }],
    ['a count that is text', { counts: ['3'] }],
    ['a count past what a number can hold', { counts: [2 ** 60] }],
    ['a list', [3]],
    ['nothing', null],
  ])('is refused with %s, though its digest is right', (_, value) => {
    // The same way of making one is accepted for a start as it should be.
    expect(decodeWalk(TOOL, args, INDEX, forged(base64({ counts: [1] }))).start).toEqual({
      counts: [1],
    });
    expect(() => decodeWalk(TOOL, args, INDEX, forged(base64(value)))).toThrow(
      expect.objectContaining(refused('damaged')),
    );
  });

  it('is refused when it is that of another walk, or not JSON', () => {
    const cursor = forged(base64(start));
    const rest = cursor.slice(cursor.indexOf('.'));
    expect(() => decodeWalk(TOOL, args, INDEX, `${base64({ counts: [99] })}${rest}`)).toThrow(
      expect.objectContaining(refused('other_arguments')),
    );
    for (const head of ['e30x', '', '%7B']) {
      expect(() => decodeWalk(TOOL, args, INDEX, forged(head)), head).toThrow(
        expect.objectContaining(refused('damaged')),
      );
    }
  });

  it('is refused with any one character changed, left out, or put in', () => {
    const cursor = forged(base64(start));
    let tries = 0;
    for (let i = 0; i < cursor.length; i += 1) {
      const other = cursor[i] === 'A' ? 'B' : 'A';
      for (const damaged of [
        cursor.slice(0, i) + other + cursor.slice(i + 1),
        cursor.slice(0, i) + cursor.slice(i + 1),
        `${cursor.slice(0, i)}${other}${cursor.slice(i)}`,
      ]) {
        tries += 1;
        expect(() => decodeWalk(TOOL, args, INDEX, damaged), damaged).toThrow(
          expect.objectContaining({ code: JsonRpcErrorCode.InvalidParams }),
        );
      }
    }
    expect(tries).toBe(3 * cursor.length);
  });
});

describe('confirmCounts', () => {
  it.each<[string, number[]]>([
    ['one fewer', [2, 5]],
    ['another sum', [3, 6]],
    ['the two in the other order', [5, 3]],
    ['one count too few', [3]],
    ['one count too many', [3, 5, 0]],
  ])('refuses %s', (_, now) => {
    expect(() => confirmCounts({ counts: [3, 5] }, [3, 5])).not.toThrow();
    expect(() => confirmCounts({ counts: [3, 5] }, now)).toThrow(
      expect.objectContaining(refused('changed_document')),
    );
  });
});
