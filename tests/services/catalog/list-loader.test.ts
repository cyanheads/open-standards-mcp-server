/**
 * @fileoverview How the stored copy of a list is made and kept: the first read, the refresh, a copy that is refused, a list that needs another, and one that comes in parts. All through `CatalogService`, over a real database file.
 * @module tests/services/catalog/list-loader.test
 */

import { JsonRpcErrorCode, McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { Definition } from '../../../src/domain/model.js';
import { withPublisher } from '../../../src/services/catalog/list-loader.js';
import type { ListedEntry, ListLoad } from '../../../src/services/sources/source-adapter.js';
import {
  at,
  type Caller,
  caller,
  DAY,
  FakeClock,
  HOUR,
  isSettled,
  listed,
  MINUTE,
  newFolder,
  numbered,
  Owed,
  openWorld,
  type Publisher,
  publisher,
  SECOND,
  silence,
  until,
  type World,
  watchLog,
} from './catalog-world.js';

const ENTRIES = { gives: 'entries' } as const;

/** The RFC index, whose every copy a test gives by hand. `copies[0]` is the first. */
function owedList() {
  const copies: Owed<ListedEntry[] | ListLoad>[] = [];
  const rfc = publisher('ietf-rfc', 'ietf', [], {
    load: (io) => {
      const copy = new Owed<ListedEntry[] | ListLoad>();
      copies.push(copy);
      return copy.for(io);
    },
  });
  /** The request of this number, once it was sent. */
  const copy = async (i: number) => {
    await until(() => copies.length > i);
    const found = copies[i];
    if (!found) throw new Error('No such request.');
    return found;
  };
  return { copies, copy, rfc };
}

const load = (world: World, who: Caller = caller(world.clock)) =>
  world.catalog.load(ENTRIES, who.scope);

const statusOf = (world: World, list = 'ietf-rfc') =>
  world.catalog.lists().find((each) => each.list === list);

describe('a list that has never been read', () => {
  it('is waited for once, and answers from the store after that', async () => {
    const world = await openWorld([publisher('ietf-rfc', 'ietf', numbered('ietf', 'RFC', 3))]);
    expect(statusOf(world)).toEqual({
      bodies: ['ietf'],
      gives: ['entries'],
      isLate: false,
      list: 'ietf-rfc',
    });
    expect(await load(world)).toEqual([]);
    expect(await load(world)).toEqual([]);
    expect(world.asked()).toEqual(['list ietf-rfc']);
    expect(world.lanes('list ietf-rfc')).toEqual(['call']);
    expect(statusOf(world)).toMatchObject({ readAt: at(0), isLate: false });
    expect(world.entry('rfc2').title).toBe('Title of RFC2');
    expect(world.clock.timers).toBe(0);
  });

  it('is waited for 15 seconds, goes on, and serves the next call', async () => {
    const { copies, copy, rfc } = owedList();
    const world = await openWorld([rfc]);
    const first = load(world);
    const request = await copy(0);
    world.clock.pass(15 * SECOND - 1);
    expect(await isSettled(first)).toBe(false);
    world.clock.pass(1);
    // Without an error, since it is still on its way.
    expect(await first).toStrictEqual([{ list: 'ietf-rfc', bodies: ['ietf'] }]);
    expect(request.signal?.aborted).toBe(false);

    const second = load(world);
    request.give(numbered('ietf', 'RFC', 2));
    expect(await second).toEqual([]);
    expect(copies).toHaveLength(1);
    expect(world.entry('RFC2').id).toBe('RFC2');
    expect(world.clock.timers).toBe(0);
  });

  it('is waited for no longer than the call itself has', async () => {
    const { copy, rfc } = owedList();
    const world = await openWorld([rfc]);
    const call = load(world, caller(world.clock, { ms: 5 * SECOND }));
    const request = await copy(0);
    world.clock.pass(5 * SECOND);
    expect(await call).toStrictEqual([{ list: 'ietf-rfc', bodies: ['ietf'] }]);
    request.give([]);
    await world.clock.idle();
  });

  it('is waited for by the background fill until its own deadline', async () => {
    const { copy, rfc } = owedList();
    const world = await openWorld([rfc]);
    const fill = load(world, caller(world.clock, { ms: 2 * MINUTE, priority: 'fill' }));
    const request = await copy(0);
    expect(world.lanes('list ietf-rfc')).toEqual(['fill']);
    world.clock.pass(2 * MINUTE - 1);
    expect(await isSettled(fill)).toBe(false);
    request.give(numbered('ietf', 'RFC', 1));
    expect(await fill).toEqual([]);
  });

  it('is stored although everyone who asked has cancelled', async () => {
    const { copies, copy, rfc } = owedList();
    const world = await openWorld([rfc]);
    const [one, two] = [caller(world.clock), caller(world.clock)];
    const [first, second] = [load(world, one), load(world, two)];
    const request = await copy(0);
    const reason = one.cancel();
    await expect(first).rejects.toBe(reason);
    const other = two.cancel();
    await expect(second).rejects.toBe(other);
    expect(request.signal?.aborted).toBe(false);
    const stored = world.stored('ietf-rfc');
    request.give(numbered('ietf', 'RFC', 1));
    await stored;
    expect(await load(world)).toEqual([]);
    expect(copies).toHaveLength(1);
  });

  it('is not asked for by a caller that has already left', async () => {
    const { copies, rfc } = owedList();
    const world = await openWorld([rfc]);
    const one = caller(world.clock);
    const reason = one.cancel();
    await expect(load(world, one)).rejects.toBe(reason);
    expect(copies).toEqual([]);
  });
});

describe('a first read that fails', () => {
  it('gives everyone the reason for 30 seconds, and is then tried again', async () => {
    const { copies, copy, rfc } = owedList();
    const world = await openWorld([rfc]);
    const both = [load(world), load(world)];
    (await copy(0)).fail(silence('www.rfc-editor.org'));
    const failure = {
      code: JsonRpcErrorCode.ServiceUnavailable,
      message: 'www.rfc-editor.org did not answer.',
      data: { reason: 'source_unavailable', body: 'ietf' },
    };
    for (const unread of await Promise.all(both)) {
      expect(unread).toHaveLength(1);
      expect(unread[0]).toMatchObject({ list: 'ietf-rfc', bodies: ['ietf'], error: failure });
    }
    expect(world.clock.timers).toBe(0);
    expect(statusOf(world)).toEqual({
      bodies: ['ietf'],
      error: 'www.rfc-editor.org did not answer.',
      gives: ['entries'],
      isLate: false,
      list: 'ietf-rfc',
    });

    world.clock.pass(30 * SECOND - 1);
    const [soon] = await load(world);
    expect(soon).toMatchObject({ list: 'ietf-rfc', error: failure });
    expect(copies).toHaveLength(1);

    world.clock.pass(1);
    const call = load(world);
    (await copy(1)).give(numbered('ietf', 'RFC', 1));
    expect(await call).toEqual([]);
    expect(statusOf(world)?.error).toBeUndefined();
  });

  it('ends after ten minutes, which is a failure like any other', async () => {
    const { copies, copy, rfc } = owedList();
    const world = await openWorld([rfc]);
    const log = watchLog();
    const call = load(world);
    const request = await copy(0);
    world.clock.pass(15 * SECOND);
    await call;
    world.clock.pass(10 * MINUTE - 15 * SECOND - 1);
    expect(request.signal?.aborted).toBe(false);
    world.clock.pass(1);
    expect(request.signal?.reason).toMatchObject({ name: 'TimeoutError' });
    await until(() => log.length > 0);
    expect(log).toEqual([
      'warning: The list ietf-rfc could not be read: The list ietf-rfc could not be read within 10 minutes.',
    ]);
    const [unread] = await load(world);
    expect(unread?.error).toMatchObject({ data: { reason: 'source_unavailable', body: 'ietf' } });
    expect(copies).toHaveLength(1);
  });

  it('keeps a mistake in an adapter as it is', () => {
    const mistake = new TypeError('undefined is not a function');
    expect(withPublisher(mistake, ['ietf'])).toBe(mistake);
    const named = new McpError(JsonRpcErrorCode.ServiceUnavailable, 'No.', { body: 'w3c' });
    expect(withPublisher(named, ['ietf'])).toBe(named);
    const cause = silence();
    expect(withPublisher(cause, ['nist', 'ietf'])).toMatchObject({
      message: cause.message,
      data: { reason: 'source_unavailable', body: 'nist' },
      cause,
    });
  });
});

describe('a refresh', () => {
  const FIRST: ListLoad = {
    state: 'loaded',
    stamp: { readAt: at(0), etag: '"1"' },
    entries: numbered('ietf', 'RFC', 20),
  };

  /** A world with the first copy stored. */
  async function withFirst() {
    const own = owedList();
    const world = await openWorld([own.rfc]);
    const call = load(world);
    (await own.copy(0)).give(FIRST);
    await call;
    return { ...own, world };
  }

  it('is due after the interval, nobody waits for it, and it asks with the last stamp', async () => {
    const { copies, copy, world } = await withFirst();
    world.clock.pass(DAY - 1);
    expect(await load(world)).toEqual([]);
    expect(world.clock.timers).toBe(0);
    expect(copies).toHaveLength(1);

    world.clock.pass(1);
    expect(await load(world)).toEqual([]);
    expect(await load(world)).toEqual([]);
    const request = await copy(1);
    expect(copies).toHaveLength(2);
    expect(world.lanes('list ietf-rfc')).toEqual(['call', 'fill']);
    request.give({ state: 'unchanged', stamp: { readAt: at(DAY), etag: '"1"' } });
    await world.clock.idle();
    expect(statusOf(world)?.readAt).toBe(at(DAY));
    expect(world.catalog.documentCounts()).toEqual(new Map([['ietf', 20]]));
  });

  it('sends the stamp of the stored copy, and none before there is one', async () => {
    const stamps: unknown[] = [];
    const world = await openWorld([
      publisher('ietf-rfc', 'ietf', [], {
        load: (_, { have }) => {
          stamps.push(have);
          return FIRST;
        },
      }),
    ]);
    await load(world);
    world.clock.pass(DAY);
    await load(world);
    await world.clock.idle();
    expect(stamps).toEqual([undefined, { readAt: at(0), etag: '"1"' }]);
  });

  it('replaces the entries, keeps their row numbers, and tells who listens', async () => {
    const { copy, world } = await withFirst();
    const rowOf = (id: string) => world.entries.byId(id)?.rowid;
    const [kept, changed, gone] = [rowOf('RFC1'), rowOf('RFC2'), rowOf('RFC20')];
    const told: unknown[] = [];
    const stop = world.catalog.onListChange((list, change) => told.push({ list, change }));

    world.clock.pass(DAY);
    await load(world);
    const next = numbered('ietf', 'RFC', 21).filter(({ id }) => id !== 'RFC20');
    (await copy(1)).give(
      next.map((entry) => (entry.id === 'RFC2' ? { ...entry, title: 'Another title' } : entry)),
    );
    await world.clock.idle();
    expect(world.catalog.entry('RFC20')).toBeUndefined();
    expect(world.entry('RFC2').title).toBe('Another title');
    expect([rowOf('RFC1'), rowOf('RFC2')]).toEqual([kept, changed]);
    expect(told).toEqual([
      {
        list: 'ietf-rfc',
        change: { added: [rowOf('RFC21')], changed: [changed], removed: [gone], unmatched: [] },
      },
    ]);
    expect(world.catalog.documentCounts()).toEqual(new Map([['ietf', 20]]));

    stop();
    world.clock.pass(DAY);
    await load(world);
    (await copy(2)).give(next);
    await world.clock.idle();
    expect(world.entry('RFC2').title).toBe('Title of RFC2');
    expect(told).toHaveLength(1);
  });

  it('that fails keeps the stored copy, says so, and is tried again after an hour', async () => {
    const { copies, copy, world } = await withFirst();
    const log = watchLog();
    world.clock.pass(DAY);
    expect(await load(world)).toEqual([]);
    (await copy(1)).fail(silence());
    await world.clock.idle();
    expect(log).toEqual(['warning: The list ietf-rfc could not be read: The host did not answer.']);
    expect(await load(world)).toEqual([]);
    expect(world.entry('RFC20').currency.checkedAt).toBe(at(0));
    expect(statusOf(world)).toMatchObject({ error: 'The host did not answer.', readAt: at(0) });

    world.clock.pass(HOUR - 1);
    await load(world);
    expect(world.clock.timers).toBe(0);
    expect(copies).toHaveLength(2);
    world.clock.pass(1);
    await load(world);
    (await copy(2)).give({ state: 'unchanged', stamp: { readAt: at(DAY + HOUR) } });
    await world.clock.idle();
    expect(statusOf(world)).toEqual({
      bodies: ['ietf'],
      gives: ['entries'],
      isLate: false,
      list: 'ietf-rfc',
      readAt: at(DAY + HOUR),
    });
  });

  it('is due as well when the clock was set back by more than the interval', async () => {
    const { copies, copy, world } = await withFirst();
    world.clock.set(world.clock.now() - DAY + 1);
    await load(world);
    expect(world.clock.timers).toBe(0);
    expect(copies).toHaveLength(1);
    world.clock.set(world.clock.now() - 1);
    await load(world);
    (await copy(1)).give(FIRST);
    await world.clock.idle();
    expect(copies).toHaveLength(2);
  });

  it('is not begun by a call that has no time left', async () => {
    const { copies, world } = await withFirst();
    world.clock.pass(DAY);
    const spent = caller(world.clock);
    spent.runOut();
    expect(await load(world, spent)).toEqual([]);
    expect(world.clock.timers).toBe(0);
    expect(copies).toHaveLength(1);
  });

  it('counts as late once it is two intervals overdue', async () => {
    const { world } = await withFirst();
    world.clock.pass(3 * DAY - 1);
    expect(statusOf(world)?.isLate).toBe(false);
    world.clock.pass(1);
    expect(statusOf(world)?.isLate).toBe(true);
  });
});

describe('a list that comes back shorter', () => {
  /** A list that has 100 entries, and then as many as `sizes` says, one for each interval. */
  async function shrinking(...sizes: number[]) {
    const counts = [100, ...sizes];
    const world = await openWorld([
      publisher('ietf-rfc', 'ietf', [], {
        load: (_, { times }) => numbered('ietf', 'RFC', counts[times - 1] ?? 0),
      }),
    ]);
    await load(world);
    /** Lets time go by, asks, and gives how many entries are stored after that. */
    const later = async (ms: number) => {
      world.clock.pass(ms);
      await load(world);
      await world.clock.idle();
      return world.catalog.documentCounts().get('ietf');
    };
    return { later, world };
  }

  it('is taken at once with nine tenths of its entries', async () => {
    const { later } = await shrinking(90);
    expect(await later(DAY)).toBe(90);
  });

  it('is refused twice with fewer, and taken the third time', async () => {
    const { later, world } = await shrinking(89, 89, 89);
    const log = watchLog();
    expect(await later(DAY)).toBe(100);
    expect(statusOf(world)).toMatchObject({
      error: 'The new copy has 89 entries and the stored one 100.',
      readAt: at(0),
    });
    // It waits for its next interval, and not for an hour as after a failure.
    expect(await later(DAY - 1)).toBe(100);
    expect(world.times('list ietf-rfc')).toBe(2);
    expect(await later(1)).toBe(100);
    expect(world.times('list ietf-rfc')).toBe(3);
    expect(log).toEqual(
      Array(2).fill(
        'warning: A copy of the list ietf-rfc was refused. The new copy has 89 entries and the stored one 100.',
      ),
    );
    expect(await later(DAY)).toBe(89);
    expect(statusOf(world)).toMatchObject({ readAt: at(3 * DAY) });
    expect(statusOf(world)?.error).toBeUndefined();
  });

  // A refresh that fails is tried again after an hour, whatever came before it.
  it('is asked for an hour after a failure that follows a refusal', async () => {
    const world = await openWorld([
      publisher('ietf-rfc', 'ietf', [], {
        load: (_, { times }) =>
          times === 3 ? Promise.reject(silence()) : numbered('ietf', 'RFC', times === 2 ? 10 : 100),
      }),
    ]);
    for (const ms of [0, DAY, DAY, HOUR]) {
      world.clock.pass(ms);
      await load(world);
      await world.clock.idle();
    }
    expect(world.times('list ietf-rfc')).toBe(4);
  });

  it('counts refusals in a row alone', async () => {
    const { later } = await shrinking(50, 50, 100, 50, 50, 50);
    const stored: unknown[] = [];
    for (let i = 0; i < 6; i += 1) stored.push(await later(DAY));
    expect(stored).toEqual([100, 100, 100, 100, 100, 50]);
  });
});

describe('two processes over one file', () => {
  it('keep the later copy, whichever is written last', async () => {
    const folder = newFolder();
    const clock = new FakeClock();
    const { copy, rfc } = owedList();
    const slow = await openWorld([rfc], { clock, folder });
    const call = load(slow);
    (await copy(0)).give(numbered('ietf', 'RFC', 10));
    await call;

    clock.pass(DAY);
    await load(slow);
    const old = await copy(1);
    const quick = await openWorld([publisher('ietf-rfc', 'ietf', numbered('ietf', 'RFC', 12))], {
      clock,
      folder,
    });
    const told: string[] = [];
    slow.catalog.onListChange((list) => told.push(list));
    clock.pass(MINUTE);
    const stored = quick.stored('ietf-rfc');
    await load(quick);
    await stored;
    // Read before the other one's, and written after it.
    old.give({
      state: 'loaded',
      stamp: { readAt: at(DAY) },
      entries: numbered('ietf', 'RFC', 11),
    });
    await clock.idle();
    expect(slow.catalog.documentCounts()).toEqual(new Map([['ietf', 12]]));
    expect(statusOf(slow)?.readAt).toBe(at(DAY + MINUTE));
    expect(told).toEqual([]);

    // The same for a copy that hasn't changed: its stamp belongs to entries that are gone.
    clock.pass(2 * DAY);
    await load(slow);
    const unchanged = await copy(2);
    const again = quick.stored('ietf-rfc');
    clock.pass(MINUTE);
    await load(quick);
    await again;
    unchanged.give({ state: 'unchanged', stamp: { readAt: at(3 * DAY), etag: '"old"' } });
    await clock.idle();
    expect(slow.entries.lists().get('ietf-rfc')?.stamp).toEqual({
      readAt: at(3 * DAY + 2 * MINUTE),
    });
  });
});

describe('a first read that fails in one process and then in another', () => {
  it('has the reason of the later one, and not the time that the earlier one was told', async () => {
    const options = { clock: new FakeClock(), folder: newFolder() };
    const [own, other] = [owedList(), owedList()];
    const [world, second] = [
      await openWorld([own.rfc], options),
      await openWorld([other.rfc], options),
    ];
    const closed = 'www.rfc-editor.org takes no more requests until half past twelve.';
    const data = { reason: 'source_unavailable', retryAt: at(30 * MINUTE) };
    const failing = load(world);
    (await own.copy(0)).fail(serviceUnavailable(closed, data));
    await failing;
    // The row has the message alone. The time is known to the process that was told.
    expect(await load(world)).toMatchObject([
      { error: { message: closed, data: { ...data, body: 'ietf' } } },
    ]);

    options.clock.pass(30 * SECOND);
    const failingLater = load(second);
    (await other.copy(0)).fail(silence('www.rfc-editor.org'));
    await failingLater;
    const [unread] = await load(world);
    expect(unread?.error).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      message: 'www.rfc-editor.org did not answer.',
    });
    expect(unread?.error).toHaveProperty('data', { reason: 'source_unavailable', body: 'ietf' });
    expect([own.copies.length, other.copies.length]).toEqual([1, 1]);
  });
});

