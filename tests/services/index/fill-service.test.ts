/**
 * @fileoverview The life of the background fill: when it starts, waits, and stops, what it does after a document's own failure, and how processes share one database.
 * @module tests/services/index/fill-service
 */

import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { JsonRpcErrorCode, type McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { CatalogEntry } from '../../../src/domain/model.js';
import type { ReadResult } from '../../../src/services/sources/source-adapter.js';
import { DATABASE_FILE_NAME } from '../../../src/services/store/schema.js';
import {
  type Asked,
  DAY,
  fillWorld,
  Gate,
  HOUR,
  list,
  listed,
  MINUTE,
  newFolder,
  numbered,
  refusal,
  silence,
  textOf,
  type WorldOptions,
  watchLog,
  wrongPage,
} from './fill-world.js';

const idsOf = (asked: readonly Asked[]) => asked.map(({ id }) => id);
const linesWith = (log: readonly string[], text: string) =>
  log.filter((line) => line.includes(text)).length;

describe('a document that cannot be read', () => {
  it('is tried again after an hour, a day, and a week, and then when its entry changes', async () => {
    const log = watchLog();
    let isMended = false;
    let title = 'The old title';
    const world = await fillWorld({
      lists: {
        rfc: {
          bodies: ['ietf'],
          entries: () => [
            ...numbered('RFC', 2).map((id) => listed('ietf', id)),
            listed('ietf', 'RFC3', { title }),
            listed('ietf', 'RFC4'),
          ],
        },
      },
      read({ id }) {
        if (id === 'RFC4' || (id === 'RFC3' && !isMended)) throw wrongPage(id);
        return;
      },
    });
    expect(world.row('RFC3')).toMatchObject({ state: 'pending', attempts: 1 });
    expect(world.fill.state('ietf')).toBe('waiting');

    const tries = [];
    for (const wait of [HOUR, DAY, 7 * DAY]) {
      await world.leap(wait - 15_000);
      tries.push(world.minutes('RFC3').length);
      await world.pass(15_000);
      tries.push(world.minutes('RFC3').length);
    }
    expect(tries).toEqual([1, 2, 2, 3, 3, 4]);
    expect(world.row('RFC3')).toMatchObject({
      state: 'unreadable',
      error: 'The page of RFC3 is another one.',
    });
    expect(world.documents.coverage()).toEqual([
      { body: 'ietf', documents: 4, indexed: 2, unreadable: 2 },
    ]);
    expect(world.fill.state('ietf')).toBe('complete');
    expect(linesWith(log, 'RFC3 could not be read for the index')).toBe(1);

    isMended = true;
    await world.leap(3 * DAY);
    await world.leap(MINUTE);
    expect(world.minutes('RFC3')).toHaveLength(4);
    title = 'A new title';
    await world.leap(DAY);
    await world.leap(MINUTE);
    expect(world.minutes('RFC3')).toHaveLength(5);
    expect(world.row('RFC3')).toMatchObject({ state: 'stored', attempts: 0 });
    expect(world.minutes('RFC4')).toHaveLength(4);
  });

  const withoutText = (why: Extract<ReadResult, { state: 'unreadable' }>['why']) => () =>
    ({ state: 'unreadable', why }) as const;
  it.each<[string, (entry: CatalogEntry) => ReadResult, string]>([
    [
      'its page is gone',
      () => {
        throw refusal('ietf.test', 404, { retryable: false });
      },
      'ietf.test answered HTTP 404.',
    ],
    [
      'the server makes a mistake over it',
      () => {
        throw new TypeError('x is undefined');
      },
      'x is undefined',
    ],
    ['it has no text', withoutText('no_text'), 'no_text'],
    ['its link is broken', withoutText('broken_link'), 'broken_link'],
    [
      'its publisher has no such version',
      () => ({ state: 'no_such_version' }),
      'The publisher has no such version.',
    ],
    [
      'only some of its pages could be read',
      (entry) => textOf(entry, 0, { partial: true }),
      'Only some of its pages could be read.',
    ],
  ])('is marked when %s', async (_, answer, error) => {
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 5)) },
      read: (entry) => (entry.id === 'RFC2' ? answer(entry) : undefined),
    });
    expect(world.row('RFC2')).toMatchObject({ state: 'pending', attempts: 1, error });
    expect(world.stored()).toEqual(['RFC1', 'RFC3', 'RFC4', 'RFC5']);
    await world.pass(HOUR - 15_000);
    expect(world.minutes('RFC2')).toEqual([0]);
    await world.pass(15_000);
    expect(world.minutes('RFC2')).toEqual([0, 60]);
  });

  it('is left alone when its entry leaves the list while it is read', async () => {
    const gate = new Gate();
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 4)) },
      read: ({ id }, { signal }) => (id === 'RFC2' ? gate.wait(id, signal) : undefined),
    });
    const rows = ['RFC1', 'RFC3', 'RFC4'].map((id) => listed('ietf', id));
    const stamp = { readAt: new Date(world.clock.now()).toISOString() };
    const copy = await world.entries.prepareList({ state: 'loaded', stamp, entries: rows });
    await world.database.write(() =>
      world.entries.replaceList({ id: 'rfc', bodies: ['ietf'] }, copy),
    );
    gate.open('RFC2');
    await world.settle();
    expect(world.stored()).toEqual(['RFC1', 'RFC3', 'RFC4']);
    expect([world.marked(), world.fill.state('ietf')]).toEqual([[], 'complete']);
  });
});

