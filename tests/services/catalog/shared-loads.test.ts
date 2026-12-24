/**
 * @fileoverview Loads that several callers wait for: who gets the value, what a caller that leaves takes with it, and what is left running.
 * @module tests/services/catalog/shared-loads.test
 */

import {
  JsonRpcErrorCode,
  requestCancelled,
  serviceUnavailable,
} from '@cyanheads/mcp-ts-core/errors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isStopping,
  isTimeUp,
  type LoadPolicy,
  type LoadScope,
  SharedLoads,
  SYSTEM_CLOCK,
  throwIfCancelled,
} from '../../../src/services/catalog/shared-loads.js';
import {
  caller,
  DAY,
  FakeClock,
  MINUTE,
  Owed,
  SECOND,
  silence,
  timeout,
  watchLog,
} from './catalog-world.js';

const POLICY: LoadPolicy = { goesOnAlone: false, limitMs: 10 * MINUTE, name: 'The list x' };
const ALONE: LoadPolicy = { ...POLICY, goesOnAlone: true };

/** The loads of a test, with one answer that is owed for each time `work` runs. */
function setUp() {
  const clock = new FakeClock();
  const loads = new SharedLoads<string>(clock);
  const runs: { answer: Owed<string>; own: LoadScope }[] = [];
  const work = (own: LoadScope) => {
    const answer = new Owed<string>();
    runs.push({ answer, own });
    return answer.for(own);
  };
  /** The run of this number, which must have begun. */
  const run = (i: number) => {
    const found = runs[i];
    if (!found) throw new Error(`Only ${runs.length} loads have begun.`);
    return found;
  };
  const join = ({ scope }: ReturnType<typeof caller>, policy = POLICY, key = 'x') =>
    loads.join(key, scope, policy, work);
  /** Lets the promise jobs run that are due. A load begins its work in one. */
  const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
  return { clock, join, loads, run, runs, turn, work };
}

/** Nothing is in progress and nobody waits. */
const expectAtRest = ({ clock, loads }: Pick<ReturnType<typeof setUp>, 'clock' | 'loads'>) => {
  expect({ loads: loads.size, timers: clock.timers }).toEqual({ loads: 0, timers: 0 });
};

describe('callers who arrive together', () => {
  it('share one load, and each gets its value', async () => {
    const world = setUp();
    const { clock, join, loads, run, runs, turn } = world;
    const first = join(caller(clock));
    await turn();
    const second = join(caller(clock));
    expect(loads.startedAt('x')).toBe(clock.now());
    run(0).answer.give('list');
    expect(await Promise.all([first, second])).toEqual([
      { state: 'arrived', value: 'list' },
      { state: 'arrived', value: 'list' },
    ]);
    expect(runs).toHaveLength(1);
    expect(loads.startedAt('x')).toBeUndefined();
    expectAtRest(world);
  });

  it('ask again once a load has ended, and another key is another load', async () => {
    const { clock, join, run, runs, turn } = setUp();
    const first = join(caller(clock));
    const other = join(caller(clock), POLICY, 'y');
    await turn();
    run(0).answer.give('x 1');
    run(1).answer.give('y 1');
    expect(await first).toEqual({ state: 'arrived', value: 'x 1' });
    expect(await other).toEqual({ state: 'arrived', value: 'y 1' });
    const again = join(caller(clock));
    await turn();
    run(2).answer.give('x 2');
    expect(await again).toEqual({ state: 'arrived', value: 'x 2' });
    expect(runs).toHaveLength(3);
  });

  it('both hear of a failure, which the next caller does not', async () => {
    const world = setUp();
    const { clock, join, run, runs, turn } = world;
    const log = watchLog();
    const failure = silence();
    const both = [join(caller(clock)), join(caller(clock))];
    await turn();
    run(0).answer.fail(failure);
    const ends = await Promise.allSettled(both);
    expect(ends.map((end) => end.status === 'rejected' && end.reason)).toEqual([failure, failure]);
    expect(ends[0]?.status === 'rejected' && ends[0].reason).toBe(failure);
    expectAtRest(world);

    const next = join(caller(clock));
    await turn();
    run(1).answer.give('list');
    expect(await next).toEqual({ state: 'arrived', value: 'list' });
    expect(runs).toHaveLength(2);
    // Somebody heard of it.
    expect(log).toEqual([]);
  });

  it('hear of a mistake that `work` makes before it returns a promise', async () => {
    const world = setUp();
    const mistake = new TypeError('undefined is not a function');
    const call = world.loads.join('x', caller(world.clock).scope, POLICY, () => {
      throw mistake;
    });
    await expect(call).rejects.toBe(mistake);
    expectAtRest(world);
  });

  it('are not alone in hearing of a mistake in the server, which goes to the log once', async () => {
    const { clock, join, run, turn } = setUp();
    const log = watchLog();
    const mistake = new TypeError('undefined is not a function');
    const both = [join(caller(clock)), join(caller(clock))];
    await turn();
    run(0).answer.fail(mistake);
    for (const call of both) await expect(call).rejects.toBe(mistake);
    expect(log).toEqual(['error: The list x could not be read: undefined is not a function']);
  });

  it('find a mistake in the log once, under the load it was made in, when that was part of another', async () => {
    const { clock, loads } = setUp();
    const log = watchLog();
    const mistake = new TypeError('undefined is not a function');
    const { scope } = caller(clock);
    const call = loads.join('text', scope, { ...POLICY, name: 'The text of x' }, async (own) => {
      await loads.join('page', own, { ...POLICY, name: 'The page of x' }, () =>
        Promise.reject(mistake),
      );
      return 'text';
    });
    await expect(call).rejects.toBe(mistake);
    expect(log).toEqual(['error: The page of x could not be read: undefined is not a function']);
  });
});

