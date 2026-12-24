/**
 * @fileoverview The search over sections: what it goes through, in which order, what it counts, and what it says of each section.
 * @module tests/services/search/search-service
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { SectionResults } from '../../../src/services/search/search-service.js';
import { listed, numbered } from '../index/fill-world.js';
import {
  isWaiting,
  linesOf,
  type SearchWorld,
  searchWorld,
  section,
  until,
} from './search-world.js';

/** Each result as `RFC1 2.1`. */
const places = ({ results }: SectionResults) =>
  results.map(({ document, section: { id } }) => `${document.entry.id} ${id}`);

const passages = ({ results }: SectionResults) => results.map(({ passage }) => passage?.text);

/** One publisher whose documents are all known and none is stored. */
async function shelf(...ids: string[]) {
  const world = await searchWorld({
    ietf: { bodies: ['ietf'], entries: ids.map((id) => listed('ietf', id)) },
  });
  await world.list();
  return world;
}

describe('order', () => {
  it('has sections with every word first, however much another has of one of them', async () => {
    const world = await shelf('RFC1');
    // In the reverse of the order they are wanted in.
    await world.store('RFC1', [
      section('1', 'Other', [`One walrus. ${'More words. '.repeat(40)}`]),
      section('2', 'Zebra, zebra', ['Zebra. Zebra zebra.']),
      section('3', 'Other', [`A zebra. ${'More words. '.repeat(80)} And a walrus.`]),
    ]);
    const page = await world.sections({ query: 'zebra walrus' });
    expect(places(page)).toEqual(['RFC1 3', 'RFC1 2', 'RFC1 1']);
    expect(page.results.map(({ missing }) => missing)).toEqual([[], ['walrus'], ['zebra']]);
    expect(page).toMatchObject({ total: 1, totalSomeWords: 2 });
  });

  it('has headings before the headings above, and those before the text', async () => {
    const world = await shelf('RFC1');
    await world.store('RFC1', [
      section('1', 'Other', ['A zebra walks.']),
      section('2', 'Zebra', ['An okapi walks.']),
      section('2.1', 'Other', ['An okapi walks.']),
      section('3', 'Zebra', ['An okapi walks.']),
    ]);
    const page = await world.sections({ query: 'zebra' });
    expect(places(page)).toEqual(['RFC1 2', 'RFC1 3', 'RFC1 2.1', 'RFC1 1']);
    expect(page.results[2]?.path).toEqual(['2 Zebra']);
  });

  it.each([
    [2, ['RFC1 1', 'RFC1 2']],
    [3, ['RFC1 1', 'RFC1 2', 'RFC1 3']],
    [4, ['RFC1 1', 'RFC1 2', 'RFC1 3', 'RFC1 4']],
  ])('gives sections with some words the room that is left of %i', async (limit, expected) => {
    const world = await shelf('RFC1');
    await world.store('RFC1', [
      section('4', 'Zebra', ['Zebra.']),
      section('1', 'Zebra walrus', ['One.']),
      section('2', 'Zebra walrus', ['One.']),
      section('3', 'Zebra walrus', ['One.']),
    ]);
    const page = await world.sections({ query: 'zebra walrus', limit });
    expect(places(page)).toEqual(expected);
    expect(page).toMatchObject({ total: 3, totalSomeWords: 1 });
    expect(page.nextCursor === undefined).toBe(limit === 4);
  });

  it('names each document once, in the order it first appears', async () => {
    const world = await shelf('RFC1', 'RFC2', 'RFC3');
    await world.store('RFC1', [section('1', 'Other', ['A zebra among many other words.'])]);
    await world.store('RFC3', [section('1', 'Other', ['Nothing.'])]);
    await world.store('RFC2', [
      section('1', 'Other', ['Another zebra among just as many more words than that.']),
      section('2', 'Zebra', ['A zebra.']),
    ]);
    const page = await world.sections({ query: 'zebra' });
    expect(places(page)).toEqual(['RFC2 2', 'RFC1 1', 'RFC2 1']);
    expect(page.documents.map(({ entry }) => entry.id)).toEqual(['RFC2', 'RFC1']);
    expect(page.results[2]?.document).toBe(page.documents[0]);
  });
});