const rfcs = (count: number) => ({ rfc: list('ietf', numbered('RFC', count)) });

/** Another process, as far as the file can tell. */
function otherProcess(folder: string) {
  const file = new DatabaseSync(join(folder, DATABASE_FILE_NAME));
  onTestFinished(() => file.close());
  return {
    holder: () => file.prepare('SELECT holder FROM lease').get()?.holder ?? undefined,
    release: () => file.exec('UPDATE lease SET holder = NULL, expires_at = NULL'),
    /** Takes the lease, whoever has it. It ends `ms` from now. */
    takeLease: (ms: number) =>
      file
        .prepare("INSERT OR REPLACE INTO lease (id, holder, expires_at) VALUES (1, 'other', ?)")
        .run(Date.now() + ms),
  };
}

describe('a mistake of the server', () => {
  it('over a list is no answer of its publisher', async () => {
    const log = watchLog();
    const gate = new Gate();
    const silent = (host: string) => () => Promise.reject(silence(host));
    const world = await fillWorld({
      lists: {
        rfc: list('ietf', ['RFC1'], { load: ({ signal }, id) => gate.wait(id, signal) }),
        w3c: list('w3c', ['w3c-a'], { load: silent('w3c.test') }),
        whatwg: list('whatwg', ['whatwg-a'], { load: silent('whatwg.test') }),
        nist: list('nist', ['SP1'], { load: silent('nist.test') }),
      },
    });
    expect(linesWith(log, 'No publisher can be reached')).toBe(1);
    gate.fail('rfc', new TypeError('x is undefined'));
    await world.settle();
    expect(linesWith(log, 'The list rfc could not be read: x is undefined')).toBe(1);
    expect(linesWith(log, 'The publishers can be reached again')).toBe(0);
  });

  it('over one document after another is counted against each, and never against their host', async () => {
    const log = watchLog();
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 12)) },
      read({ id }) {
        if (id === 'RFC12') return;
        throw new TypeError('x is undefined');
      },
    });
    expect(world.marked()).toHaveLength(11);
    expect(world.stored()).toEqual(['RFC12']);
    expect(linesWith(log, 'is left alone for a while')).toBe(0);
    await world.pass(HOUR);
    expect(world.minutes('RFC1')).toEqual([0, 60]);
  });
});

