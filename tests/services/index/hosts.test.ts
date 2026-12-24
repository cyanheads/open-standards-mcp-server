/**
 * @fileoverview The pace of the background fill, and what it makes of failures: a host that is down, a document at fault itself, a machine that is offline or was asleep.
 * @module tests/services/index/hosts
 */

import { describe, expect, it } from 'vitest';
import {
  type Asked,
  closure,
  fillWorld,
  Gate,
  HOUR,
  list,
  listed,
  MINUTE,
  numbered,
  refusal,
  silence,
  waitsOf,
  watchLog,
  wrongPage,
} from './fill-world.js';

const idsOf = (asked: readonly Asked[]) => asked.map(({ id }) => id);
const linesWith = (log: readonly string[], text: string) =>
  log.filter((line) => line.includes(text)).length;
const BODIES = ['ietf', 'w3c', 'whatwg'] as const;
/** Documents of three publishers, whose hosts are `ietf.test`, `w3c.test`, and `whatwg.test`. */
const threePublishers = (count: number) => ({
  rfc: list('ietf', numbered('RFC', count)),
  w3c: list('w3c', numbered('w3c-', count)),
  whatwg: list('whatwg', numbered('whatwg-', count)),
});

describe('the pace', () => {
  it('reads one document of a host at a time, and eight hosts side by side', async () => {
    const gate = new Gate();
    const ids = numbered('w3c-', 10);
    const rows = ids.flatMap((id, i) => [
      listed('w3c', id, { textUrl: `https://host${i}.test/text` }),
      listed('w3c', `${id}-second`, { textUrl: `https://host${i}.test/second` }),
    ]);
    const world = await fillWorld({
      lists: { w3c: { bodies: ['w3c'], entries: () => rows } },
      read: ({ id }, { signal }) => gate.wait(id, signal),
    });
    expect(gate.held).toEqual(ids.slice(0, 8));

    gate.open('w3c-1');
    await world.settle();
    expect(gate.held).toEqual(ids.slice(1, 9));
  });

  it('reads one large document at a time, whichever publisher it is of', async () => {
    const gate = new Gate();
    const world = await fillWorld({
      lists: {
        all: {
          bodies: ['nist', 'oasis'],
          entries: () => [
            listed('nist', 'FIPS1', { textUrl: 'https://one.test/a' }),
            listed('nist', 'FIPS2', { textUrl: 'https://two.test/b' }),
            listed('oasis', 'OASIS:PDF', { textUrl: 'https://three.test/c.PDF' }),
            listed('oasis', 'OASIS:HTML', { textUrl: 'https://four.test/c.pdf.html' }),
          ],
        },
      },
      read: ({ id }, { signal }) => gate.wait(id, signal),
    });
    const seen: string[][] = [];
    for (const id of ['FIPS1', 'FIPS2', 'OASIS:PDF']) {
      seen.push(gate.held);
      gate.open(id);
      await world.settle();
    }
    expect(seen).toEqual([
      ['FIPS1', 'OASIS:HTML'],
      ['OASIS:HTML', 'FIPS2'],
      ['OASIS:HTML', 'OASIS:PDF'],
    ]);
  });

  it('is held up by a slow document only on its own host', async () => {
    const gate = new Gate();
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 3)), w3c: list('w3c', numbered('w3c-', 3)) },
      read: ({ id }, { signal }) => (id === 'RFC1' ? gate.wait(id, signal) : undefined),
    });
    expect(world.stored()).toEqual(['w3c-1', 'w3c-2', 'w3c-3']);
    expect([world.fill.state('ietf'), world.fill.state('w3c')]).toEqual(['filling', 'complete']);
    expect([world.fill.waiting('ietf'), world.fill.waiting('w3c')]).toEqual([3, 0]);
  });
});