describe('what a search goes through', () => {
  const zebra = [section('1', 'Scope', ['A zebra.'])];

  it('never has a document that is stored because a call named it, but in a call that names it', async () => {
    const world = await searchWorld(
      {
        ietf: {
          bodies: ['ietf'],
          entries: [listed('ietf', 'RFC1'), listed('ietf', 'draft-x', { indexable: false })],
        },
      },
      { 'draft-x': [section('1', 'Scope', ['A zebra in a draft.'])] },
    );
    await world.list();
    await world.store('RFC1', zebra);

    const named = await world.sections({ query: 'zebra', documents: ['draft-x'] });
    expect(passages(named)).toEqual(['A zebra in a draft.']);
    expect(world.stored('draft-x')).toMatchObject({ state: 'stored', scope: 'named' });

    const others = await world.sections({ query: 'zebra', includeSuperseded: true });
    expect(passages(others)).toEqual(['A zebra.']);
    expect(others).toMatchObject({ total: 1, totalSomeWords: 0, supersededMatches: 0 });
    expect(others.coverage).toMatchObject([{ documents: 1, indexed: 1, isComplete: true }]);

    const both = await world.sections({ query: 'zebra', documents: ['RFC 1', 'draft-x'] });
    expect(passages(both).sort()).toEqual(['A zebra in a draft.', 'A zebra.']);
    expect(world.asked).toEqual(['read draft-x']);
  });

  it('has an older version only where a call names that version', async () => {
    const latest = { isLatest: true, published: '2024-01-01', version: '2024-01-01', url: 'u' };
    const older = { isLatest: false, published: '2020-02-02', version: '2020-02-02', url: 'v' };
    const world = await searchWorld(
      {
        w3c: {
          bodies: ['w3c'],
          entries: [listed('w3c', 'css', { published: '2024-01-01' })],
          versions: { css: [latest, older] },
        },
      },
      {
        css: [section('1', 'Scope', ['The new zebra.'])],
        'css@2020-02-02': [section('1', 'Scope', ['The old zebra.'])],
      },
    );
    const old = await world.sections({ query: 'zebra', documents: ['css @2020-02-02'] });
    expect(passages(old)).toEqual(['The old zebra.']);
    expect(old.results[0]?.document.version).toEqual(older);
    expect(old.coverage).toMatchObject([{ body: 'w3c', documents: 1, indexed: 1 }]);

    const now = await world.sections({ query: 'zebra', documents: ['css'] });
    expect(passages(now)).toEqual(['The new zebra.']);
    expect(now.results[0]?.document).not.toHaveProperty('version');
    expect(passages(await world.sections({ query: 'zebra' }))).toEqual(['The new zebra.']);
  });

  it('leaves out documents no longer current and counts what they have of every word, unless it is asked for them', async () => {
    const world = await searchWorld({
      ietf: {
        bodies: ['ietf'],
        entries: [
          listed('ietf', 'RFC1', { supersededBy: ['RFC2'] }),
          listed('ietf', 'RFC2'),
          listed('ietf', 'RFC3', { status: 'Unheard Of' }),
        ],
      },
    });
    await world.list();
    const both = section('1', 'Scope', ['Zebra and walrus.']);
    await world.store('RFC1', [both, section('2', 'More', ['Zebra, walrus.'])]);
    await world.store('RFC2', [both, section('2', 'More', ['One walrus.'])]);
    // Of this one nobody knows whether it is current, and that is no reason to leave it out.
    await world.store('RFC3', [both]);
    expect(world.entry('RFC3').currency).not.toHaveProperty('isCurrent');

    const current = await world.sections({ query: 'zebra walrus' });
    expect(places(current).sort()).toEqual(['RFC2 1', 'RFC2 2', 'RFC3 1']);
    expect(current).toMatchObject({ total: 2, totalSomeWords: 1, supersededMatches: 2 });

    const all = await world.sections({ query: 'zebra walrus', includeSuperseded: true });
    expect(places(all).sort()).toEqual(['RFC1 1', 'RFC1 2', 'RFC2 1', 'RFC2 2', 'RFC3 1']);
    expect(all).toMatchObject({ total: 4, totalSomeWords: 1, supersededMatches: 0 });

    // A document that a call names is searched whether or not it is current.
    const old = await world.sections({ query: 'zebra walrus', documents: ['RFC 1'] });
    expect(old).toMatchObject({ total: 2, totalSomeWords: 0, supersededMatches: 0 });
  });

  it('has the sections of the publishers it names, which do not count beside documents', async () => {
    const world = await searchWorld({
      ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1')] },
      w3c: { bodies: ['w3c'], entries: [listed('w3c', 'css')] },
    });
    await world.list();
    await world.store('RFC1', zebra);
    await world.store('css', zebra);
    expect(places(await world.sections({ query: 'zebra' })).sort()).toEqual(['RFC1 1', 'css 1']);
    expect(places(await world.sections({ query: 'zebra', bodies: ['w3c'] }))).toEqual(['css 1']);
    const named = await world.sections({ query: 'zebra', bodies: ['w3c'], documents: ['RFC 1'] });
    expect(places(named)).toEqual(['RFC1 1']);
  });

  it('has the text and the changes of a document, and not what surrounds them', async () => {
    const world = await shelf('RFC1');
    const roles = [
      'body',
      'front',
      'toc',
      'references',
      'boilerplate',
      'acknowledgements',
      'back-index',
      'changes',
    ] as const;
    await world.store(
      'RFC1',
      roles.map((role, i) => section(`${i + 1}`, role, ['A zebra.'], { role })),
    );
    const { results, total } = await world.sections({ query: 'zebra' });
    expect(results.map(({ section: { role } }) => role).sort()).toEqual(['body', 'changes']);
    expect(total).toBe(2);
  });
});