describe('starting', () => {
  it('waits for a first search, and is resumed by any call from then on', async () => {
    const first = await fillWorld({ isStarted: false, lists: rfcs(3) });
    first.fill.resume();
    await first.pass(HOUR);
    expect([first.loads, first.reads, first.fill.state('ietf')]).toEqual([[], [], 'waiting']);
    await first.run();
    expect(first.reads).toHaveLength(3);
    await first.close();

    const { clock, folder } = first;
    const second = await fillWorld({ clock, folder, isStarted: false, lists: rfcs(3) });
    second.fill.resume();
    second.isRunning = true;
    await second.settle();
    expect(second.database.lease.held).toBe(true);
    expect([second.loads, second.reads, second.fill.state('ietf')]).toEqual([[], [], 'complete']);
  });

  it('reads nothing twice when it is started twice', async () => {
    const world = await fillWorld({ lists: rfcs(3) });
    world.fill.start();
    world.fill.resume();
    await world.pass(HOUR);
    expect([world.loads.length, world.reads.length]).toEqual([1, 3]);
  });

  it.each([
    ['STANDARDS_INDEX=off', true],
    ['a store in memory', false],
  ])('asks no publisher for anything with %s', async (_, isFile) => {
    watchLog();
    const folder = newFolder();
    if (!isFile) writeFileSync(join(folder, 'taken'), '');
    const world = await fillWorld({
      folder: isFile ? folder : join(folder, 'taken', 'data'),
      isOn: !isFile,
      isStarted: false,
      lists: rfcs(3),
    });
    expect(world.database.problem).toBe(isFile ? undefined : 'store_failed');
    // A call reads the list and one document, so that there is something to go on with.
    const scope = { priority: 'call', signal: new AbortController().signal } as const;
    const deadlineAt = world.clock.now() + MINUTE;
    await world.catalog.load({ gives: 'entries' }, { ...scope, deadlineAt });
    await world.library.open({ entry: world.entry('RFC1') }, { ...scope, deadlineAt });
    world.fill.start();
    world.fill.resume();
    world.fill.want([world.entry('RFC2')]);
    await world.leap(DAY);
    await world.pass(HOUR);
    expect([idsOf(world.loads), idsOf(world.reads)]).toEqual([['rfc'], ['RFC1']]);
    expect([world.fill.state('ietf'), world.stored()]).toEqual(['off', ['RFC1']]);
    expect(world.fill.waiting('ietf')).toBe(0);
  });
});

describe('the lease', () => {
  it('is waited for while another process has it, which then hands the work over', async () => {
    const gate = new Gate();
    const first = await fillWorld({
      lists: rfcs(5),
      read: ({ id }, { signal }) => (id === 'RFC3' ? gate.wait(id, signal) : undefined),
    });
    const { clock, folder } = first;
    const second = await fillWorld({ clock, folder, lists: rfcs(5) });
    await second.pass(5 * MINUTE);
    expect([second.loads, second.reads, second.fill.state('ietf')]).toEqual([[], [], 'filling']);

    await first.close();
    expect((gate.cut.get('RFC3') as McpError).code).toBe(JsonRpcErrorCode.RequestCancelled);
    await second.pass(30_000);
    expect(idsOf(first.reads)).toEqual(['RFC1', 'RFC2', 'RFC3']);
    expect(idsOf(second.reads)).toEqual(['RFC3', 'RFC4', 'RFC5']);
    expect([second.loads, second.stored().length]).toEqual([[], 5]);
  });

  it('is taken over from a process that has died, once it has run out', async () => {
    const folder = newFolder();
    await (await fillWorld({ folder, isStarted: false, lists: rfcs(2) })).close();
    const other = otherProcess(folder);
    other.takeLease(60_000);
    const world = await fillWorld({ folder, lists: rfcs(2) });
    await world.pass(MINUTE);
    expect([world.loads, other.holder()]).toEqual([[], 'other']);
    other.takeLease(-1);
    await world.pass(30_000);
    expect(world.stored()).toHaveLength(2);
    expect(other.holder()).not.toBe('other');
  });

  it('is asked for every 30 seconds again once the store can be written, however often it was busy', async () => {
    watchLog();
    const folder = newFolder();
    await (await fillWorld({ folder, isStarted: false, lists: rfcs(2) })).close();
    const other = otherProcess(folder);
    other.takeLease(60_000);
    const world = await fillWorld({ folder, lists: rfcs(2) });
    const { write } = world.database;
    for (let i = 0; i < 4; i += 1) {
      world.database.write = () =>
        Promise.reject(serviceUnavailable('The local database is busy.', { reason: 'store_busy' }));
      await world.pass(30_000);
      world.database.write = write;
      if (i < 3) await world.pass(5 * MINUTE);
    }
    expect(world.reads).toEqual([]);
    other.takeLease(-1);
    await world.pass(MINUTE);
    expect(world.stored()).toHaveLength(2);
  });

  /** One document of each publisher is being read when another process takes the lease. */
  async function takenWhileReading() {
    const gate = new Gate();
    const world = await fillWorld({
      lists: { ...rfcs(4), w3c: list('w3c', numbered('w3c-', 2)) },
      read: ({ id }, { signal }) =>
        id === 'RFC2' || id === 'w3c-1' ? gate.wait(id, signal) : undefined,
    });
    const other = otherProcess(world.folder);
    other.takeLease(60_000);
    return { gate, other, world };
  }

  it('that another process has taken ends the work before anything is written', async () => {
    const { gate, other, world } = await takenWhileReading();
    gate.open('RFC2');
    await world.settle();
    await world.pass(10 * MINUTE);
    expect(world.stored()).toEqual(['RFC1']);
    expect([...gate.cut.keys(), ...gate.held]).toEqual(['w3c-1']);
    expect(idsOf(world.reads).toSorted()).toEqual(['RFC1', 'RFC2', 'w3c-1']);
    expect([world.marked(), world.fill.state('ietf')]).toEqual([[], 'filling']);
    expect(other.holder()).toBe('other');

    other.release();
    await world.pass(30_000);
    expect(gate.held.toSorted()).toEqual(['RFC2', 'w3c-1']);
  });

  it('that another process took during a sleep keeps this one from writing', async () => {
    const { gate, other, world } = await takenWhileReading();
    await world.leap(8 * HOUR);
    for (const id of gate.held) gate.open(id);
    await world.settle();
    await world.pass(10 * MINUTE);
    expect(world.stored()).toEqual(['RFC1']);
    expect([world.marked(), other.holder()]).toEqual([[], 'other']);
  });

  it('that another process took during a sleep keeps an idle one from asking', async () => {
    const world = await fillWorld({ lists: { whatwg: list('whatwg', ['whatwg-a']) } });
    otherProcess(world.folder).takeLease(60_000);
    // By now the list and the document are due again.
    await world.leap(DAY + HOUR);
    await world.pass(MINUTE);
    expect([world.loads.length, world.reads.length]).toEqual([1, 1]);
  });

  // A read that fails on waking notes the sleep before the loop does.
  it('that another process took during a sleep keeps this one from asking', async () => {
    const { gate, world } = await takenWhileReading();
    await world.leap(8 * HOUR);
    expect(gate.held).toEqual([]);
  });
});