describe('a publisher in trouble', () => {
  it('is left alone for longer and longer while it is down, and no document is marked', async () => {
    const log = watchLog();
    let outage: 'ahead' | 'now' | 'over' = 'ahead';
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 30)), w3c: list('w3c', ['w3c-a', 'w3c-b']) },
      read({ id }) {
        if (id === 'RFC5' && outage === 'ahead') outage = 'now';
        if (id.startsWith('RFC') && outage === 'now') throw refusal('ietf.test', 503);
        return;
      },
    });
    await world.pass(10 * HOUR);
    const tries = world.reads.filter(({ id }) => id.startsWith('RFC')).slice(4);
    expect(waitsOf(tries)).toEqual([0, 0, 1, 5, 30, 120, 120, 120, 120]);
    expect(world.marked()).toEqual([]);
    expect([world.fill.state('ietf'), world.fill.state('w3c')]).toEqual(['waiting', 'complete']);
    expect(linesWith(log, 'ietf.test is left alone for a while')).toBe(1);

    outage = 'over';
    await world.pass(2 * HOUR);
    expect(world.stored()).toHaveLength(32);
    expect(world.fill.state('ietf')).toBe('complete');
  });

  it.each([
    ['HTTP 403', refusal('ietf.test', 403, { retryable: false }), MINUTE],
    ['HTTP 429', refusal('ietf.test', 429), MINUTE],
    ['a Retry-After of 20 seconds', refusal('ietf.test', 429, { retryAfter: 20 }), MINUTE],
    ['a Retry-After of 3 hours', closure('ietf.test', 3 * HOUR), 3 * HOUR],
  ])('is left alone at once after %s', async (_, answer, waitMs) => {
    let failures = 0;
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 10)) },
      read({ id }) {
        if (id === 'RFC3' && failures++ === 0) throw answer;
        return;
      },
    });
    await world.pass(waitMs - 15_000);
    expect(idsOf(world.reads)).toEqual(['RFC1', 'RFC2', 'RFC3']);
    expect(world.fill.state('ietf')).toBe('waiting');
    await world.pass(MINUTE);
    expect(world.reads.slice(3).every(({ at }) => at >= waitMs)).toBe(true);
    expect(world.stored()).toHaveLength(10);
  });

  it('is left alone for longer each time when it refuses everything with HTTP 403', async () => {
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 9)) },
      read() {
        throw refusal('ietf.test', 403, { retryable: false });
      },
    });
    await world.pass(3 * HOUR);
    expect(waitsOf(world.reads)).toEqual([1, 5, 30, 120]);
  });

  it('goes on at once after two failures in a row', async () => {
    const failed = new Set<string>();
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 5)) },
      read({ id }) {
        const isNew = !failed.has(id);
        if ((id === 'RFC1' || id === 'RFC2') && isNew) {
          failed.add(id);
          throw refusal('ietf.test', 500);
        }
        return;
      },
    });
    expect(idsOf(world.reads)).toEqual(['RFC1', 'RFC2', 'RFC3', 'RFC1', 'RFC2', 'RFC4', 'RFC5']);
    expect(world.stored()).toHaveLength(5);
  });

  it('is left alone after ten wrong pages in a row, so that few documents are marked', async () => {
    const log = watchLog();
    let isMaintenance = true;
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 30)) },
      read({ id }) {
        if (isMaintenance) throw wrongPage(id);
        return;
      },
    });
    const marked = [world.marked().length];
    for (const minutes of [1, 5, 30]) {
      await world.pass(minutes * MINUTE);
      marked.push(world.marked().length);
    }
    expect(marked).toEqual([10, 11, 12, 13]);
    expect(linesWith(log, "its last 10 pages weren't what they should be")).toBe(1);

    isMaintenance = false;
    await world.pass(2 * HOUR);
    expect(world.stored()).toHaveLength(30);
  });

  it('is asked for the rest at once when the tenth page is right', async () => {
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 30)) },
      read({ id }) {
        if (Number(id.slice(3)) % 10 !== 0) throw wrongPage(id);
        return;
      },
    });
    expect([world.reads.length, world.stored().length]).toEqual([30, 3]);
  });

  it('is asked for the rest at once when it has many documents without a text', async () => {
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 30)) },
      read: ({ id }) =>
        Number(id.slice(3)) <= 25 ? { state: 'unreadable', why: 'no_text' } : undefined,
    });
    expect([world.marked().length, world.stored().length]).toEqual([25, 5]);
  });
});