describe('the words of a query', () => {
  it.each([
    ['accents', 'caf\u00e9 cafe CAFE\u0301', 1],
    ['case', 'TLS tls Tls', 1],
    ['a word given twice', 'tls "tls" tls', 1],
    ['word forms', 'retry retries retrying', 1],
    ['a phrase and its hyphenated form', '"retry after" Retry-After', 1],
    ['and not the words of a phrase', 'retry-after retry', 2],
  ])('are one when the index folds them together: %s', async (_, query, count) => {
    const world = await shelf('RFC1');
    await world.store('RFC1', [
      section('1', 'Scope', ['The Caf\u00e9 uses TLS. Retry after a while.']),
      section('2', 'Other', ['Nothing.']),
    ]);
    const page = await world.sections({ query });
    expect(page.query.terms).toHaveLength(count);
    expect(places(page)).toEqual(['RFC1 1']);
    // Counted once each, a section with all of them is never one with some.
    expect(page).toMatchObject({ total: 1, totalSomeWords: 0 });
    expect(page.results[0]?.missing).toEqual([]);
  });

  /** `alfa bravo …`: words with nothing in common. */
  const words =
    'alfa bravo charlie delta echo foxtrot golf hotel india juliett kilo lima mike'.split(' ');

  it('are at most sixteen, of which a repeated one is one', async () => {
    const world = await shelf('RFC1');
    await world.store('RFC1', [
      section('1', 'Scope', ['Papa.']),
      section('2', 'Rest', ['Quebec.']),
    ]);
    const query = [...words, 'ALFA', 'november', 'oscar', 'bravo', 'papa', 'quebec'].join(' ');
    const page = await world.sections({ query });
    expect(page.query.terms).toHaveLength(16);
    expect(page.query.leftOut).toEqual(['quebec']);
    expect(places(page)).toEqual(['RFC1 1']);
  });

  it('are cut in a phrase that runs past the sixteenth, and the rest of it is named', async () => {
    const world = await shelf('RFC1');
    await world.store('RFC1', [section('1', 'Scope', ['Papa quebec.'])]);
    const query = [...words, 'november', '"papa quebec romeo sierra"', 'tango'].join(' ');
    const page = await world.sections({ query });
    expect(page.query.terms).toHaveLength(15);
    expect(page.query.terms.at(-1)).toMatchObject({ text: 'papa quebec' });
    expect(page.query.leftOut).toEqual(['romeo sierra', 'tango']);
  });

  it('are at most sixteen, of which one written with and without its accent, or in two forms, is one', async () => {
    // Eighteen words as written, and sixteen in the index.
    const world = await shelf('RFC1');
    await world.store('RFC1', [section('1', 'Scope', ['Papa.'])]);
    const query = [...words, 'caf\u00e9', 'cafe', 'client', 'clients', 'papa'].join(' ');
    const page = await world.sections({ query });
    expect(page.query.leftOut).toEqual([]);
    expect(page.query.terms).toHaveLength(16);
    expect(places(page)).toEqual(['RFC1 1']);
  });

  it('are named as the caller wrote them where a section lacks them', async () => {
    const world = await shelf('RFC1');
    await world.store('RFC1', [section('1', 'Scope', ['Wait before a retry.'])]);
    const { results } = await world.sections({ query: 'Retries “Status Codes” Retry-After 503' });
    expect(results.map(({ missing }) => missing)).toEqual([['Status Codes', 'Retry-After', '503']]);
  });
});