describe('waiting', () => {
  it('begins when less than 2 GB are free, before the next document, and ends with it', async () => {
    const log = watchLog();
    let free = 2_000_000_000;
    const world = await fillWorld({
      free: () => free,
      lists: { ...rfcs(6), w3c: list('w3c', ['w3c-1']) },
      read({ id }) {
        if (id === 'RFC3') free -= 1;
        return;
      },
    });
    await world.pass(HOUR);
    expect(world.reads).toHaveLength(4);
    expect(world.stored()).toEqual(['RFC1', 'RFC2', 'RFC3', 'w3c-1']);
    expect([world.fill.state('ietf'), world.fill.state('w3c')]).toEqual(['paused', 'complete']);
    expect(linesWith(log, 'less than 2 GB free')).toBe(1);

    free += 1;
    await world.pass(15_000);
    expect(world.stored()).toHaveLength(7);
    expect(world.fill.state('ietf')).toBe('complete');
    expect(linesWith(log, 'is filled again')).toBe(1);
  });

  it('is longer each time a text could not be stored, and logged once', async () => {
    const log = watchLog();
    const world = await fillWorld({
      isStarted: false,
      lists: rfcs(4),
      read: (entry) => textOf(entry, 0, { copyright: 'x'.repeat(200_000) }),
    });
    const setMostPages = (count: number) =>
      world.database.prepare(`PRAGMA max_page_count = ${count}`).get();
    world.catalog.onListChange(() => setMostPages(1));
    await world.run();
    await world.pass(2 * HOUR, 30_000);
    // After 30 seconds, 1, 5, 30, and 60 minutes.
    expect(world.minutes('RFC1')).toEqual([0, 0.5, 1.5, 6.5, 36.5, 96.5]);
    expect(world.reads).toHaveLength(6);
    expect([world.stored(), world.marked()]).toEqual([[], []]);
    expect(linesWith(log, 'The index is not filled for a while')).toBe(1);

    setMostPages(1_000_000);
    await world.pass(HOUR);
    expect(world.stored()).toHaveLength(4);
  });

  it('is what it does when the volume can not be looked at', async () => {
    const log = watchLog();
    let isGone = true;
    const world = await fillWorld({
      free() {
        if (isGone) throw new Error('ENOENT: no such file or directory, statfs');
        return 1e12;
      },
      lists: rfcs(2),
    });
    await world.pass(MINUTE);
    expect(world.loads).toEqual([]);
    expect(log).toEqual([
      'error: The index is not filled for a while: ENOENT: no such file or directory, statfs',
    ]);
    isGone = false;
    await world.pass(MINUTE);
    expect(world.stored()).toHaveLength(2);
  });
});