describe('a caller who cancels', () => {
  it('gets its own reason, and the other one still gets the value', async () => {
    const world = setUp();
    const { clock, join, loads, run, turn } = world;
    const [one, two] = [caller(clock), caller(clock)];
    const [first, second] = [join(one), join(two)];
    await turn();
    const reason = one.cancel();
    await expect(first).rejects.toBe(reason);
    expect(run(0).own.signal.aborted).toBe(false);
    expect(loads.size).toBe(1);
    run(0).answer.give('list');
    expect(await second).toEqual({ state: 'arrived', value: 'list' });
    expectAtRest(world);
  });

  it('stops the load when it is the last, with its own reason', async () => {
    const world = setUp();
    const log = watchLog();
    const { clock, join, run, turn } = world;
    const [one, two] = [caller(clock), caller(clock)];
    const calls = [join(one), join(two)];
    await turn();
    const [first, second] = [one.cancel(), two.cancel()];
    expect(run(0).own.signal.reason).toBe(second);
    const ends = await Promise.allSettled(calls);
    expect(ends.map((end) => end.status === 'rejected' && end.reason)).toEqual([first, second]);
    expect(ends[0]?.status === 'rejected' && ends[0].reason).toBe(first);
    await turn();
    expectAtRest(world);
    // It was stopped, so nothing went wrong.
    expect(log).toEqual([]);
  });

  it('leaves no load behind for the next caller to join while the old one is still ending', async () => {
    const world = setUp();
    const { clock, loads } = world;
    const ends = [Promise.withResolvers<string>(), Promise.withResolvers<string>()];
    let began = 0;
    // It takes no notice of its signal, as a parse in progress doesn't.
    const work = () => ends[began++]?.promise ?? Promise.reject(new Error('A third load.'));
    const one = caller(clock);
    const first = loads.join('x', one.scope, POLICY, work);
    await Promise.resolve();
    const reason = one.cancel();
    await expect(first).rejects.toBe(reason);
    expect(loads.startedAt('x')).toBeUndefined();
    expect(loads.size).toBe(1);

    const second = loads.join('x', caller(clock).scope, POLICY, work);
    await Promise.resolve();
    expect({ began, size: loads.size }).toEqual({ began: 2, size: 2 });
    // The end of the first must not take the second away from later callers.
    ends[0]?.resolve('old');
    await world.turn();
    expect(loads.size).toBe(1);
    expect(loads.startedAt('x')).toBe(clock.now());
    ends[1]?.resolve('new');
    expect(await second).toEqual({ state: 'arrived', value: 'new' });
    expectAtRest(world);
  });

  it('leaves a load running that goes on alone', async () => {
    const world = setUp();
    const { clock, join, loads, run, turn } = world;
    const one = caller(clock);
    const call = join(one, ALONE);
    await turn();
    const reason = one.cancel();
    await expect(call).rejects.toBe(reason);
    expect(run(0).own.signal.aborted).toBe(false);
    expect(loads.size).toBe(1);
    run(0).answer.give('list');
    await clock.idle();
    expectAtRest(world);
  });

  it('starts nothing when it has left before', async () => {
    const world = setUp();
    const one = caller(world.clock);
    const reason = one.cancel();
    await expect(world.join(one)).rejects.toBe(reason);
    await world.turn();
    expect(world.runs).toEqual([]);
    expectAtRest(world);
  });
});