describe('the passage', () => {
  it('is the block with the words, in the form the text has them', async () => {
    const world = await shelf('RFC1');
    await world.store('RFC1', [
      section('1', 'Retries', [
        'A client is any program.',
        'Clients retry, and then they retry again, and retry.',
        'A client that has been RETRYING waits.',
        { kind: 'table', text: 'Client\tRetry\nyes\tno' },
      ]),
    ]);
    const [first] = (await world.sections({ query: 'client waiting retries' })).results;
    expect(first?.passage).toEqual({
      block: { kind: 'paragraph', text: 'A client that has been RETRYING waits.' },
      text: 'A client that has been RETRYING waits.',
      whole: true,
    });
  });

  it('holds the phrase that was asked for, and not its words by themselves', async () => {
    const world = await shelf('RFC1');
    await world.store('RFC1', [
      section('1', 'Scope', [
        'The code has a status, and the status has no code.',
        'A status code is a number.',
      ]),
    ]);
    const { results } = await world.sections({ query: '"status code"' });
    expect(results.map(({ passage }) => passage?.text)).toEqual(['A status code is a number.']);
  });

  it('is an exact piece of a long block, with every word though they are far apart', async () => {
    const world = await shelf('RFC1');
    const long = (word: string) => `The ${word} ${'keeps on going '.repeat(20)}here 👩‍👩‍👧.`;
    const sentences = ['zebra', 'okapi', 'cafe\u0301', 'zebra', 'walrus', 'gnu'].map(long);
    const text = sentences.join('  ');
    await world.store('RFC1', [section('1', 'Scope', ['Zebra.', text])]);
    const [found] = (await world.sections({ query: 'zebra caf\u00e9' })).results;
    expect(found?.passage).toEqual({
      block: { kind: 'paragraph', text },
      text: `${sentences[2]}  ${sentences[3]}`,
      whole: false,
    });
  });

  it('is absent for a section that is only a heading', async () => {
    const world = await shelf('RFC1');
    await world.store('RFC1', [section('1', 'Zebra', [])]);
    const { results } = await world.sections({ query: 'zebra' });
    expect(results).toHaveLength(1);
    expect(results[0]).not.toHaveProperty('passage');
  });
});