describe('a copy that another process stored first', () => {
  it('gives way to one that was read later', async () => {
    const options = { clock: new FakeClock(), folder: newFolder() };
    const { copy, rfc } = owedList();
    const slow = await openWorld([rfc], options);
    const call = load(slow);
    const request = await copy(0);
    const quick = await openWorld(
      [publisher('ietf-rfc', 'ietf', numbered('ietf', 'RFC', 12))],
      options,
    );
    await load(quick);
    options.clock.pass(SECOND);
    request.give(numbered('ietf', 'RFC', 13));
    expect(await call).toEqual([]);
    expect(quick.catalog.documentCounts()).toEqual(new Map([['ietf', 13]]));
    expect(statusOf(quick)?.readAt).toBe(at(SECOND));
  });
});

describe('a list that needs another', () => {
  const whatwg = (more: Partial<Publisher> = {}) =>
    publisher('whatwg', 'whatwg', [listed('whatwg', 'whatwg-url')], more);
  const w3c = publisher('w3c', 'w3c', [listed('w3c', 'w3c-xml')], { needs: ['whatwg'] });
  const W3C_ONLY = { gives: 'entries', bodies: ['w3c'] } as const;

  it('is read after it, and doesn’t read it again', async () => {
    const world = await openWorld([w3c, whatwg()]);
    expect(await world.catalog.load(W3C_ONLY, caller(world.clock).scope)).toEqual([]);
    expect(world.asked()).toEqual(['list whatwg', 'list w3c']);
    world.clock.pass(DAY);
    await world.catalog.load(W3C_ONLY, caller(world.clock).scope);
    await world.clock.idle();
    expect(world.asked()).toEqual(['list whatwg', 'list w3c', 'list w3c']);
  });

  it('names it when it can’t be read, and isn’t asked for itself', async () => {
    const world = await openWorld([
      w3c,
      whatwg({ load: () => Promise.reject(silence('spec.whatwg.org')) }),
    ]);
    const [unread, ...rest] = await world.catalog.load(W3C_ONLY, caller(world.clock).scope);
    expect(rest).toEqual([]);
    expect(unread).toMatchObject({
      list: 'w3c',
      bodies: ['w3c'],
      error: {
        code: JsonRpcErrorCode.ServiceUnavailable,
        message:
          'The list w3c of W3C needs the list whatwg of WHATWG, which could not be read: spec.whatwg.org did not answer.',
        data: { reason: 'source_unavailable', body: 'whatwg', list: 'whatwg' },
      },
    });
    expect(world.asked()).toEqual(['list whatwg']);
  });

  it('lets a call join the new try of a list that failed a moment ago', async () => {
    const second = new Owed<ListedEntry[]>();
    const world = await openWorld([
      w3c,
      whatwg({
        load: (io, { times }) => (times === 1 ? Promise.reject(silence()) : second.for(io)),
      }),
    ]);
    const WHATWG_ONLY = { gives: 'entries', bodies: ['whatwg'] } as const;
    const { scope } = caller(world.clock);
    expect(await world.catalog.load(WHATWG_ONLY, scope)).toHaveLength(1);
    // What needs it asks again at once.
    const outer = world.catalog.load(W3C_ONLY, scope);
    await second.asked;
    const call = world.catalog.load(WHATWG_ONLY, scope);
    second.give([listed('whatwg', 'whatwg-url')]);
    expect(await call).toEqual([]);
    expect(await outer).toEqual([]);
    expect(world.asked()).toEqual(['list whatwg', 'list whatwg', 'list w3c']);
  });
});

