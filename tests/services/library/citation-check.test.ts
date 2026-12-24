/**
 * @fileoverview Many citations at once: what is read for them and in which order, what one text answers, and what is said when a text, a page, or a version was not reached.
 * @module tests/services/library/citation-check.test
 */

import '../../mcp-server/tools/tool-env.js';
import { describe, expect, it, vi } from 'vitest';
import {
  type CitationCheck,
  checkCitations,
} from '../../../src/services/library/citation-check.js';
import { getServices } from '../../../src/services/services.js';
import {
  type FakeLists,
  forever,
  listed,
  section,
  startTools,
  stock,
  textOf,
} from '../../mcp-server/tools/tool-world.js';

const check = (references: string[], { ms = 45_000, texts = 0 } = {}) =>
  checkCitations(references, { texts }, getServices(), {
    signal: new AbortController().signal,
    deadlineAt: Date.now() + ms,
    priority: 'call',
  });

const count = (length: number, from = 1) => Array.from({ length }, (_, i) => from + i);

/** RFC 1 to 20, each with a § 1 and a § 2. The ids of the list are in no order that a call could want. */
const rfcs = (): FakeLists => ({
  'ietf-rfc': {
    bodies: ['ietf'],
    ids: /^(?:RFC|BCP)\d+$/,
    entries: count(20)
      .toReversed()
      .map((n) => listed('ietf', `RFC${n}`, `Protocol ${n}`)),
    groups: [{ id: 'BCP1', members: ['RFC19', 'RFC20'] }],
    texts: Object.fromEntries(
      count(20).map((n) => [
        `RFC${n}`,
        textOf(`RFC${n}`, [section('1', 'Scope', [`Of ${n}.`]), section('2', 'Scope', ['b'])]),
      ]),
    ),
  },
});

/** The whole of NIST, whose list doesn't say whether a document was replaced: its page does. */
const nist = (numbers: readonly number[]): FakeLists => {
  const entries = numbers.map((n) =>
    listed('nist', `SP800-${n}`, `Publication ${n}`, { series: `SP800-${n}`, seriesDefault: true }),
  );
  return {
    nist: {
      bodies: ['nist'],
      entries,
      detail: async (target) =>
        'entry' in target ? entries.find(({ id }) => id === target.entry.id) : undefined,
    },
  };
};

/** A standard whose list has its present version alone, so that only a text shows another commit. */
const living = (texts: FakeLists[string]['texts']): FakeLists => ({
  whatwg: {
    bodies: ['whatwg'],
    entries: [
      listed('whatwg', 'whatwg-fetch', 'Fetch Standard', {
        aliases: ['fetch'],
        series: 'whatwg-fetch',
        seriesDefault: true,
      }),
    ],
    versions: {
      'whatwg-fetch': [{ version: 'aaaaaaa1', url: 'https://fetch.test/', isLatest: true }],
    },
    versionAt: async () => undefined,
    ...(texts && { texts }),
  },
});

const reasons = ({ results }: CitationCheck) =>
  results.map((result) => ('why' in result ? [result.outcome, result.why] : [result.outcome]));