describe('the requirement keywords of a section', () => {
  const quote = 'The key words "MUST" and "SHOULD" are to be read as in BCP 14.';
  const url = 'https://text.test/#key';
  const blocks = [
    'A zebra MUST NOT stop, SHOULD run, must rest, and may eat.',
    { text: 'It MAY not count.', informative: true },
    { text: 'RECOMMENDED = 1', kind: 'code' as const },
    { text: 'It is OPTIONAL.', kind: 'note' as const },
    { text: 'Tagged as shall.', keywords: ['shall'] },
    'It SHOULD run again.',
  ];

  it.each([
    ['in capitals alone', 'upper' as const, ['MUST NOT', 'SHOULD', 'shall']],
    ['those it names in any case', 'any' as const, ['MUST NOT', 'SHOULD', 'must', 'shall']],
    ['all, when it says nothing', undefined, ['MUST NOT', 'SHOULD', 'must', 'may', 'shall']],
  ])(
    'are those of its normative blocks, once each, as the document counts them: %s',
    async (_, caseRule, expected) => {
      const world = await shelf('RFC1');
      const convention = caseRule && { convention: { caseRule, quote, url } };
      await world.store('RFC1', [section('1', 'Scope', blocks)], convention);
      const { results } = await world.sections({ query: 'zebra' });
      expect(results.map(({ keywords }) => keywords)).toEqual([expected]);
    },
  );

  it('are none in an informative section', async () => {
    const world = await shelf('RFC1');
    await world.store('RFC1', [section('1', 'Scope', blocks, { informative: true })]);
    const { results } = await world.sections({ query: 'zebra' });
    expect(results.map(({ keywords }) => keywords)).toEqual([[]]);
  });
});

describe('documents that a query cites', () => {
  const cited = async (world: SearchWorld, query: string, more = {}) =>
    (await world.sections({ query, ...more })).cited.map(({ id }) => id);

  it('are the known ones, once each, and all of a group', async () => {
    const world = await searchWorld({
      ietf: {
        bodies: ['ietf'],
        entries: ['RFC1', 'RFC2', 'RFC3'].map((id) => listed('ietf', id)),
        groups: [{ id: 'BCP14', members: ['RFC2', 'RFC3'] }],
      },
    });
    await world.list();
    for (const id of ['RFC1', 'RFC2', 'RFC3']) {
      await world.store(id, [section('1', 'Scope', ['A zebra.'])]);
    }
    expect(await cited(world, 'zebra RFC 1')).toEqual(['RFC1']);
    expect(await cited(world, 'zebra in RFC 1 and rfc1, not RFC 9')).toEqual(['RFC1']);
    expect(await cited(world, 'BCP 14')).toEqual(['RFC2', 'RFC3']);
    expect(await cited(world, 'zebra')).toEqual([]);
    expect(await cited(world, 'zebra RFC 1', { documents: ['RFC 2'] })).toEqual([]);
    expect(world.asked).toEqual([]);
  });

  it('are not asked for when their list was never read', async () => {
    const world = await searchWorld(
      {
        ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1')] },
        w3c: { bodies: ['w3c'], entries: [listed('w3c', 'css', { title: 'Zebra' })] },
      },
      linesOf('css'),
    );
    expect(await cited(world, 'zebra RFC 1', { bodies: ['w3c'] })).toEqual([]);
    expect(world.asked).toEqual(['list w3c', 'read css']);
  });
});

describe('documents to open when nothing matched', () => {
  const titled = async () => {
    const title = 'Zebra Crossing';
    const drafts = numbered('draft-', 5).map((id) =>
      listed('ietf', id, { title, indexable: false }),
    );
    const world = await searchWorld({
      ietf: {
        bodies: ['ietf'],
        entries: [
          listed('ietf', 'draft-half', { title: 'Zebra', indexable: false }),
          ...drafts,
          listed('ietf', 'RFC1', { title }),
        ],
      },
      w3c: { bodies: ['w3c'], entries: [listed('w3c', 'css', { title, indexable: false })] },
    });
    await world.list();
    return world;
  };

  it('are up to three with every word in their title whose text is not in the index', async () => {
    const world = await titled();
    // The title is among the words around each section, so a text of RFC1 without sections says nothing.
    await world.store('RFC1', []);
    await world.store('draft-1', [section('1', 'Scope', ['Words.'])], { scope: 'named' });
    const page = await world.sections({ query: 'crossing zebra', bodies: ['ietf'] });
    expect(page).toMatchObject({ total: 0, totalSomeWords: 0, supersededMatches: 0 });
    // All as likely, so the first in their list. One that is stored for its callers alone is among them.
    expect(page.unindexed.map(({ id }) => id)).toEqual(['draft-1', 'draft-2', 'draft-3']);
    const own = await world.sections({ query: 'crossing zebra', bodies: ['w3c'] });
    expect(own.unindexed.map(({ id }) => id)).toEqual(['css']);
  });

  it('are none when a section has some of the words', async () => {
    const world = await titled();
    await world.store('draft-half', [section('1', 'Scope', ['Words.'])]);
    // Five titles have both words.
    const page = await world.sections({ query: 'crossing zebra', bodies: ['ietf'] });
    expect(page).toMatchObject({ total: 0, totalSomeWords: 1, unindexed: [] });
  });
});