describe('a document whose host may be at fault', () => {
  it.each([
    ['HTTP 500', refusal('ietf.test', 500)],
    ['no memory (Node)', new RangeError('Array buffer allocation failed')],
    ['no memory (Bun)', new RangeError('Out of memory')],
  ])(
    'is marked once it has failed twice more while its host answers for others (%s)',
    async (_, error) => {
      const world = await fillWorld({
        lists: { rfc: list('ietf', numbered('RFC', 5)) },
        read({ id }) {
          if (id === 'RFC1') throw error;
          return;
        },
      });
      expect(idsOf(world.reads)).toEqual([
        ...['RFC1', 'RFC2', 'RFC1', 'RFC3', 'RFC1'],
        ...['RFC4', 'RFC5'],
      ]);
      expect(world.row('RFC1')).toMatchObject({ attempts: 1, error: error.message });
    },
  );

  it('comes after the others when it was refused with HTTP 403', async () => {
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 5)) },
      read({ id }) {
        if (id === 'RFC1') throw refusal('ietf.test', 403, { retryable: false });
        return;
      },
    });
    await world.pass(2 * MINUTE);
    expect(world.reads.slice(1).map(({ at, id }) => [id, at / MINUTE])).toEqual([
      ...['RFC2', 'RFC3', 'RFC4', 'RFC5'].map((id) => [id, 1]),
      ['RFC1', 1.5],
    ]);
    expect(world.marked()).toEqual([]);
  });

  it.each([
    ['is marked', 'HTTP 403', refusal('ietf.test', 403, { retryable: false }), ['RFC1']],
    ['is not marked', 'HTTP 429', refusal('ietf.test', 429), []],
  ])('%s after three times %s while its host answers for others', async (_, __, error, marked) => {
    const gate = new Gate();
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 4)) },
      read({ id }, { signal }) {
        if (id === 'RFC1') throw error;
        return gate.wait(id, signal);
      },
    });
    for (const id of ['RFC2', 'RFC3']) {
      await world.pass(2 * MINUTE);
      expect([gate.held, world.marked()]).toEqual([[id], []]);
      gate.open(id);
      await world.settle();
    }
    expect(idsOf(world.reads)).toEqual(['RFC1', 'RFC2', 'RFC1', 'RFC3', 'RFC1']);
    expect(world.marked()).toEqual(marked);
  });

  it('comes after the others also when a search has wanted it', async () => {
    const gate = new Gate();
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 4)) },
      read({ id }, { signal }) {
        if (id === 'RFC4') throw refusal('ietf.test', 403, { retryable: false });
        return id === 'RFC1' ? gate.wait(id, signal) : undefined;
      },
    });
    world.fill.want([world.entry('RFC4')]);
    await world.settle();
    gate.open('RFC1');
    await world.settle();
    await world.pass(MINUTE);
    expect(idsOf(world.reads)).toEqual(['RFC1', 'RFC4', 'RFC2', 'RFC3']);
  });

  // RFC1 stands first in each new plan, and there is one an hour.
  it('does not keep the others waiting for good when it alone is refused', async () => {
    let isDown = true;
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 5)) },
      read({ id }) {
        if (isDown || id === 'RFC1') throw refusal('ietf.test', 403, { retryable: false });
        return;
      },
    });
    // By then it is left alone for two hours at a time.
    await world.pass(HOUR);
    isDown = false;
    await world.pass(5 * HOUR);
    expect(world.stored()).toEqual(['RFC2', 'RFC3', 'RFC4', 'RFC5']);
  });

  it('is waited for when it is all there is to ask its host for', async () => {
    const world = await fillWorld({
      lists: { rfc: list('ietf', ['RFC1']) },
      read() {
        throw refusal('ietf.test', 500);
      },
    });
    await world.pass(HOUR);
    // The first wait is a minute, and it is asked for half a minute after that.
    expect(world.minutes('RFC1').slice(0, 2)).toEqual([0, 1.5]);
    expect(world.reads.length).toBeLessThan(7);
    expect(world.marked()).toEqual([]);
  });
});