describe('one text', () => {
  it('is read once, whatever the number of citations, and answers each of them', async () => {
    const world = await startTools(rfcs());
    const got = await check(['RFC 3 §2', 'RFC 3', 'RFC 3 §9', 'RFC3 Section 1', 'RFC 3 §Scope']);
    expect(world.asked.filter((each) => each.startsWith('read'))).toEqual(['read RFC3']);
    expect(got.documents).toHaveLength(1);
    const found = got.results.map((result) =>
      result.outcome === 'found'
        ? [result.section?.section.id, result.section?.alsoAt.map(({ id }) => id)]
        : result.outcome,
    );
    expect(found).toEqual([
      ['2', []],
      [undefined, undefined],
      'section_not_found',
      ['1', []],
      ['1', ['2']],
    ]);
    expect(got.results.every(({ documents }) => documents[0] === got.documents[0])).toBe(true);
  });

  it('has an address once that several blocks of a section fit', async () => {
    const lists = rfcs();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC1: textOf('RFC1', [
        section('1', 'Scope', ['Example 1: a packet', 'Words.', 'Example 1: the same again']),
        section('2', 'Rules', ['Example 1: another']),
      ]),
    });
    await startTools(lists);
    const { results } = await check(['RFC 1 example 1']);
    expect(results).toMatchObject([
      { outcome: 'found', section: { section: { id: '1' }, alsoAt: [{ id: '2' }] } },
    ]);
    expect(results[0]?.outcome === 'found' && results[0].section?.alsoAt).toHaveLength(1);
  });

  it('is settled by the others of a group when one of them has none', async () => {
    const lists = rfcs();
    Object.assign(lists['ietf-rfc']?.texts ?? {}, {
      RFC19: { state: 'unreadable', why: 'no_text' },
      RFC20: textOf('RFC20', [section('7', 'Here', ['a'])]),
    });
    await startTools(lists);
    const got = await check(['BCP 1 §7', 'BCP 1 §8', 'RFC 19 §7']);
    expect(reasons(got)).toEqual([
      ['found'],
      ['section_not_found'],
      ['section_not_checked', 'no_text'],
    ]);
    expect(got.results[0]?.documents.map(({ entry }) => entry.id)).toEqual(['RFC20']);
  });

  it('is let go once it has answered, but for those that are wanted whole', async () => {
    await startTools(rfcs());
    const { documents } = await check(['RFC 5 §1', 'RFC 4', 'RFC 3 §1', 'RFC 2 §1'], { texts: 2 });
    expect(documents.map(({ entry: { id }, read, text }) => [id, !!read, !!text])).toEqual([
      ['RFC5', true, true],
      ['RFC4', true, true],
      ['RFC3', true, false],
      ['RFC2', true, false],
    ]);
  });

  it('is not needed for a citation without a section', async () => {
    const world = await startTools(rfcs());
    const { documents } = await check(['RFC 5', 'BCP 1']);
    expect(world.asked).toEqual(['list ietf-rfc']);
    expect(documents.map(({ entry, read, stored }) => [entry.id, read, stored])).toEqual([
      ['RFC5', undefined, undefined],
      ['RFC19', undefined, undefined],
      ['RFC20', undefined, undefined],
    ]);
  });
});

describe('ten reads', () => {
  it('go to the first that are cited, and what is stored takes none of them', async () => {
    const world = await startTools(rfcs());
    await stock('RFC20', 'RFC1');
    world.asked.length = 0;
    const references = [
      'RFC 1 §1',
      ...count(12, 5)
        .reverse()
        .map((n) => `RFC ${n} §1`),
      'RFC 20 §1',
    ];
    const got = await check(references);
    expect(world.asked).toEqual(
      count(10, 7)
        .reverse()
        .map((n) => `read RFC${n}`),
    );
    expect(reasons(got)).toEqual([
      ...Array(11).fill(['found']),
      ['section_not_checked', 'not_reached'],
      ['section_not_checked', 'not_reached'],
      ['found'],
    ]);
  });

  it('are shared with the pages that hold the standing of a document', async () => {
    const world = await startTools({ ...nist(count(9, 101)), ...rfcs() });
    const pages = count(9, 101).map((n) => `SP 800-${n}`);
    const got = await check(['RFC 1 §1', ...pages, 'RFC 2 §1', 'SP 800-101 §1']);
    const asked = world.asked.filter((each) => !each.startsWith('list'));
    // SP 800-101 needs both its page and its text, and is one document.
    expect(asked.toSorted()).toEqual(
      ['read RFC1', 'read SP800-101', ...count(9, 101).map((n) => `page SP800-${n}`)].toSorted(),
    );
    expect(reasons(got).slice(-2)).toEqual([['section_not_checked', 'not_reached'], ['found']]);
    expect(
      got.documents.map(({ entry: { id }, hasPage, isChecked }) => [id, hasPage, isChecked]),
    ).toEqual([
      ['RFC1', false, undefined],
      ...count(9, 101).map((n) => [`SP800-${n}`, true, true]),
      ['RFC2', false, undefined],
    ]);
  });

  it.each<[number, string[], string[]]>([
    [8, ['RFC20', 'RFC19'], []],
    [9, ['RFC20'], ['RFC19']],
    [10, [], ['RFC20', 'RFC19']],
  ])(
    'leave what is over for where cited texts are now: after %d of them',
    async (reads, read, missed) => {
      const lists = rfcs();
      for (const [id, by] of [
        ['RFC1', 'RFC20'],
        ['RFC2', 'RFC19'],
      ]) {
        const entry = lists['ietf-rfc']?.entries?.find((each) => each.id === id);
        Object.assign(entry ?? {}, { supersededBy: [by] });
      }
      const world = await startTools(lists);
      const got = await check(count(reads).map((n) => `RFC ${n} §1`));
      const asked = world.asked.filter((each) => each.startsWith('read'));
      expect(asked.slice(reads)).toEqual(read.map((id) => `read ${id}`));
      expect(got.missed).toEqual(missed.map((name) => ({ name, why: 'late' })));
      // Those that replaced them have the heading twice, so nothing pairs.
      const current = got.results.map((it) => it.outcome === 'found' && it.section?.current);
      expect(current.slice(0, 2)).toEqual([0, 1].map((i) => (i < read.length ? [] : undefined)));
    },
  );

  it('leave a page out that was read not long ago', async () => {
    const world = await startTools(nist(count(12, 101)));
    const all = count(12, 101).map((n) => `SP 800-${n}`);
    const first = await check(all);
    expect(first.documents.map(({ isChecked }) => isChecked)).toEqual([
      ...Array(10).fill(true),
      undefined,
      undefined,
    ]);
    world.asked.length = 0;
    await check(all);
    expect(world.asked).toEqual(['page SP800-111', 'page SP800-112']);
  });

  it('say of a page that failed that its document was not checked', async () => {
    const lists = nist([101]);
    Object.assign(lists.nist ?? {}, {
      detail: async () => {
        throw new Error('Down.');
      },
    });
    await startTools(lists);
    const { documents } = await check(['SP 800-101']);
    expect(documents).toMatchObject([{ entry: { id: 'SP800-101' }, isChecked: false }]);
  });
});