describe('a list that comes in parts', () => {
  const DEFINITIONS = { gives: 'definitions' } as const;
  const definition = (term: string): Definition => ({
    basis: 'marked',
    source: 'Elsewhere',
    term,
    url: `https://webref.test/${term}`,
  });
  const loaded = (more: Partial<Extract<ListLoad, { state: 'loaded' }>> = {}): ListLoad => ({
    state: 'loaded',
    stamp: { readAt: at(0) },
    entries: [],
    ...more,
  });
  const names = (count: number) => Array.from({ length: count }, (_, i) => `webref/${i + 1}`);

  /** Definitions in parts, each given by hand. A part's only term is its number. */
  function inParts(count: number) {
    const parts = new Map(names(count).map((id) => [id, new Owed<ListLoad>()]));
    const part = (i: number) => {
      const found = parts.get(`webref/${i}`);
      if (!found) throw new Error(`There is no part ${i}.`);
      return found;
    };
    const give = (i: number) => part(i).give(loaded({ definitions: [definition(`term${i}`)] }));
    const webref: Publisher = {
      id: 'webref',
      bodies: ['w3c'],
      gives: ['definitions'],
      load: (io, { id }) => parts.get(id)?.for(io) ?? loaded({ parts: names(count) }),
    };
    return { give, part, webref };
  }
  const EVERY_LIST = { includeSuperseded: true, includeUncatalogued: true };
  const terms = (world: World, count: number) =>
    Array.from({ length: count }, (_, i) => `term${i + 1}`).filter(
      (term) => world.definitions.find(term, EVERY_LIST, { limit: 1 }).total > 0,
    );
  const loadParts = (world: World, who = caller(world.clock)) =>
    world.catalog.load(DEFINITIONS, who.scope);
  const partsRead = (world: World) => statusOf(world, 'webref')?.parts;

  it('takes what arrives in 15 seconds, four at a time in order, and the rest in the background', async () => {
    const { give, part, webref } = inParts(6);
    const world = await openWorld([webref]);
    const call = loadParts(world);
    await part(4).asked;
    expect(world.asked().slice(1)).toEqual(names(4).map((id) => `list ${id}`));
    give(3);
    await part(5).asked;
    expect(world.asked()).toHaveLength(6);
    expect(world.requests.map(({ io }) => io.priority)).toEqual(Array(6).fill('call'));
    expect(partsRead(world)).toEqual({ read: 1, total: 6 });
    expect(await isSettled(call)).toBe(false);

    world.clock.pass(15 * SECOND);
    // The list itself has been read.
    expect(await call).toEqual([]);
    give(1);
    await part(6).asked;
    expect(world.requests.map(({ io }) => io.priority)).toEqual(['call', ...Array(6).fill('fill')]);
    for (const i of [2, 4, 5, 6]) give(i);
    await world.clock.idle();
    expect(terms(world, 7)).toEqual(['term1', 'term2', 'term3', 'term4', 'term5', 'term6']);
    expect(partsRead(world)).toEqual({ read: 6, total: 6 });
    await loadParts(world);
    expect(world.asked()).toHaveLength(7);
  });

  it('gives a second call what is left of the first 15 seconds, and a later one none', async () => {
    const { give, part, webref } = inParts(2);
    const world = await openWorld([webref]);
    const first = loadParts(world);
    await part(2).asked;
    world.clock.pass(10 * SECOND);
    const second = loadParts(world);
    world.clock.pass(5 * SECOND - 1);
    expect(await isSettled(Promise.race([first, second]))).toBe(false);
    world.clock.pass(1);
    expect(await Promise.all([first, second])).toEqual([[], []]);
    expect(await loadParts(world)).toEqual([]);
    expect(world.asked()).toHaveLength(3);
    give(1);
    give(2);
    await world.clock.idle();
  });

  it('goes on past a part that fails, and stops after three failures in a row', async () => {
    const log = watchLog();
    const { give, part, webref } = inParts(9);
    const world = await openWorld([webref]);
    const call = loadParts(world);
    await part(4).asked;
    part(1).fail(silence());
    await part(5).asked;
    part(2).fail(silence());
    await part(6).asked;
    // Two in a row, and then one that is read.
    give(3);
    await part(7).asked;
    part(4).fail(silence());
    await part(8).asked;
    part(5).fail(silence());
    await part(9).asked;
    part(6).fail(silence());
    for (const i of [7, 8, 9]) give(i);
    expect(await call).toEqual([]);
    expect(partsRead(world)).toEqual({ read: 4, total: 9 });
    expect(terms(world, 9)).toEqual(['term3', 'term7', 'term8', 'term9']);
    expect(log).toContain(
      'warning: 5 parts of the list webref could not be read: The host did not answer.',
    );
  });

  it('asks a host that fails three times in a row for no more', async () => {
    const { part, webref } = inParts(9);
    const world = await openWorld([webref]);
    const call = loadParts(world);
    await part(4).asked;
    part(1).fail(silence());
    await part(5).asked;
    part(2).fail(silence());
    await part(6).asked;
    for (const i of [3, 4, 5, 6]) part(i).fail(silence());
    expect(await call).toEqual([]);
    // Those that were under way by the third failure, and none after them.
    expect(world.asked()).toEqual(['list webref', ...names(6).map((id) => `list ${id}`)]);
    expect(partsRead(world)).toEqual({ read: 0, total: 9 });
  });

  it('has its missing parts asked for 30 seconds after a run in which some failed', async () => {
    let isDown = true;
    const world = await openWorld([
      {
        id: 'webref',
        bodies: ['w3c'],
        gives: ['definitions'],
        load: (_, { id }) => {
          if (id === 'webref') return loaded({ parts: names(9) });
          return isDown ? Promise.reject(silence()) : loaded();
        },
      },
    ]);
    // The last three are never asked for, since three in a row have failed by then.
    await loadParts(world);
    expect(world.asked()).toEqual(['list webref', ...names(6).map((id) => `list ${id}`)]);
    isDown = false;
    world.clock.pass(30 * SECOND - 1);
    expect(await loadParts(world)).toEqual([]);
    expect(world.asked()).toHaveLength(7);
    world.clock.pass(1);
    await loadParts(world);
    expect(partsRead(world)).toEqual({ read: 9, total: 9 });
  });

  it('gives a call what a run still brings after one of its parts has failed', async () => {
    const { give, part, webref } = inParts(2);
    const world = await openWorld([webref]);
    const first = loadParts(world);
    await part(2).asked;
    part(1).fail(silence());
    expect(await isSettled(first)).toBe(false);
    const second = loadParts(world);
    expect(await isSettled(second)).toBe(false);
    give(2);
    await Promise.all([first, second]);
    expect(terms(world, 2)).toEqual(['term2']);
  });

  // A part is a list to load like the others: one whose first read failed waits 30 seconds, and a call in that time doesn't.
  it('leaves a part that failed a moment ago alone', async () => {
    const world = await openWorld([
      {
        id: 'webref',
        bodies: ['w3c'],
        gives: ['definitions'],
        load: (_, { id }) =>
          id === 'webref' ? loaded({ parts: names(1) }) : Promise.reject(silence()),
      },
    ]);
    await loadParts(world);
    world.clock.pass(SECOND);
    await loadParts(world);
    expect(world.asked()).toEqual(['list webref', 'list webref/1']);
  });

  it('is refreshed part by part without anyone waiting, each with its own stamp', async () => {
    const stamps = new Map<string, unknown>();
    const world = await openWorld([
      {
        id: 'webref',
        bodies: ['w3c'],
        gives: ['definitions'],
        load: (_, { have, id }) => {
          stamps.set(id, have);
          const stamp = { readAt: new Date(world.clock.now()).toISOString(), etag: `"${id}"` };
          return loaded(id === 'webref' ? { stamp, parts: names(2) } : { stamp });
        },
      },
    ]);
    await loadParts(world);
    world.clock.pass(DAY);
    expect(await loadParts(world)).toEqual([]);
    await world.clock.idle();
    expect(world.asked()).toHaveLength(6);
    expect(world.requests.slice(3).map(({ io }) => io.priority)).toEqual(['fill', 'fill', 'fill']);
    expect([...stamps]).toEqual([
      ['webref', { readAt: at(0), etag: '"webref"' }],
      ['webref/1', { readAt: at(0), etag: '"webref/1"' }],
      ['webref/2', { readAt: at(0), etag: '"webref/2"' }],
    ]);
  });

  it('drops a part it no longer names, also one that is just being read', async () => {
    const slow = new Owed<ListLoad>();
    const world = await openWorld([
      {
        id: 'webref',
        bodies: ['w3c'],
        gives: ['definitions'],
        load: (io, { id, times }) => {
          const stamp = { readAt: new Date(world.clock.now()).toISOString() };
          if (id === 'webref') return loaded({ stamp, parts: names(times === 1 ? 3 : 1) });
          if (id === 'webref/3' && times === 2) return slow.for(io);
          return loaded({ stamp, definitions: [definition(`term${id.slice(-1)}`)] });
        },
      },
    ]);
    await loadParts(world);
    expect(terms(world, 3)).toEqual(['term1', 'term2', 'term3']);

    world.clock.pass(DAY);
    const stored = world.stored('webref');
    await loadParts(world);
    await Promise.all([stored, slow.asked]);
    slow.give(loaded({ definitions: [definition('term3')] }));
    await world.clock.idle();
    expect(terms(world, 3)).toEqual(['term1']);
    expect(partsRead(world)).toEqual({ read: 1, total: 1 });
  });
});

