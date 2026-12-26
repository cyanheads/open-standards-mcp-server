/**
 * @fileoverview The lists as the background fill keeps them: the first load of each, its own waits after a failure, and the refresh.
 * @module tests/services/index/list-upkeep
 */

import { describe, expect, it } from 'vitest';
import {
  type Asked,
  DAY,
  fillWorld,
  Gate,
  HOUR,
  list,
  listed,
  MINUTE,
  numbered,
  refusal,
  waitsOf,
  watchLog,
} from './fill-world.js';

const idsOf = (asked: readonly Asked[]) => asked.map(({ id }) => id);

describe('the first load', () => {
  it('reads four lists side by side, those of documents first', async () => {
    const gate = new Gate();
    const load = ({ signal }: { signal: AbortSignal }, id: string) => gate.wait(id, signal);
    const world = await fillWorld({
      lists: {
        errata: { bodies: ['ietf'], gives: ['errata'], load },
        ...Object.fromEntries(
          (['ietf', 'w3c', 'whatwg', 'ecma', 'openid'] as const).map((body) => [
            body,
            list(body, [`${body}-1`], { load }),
          ]),
        ),
      },
    });
    expect(gate.held).toEqual(['ietf', 'w3c', 'whatwg', 'ecma']);
    expect([world.fill.state('ietf'), world.fill.state('openid')]).toEqual(['filling', 'waiting']);

    gate.open('w3c');
    await world.settle();
    expect(gate.held).toEqual(['ietf', 'whatwg', 'ecma', 'openid']);
    // The documents of a list don't wait for the other lists.
    expect(world.stored()).toEqual(['w3c-1']);
    expect(world.loads.every(({ lane }) => lane === 'fill')).toBe(true);
  });

  it('waits for the lists it needs, and starts as soon as they are there', async () => {
    const gate = new Gate();
    const world = await fillWorld({
      lists: {
        superseded: list('w3c', ['w3c-old'], { needs: ['w3c'] }),
        w3c: list('w3c', ['w3c-new'], { load: ({ signal }, id) => gate.wait(id, signal) }),
      },
    });
    expect(idsOf(world.loads)).toEqual(['w3c']);
    expect(world.fill.state('w3c')).toBe('filling');
    gate.open('w3c');
    await world.settle();
    expect(idsOf(world.loads)).toEqual(['w3c', 'superseded']);
    expect(world.stored()).toEqual(['w3c-new', 'w3c-old']);
    expect(world.now()).toBe(0);
  });

  it('is tried again after 1, 5, 30, and 120 minutes when it fails, which holds up no other list', async () => {
    let isBroken = true;
    const world = await fillWorld({
      lists: {
        nist: list('nist', ['FIPS1'], {
          load() {
            if (isBroken) throw refusal('nist.test', 500);
          },
        }),
        rfc: list('ietf', ['RFC1']),
      },
    });
    expect(world.stored()).toEqual(['RFC1']);
    expect([world.fill.state('nist'), world.fill.state('ietf')]).toEqual(['waiting', 'complete']);
    await world.pass(5 * HOUR);
    const tries = world.loads.filter(({ id }) => id === 'nist');
    expect(waitsOf(tries)).toEqual([1, 5, 30, 120, 120]);

    isBroken = false;
    await world.pass(2 * HOUR);
    expect(world.fill.state('nist')).toBe('complete');
  });

  it('asks again only for the parts of a list that are missing', async () => {
    let isBroken = true;
    const world = await fillWorld({
      lists: {
        webref: {
          bodies: ['w3c'],
          gives: ['definitions'],
          parts: ['webref/a', 'webref/b', 'webref/c'],
          load(_io, id) {
            if (isBroken && id === 'webref/b') throw refusal('webref.test', 500);
          },
        },
      },
    });
    expect(idsOf(world.loads)).toEqual(['webref', 'webref/a', 'webref/b', 'webref/c']);
    isBroken = false;
    await world.pass(HOUR);
    expect(world.loads.slice(4)).toMatchObject([{ id: 'webref/b', at: MINUTE }]);
  });
});

describe('the refresh', () => {
  it('reads each list again once its interval has passed, one after the other', async () => {
    const gate = new Gate();
    let isHeld = false;
    const load = ({ signal }: { signal: AbortSignal }, id: string) =>
      isHeld ? gate.wait(id, signal) : undefined;
    const world = await fillWorld({
      lists: {
        nist: list('nist', ['FIPS1'], { load, refreshHours: 168 }),
        rfc: list('ietf', ['RFC1'], { load }),
        w3c: list('w3c', ['w3c-1'], { load }),
      },
    });
    await world.leap(DAY - 15_000);
    expect(world.loads).toHaveLength(3);
    isHeld = true;
    await world.pass(15_000);
    await world.pass(MINUTE);
    expect(gate.held).toEqual(['rfc']);
    gate.open('rfc');
    await world.settle();
    await world.pass(15_000);
    expect(gate.held).toEqual(['w3c']);
    gate.open('w3c');
    isHeld = false;
    await world.leap(6 * DAY - 2 * MINUTE);
    expect(world.loads.filter(({ id }) => id === 'nist')).toHaveLength(1);
    await world.pass(MINUTE);
    expect(world.loads.filter(({ id }) => id === 'nist')).toHaveLength(2);
  });

  it('of a list whose new copy was refused holds up no other', async () => {
    watchLog();
    let count = 10;
    let isDown = true;
    const world = await fillWorld({
      lists: {
        rfc: {
          bodies: ['ietf'],
          entries: () => numbered('RFC', count).map((id) => listed('ietf', id)),
        },
        w3c: list('w3c', ['w3c-1'], {
          load() {
            if (isDown) throw refusal('w3c.test', 500);
          },
        }),
      },
    });
    await world.pass(40 * MINUTE);
    isDown = false;
    // Tried again after 1, 5, 30, and 120 minutes.
    await world.pass(2 * HOUR);
    const first = world.loads.findLast(({ id }) => id === 'w3c')?.at ?? 0;
    count = 5;
    await world.leap(DAY - world.now());
    await world.pass(3 * HOUR);
    expect(world.loads.filter(({ id }) => id === 'rfc')).toHaveLength(2);
    const second = world.loads.findLast(({ id }) => id === 'w3c')?.at ?? 0;
    expect(second - first).toBeGreaterThanOrEqual(DAY);
    expect(second - first).toBeLessThan(DAY + 2 * MINUTE);
  });

  it('that keeps failing is tried again after as long as it has been failing, from 1 to 6 hours', async () => {
    watchLog();
    let isBroken = false;
    const world = await fillWorld({
      lists: {
        rfc: list('ietf', ['RFC1'], {
          load() {
            if (isBroken) throw refusal('ietf.test', 500);
          },
        }),
      },
    });
    isBroken = true;
    // It is due after 24 hours.
    const seen: number[] = [];
    await world.leap(DAY - MINUTE);
    for (const hours of [1, 1, 2, 4, 6, 6]) {
      seen.push(world.loads.length);
      await world.pass(2 * MINUTE);
      seen.push(world.loads.length);
      await world.leap(hours * HOUR - 2 * MINUTE);
    }
    expect(seen).toEqual([1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7]);
    // The stored list goes on.
    expect(world.fill.state('ietf')).toBe('complete');

    isBroken = false;
    await world.pass(2 * MINUTE);
    expect(world.loads).toHaveLength(8);
    await world.leap(DAY - 3 * MINUTE);
    expect(world.loads).toHaveLength(8);
  });
});