describe('a caller whose time runs out', () => {
  it.each([
    ['by the clock', (clock: FakeClock) => clock.pass(45 * SECOND)],
    ['by its signal', (_: FakeClock, one: ReturnType<typeof caller>) => one.runOut()],
  ])('is late %s, and the load goes on for the next one', async (_, end) => {
    const world = setUp();
    const { clock, join, run, runs, turn } = world;
    const one = caller(clock);
    const first = join(one);
    await turn();
    end(clock, one);
    expect(await first).toEqual({ state: 'late' });
    expect(run(0).own.signal.aborted).toBe(false);
    const second = join(caller(clock));
    run(0).answer.give('list');
    expect(await second).toEqual({ state: 'arrived', value: 'list' });
    expect(runs).toHaveLength(1);
    expectAtRest(world);
  });

  it('waits to the last millisecond', async () => {
    const { clock, join, run, turn } = setUp();
    const states: string[] = [];
    const call = join(caller(clock, { ms: 5000 })).then(({ state }) => states.push(state));
    await turn();
    clock.pass(4999);
    await turn();
    expect(states).toEqual([]);
    clock.pass(1);
    await call;
    expect(states).toEqual(['late']);
    run(0).answer.give('');
    await clock.idle();
  });

  it.each(['late first', 'cancelled first'])(
    'keeps the load going when another cancels, %s',
    async (order) => {
      const world = setUp();
      const { clock, join, run, turn } = world;
      const [late, leaving] = [caller(clock), caller(clock)];
      const [first, second] = [join(late), join(leaving)];
      await turn();
      if (order === 'late first') late.runOut();
      const reason = leaving.cancel();
      if (order !== 'late first') late.runOut();
      expect(await first).toEqual({ state: 'late' });
      await expect(second).rejects.toBe(reason);
      expect(run(0).own.signal.aborted).toBe(false);
      run(0).answer.give('list');
      await clock.idle();
      expectAtRest(world);
    },
  );

  it('starts nothing when no time was left', async () => {
    const world = setUp();
    const { clock, join, runs, turn } = world;
    expect(await join(caller(clock, { ms: 0 }))).toEqual({ state: 'late' });
    const spent = caller(clock);
    spent.runOut();
    expect(await join(spent)).toEqual({ state: 'late' });
    await turn();
    expect(runs).toEqual([]);
    expectAtRest(world);
  });
});

describe('the limit of a load itself', () => {
  it('ends it and tells whoever still waits, with the minutes it had', async () => {
    const world = setUp();
    const { clock, join, loads, run, turn } = world;
    const call = join(caller(clock, { ms: DAY }));
    await turn();
    expect(run(0).own.deadlineAt).toBe(clock.now() + 10 * MINUTE);
    clock.pass(10 * MINUTE - 1);
    expect(run(0).own.signal.aborted).toBe(false);
    clock.pass(1);
    expect(run(0).own.signal.reason).toMatchObject({ name: 'TimeoutError' });
    // Nobody can join a load that is ending.
    expect(loads.startedAt('x')).toBeUndefined();
    await expect(call).rejects.toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      message: 'The list x could not be read within 10 minutes.',
      data: { reason: 'source_unavailable' },
    });
    expectAtRest(world);
  });

  it('is noted in the log when nobody waits any more', async () => {
    const world = setUp();
    const { clock, join, turn } = world;
    const log = watchLog();
    const call = join(caller(clock));
    await turn();
    clock.pass(45 * SECOND);
    expect(await call).toEqual({ state: 'late' });
    clock.pass(10 * MINUTE);
    await turn();
    expect(log).toEqual([
      'warning: The list x could not be read: The list x could not be read within 10 minutes.',
    ]);
    expectAtRest(world);
  });
});

