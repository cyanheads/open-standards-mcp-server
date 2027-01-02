/**
 * @fileoverview How the stored copy of a list is made and kept: the first read, the refresh, a copy that is refused, a list that needs another, and one that comes in parts. All through `CatalogService`, over a real database file.
 * @module tests/services/catalog/list-loader.test
 */

import { JsonRpcErrorCode, McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { Definition } from '../../../src/domain/model.js';
import { CatalogService } from '../../../src/services/catalog/catalog-service.js';
import { entryFacts } from '../../../src/services/catalog/entry-facts.js';
import { withPublisher } from '../../../src/services/catalog/list-loader.js';
import { oasisAdapter } from '../../../src/services/sources/oasis.js';
import type {
  CallScope,
  HostClient,
  HttpRequest,
  ListedEntry,
  ListLoad,
} from '../../../src/services/sources/source-adapter.js';
import { CatalogStore } from '../../../src/services/store/catalog-store.js';
import { Database } from '../../../src/services/store/database.js';
import { DefinitionStore } from '../../../src/services/store/definition-store.js';
import { fakeHosts } from '../../helpers/fake-hosts.js';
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

/** Why the last try failed, as the store has it for every process. */
const errorOf = (world: World) => world.entries.lists().get('ietf-rfc')?.error;

/** Makes every write of this process fail, as a file does that can't be written any more, or ends that. */
const setReadOnly = ({ database }: World, isReadOnly: boolean) =>
  database.prepare(`PRAGMA query_only = ${isReadOnly ? 1 : 0}`).get();

describe('a list that has never been read', () => {
  it('keeps a newly approved standard when a scan of the older approvals finishes later', async () => {
    const first = listed('oasis', 'X-1.0', { series: 'X', version: '1.0' });
    const next = listed('oasis', 'X-2.0', {
      series: 'X',
      version: '2.0',
      status: 'OASIS Standard',
      seriesDefault: true,
    });
    const scan = new Owed<ListedEntry[]>();
    const world = await openWorld([
      publisher('oasis', 'oasis', [first]),
      publisher('oasis-committee', 'oasis', [], {
        deferred: true,
        needs: ['oasis'],
        load: (io) => scan.for(io),
      }),
    ]);
    await load(world);
    await until(() => world.asked().includes('list oasis-committee'));
    // A second process can refresh the prerequisite while discovery is in flight.
    const approved = await world.entries.prepareList({
      state: 'loaded',
      entries: [first, next],
      stamp: { readAt: at(SECOND) },
    });
    await world.database.write(() =>
      world.entries.replaceList({ id: 'oasis', bodies: ['oasis'] }, approved),
    );
    const fill = load(world, caller(world.clock, { ms: 2 * MINUTE, priority: 'fill' }));
    scan.give([{ ...next, status: 'Committee Specification Draft 01' }]);
    expect(await fill).toEqual([]);
    expect(world.entry('X-2.0').currency.status).toBe('OASIS Standard');
    expect(world.entries.byId('X-2.0')?.list).toBe('oasis');
  });

  it('serves approvals while a single committee scan runs, then combines both lists', async () => {
    const copy = new Owed<ListedEntry[]>();
    const edition = (version: string, status: string) =>
      listed('oasis', `VIRTIO-${version}`, {
        title: `Virtual I/O Device (VIRTIO) Version ${version}`,
        series: 'VIRTIO',
        version,
        status,
      });
    const world = await openWorld([
      publisher('oasis', 'oasis', [
        { ...edition('1.2', 'Committee Specification 01'), seriesDefault: true },
      ]),
      publisher('oasis-committee', 'oasis', [], {
        needs: ['oasis'],
        deferred: true,
        load: (io) => copy.for(io),
      }),
    ]);
    const pending = load(world);
    await until(() => world.asked().includes('list oasis-committee'));
    expect(await isSettled(pending)).toBe(true);
    // Default call-lane load omits deferred lists; includeDeferred: true surfaces them tagged deferred.
    expect(await pending).toEqual([]);
    expect(world.entry('VIRTIO-1.2').seriesDefault).toBe(true);
    expect(
      await world.catalog.load(
        { gives: 'entries', includeDeferred: true },
        caller(world.clock).scope,
      ),
    ).toMatchObject([{ list: 'oasis-committee', deferred: true }]);
    expect(world.lanes('list oasis-committee')).toEqual(['fill']);
    const fill = load(world, caller(world.clock, { ms: 2 * MINUTE, priority: 'fill' }));
    copy.give([
      edition('1.3', 'Committee Specification Draft 01'),
      edition('1.4', 'Committee Specification 01'),
    ]);
    expect(await fill).toEqual([]);
    expect(world.asked()).toEqual(['list oasis', 'list oasis-committee']);
    expect(world.entry('VIRTIO-1.2').currency.newerInSeries.map((ref) => ref.document)).toEqual([
      'VIRTIO-1.4',
      'VIRTIO-1.3',
    ]);
    expect(world.entry('VIRTIO-1.2').seriesDefault).toBeFalsy();
    expect(world.entry('VIRTIO-1.4').seriesDefault).toBe(true);
    expect(world.entry('VIRTIO-1.3').currency.isDraft).toBe(true);
  });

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
    expect(errorOf(world)).toBe('www.rfc-editor.org did not answer.');
    expect(statusOf(world)).toEqual({
      bodies: ['ietf'],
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
    expect(errorOf(world)).toBeUndefined();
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
    expect(unread?.error).toMatchObject({
      data: { reason: 'source_unavailable', body: 'ietf' },
      cause: { name: 'TimeoutError' },
    });
    expect(copies).toHaveLength(1);
  });

  it('gives a mistake of the server as it is for those 30 seconds, and logs it once', async () => {
    const log = watchLog();
    const mistake = new TypeError('undefined is not a function');
    const world = await openWorld([
      publisher('ietf-rfc', 'ietf', [], { load: () => Promise.reject(mistake) }),
      publisher('w3c', 'w3c', [listed('w3c', 'w3c-xml')]),
    ]);
    // The list beside it is there all the same.
    const both = await Promise.all([load(world), load(world)]);
    for (const unread of [...both, await load(world)]) {
      expect(unread).toStrictEqual([{ list: 'ietf-rfc', bodies: ['ietf'], error: mistake }]);
      expect(unread[0]?.error).toBe(mistake);
    }
    expect(world.times('list ietf-rfc')).toBe(1);
    expect(world.entry('w3c-xml').id).toBe('w3c-xml');
    expect(log).toEqual([
      'error: The list ietf-rfc could not be read: undefined is not a function',
    ]);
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
    expect(errorOf(world)).toBe('The host did not answer.');
    expect(statusOf(world)?.readAt).toBe(at(0));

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

describe('a list that an older version of the server stored', () => {
  /** A world whose list was read an hour ago, and what each request for it asked with. */
  async function anHourOn() {
    const stamps: unknown[] = [];
    const world = await openWorld([
      publisher('ietf-rfc', 'ietf', [], {
        load: (_, { have }) => {
          stamps.push(have);
          const readAt = new Date(world.clock.now()).toISOString();
          const entries = numbered('ietf', 'RFC', 20);
          return { state: 'loaded', stamp: { readAt, etag: '"1"' }, entries };
        },
      }),
    ]);
    await world.entries.noteVersion('1.9.0', at(0));
    await load(world);
    world.clock.pass(HOUR);
    return { stamps, world };
  }
  const refreshed = async (world: World) => {
    await load(world);
    await world.clock.idle();
  };

  it('is read again at once and whole, since the publisher would call it unchanged', async () => {
    const { stamps, world } = await anHourOn();
    await refreshed(world);
    expect(stamps).toEqual([undefined]);
    await world.entries.noteVersion('1.10.0', at(HOUR));
    await refreshed(world);
    await refreshed(world);
    expect(stamps).toEqual([undefined, undefined]);
    world.clock.pass(DAY);
    await refreshed(world);
    expect(stamps[2]).toEqual({ readAt: at(HOUR), etag: '"1"' });
  });

  it.each(['1.9.0', '1.8.0'])('is kept when %s is started beside 1.9.0', async (version) => {
    const { stamps, world } = await anHourOn();
    await world.entries.noteVersion(version, at(HOUR));
    await refreshed(world);
    expect(stamps).toHaveLength(1);
  });

  it('is read once, and not for each call, after the clock was set back', async () => {
    const { stamps, world } = await anHourOn();
    await world.entries.noteVersion('1.10.0', at(HOUR));
    world.clock.set(world.clock.now() - MINUTE);
    await refreshed(world);
    expect(stamps).toHaveLength(1);
    world.clock.pass(MINUTE);
    await refreshed(world);
    await refreshed(world);
    expect(stamps).toHaveLength(2);
  });
});

describe('a list that can’t be stored', () => {
  const UNSTORED = {
    message: 'The local database could not be used.',
    // It is not its publisher's failure, so none is named.
    data: { reason: 'store_failed' },
  };

  it('is asked for again after 30 seconds when it is the first copy', async () => {
    const world = await openWorld([publisher('ietf-rfc', 'ietf', numbered('ietf', 'RFC', 2))]);
    setReadOnly(world, true);
    const [first] = await load(world);
    expect(first?.error).toMatchObject(UNSTORED);
    expect(first?.error).toHaveProperty('data', UNSTORED.data);
    world.clock.pass(30 * SECOND - 1);
    const [soon] = await load(world);
    expect(soon?.error).toBe(first?.error);
    expect(world.times('list ietf-rfc')).toBe(1);
    world.clock.pass(1);
    expect(await load(world)).toHaveLength(1);
    expect(world.times('list ietf-rfc')).toBe(2);
    setReadOnly(world, false);
    world.clock.pass(30 * SECOND);
    expect(await load(world)).toEqual([]);
    expect(world.times('list ietf-rfc')).toBe(3);
  });

  it.each<[string, (now: string) => ListLoad]>([
    [
      'a new copy',
      (readAt) => ({ state: 'loaded', stamp: { readAt }, entries: numbered('ietf', 'RFC', 2) }),
    ],
    ['the word that nothing has changed', (readAt) => ({ state: 'unchanged', stamp: { readAt } })],
  ])('is asked for again after an hour when it is a refresh that gave %s', async (_, answer) => {
    const world = await openWorld([
      publisher('ietf-rfc', 'ietf', [], {
        load: (_, { times }) =>
          times === 1
            ? numbered('ietf', 'RFC', 2)
            : answer(new Date(world.clock.now()).toISOString()),
      }),
    ]);
    const log = watchLog();
    /** Lets time go by, asks, and gives how often the publisher has been asked. */
    const later = async (ms: number) => {
      world.clock.pass(ms);
      expect(await load(world)).toEqual([]);
      await world.clock.idle();
      return world.times('list ietf-rfc');
    };
    await load(world);
    setReadOnly(world, true);
    expect(await later(DAY)).toBe(2);
    expect(log).toEqual([
      'warning: The list ietf-rfc could not be read: The local database could not be used.',
    ]);
    expect(await later(HOUR - 1)).toBe(2);
    expect(await later(1)).toBe(3);
    setReadOnly(world, false);
    expect(await later(HOUR)).toBe(4);
    expect(statusOf(world)?.readAt).toBe(at(DAY + 2 * HOUR));
    expect(await later(DAY - 1)).toBe(4);
    expect(await later(1)).toBe(5);
  });

  // The refusal is in the row, and says when to ask again.
  it('waits for its next interval once a later copy was refused', async () => {
    const world = await openWorld([
      publisher('ietf-rfc', 'ietf', [], {
        load: (_, { times }) => numbered('ietf', 'RFC', times < 3 ? 100 : 10),
      }),
    ]);
    const later = async (ms: number) => {
      world.clock.pass(ms);
      await load(world);
      await world.clock.idle();
      return world.times('list ietf-rfc');
    };
    await load(world);
    setReadOnly(world, true);
    expect(await later(DAY)).toBe(2);
    setReadOnly(world, false);
    expect(await later(HOUR)).toBe(3);
    expect(await later(DAY - 1)).toBe(3);
    expect(await later(1)).toBe(4);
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
    expect(errorOf(world)).toBe('The new copy has 89 entries and the stored one 100.');
    expect(statusOf(world)?.readAt).toBe(at(0));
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
    expect(statusOf(world)?.readAt).toBe(at(3 * DAY));
    expect(errorOf(world)).toBeUndefined();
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

  it('passes on a mistake that the server made over the other one, and names no publisher for it', async () => {
    const log = watchLog();
    const mistake = new TypeError('undefined is not a function');
    const world = await openWorld([w3c, whatwg({ load: () => Promise.reject(mistake) })]);
    const [unread] = await world.catalog.load(W3C_ONLY, caller(world.clock).scope);
    expect(unread?.error).toBe(mistake);
    expect(log).toEqual(['error: The list whatwg could not be read: undefined is not a function']);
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
    expect(partsRead(world)).toEqual({ isReading: true, read: 1, total: 6 });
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

  it('has each mistake of the server in the log, whatever else failed before it', async () => {
    const log = watchLog();
    const { give, part, webref } = inParts(4);
    const world = await openWorld([webref]);
    const call = loadParts(world);
    await part(4).asked;
    part(1).fail(silence());
    part(2).fail(new TypeError('x is not a function'));
    give(3);
    part(4).fail(new RangeError('Invalid array length'));
    expect(await call).toEqual([]);
    expect(log.sort()).toEqual([
      'error: The list webref/2 could not be read: x is not a function',
      'error: The list webref/4 could not be read: Invalid array length',
      'warning: 1 parts of the list webref could not be read: The host did not answer.',
    ]);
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

  it('leaves a part alone as well that could not be stored a moment ago', async () => {
    const world = await openWorld([
      {
        id: 'webref',
        bodies: ['w3c'],
        gives: ['definitions'],
        load: (_, { id }) => {
          if (id === 'webref') return loaded({ parts: names(1) });
          setReadOnly(world, true);
          return loaded();
        },
      },
    ]);
    await loadParts(world);
    world.clock.pass(30 * SECOND - 1);
    await loadParts(world);
    expect(world.times('list webref/1')).toBe(1);
    world.clock.pass(1);
    await loadParts(world);
    expect(world.times('list webref/1')).toBe(2);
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

describe('resumable oasis-committee scan checkpoints across restarts and refreshes', () => {
  const DOCS = 'https://docs.oasis-open.org';
  const dir = (...names: string[]) => ({
    body: `<html><body><h1>Index of /</h1><pre><a href="../">../</a>${names.map((name) => `<a href="${name}">${name}</a>`).join('')}</pre></body></html>`,
  });
  const html = (title: string) => ({
    body: `<html><head><title>${title}</title></head><body></body></html>`,
  });
  const approval = (slug: string, version: string, id: string): ListedEntry => ({
    id,
    body: 'oasis',
    title: `${slug} Version ${version}`,
    aliases: [],
    status: 'OASIS Standard',
    series: slug.toUpperCase(),
    seriesDefault: true,
    version,
    url: `${DOCS}/${slug}/${slug}/v${version}/os/${slug}-v${version}-os.html`,
    textUrl: `${DOCS}/${slug}/${slug}/v${version}/os/${slug}-v${version}-os.html`,
    indexable: true,
  });

  async function openOasisProcess(
    folder: string,
    clock: FakeClock,
    approvals: readonly ListedEntry[],
    pages: Record<string, { body: string; status?: number }>,
    options: {
      onRequest?: (
        url: string,
        priority: 'call' | 'fill',
        signal: AbortSignal,
      ) => Promise<void> | void;
    } = {},
  ) {
    const { io: baseIo, requests } = fakeHosts(pages);
    const lanes: Array<{ priority: 'call' | 'fill'; url: string }> = [];
    const http: HostClient = {
      ...baseIo.http,
      async bytes<const R extends HttpRequest>(request: R, scope: CallScope) {
        lanes.push({ url: request.url, priority: scope.priority });
        await options.onRequest?.(request.url, scope.priority, scope.signal);
        return baseIo.http.bytes(request, scope);
      },
    };
    const adapter = {
      ...oasisAdapter,
      loadList: (
        id: Parameters<typeof oasisAdapter.loadList>[0],
        have: Parameters<typeof oasisAdapter.loadList>[1],
        io: Parameters<typeof oasisAdapter.loadList>[2],
        base: Parameters<typeof oasisAdapter.loadList>[3],
        scan: Parameters<typeof oasisAdapter.loadList>[4],
      ) => {
        if (id === 'oasis') {
          return Promise.resolve({
            state: 'loaded' as const,
            stamp: { readAt: new Date(clock.now()).toISOString() },
            entries: [...approvals],
          });
        }
        return oasisAdapter.loadList(id, have, io, base, scan);
      },
    };
    const database = await Database.open(folder);
    const store = new CatalogStore(database, entryFacts);
    const definitions = new DefinitionStore(database);
    const catalog = new CatalogService({
      adapters: [adapter],
      clock,
      database,
      definitions,
      http,
      store,
    });
    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      await catalog.close();
      database.close();
    };
    onTestFinished(close);
    return { catalog, close, database, lanes, requests, store };
  }

  it('checkpoints on close(), resumes on a fresh process with fewer requests, runs strictly on fill lane, and protects newer oasis approvals', async () => {
    const folder = newFolder();
    const clock = new FakeClock();
    const approvals = [
      approval('alpha', '1.0', 'ALPHA-1.0'),
      approval('beta', '1.0', 'BETA-1.0'),
      approval('gamma', '1.0', 'GAMMA-1.0'),
      approval('delta', '1.0', 'DELTA-1.0'),
    ];
    const pages: Record<string, { body: string }> = {};
    for (const slug of ['alpha', 'beta', 'gamma', 'delta']) {
      const root = `${DOCS}/${slug}/${slug}/`;
      pages[root] = dir('v1.0/', 'v1.1/');
      pages[`${root}v1.1/`] = dir('cs01/');
      pages[`${root}v1.1/cs01/`] = dir(`${slug}-v1.1-cs01.html`);
      pages[`${root}v1.1/cs01/${slug}-v1.1-cs01.html`] = html(`${slug} Version 1.1`);
    }

    // Process 1: pause at root 3 (gamma) on its abort signal, then close() to simulate server shutdown mid-scan.
    const holdGamma = new Owed<void>();
    const proc1 = await openOasisProcess(folder, clock, approvals, pages, {
      onRequest: async (url, _priority, signal) => {
        if (url === `${DOCS}/gamma/gamma/`) await holdGamma.for({ signal });
      },
    });
    // Trigger deferred scan from a `call`-priority request.
    await proc1.catalog.load({ gives: 'entries', bodies: ['oasis'] }, caller(clock).scope);
    await holdGamma.asked;
    // Another call arriving while oasis-committee is scanning must NEVER elevate it to `call` lane.
    await proc1.catalog.resolve('ALPHA 2.0', caller(clock).scope);
    await proc1.close();

    // Every single oasis-committee request ran strictly on the `fill` lane.
    expect(proc1.lanes.length).toBeGreaterThan(0);
    expect(proc1.lanes.every(({ priority }) => priority === 'fill')).toBe(true);

    // Process 2 on the same SQLite DB: verify checkpoint persisted in `meta`, no partial entries committed yet.
    const proc2 = await openOasisProcess(folder, clock, approvals, pages);
    const saved = proc2.store.scanCheckpoint('oasis-committee');
    expect(saved?.roots.map(({ root }) => root)).toEqual([
      `${DOCS}/alpha/alpha/`,
      `${DOCS}/beta/beta/`,
    ]);
    expect(proc2.store.lists().get('oasis-committee')?.stamp).toBeUndefined();
    expect(proc2.catalog.entry('ALPHA-1.1')).toBeUndefined();

    // Simulate oasis approvals upgrading DELTA-1.1 to OASIS Standard before committee scan commits.
    const upgraded = await proc2.store.prepareList({
      state: 'loaded',
      stamp: { readAt: new Date(clock.now() + SECOND).toISOString() },
      entries: [...approvals, approval('delta', '1.1', 'DELTA-1.1')],
    });
    await proc2.database.write(() =>
      proc2.store.replaceList({ id: 'oasis', bodies: ['oasis'] }, upgraded),
    );

    // Resume scan on fill scope to completion.
    expect(
      await proc2.catalog.load(
        { gives: 'entries', bodies: ['oasis'] },
        caller(clock, { ms: 2 * MINUTE, priority: 'fill' }).scope,
      ),
    ).toEqual([]);

    // Already-scanned alpha and beta roots were NOT re-requested in Process 2!
    expect(proc2.requests.some(({ url }) => url.includes('/alpha/'))).toBe(false);
    expect(proc2.requests.some(({ url }) => url.includes('/beta/'))).toBe(false);
    expect(proc2.requests.some(({ url }) => url.includes('/gamma/'))).toBe(true);
    expect(proc2.lanes.every(({ priority }) => priority === 'fill')).toBe(true);

    // All committee entries committed, checkpoint deleted atomically, and approved DELTA-1.1 stayed in `oasis`.
    expect(proc2.store.scanCheckpoint('oasis-committee')).toBeUndefined();
    expect(proc2.catalog.entry('ALPHA-1.1')?.currency.status).toBe('Committee Specification 01');
    expect(proc2.catalog.entry('BETA-1.1')?.currency.status).toBe('Committee Specification 01');
    expect(proc2.catalog.entry('GAMMA-1.1')?.currency.status).toBe('Committee Specification 01');
    expect(proc2.catalog.entry('DELTA-1.1')?.currency.status).toBe('OASIS Standard');
    expect(proc2.store.byId('DELTA-1.1')?.list).toBe('oasis');
    await proc2.close();
  });

  it('keeps prior stored oasis-committee entries intact during an interrupted weekly refresh and resumes after cooldown', async () => {
    const folder = newFolder();
    const clock = new FakeClock();
    const approvals = [approval('alpha', '1.0', 'ALPHA-1.0'), approval('beta', '1.0', 'BETA-1.0')];
    let betaDown = false;
    let alphaVersion = '1.1';
    const makePages = () => ({
      [`${DOCS}/alpha/alpha/`]: dir('v1.0/', `v${alphaVersion}/`),
      [`${DOCS}/alpha/alpha/v${alphaVersion}/`]: dir('cs01/'),
      [`${DOCS}/alpha/alpha/v${alphaVersion}/cs01/`]: dir(`alpha-v${alphaVersion}-cs01.html`),
      [`${DOCS}/alpha/alpha/v${alphaVersion}/cs01/alpha-v${alphaVersion}-cs01.html`]: html(
        `alpha Version ${alphaVersion}`,
      ),
      [`${DOCS}/beta/beta/`]: betaDown ? { body: 'Down', status: 500 } : dir('v1.0/', 'v1.1/'),
      [`${DOCS}/beta/beta/v1.1/`]: dir('cs01/'),
      [`${DOCS}/beta/beta/v1.1/cs01/`]: dir('beta-v1.1-cs01.html'),
      [`${DOCS}/beta/beta/v1.1/cs01/beta-v1.1-cs01.html`]: html('beta Version 1.1'),
    });

    // Week 1: complete initial scan.
    const week1 = await openOasisProcess(folder, clock, approvals, makePages());
    await week1.catalog.load(
      { gives: 'entries', bodies: ['oasis'] },
      caller(clock, { ms: 2 * MINUTE, priority: 'fill' }).scope,
    );
    expect(week1.catalog.entry('ALPHA-1.1')?.id).toBe('ALPHA-1.1');
    expect(week1.catalog.entry('BETA-1.1')?.id).toBe('BETA-1.1');
    await week1.close();

    // Week 2: alpha now has 1.2, beta transiently fails with 500.
    clock.pass(7 * DAY);
    alphaVersion = '1.2';
    betaDown = true;
    watchLog();
    const week2Fail = await openOasisProcess(folder, clock, approvals, makePages());
    await week2Fail.catalog.load({ gives: 'entries', bodies: ['oasis'] }, caller(clock).scope);
    await until(() => week2Fail.store.lists().get('oasis-committee')?.errorAt !== undefined);
    await clock.idle();

    // Checkpoint saved alpha 1.2, while prior stored ALPHA-1.1 & BETA-1.1 remain intact!
    expect(
      week2Fail.store.scanCheckpoint('oasis-committee')?.roots.map(({ root }) => root),
    ).toEqual([`${DOCS}/alpha/alpha/`]);
    expect(week2Fail.catalog.entry('ALPHA-1.1')?.id).toBe('ALPHA-1.1');
    expect(week2Fail.catalog.entry('ALPHA-1.2')).toBeUndefined();
    expect(week2Fail.catalog.entry('BETA-1.1')?.id).toBe('BETA-1.1');
    await week2Fail.close();

    // After 1 hour retry window, beta recovers: refresh resumes skipping alpha!
    clock.pass(HOUR);
    betaDown = false;
    const week2Resume = await openOasisProcess(folder, clock, approvals, makePages());
    await week2Resume.catalog.load({ gives: 'entries', bodies: ['oasis'] }, caller(clock).scope);
    await until(() => week2Resume.store.scanCheckpoint('oasis-committee') === undefined);
    await clock.idle();

    expect(week2Resume.requests.some(({ url }) => url.includes('/alpha/'))).toBe(false);
    expect(week2Resume.requests.some(({ url }) => url.includes('/beta/'))).toBe(true);
    expect(week2Resume.catalog.entry('ALPHA-1.2')?.id).toBe('ALPHA-1.2');
    expect(week2Resume.catalog.entry('ALPHA-1.1')).toBeUndefined();
    expect(week2Resume.catalog.entry('BETA-1.1')?.id).toBe('BETA-1.1');
    await week2Resume.close();
  });

  it('discards stale (> 7d), older-server-version, and corrupt checkpoints and scans fresh', async () => {
    const folder = newFolder();
    const clock = new FakeClock();
    const approvals = [approval('alpha', '1.0', 'ALPHA-1.0')];
    const pages = {
      [`${DOCS}/alpha/alpha/`]: dir('v1.0/', 'v1.1/'),
      [`${DOCS}/alpha/alpha/v1.1/`]: dir('cs01/'),
      [`${DOCS}/alpha/alpha/v1.1/cs01/`]: dir('alpha-v1.1-cs01.html'),
      [`${DOCS}/alpha/alpha/v1.1/cs01/alpha-v1.1-cs01.html`]: html('alpha Version 1.1'),
    };
    const log = watchLog();

    // 1. Stale checkpoint (> 7 days old) is ignored and alpha is re-scanned.
    const procStale = await openOasisProcess(folder, clock, approvals, pages);
    await procStale.database.write(() =>
      procStale.store.putScanCheckpoint('oasis-committee', {
        startedAt: new Date(clock.now() - 8 * DAY).toISOString(),
        roots: [{ root: `${DOCS}/alpha/alpha/`, latest: '1.0', entries: [] }],
      }),
    );
    await procStale.catalog.load(
      { gives: 'entries', bodies: ['oasis'] },
      caller(clock, { ms: 2 * MINUTE, priority: 'fill' }).scope,
    );
    expect(procStale.requests.some(({ url }) => url.includes('/alpha/'))).toBe(true);
    expect(procStale.catalog.entry('ALPHA-1.1')?.id).toBe('ALPHA-1.1');
    await procStale.close();

    // 2. Older-server-version checkpoint is discarded after server upgrades.
    const folder2 = newFolder();
    const procUpgrade = await openOasisProcess(folder2, clock, approvals, pages);
    await procUpgrade.database.write(() =>
      procUpgrade.store.putScanCheckpoint('oasis-committee', {
        startedAt: new Date(clock.now() - HOUR).toISOString(),
        roots: [{ root: `${DOCS}/alpha/alpha/`, latest: '1.0', entries: [] }],
      }),
    );
    await procUpgrade.store.noteVersion('0.2.3', new Date(clock.now()).toISOString());
    await procUpgrade.catalog.load(
      { gives: 'entries', bodies: ['oasis'] },
      caller(clock, { ms: 2 * MINUTE, priority: 'fill' }).scope,
    );
    expect(procUpgrade.requests.some(({ url }) => url.includes('/alpha/'))).toBe(true);
    expect(procUpgrade.catalog.entry('ALPHA-1.1')?.id).toBe('ALPHA-1.1');
    await procUpgrade.close();

    // 3. Corrupt checkpoint in meta logs warning and falls back to fresh scan without store_damaged.
    const folder3 = newFolder();
    const procCorrupt = await openOasisProcess(folder3, clock, approvals, pages);
    await procCorrupt.database.write(() =>
      procCorrupt.database
        .prepare("INSERT INTO meta (key, value) VALUES ('oasis-committee:scan', '{bad')")
        .run(),
    );
    await procCorrupt.catalog.load(
      { gives: 'entries', bodies: ['oasis'] },
      caller(clock, { ms: 2 * MINUTE, priority: 'fill' }).scope,
    );
    expect(procCorrupt.catalog.entry('ALPHA-1.1')?.id).toBe('ALPHA-1.1');
    expect(procCorrupt.store.scanCheckpoint('oasis-committee')).toBeUndefined();
    expect(log.some((line) => line.startsWith('warning: '))).toBe(true);
    await procCorrupt.close();
  });
});