describe('what a search wanted', () => {
  it('is read next, once', async () => {
    const gate = new Gate();
    const world = await fillWorld({
      lists: rfcs(9),
      read: ({ id }, { signal }) => (id === 'RFC2' ? gate.wait(id, signal) : undefined),
    });
    world.fill.want(['RFC8', 'RFC7', 'RFC1', 'RFC2'].map(world.entry));
    world.fill.want([world.entry('RFC8')]);
    await world.settle();
    gate.open('RFC2');
    await world.settle();
    expect(idsOf(world.reads)).toEqual([
      ...['RFC1', 'RFC2', 'RFC7', 'RFC8'],
      ...['RFC3', 'RFC4', 'RFC5', 'RFC6', 'RFC9'],
    ]);
    world.fill.want([world.entry('RFC5')]);
    await world.pass(HOUR);
    expect(world.reads).toHaveLength(9);
  });

  it('in another process is read by the one that fills, within 15 seconds', async () => {
    const gate = new Gate();
    const first = await fillWorld({
      lists: rfcs(9),
      read: ({ id }, { signal }) => (id === 'RFC2' ? gate.wait(id, signal) : undefined),
    });
    const { clock, folder } = first;
    const second = await fillWorld({ clock, folder, isStarted: false, lists: rfcs(9) });
    second.fill.want([second.entry('RFC8')]);
    await second.settle();
    expect(second.row('RFC8')?.priority).toBe(0);
    await first.pass(15_000);
    gate.open('RFC2');
    await first.settle();
    expect(idsOf(first.reads).slice(0, 4)).toEqual(['RFC1', 'RFC2', 'RFC8', 'RFC3']);
    expect(second.reads).toEqual([]);
  });

  it('keeps the time of its next try when it has failed', async () => {
    const world = await fillWorld({
      lists: {
        rfc: {
          bodies: ['ietf'],
          entries: () => [
            ...numbered('RFC', 3).map((id) => listed('ietf', id)),
            listed('ietf', 'draft-x', { indexable: false }),
          ],
        },
      },
      read({ id }) {
        if (id === 'RFC2') throw wrongPage(id);
        return;
      },
    });
    world.fill.want([world.entry('RFC2'), world.entry('draft-x')]);
    await world.pass(HOUR - MINUTE);
    expect(idsOf(world.reads)).toEqual(['RFC1', 'RFC2', 'RFC3']);
    expect(world.row('RFC2')?.attempts).toBe(1);
  });
});

describe('a document that comes into the index', () => {
  it('is checked once when a call has read its text before', async () => {
    let indexable = false;
    let isRead = false;
    const world = await fillWorld({
      lists: {
        w3c: { bodies: ['w3c'], entries: () => [listed('w3c', 'w3c-a', { indexable })] },
      },
      read() {
        if (isRead) return { state: 'unchanged' };
        isRead = true;
        return;
      },
    });
    const { signal } = new AbortController();
    await world.library.open(
      { entry: world.entry('w3c-a') },
      { deadlineAt: world.clock.now() + MINUTE, priority: 'call', signal },
    );
    expect(world.row('w3c-a')?.scope).toBe('named');
    indexable = true;
    await world.leap(DAY);
    await world.pass(5 * HOUR);
    expect(world.reads.map(({ lane }) => lane)).toEqual(['call', 'fill']);
    expect(world.row('w3c-a')).toMatchObject({ scope: 'index', state: 'stored' });
    expect(world.fill.state('w3c')).toBe('complete');
  });
});