describe('a machine that is offline', () => {
  it('asks one publisher now and then until one answers', async () => {
    const log = watchLog();
    let outage: 'ahead' | 'now' | 'over' = 'ahead';
    const world = await fillWorld({
      lists: threePublishers(20),
      read({ id, textUrl = '' }) {
        if (id === 'RFC5' && outage === 'ahead') outage = 'now';
        if (outage === 'now') throw silence(new URL(textUrl).host);
        return;
      },
    });
    const before = world.reads.length;
    expect(before).toBeLessThan(20);
    await world.pass(2 * HOUR);
    expect(waitsOf(world.reads.slice(before - 1))).toEqual([1, 5, 15, 30, 30, 30]);
    expect(world.loads).toHaveLength(3);
    expect(world.marked()).toEqual([]);
    expect(BODIES.map((body) => world.fill.state(body))).toEqual(['waiting', 'waiting', 'waiting']);
    expect(linesWith(log, 'No publisher can be reached')).toBe(1);

    outage = 'over';
    await world.pass(30 * MINUTE);
    expect(world.stored()).toHaveLength(60);
    expect(linesWith(log, 'The publishers can be reached again')).toBe(1);
  });

  it('is not what two silent hosts mean, nor three that others answer between', async () => {
    const log = watchLog();
    const world = await fillWorld({
      lists: threePublishers(4),
      read({ body, textUrl = '' }) {
        if (body !== 'whatwg') throw silence(new URL(textUrl).host);
        return;
      },
    });
    await world.pass(HOUR);
    expect(world.stored()).toEqual(numbered('whatwg-', 4));
    expect(linesWith(log, 'is left alone for a while')).toBe(2);
    expect(linesWith(log, 'No publisher can be reached')).toBe(0);
  });

  it('is not what three hosts mean that were silent before and after an answer', async () => {
    const log = watchLog();
    const gate = new Gate();
    const world = await fillWorld({
      lists: { ...threePublishers(1), oasis: list('oasis', ['oasis-1']) },
      read: ({ id }, { signal }) => gate.wait(id, signal),
    });
    for (const id of ['w3c-1', 'whatwg-1', 'RFC1', 'oasis-1']) {
      if (id === 'RFC1') gate.open(id);
      else gate.fail(id, silence(`${id}.test`));
      await world.settle();
    }
    expect(linesWith(log, 'No publisher can be reached')).toBe(0);
  });

  it('asks for either a list or a document, never for both', async () => {
    const world = await fillWorld({
      lists: {
        ...threePublishers(5),
        oasis: list('oasis', ['oasis-1'], {
          load() {
            throw silence('oasis.test');
          },
        }),
      },
      read({ textUrl = '' }) {
        throw silence(new URL(textUrl).host);
      },
    });
    const before = world.loads.length + world.reads.length;
    await world.pass(80 * MINUTE);
    // After 1, 5, 15, and 30 minutes.
    expect(world.loads.length + world.reads.length - before).toBe(4);
  });

  it('asks at once for every list that failed meanwhile when one publisher answers', async () => {
    let isOffline = true;
    const world = await fillWorld({
      lists: Object.fromEntries(
        (['ecma', 'openid', 'oasis'] as const).map((body) => [
          body,
          list(body, [`${body}-1`], {
            load() {
              if (isOffline) throw silence(`${body}.test`);
            },
          }),
        ]),
      ),
    });
    await world.pass(3 * HOUR);
    isOffline = false;
    await world.pass(31 * MINUTE);
    expect(world.stored()).toHaveLength(3);
  });

  it('asks at once a host that was left alone before when another one answers', async () => {
    let time: 'first hour' | 'offline' | 'online' = 'first hour';
    const world = await fillWorld({
      lists: threePublishers(1),
      read({ body, id, textUrl = '' }) {
        if (time === 'online') return;
        if (body === 'w3c' || time === 'offline') throw silence(new URL(textUrl).host);
        // The other two are asked again after an hour.
        throw wrongPage(id);
      },
    });
    await world.pass(50 * MINUTE);
    time = 'offline';
    await world.pass(12 * MINUTE);
    expect(world.fill.state('whatwg')).toBe('waiting');
    const before = world.reads.filter(({ id }) => id === 'w3c-1').at(-1)?.at ?? 0;
    // It would be asked again two hours after that.
    expect(before).toBeLessThan(50 * MINUTE);
    time = 'online';
    await world.pass(10 * MINUTE);
    expect(world.stored()).toHaveLength(3);
  });

  it('is not what three lists of one silent host mean', async () => {
    const log = watchLog();
    const world = await fillWorld({
      lists: Object.fromEntries(
        (['nist', 'oasis', 'mcp'] as const).map((body) => [
          body,
          list(body, [`${body}-1`], {
            load() {
              throw silence('one.test');
            },
          }),
        ]),
      ),
    });
    expect(world.loads).toHaveLength(3);
    expect(linesWith(log, 'No publisher can be reached')).toBe(0);
  });

  it('asks for one list at a time on a fresh installation, and for all of them once one arrives', async () => {
    let isOffline = true;
    const bodies = ['ietf', 'w3c', 'whatwg', 'ecma', 'openid', 'oasis'] as const;
    const world = await fillWorld({
      lists: Object.fromEntries(
        bodies.map((body) => [
          body,
          list(body, [`${body}-1`], {
            load() {
              if (isOffline) throw silence(`${body}.test`);
            },
          }),
        ]),
      ),
    });
    expect(idsOf(world.loads)).toEqual(['ietf', 'w3c', 'whatwg', 'ecma']);
    await world.pass(70 * MINUTE);
    const probes = world.loads.slice(4);
    expect(waitsOf(world.loads.slice(3))).toEqual([1, 5, 15, 30]);
    // The ones that have waited longest first.
    expect(idsOf(probes)).toEqual(['openid', 'oasis', 'ietf', 'w3c']);

    isOffline = false;
    await world.pass(30 * MINUTE);
    expect(world.stored()).toHaveLength(6);
  });
});

