/**
 * @fileoverview Who may do the background work on a file: one process at a time, for as long as it shows that it is there.
 * @module tests/services/store/lease.test
 */

import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { Database } from '../../../src/services/store/database.js';
import { leaseHasEnded } from '../../../src/services/store/lease.js';
import { newFolder } from '../index/fill-world.js';

const START = Date.parse('2026-12-24T12:00:00Z');
const SECOND = 1000;
const HOUR = 3600 * SECOND;

let folder: string;
/** Two processes on one file: each has a connection and a lease of its own. */
let first: Database;
let second: Database;

/** Time passes for both, and the renewals that come due are written before it goes on: a write waits for those asked for earlier. */
async function pass(ms: number): Promise<void> {
  vi.advanceTimersByTime(ms);
  await first.write(() => undefined);
  await second.write(() => undefined);
}
/** Time passes while both are asleep, and no timer of theirs runs. */
const sleepUntil = (ms: number) => vi.setSystemTime(START + ms);

/** The row as any process sees it, with its end counted from the start. */
function stored(): { holder: unknown; endsAt: number | null } | undefined {
  const row = second.read(() => second.prepare('SELECT holder, expires_at FROM lease').get());
  if (row === undefined) return;
  return {
    holder: row.holder,
    endsAt: row.expires_at === null ? null : Number(row.expires_at) - START,
  };
}
const noted = () =>
  second.read(() => second.prepare('SELECT id FROM never_issued').all()).map((row) => row.id);
const note = (database: Database, id: string, options = {}) =>
  database.write(
    () => void database.prepare('INSERT INTO never_issued (id) VALUES (?)').run(id),
    options,
  );

beforeEach(async () => {
  // The wait for the write lock runs on real time.
  vi.useFakeTimers({ now: START, toFake: ['Date', 'setInterval', 'clearInterval'] });
  onTestFinished(() => void vi.useRealTimers());
  folder = newFolder();
  first = await Database.open(folder);
  second = await Database.open(folder);
  onTestFinished(() => {
    first.close();
    second.close();
  });
});

describe('leaseHasEnded', () => {
  it.each([
    ['nobody has it', null, true],
    ['it ended a moment ago', START - 1, true],
    ['it ends now', START, false],
    ['it ends in two minutes', START + 120 * SECOND, false],
    ['its end is further off than a lease can last', START + 120 * SECOND + 1, true],
  ])('when %s', (_, expiresAt, hasEnded) => {
    expect(leaseHasEnded(expiresAt, START)).toBe(hasEnded);
  });
});

describe('the lease', () => {
  it('goes to one process, and to another when the holder has been silent for 60 seconds', async () => {
    expect(first.lease.wasEverTaken()).toBe(false);
    expect(await first.lease.take()).toBe(true);
    expect(stored()).toEqual({ holder: expect.stringMatching(/./), endsAt: 60 * SECOND });
    expect(await second.lease.take()).toBe(false);
    expect([first.lease.held, second.lease.held]).toEqual([true, false]);
    expect(second.lease.wasEverTaken()).toBe(true);
    const { holder } = stored() ?? {};

    sleepUntil(60 * SECOND);
    expect(await second.lease.take()).toBe(false);
    expect(stored()).toEqual({ holder, endsAt: 60 * SECOND });
    sleepUntil(60 * SECOND + 1);
    expect(await second.lease.take()).toBe(true);
    expect(second.lease.held).toBe(true);
    expect(stored()?.endsAt).toBe(120 * SECOND + 1);
    expect(stored()?.holder).not.toBe(holder);
  });

  it('is renewed every 20 seconds, however often it was asked for', async () => {
    await first.lease.take();
    await pass(5 * SECOND);
    expect(await first.lease.take()).toBe(true);
    expect(stored()?.endsAt).toBe(65 * SECOND);
    expect(vi.getTimerCount()).toBe(1);
    await pass(15 * SECOND - 1);
    expect(stored()?.endsAt).toBe(65 * SECOND);
    await pass(1);
    expect(stored()?.endsAt).toBe(80 * SECOND);
    for (let i = 0; i < 9; i += 1) await pass(20 * SECOND);
    expect(stored()?.endsAt).toBe(260 * SECOND);
    expect(await second.lease.take()).toBe(false);
  });

  it('is renewed by a write that depends on it', async () => {
    await first.lease.take();
    sleepUntil(50 * SECOND);
    await note(first, 'RFC14');
    expect(stored()?.endsAt).toBe(60 * SECOND);
    await note(first, 'RFC26', { lease: true });
    expect(stored()?.endsAt).toBe(110 * SECOND);
    expect(noted()).toEqual(['RFC14', 'RFC26']);
  });

  it('that has passed to another keeps a holder that wakes from writing', async () => {
    await first.lease.take();
    sleepUntil(HOUR);
    await second.lease.take();
    const theirs = stored();
    expect(first.lease.held).toBe(true);
    await expect(note(first, 'RFC14', { lease: true })).rejects.toMatchObject({
      data: { reason: 'lease_lost' },
    });
    expect(first.lease.held).toBe(false);
    expect(stored()).toEqual(theirs);
    expect(noted()).toEqual([]);
    // What was read for a call needs no lease.
    await note(first, 'RFC26');
    expect(noted()).toEqual(['RFC26']);
    // Its timer has ended, and the other's goes on.
    expect(vi.getTimerCount()).toBe(1);
  });

  it('that ran out is still good while nobody has taken it', async () => {
    await first.lease.take();
    sleepUntil(HOUR);
    await note(first, 'RFC14', { lease: true });
    expect(noted()).toEqual(['RFC14']);
    expect(stored()?.endsAt).toBe(HOUR + 60 * SECOND);
    expect(await second.lease.take()).toBe(false);
  });

  it('is found lost by the next renewal, which leaves the other’s alone', async () => {
    await first.lease.take();
    sleepUntil(HOUR);
    await second.lease.take();
    await pass(20 * SECOND);
    expect([first.lease.held, second.lease.held]).toEqual([false, true]);
    expect(stored()?.endsAt).toBe(HOUR + 80 * SECOND);
    expect(await first.lease.take()).toBe(false);
  });

  it('can’t be used by a process that never had it', async () => {
    await expect(note(first, 'RFC14', { lease: true })).rejects.toMatchObject({
      data: { reason: 'lease_lost' },
    });
    expect(noted()).toEqual([]);
    expect(stored()).toBeUndefined();
  });

  it('is free at once when it is given up, and only its holder can do that', async () => {
    await first.lease.take();
    await second.lease.release();
    expect(await second.lease.take()).toBe(false);
    await first.lease.release();
    expect(first.lease.held).toBe(false);
    expect(stored()).toEqual({ holder: null, endsAt: null });
    expect(first.lease.wasEverTaken()).toBe(true);
    await pass(HOUR);
    expect(stored()).toEqual({ holder: null, endsAt: null });
    expect(await second.lease.take()).toBe(true);
  });

  it('is free when the clock was set back by more than it can last', async () => {
    sleepUntil(HOUR);
    await first.lease.take();
    sleepUntil(0);
    expect(await second.lease.take()).toBe(true);
    expect(stored()?.endsAt).toBe(60 * SECOND);
    // Asking again is another way for the one before it to find out.
    expect(await first.lease.take()).toBe(false);
    expect(first.lease.held).toBe(false);
  });

  it('isn’t taken for a caller that has gone', async () => {
    const reason = new Error('the caller has gone');
    await expect(first.lease.take(AbortSignal.abort(reason))).rejects.toBe(reason);
    expect(first.lease.held).toBe(false);
    expect(stored()).toBeUndefined();
  });
});