describe('what is deleted', () => {
  it('is a document whose entry has left its list, and one outside the index that no call has used for 30 days', async () => {
    let count = 12;
    const world = await fillWorld({
      lists: {
        rfc: {
          bodies: ['ietf'],
          entries: () => numbered('RFC', count).map((id) => listed('ietf', id)),
        },
        w3c: {
          bodies: ['w3c'],
          entries: () => ['w3c-a', 'w3c-b'].map((id) => listed('w3c', id, { indexable: false })),
        },
      },
    });
    const open = async (id: string) => {
      const { signal } = new AbortController();
      const deadlineAt = world.clock.now() + MINUTE;
      await world.library.open(
        { entry: world.entry(id) },
        { deadlineAt, priority: 'call', signal },
      );
      await world.settle();
    };
    await open('w3c-a');
    await open('w3c-b');
    const rowid = world.row('RFC12')?.rowid ?? 0;
    count = 11;
    await world.leap(29 * DAY);
    await world.pass(MINUTE);
    expect(world.documents.byRowids([rowid]).size).toBe(0);
    await open('w3c-b');

    await world.leap(DAY + HOUR);
    expect([world.row('w3c-a'), world.row('w3c-b')?.scope]).toEqual([undefined, 'named']);
    await world.leap(29 * DAY);
    expect(world.row('w3c-b')).toBeUndefined();
    expect(world.stored()).toEqual(numbered('RFC', 11));
  });

  it('is the file of an earlier version, once a day', async () => {
    const folder = newFolder();
    const older = join(folder, 'standards-v0.db');
    const file = new DatabaseSync(older);
    file.exec('CREATE TABLE lease (id INTEGER PRIMARY KEY, holder TEXT, expires_at INTEGER)');
    file.prepare("INSERT INTO lease VALUES (1, 'old', ?)").run(Date.now() + 60_000);
    const world = await fillWorld({ folder, lists: rfcs(1) });
    expect(existsSync(older)).toBe(true);
    file.exec('UPDATE lease SET expires_at = 0');
    file.close();
    await world.leap(DAY - MINUTE);
    expect(existsSync(older)).toBe(true);
    await world.pass(MINUTE);
    expect(existsSync(older)).toBe(false);
  });
});

describe('closing', () => {
  it.each<[string, (gate: Gate) => Partial<WorldOptions>, string[]]>([
    [
      'a list is being read',
      (gate) => ({
        lists: { rfc: list('ietf', ['RFC1'], { load: ({ signal }, id) => gate.wait(id, signal) }) },
      }),
      ['rfc'],
    ],
    [
      'two documents are being read',
      (gate) => ({ read: ({ id }, { signal }) => gate.wait(id, signal) }),
      ['RFC1', 'w3c-1'],
    ],
    ['nothing is due', () => ({}), []],
    [
      'it waits out trouble',
      () => ({
        free() {
          throw new Error('The volume is gone.');
        },
      }),
      [],
    ],
  ])('ends all of it while %s', async (_, options, held) => {
    watchLog();
    const gate = new Gate();
    const world = await fillWorld({
      lists: { ...rfcs(3), w3c: list('w3c', numbered('w3c-', 3)) },
      ...options(gate),
    });
    expect(gate.held).toEqual(held);
    const asked = world.loads.length + world.reads.length;
    const wanted = numbered('RFC', 3).flatMap((id) => world.catalog.entry(id) ?? []);
    const other = otherProcess(world.folder);
    expect(other.holder()).toBeDefined();

    await world.fill.close();
    await world.fill.close();
    expect(world.marked()).toEqual([]);
    world.fill.start();
    world.fill.want(wanted);
    await world.close();
    expect(gate.held).toEqual([]);
    expect([...gate.cut.values()]).toMatchObject(
      held.map(() => ({ code: JsonRpcErrorCode.RequestCancelled })),
    );
    expect(world.clock.timers).toBe(0);
    expect(world.loads.length + world.reads.length).toBe(asked);
    expect(other.holder()).toBeUndefined();
  });

  it('leaves the lease of another process alone', async () => {
    const first = await fillWorld({ lists: rfcs(2) });
    const { clock, folder } = first;
    const second = await fillWorld({ clock, folder, lists: rfcs(2) });
    const holder = otherProcess(folder).holder();
    await second.close();
    expect(otherProcess(folder).holder()).toBe(holder);
    expect(holder).toBeDefined();
  });
});

describe('an unreadable stored document row', () => {
  it('plans without failing, re-reads unconditionally, and repairs malformed documents.json', async () => {
    const world = await fillWorld({ lists: rfcs(1) });
    const rowid = world.row('RFC1')?.rowid ?? 0;
    expect(rowid).toBeGreaterThan(0);
    await world.close();

    // Corrupt documents.json directly, then restart fill on the same file.
    const raw = new DatabaseSync(join(world.folder, DATABASE_FILE_NAME));
    onTestFinished(() => raw.close());
    raw.prepare("UPDATE documents SET json = '{bad' WHERE rowid = ?").run(rowid);

    const log = watchLog();
    const restarted = await fillWorld({
      clock: world.clock,
      folder: world.folder,
      lists: rfcs(1),
    });
    expect(restarted.row('RFC1')).toMatchObject({ rowid, state: 'stored' });
    expect(restarted.documents.load(rowid)).toBeDefined();
    expect(log.some((line) => line.startsWith('warning: '))).toBe(true);
  });
});