describe('a machine that has been asleep', () => {
  it.each([
    [59_999, 1],
    [60_000, 0],
  ])('is one that has not looked around for a minute (%d ms)', async (gapMs, count) => {
    const log = watchLog();
    const gate = new Gate();
    const world = await fillWorld({
      lists: threePublishers(1),
      read: ({ id }, { signal }) => gate.wait(id, signal),
    });
    world.clock.jump(gapMs);
    for (const id of gate.held) gate.fail(id, silence(`${id}.test`));
    await world.settle();
    expect(linesWith(log, 'No publisher can be reached')).toBe(count);
  });

  it('forgets which hosts were silent before', async () => {
    const log = watchLog();
    const gate = new Gate();
    const world = await fillWorld({
      lists: threePublishers(1),
      read: ({ id }, { signal }) => gate.wait(id, signal),
    });
    const fail = async (id: string) => {
      gate.fail(id, silence(`${id}.test`));
      await world.settle();
    };
    await fail('w3c-1');
    await fail('whatwg-1');
    await world.leap(10 * MINUTE);
    // This read began before the sleep, and the one after it a while later.
    await world.pass(15_000);
    await fail('RFC1');
    await fail('RFC1');
    expect(linesWith(log, 'No publisher can be reached')).toBe(0);
  });

  it('counts no failure of a read that began before', async () => {
    const log = watchLog();
    const gate = new Gate();
    let isHeld = true;
    const world = await fillWorld({
      lists: { ...threePublishers(3), oasis: list('oasis', numbered('oasis-', 3)) },
      read: ({ id }, { signal }) => (isHeld ? gate.wait(id, signal) : undefined),
    });
    const held = gate.held;
    expect(held).toHaveLength(4);
    // Every time limit runs out during the sleep, and the reads fail before the fill has looked around.
    world.clock.jump(8 * HOUR);
    await world.settle();
    expect([...gate.cut.keys()].toSorted()).toEqual(held.toSorted());
    expect([...gate.cut.values()].map((reason) => (reason as Error).name)).toEqual(
      Array(4).fill('TimeoutError'),
    );
    // One read for each host again, and no more.
    expect(gate.held.toSorted()).toEqual(held.toSorted());
    expect(world.reads).toHaveLength(8);

    isHeld = false;
    for (const id of held) gate.open(id);
    await world.settle();
    expect(world.stored()).toHaveLength(12);
    expect(world.marked()).toEqual([]);
    expect(log.filter((line) => /left alone|No publisher/.test(line))).toEqual([]);
  });
});