describe('a load that nobody asked for', () => {
  it('runs once for a key, and its failure goes to the log', async () => {
    const world = setUp();
    const { clock, loads, run, runs, turn, work } = world;
    const log = watchLog();
    loads.start('x', POLICY, work);
    loads.start('x', POLICY, work);
    await turn();
    expect(runs).toHaveLength(1);
    run(0).answer.fail(silence());
    await clock.idle();
    expect(log).toEqual(['warning: The list x could not be read: The host did not answer.']);

    // A mistake in the code is an error, and not the publisher's.
    loads.start('x', POLICY, work);
    await turn();
    run(1).answer.fail(new TypeError('undefined is not a function'));
    await clock.idle();
    expect(log.slice(1)).toEqual([
      'error: The list x could not be read: undefined is not a function',
    ]);
    expectAtRest(world);
  });

  it('is not stopped by a caller who joins it and cancels', async () => {
    const { clock, join, loads, run, turn, work } = setUp();
    loads.start('x', POLICY, work);
    const one = caller(clock);
    const call = join(one);
    await turn();
    const reason = one.cancel();
    await expect(call).rejects.toBe(reason);
    expect(run(0).own.signal.aborted).toBe(false);
    run(0).answer.give('');
    await clock.idle();
  });

  it('has the priority of a call from the first call that joins it on', async () => {
    const { clock, join, loads, run, runs, turn, work } = setUp();
    loads.start('x', POLICY, work);
    await turn();
    const { own } = run(0);
    const seen = [{ priority: own.priority, isAwaited: own.isAwaited }];
    const look = () => seen.push({ priority: own.priority, isAwaited: own.isAwaited });
    const background = join(caller(clock, { priority: 'fill' }));
    look();
    const one = caller(clock);
    const call = join(one);
    look();
    one.runOut();
    await call;
    look();
    expect(seen).toEqual([
      { priority: 'fill', isAwaited: false },
      { priority: 'fill', isAwaited: false },
      { priority: 'call', isAwaited: true },
      { priority: 'call', isAwaited: false },
    ]);
    run(0).answer.give('');
    await background;
    expect(runs).toHaveLength(1);
  });

  it('has the priority of a call at once when a call began it', async () => {
    const { clock, loads } = setUp();
    const { scope } = caller(clock);
    const priority = await loads.join('x', scope, POLICY, async (own) => own.priority);
    expect(priority).toEqual({ state: 'arrived', value: 'call' });
  });
});

describe('close()', () => {
  it('releases every caller, stops every load, and waits for its end', async () => {
    const world = setUp();
    const { clock, join, loads, run, runs, turn, work } = world;
    const log = watchLog();
    const call = join(caller(clock));
    const cleanup = Promise.withResolvers<void>();
    let hasEnded = false;
    loads.start('slow', POLICY, async ({ signal }) => {
      await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
      await cleanup.promise;
      hasEnded = true;
      throw signal.reason;
    });
    await turn();
    const closed = loads.close().then(() => hasEnded);
    await expect(call).rejects.toMatchObject({
      code: JsonRpcErrorCode.RequestCancelled,
      message: 'The server is stopping.',
    });
    expect(isStopping(run(0).own.signal.reason)).toBe(true);
    cleanup.resolve();
    expect(await closed).toBe(true);
    expectAtRest(world);

    loads.start('later', POLICY, work);
    await expect(join(caller(clock))).rejects.toMatchObject({
      code: JsonRpcErrorCode.RequestCancelled,
    });
    await turn();
    expect(runs).toHaveLength(1);
    expect(log).toEqual([]);
  });
});

describe('the ways a call ends', () => {
  const clock = new FakeClock();

  it('tells a cancellation from a deadline', () => {
    const [cancelled, late, waiting] = [caller(clock), caller(clock), caller(clock)];
    const reason = cancelled.cancel();
    late.runOut();
    expect(() => throwIfCancelled(cancelled.scope)).toThrow(reason);
    expect(() => throwIfCancelled(late.scope)).not.toThrow();
    expect(() => throwIfCancelled(waiting.scope)).not.toThrow();
    expect([cancelled, late, waiting].map(({ scope }) => isTimeUp(scope, clock))).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('is out of time at the deadline and not before', () => {
    const { signal } = new AbortController();
    const scope = (ms: number) => ({
      signal,
      priority: 'call' as const,
      deadlineAt: clock.now() + ms,
    });
    expect([1, 0, -1].map((ms) => isTimeUp(scope(ms), clock))).toEqual([false, true, true]);
  });

  it('takes only the server’s own stop for one', () => {
    expect(
      [
        requestCancelled('The server is stopping.'),
        serviceUnavailable('The host is stopping.'),
        timeout(),
        undefined,
      ].map(isStopping),
    ).toEqual([true, false, false, false]);
  });
});

describe('the system clock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('wakes once after the time, unless it is told not to', () => {
    const woken: string[] = [];
    SYSTEM_CLOCK.after(5000, () => woken.push('kept'));
    const cancel = SYSTEM_CLOCK.after(5000, () => woken.push('cancelled'));
    SYSTEM_CLOCK.after(-5, () => woken.push('at once'));
    cancel();
    vi.advanceTimersByTime(4999);
    expect(woken).toEqual(['at once']);
    vi.advanceTimersByTime(DAY);
    expect(woken).toEqual(['at once', 'kept']);
  });

  it('waits as long as a timer can for a time that is further off', () => {
    const wake = vi.fn();
    // A timer set for longer than it can count to fires at once.
    SYSTEM_CLOCK.after(Number.POSITIVE_INFINITY, wake);
    vi.advanceTimersByTime(2 ** 31 - 2);
    expect(wake).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(wake).toHaveBeenCalledOnce();
  });
});