describe('a call that is given up', () => {
  it.each(['sections', 'define'] as const)(
    'ends %s with its own reason, and the read with it',
    async (search) => {
      const world: SearchWorld = await searchWorld(
        { ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1', { title: 'Zebra' })] } },
        {
          RFC1: async ({ signal }) => {
            signal.throwIfAborted();
            await world.gate.wait('RFC1', signal);
            return [];
          },
        },
      );
      const controller = new AbortController();
      const reason = new Error('The caller has gone.');
      const scope = world.call({ signal: controller.signal });
      const call =
        search === 'sections'
          ? world.sections({ query: 'zebra' }, scope)
          : world.define({ term: 'zebra', documents: ['RFC 1'] }, scope);
      await until(() => world.gate.held.length === 1);
      expect(await isWaiting(call)).toBe(true);

      controller.abort(reason);

      await expect(call).rejects.toBe(reason);
      expect(world.gate.cut).toEqual(new Map([['RFC1', reason]]));
      expect(world.stored('RFC1')).toBeUndefined();
      expect(world.wanted).toEqual([]);
    },
  );

  it.each(['sections', 'find', 'define'] as const)(
    'asks nothing in %s when that was before it began',
    async (search) => {
      const world = await searchWorld({
        ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1')] },
      });
      const reason = new Error('Too late.');
      const scope = world.call({ signal: AbortSignal.abort(reason) });
      const call =
        search === 'define'
          ? world.define({ term: 'zebra' }, scope)
          : world[search]({ query: 'zebra' }, scope);
      await expect(call).rejects.toBe(reason);
      expect(world.asked).toEqual([]);
    },
  );

  it('has no further page either', async () => {
    const world = await shelf('RFC1');
    await world.store('RFC1', [section('1', 'A', ['Zebra.']), section('2', 'B', ['Zebra.'])]);
    const { nextCursor } = await world.sections({ query: 'zebra', limit: 1 });
    const reason = new Error('The caller has gone.');
    const scope = world.call({ signal: AbortSignal.abort(reason) });
    await expect(world.sections({ query: 'zebra', cursor: nextCursor }, scope)).rejects.toBe(
      reason,
    );
  });

  it('has one when only its time is up, since a page asks nobody', async () => {
    const world = await shelf('RFC1');
    await world.store('RFC1', [section('1', 'A', ['Zebra.']), section('2', 'B', ['Zebra.'])]);
    const { nextCursor } = await world.sections({ query: 'zebra', limit: 1 });
    const spent = world.call({
      ms: 0,
      signal: AbortSignal.abort(new DOMException('', 'TimeoutError')),
    });
    const page = await world.sections({ query: 'zebra', cursor: nextCursor }, spent);
    expect(places(page)).toEqual(['RFC1 2']);
  });
});

it.each(['', '§ — …', '“”'])('has to have a word: %j', async (query) => {
  const world = await shelf('RFC1');
  await expect(world.sections({ query })).rejects.toMatchObject({
    code: JsonRpcErrorCode.ValidationError,
    data: { reason: 'invalid_input' },
  });
});