describe('what the server stops', () => {
  it('ends the reads and the calls, and is no failure of the publisher', async () => {
    const folder = newFolder();
    const { copy, rfc } = owedList();
    const world = await openWorld([rfc], { folder });
    const call = load(world);
    const request = await copy(0);
    const closed = world.close();
    await expect(call).rejects.toMatchObject({ code: JsonRpcErrorCode.RequestCancelled });
    await closed;
    expect(request.signal?.reason).toMatchObject({ code: JsonRpcErrorCode.RequestCancelled });

    // The next process asks at once, since nothing is written against the list.
    const next = await openWorld([publisher('ietf-rfc', 'ietf', numbered('ietf', 'RFC', 1))], {
      folder,
    });
    expect(await load(next)).toEqual([]);
    expect(next.times('list ietf-rfc')).toBe(1);
  });
});

describe('a status the server doesn’t know', () => {
  it('is logged once, and leaves its documents without a standing', async () => {
    const log = watchLog();
    const strange = [
      listed('ietf', 'RFC1', { status: 'Mysterious' }),
      listed('ietf', 'RFC2', { status: 'Mysterious' }),
    ];
    const world = await openWorld([publisher('ietf-rfc', 'ietf', strange)]);
    await load(world);
    world.clock.pass(DAY);
    await load(world);
    await world.clock.idle();
    expect(log.filter((line) => line.startsWith('error'))).toEqual([
      'error: "Mysterious" is not a status this server knows, so documents of IETF that have it are shown without saying whether they are current.',
    ]);
    expect(world.entry('RFC1').currency).not.toHaveProperty('isCurrent');
  });
});
