/**
 * @fileoverview The lists as the background fill keeps them: the first load of each, its own waits after a failure, and the refresh.
 * @module tests/services/index/list-upkeep
 */

import { describe, expect, it, onTestFinished } from 'vitest';
import { CatalogService } from '../../../src/services/catalog/catalog-service.js';
import { entryFacts } from '../../../src/services/catalog/entry-facts.js';
import { FillService } from '../../../src/services/index/fill-service.js';
import { ListUpkeep } from '../../../src/services/index/list-upkeep.js';
import { LibraryService } from '../../../src/services/library/library-service.js';
import { CatalogStore } from '../../../src/services/store/catalog-store.js';
import { Database } from '../../../src/services/store/database.js';
import { DefinitionStore } from '../../../src/services/store/definition-store.js';
import { DocumentStore } from '../../../src/services/store/document-store.js';
import {
  type Asked,
  DAY,
  FakeClock,
  fillWorld,
  Gate,
  HOUR,
  list,
  listed,
  MINUTE,
  newFolder,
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

describe('deferred lists in ListUpkeep and FillService.state()', () => {
  it('marks OASIS entries present and index complete once approvals are read, even while oasis-committee is loading', async () => {
    const clock = new FakeClock();
    const folder = newFolder();
    const database = await Database.open(folder);
    const entries = new CatalogStore(database, entryFacts);
    const definitions = new DefinitionStore(database);
    const documents = new DocumentStore(database);
    const noHttp = {
      bytes: () => Promise.reject(new Error('no http')),
      json: () => Promise.reject(new Error('no http')),
      text: () => Promise.reject(new Error('no http')),
    };
    const gate = new Gate();
    const adapters = [
      {
        parserVersion: 1,
        lists: [
          { id: 'oasis', bodies: ['oasis'] as const, refreshHours: 168 as const },
          {
            id: 'oasis-committee',
            bodies: ['oasis'] as const,
            needs: ['oasis'] as const,
            refreshHours: 168 as const,
            deferred: true,
          },
        ],
        async loadList(id: string, _have: unknown, io: { signal: AbortSignal }) {
          if (id === 'oasis') {
            return {
              state: 'loaded' as const,
              stamp: { readAt: new Date(clock.now()).toISOString() },
              entries: [listed('oasis', 'MQTT-5.0')],
            };
          }
          await gate.wait('oasis-committee', io.signal);
          return {
            state: 'loaded' as const,
            stamp: { readAt: new Date(clock.now()).toISOString() },
            entries: [],
          };
        },
        async read({ entry }: { entry: { id: string } }) {
          return {
            state: 'read' as const,
            document: {
              entryId: entry.id,
              version: '5.0',
              isLatest: true,
              partial: false,
              stamp: { readAt: new Date(clock.now()).toISOString() },
              sections: [
                {
                  id: '1',
                  number: '1',
                  heading: 'Scope',
                  level: 1,
                  role: 'body' as const,
                  informative: false,
                  url: `https://oasis.test/${entry.id}#1`,
                  blocks: [{ kind: 'paragraph' as const, text: 'MQTT text.' }],
                },
              ],
            },
          };
        },
      },
    ];
    const catalog = new CatalogService({
      adapters,
      clock,
      database,
      definitions,
      http: noHttp,
      store: entries,
    });
    const library = new LibraryService({
      catalog,
      clock,
      database,
      definitions,
      documents,
      entries,
      http: noHttp,
    });
    const upkeep = new ListUpkeep({
      adapters,
      catalog,
      clock,
      entries,
      onEnd: () => undefined,
    });
    const fill = new FillService({
      adapters,
      catalog,
      clock,
      database,
      documents,
      entries,
      folder,
      freeBytes: async () => 10_000_000_000,
      isOn: true,
      library,
    });
    onTestFinished(async () => {
      await fill.close();
      await library.close();
      await catalog.close();
      if (database.lease.held) await database.lease.release();
      database.close();
    });

    // Before oasis approvals are read, OASIS has no entries and is not complete.
    expect(upkeep.hasEntriesOf('oasis')).toBe(false);
    expect(fill.state('oasis')).toBe('waiting');

    // Load oasis approvals (leaving oasis-committee hanging) and open MQTT-5.0 into the index.
    const scope = {
      deadlineAt: clock.now() + 10_000,
      priority: 'call' as const,
      signal: new AbortController().signal,
    };
    await catalog.load({ gives: 'entries', bodies: ['oasis'] }, scope);
    const mqtt = catalog.entry('MQTT-5.0');
    if (!mqtt) throw new Error('MQTT-5.0 missing');
    await library.open({ entry: mqtt }, scope);

    // Approvals are stored and all indexable OASIS docs are indexed, while oasis-committee is still loading.
    expect(entries.lists().get('oasis-committee')?.stamp).toBeUndefined();
    expect(upkeep.hasEntriesOf('oasis')).toBe(true);
    expect(fill.state('oasis')).toBe('complete');
  });
});