describe('a version that only the text can show', () => {
  const COMMIT = 'Fetch Standard @c0c0c0c';

  it('is found, or is none, by what is at its address', async () => {
    await startTools(
      living({
        'whatwg-fetch@c0c0c0c': textOf('whatwg-fetch', [section('1', 'Goals', ['a'])]),
        'whatwg-fetch@d0d0d0d': { state: 'no_such_version' },
      }),
    );
    const got = await check([COMMIT, 'Fetch Standard @d0d0d0d']);
    expect(got.results).toMatchObject([
      { outcome: 'found', documents: [{ version: { version: 'c0c0c0c' } }] },
      {
        outcome: 'unresolved',
        documents: [],
        answer: { outcome: 'not_found', missingVersion: 'd0d0d0d' },
      },
    ]);
    // A document that has no such version is no document of the answer.
    expect(got.documents).toHaveLength(1);
  });

  it.each<[string, string[], string]>([
    ['was not reached', count(10).map((n) => `RFC ${n} §1`), 'not_reached'],
    ['failed', [], 'failed'],
  ])('is neither when its read %s', async (_, before, why) => {
    const world = await startTools({
      ...rfcs(),
      ...living({
        'whatwg-fetch@c0c0c0c': () => {
          throw new Error('Down.');
        },
      }),
    });
    const got = await check([...before, COMMIT]);
    expect(got.results.at(-1)).toMatchObject({
      outcome: 'unresolved',
      why,
      documents: [],
      answer: { outcome: 'unavailable', missingVersion: 'c0c0c0c', near: [{ id: 'whatwg-fetch' }] },
    });
    expect(world.asked.includes('read whatwg-fetch@c0c0c0c')).toBe(why === 'failed');
  });

  it('is neither when its read takes longer than 20 seconds', async () => {
    const lists = living({
      'whatwg-fetch@c0c0c0c': (_, io) => {
        io.signal.throwIfAborted();
        return forever(io);
      },
    });
    const world = await startTools(lists, { isTimeHeld: true });
    const asked = world.until('read whatwg-fetch@c0c0c0c');
    let isDone = false;
    const checking = check([COMMIT]).finally(() => {
      isDone = true;
    });
    await asked;
    await vi.advanceTimersByTimeAsync(19_999);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(reasons(await checking)).toEqual([['unresolved', 'being_read']]);
  });
});

describe('the publishers’ records of versions', () => {
  it('are waited for 20 seconds, and hold up no other citation after that', async () => {
    const lists = { ...rfcs(), ...living({}) };
    Object.assign(lists.whatwg ?? {}, {
      versionAt: (_: unknown, __: unknown, io: { signal: AbortSignal }) => {
        io.signal.throwIfAborted();
        world.note('record');
        return forever(io);
      },
    });
    const world = await startTools(lists, { isTimeHeld: true });
    const asked = world.until('record');
    let isDone = false;
    const checking = check(['Fetch Standard as of 2019-06-01', 'RFC 1']).finally(() => {
      isDone = true;
    });
    await asked;
    await vi.advanceTimersByTimeAsync(19_999);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await checking).results).toMatchObject([
      { outcome: 'unresolved', answer: { outcome: 'unavailable', near: [{ id: 'whatwg-fetch' }] } },
      { outcome: 'found', documents: [{ entry: { id: 'RFC1' } }] },
    ]);
  });
});
