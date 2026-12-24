/**
 * @fileoverview The turns of the requests to one host, on a clock that the test moves: how many at once and in a second, which goes next, the crawl delay, and a host that is held or closed.
 * @module tests/services/http/host-queue.test
 */

import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { HostQueue, type Turn } from '../../../src/services/http/host-queue.js';

const START = Date.parse('2026-12-24T12:00:00.000Z');
const DAY = 86_400_000;
const CRAWL_MS = 10_000;

beforeEach(() => {
  vi.useFakeTimers({
    now: START,
    toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'],
  });
  onTestFinished(() => {
    vi.useRealTimers();
  });
});

class Closed extends Error {
  constructor(readonly until: number) {
    super('closed');
  }
}

/** A queue, the requests that were put in it, and when each started, in milliseconds from the beginning. */
function queueWorld(crawlDelayMs = CRAWL_MS) {
  const queue = new HostQueue(crawlDelayMs, (until) => new Closed(until));
  /** `name@time`. */
  const started: string[] = [];
  const open = new Map<string, PromiseWithResolvers<string>>();
  let order = 0;

  /** Puts a request in the queue. It stays open until `end()`, or ends at once. */
  function ask(
    name: string,
    turn: Partial<Turn> & { isShort?: boolean } = {},
  ): { cancel: (reason: unknown) => void; outcome: Promise<unknown> } {
    const { isShort = false, ...rest } = turn;
    const own = new AbortController();
    const outcome = queue
      .run(
        { deadlineAt: START + DAY, order: order++, priority: 'call', signal: own.signal, ...rest },
        () => {
          started.push(`${name}@${Date.now() - START}`);
          if (isShort) return Promise.resolve(name);
          const answer = Promise.withResolvers<string>();
          open.set(name, answer);
          return answer.promise;
        },
      )
      .catch((error: unknown) => error);
    return { outcome, cancel: (reason) => own.abort(reason) };
  }
  const answerOf = (name: string) => {
    const answer = open.get(name);
    if (!answer) throw new Error(`${name} has not started.`);
    open.delete(name);
    return answer;
  };
  return {
    queue,
    started,
    ask,
    fill: (name: string, turn: Parameters<typeof ask>[1] = {}) =>
      ask(name, { priority: 'fill', ...turn }),
    async end(name: string) {
      answerOf(name).resolve(name);
      await pass();
    },
    async fail(name: string, error: Error) {
      answerOf(name).reject(error);
      await pass();
    },
  };
}
/** Lets time go by. Without any, it lets everything happen that can. */
const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

describe('calls', () => {
  it('start at once, four at a time, and the fifth when one of them ends', async () => {
    const { ask, end, started } = queueWorld();
    const asked = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => ask(name));
    await pass(5000);
    expect(started).toEqual(['a@0', 'b@0', 'c@0', 'd@0']);
    await end('c');
    expect(started.slice(4)).toEqual(['e@5000']);
    expect(await asked[2]?.outcome).toBe('c');
  });

  it('start four in any second, however fast they end', async () => {
    const { ask, started } = queueWorld();
    for (const name of ['a', 'b', 'c']) ask(name, { isShort: true });
    await pass(400);
    for (const name of ['d', 'e', 'f', 'g', 'h', 'i']) ask(name, { isShort: true });
    await pass(10_000);
    expect(started).toEqual([
      'a@0',
      'b@0',
      'c@0',
      'd@400',
      'e@1000',
      'f@1000',
      'g@1000',
      'h@1400',
      'i@2000',
    ]);
  });

  it('go in the order they were made, and one that is tried again keeps its place', async () => {
    const { ask, end, started } = queueWorld();
    for (const name of ['a', 'b', 'c', 'd']) ask(name);
    ask('late', { order: 9 });
    ask('later', { order: 10 });
    ask('again', { order: 1 });
    await pass(1000);
    for (const name of ['a', 'b', 'c']) await end(name);
    expect(started.slice(4)).toEqual(['again@1000', 'late@1000', 'later@1000']);
  });

  it('leave their place to the next when they fail', async () => {
    const { ask, fail, started } = queueWorld();
    const [first] = ['a', 'b', 'c', 'd', 'e'].map((name) => ask(name));
    await pass(2000);
    const broken = new Error('broken');
    await fail('a', broken);
    expect(await first?.outcome).toBe(broken);
    expect(started.at(-1)).toBe('e@2000');
  });

  it('keep their pace when the clock of the day is set back', async () => {
    const { ask, started } = queueWorld();
    for (const name of ['a', 'b', 'c', 'd', 'e']) ask(name, { isShort: true });
    await pass();
    vi.setSystemTime(START - DAY);
    const before = started.length;
    await pass(1000);
    expect(before).toBe(4);
    expect(started).toHaveLength(5);
  });
});

describe('fill requests', () => {
  it('start one by one, each a crawl delay after the last request of either kind', async () => {
    const { ask, fill, started } = queueWorld();
    for (const name of ['f1', 'f2', 'f3']) fill(name, { isShort: true });
    await pass(4000);
    ask('call', { isShort: true });
    await pass(30_000);
    expect(started).toEqual(['f1@0', 'call@4000', 'f2@14000', 'f3@24000']);
  });

  it('wait for the one before to end, though the crawl delay is over and a call has ended', async () => {
    const { ask, end, fill, started } = queueWorld();
    fill('f1');
    fill('f2');
    ask('call', { isShort: true });
    await pass(60_000);
    expect(started).toEqual(['f1@0', 'call@0']);
    await end('f1');
    expect(started).toEqual(['f1@0', 'call@0', 'f2@60000']);
  });

  it('are overtaken by every call that comes before they start', async () => {
    const { ask, end, fill, started } = queueWorld(1000);
    fill('f1', { isShort: true });
    fill('f2');
    fill('f3');
    await pass(500);
    for (const name of ['a', 'b', 'c', 'd']) ask(name);
    await pass();
    // Three calls are the rest of this second's four, and the fourth waits before the fill.
    expect(started).toEqual(['f1@0', 'a@500', 'b@500', 'c@500']);
    await pass(5000);
    expect(started.slice(4)).toEqual(['d@1000']);
    await end('a');
    expect(started.slice(5)).toEqual(['f2@5500']);
    ask('e');
    await end('b');
    expect(started.slice(6)).toEqual(['e@5500']);
  });
});

describe('a request that leaves the queue', () => {
  it('is never sent, and gives the reason it was cancelled with', async () => {
    const { ask, end, started } = queueWorld();
    for (const name of ['a', 'b', 'c', 'd']) ask(name);
    const waiting = ask('e');
    const reason = { why: 'the caller went away' };
    waiting.cancel(reason);
    expect(await waiting.outcome).toBe(reason);
    await pass(2000);
    await end('a');
    expect(started).toHaveLength(4);
  });

  it('was never in it when its signal had already fired', async () => {
    const { ask, started } = queueWorld();
    const reason = new Error('gone');
    const { outcome } = ask('a', { signal: AbortSignal.abort(reason) });
    expect(await outcome).toBe(reason);
    expect(started).toEqual([]);
  });

  it('lets the next one go at its own time', async () => {
    const { ask, fill, started } = queueWorld(500);
    for (const name of ['a', 'b', 'c', 'd']) ask(name, { isShort: true });
    const waiting = ask('e');
    fill('f1');
    await pass(600);
    // The timer was set for the call, and the fill has to be waited for as well.
    waiting.cancel(new Error('gone'));
    await pass(399);
    expect(started).toHaveLength(4);
    await pass(1);
    expect(started.slice(4)).toEqual(['f1@1000']);
  });

  it('is not taken for another, and leaves no timer behind', async () => {
    const { ask, fill, started } = queueWorld();
    fill('f1', { isShort: true });
    const second = fill('f2');
    const third = fill('f3');
    await pass(100);
    expect(vi.getTimerCount()).toBe(1);
    second.cancel(new Error('gone'));
    third.cancel(new Error('gone'));
    expect(await third.outcome).toEqual(new Error('gone'));
    expect(vi.getTimerCount()).toBe(0);
    // One that was sent has nothing left to cancel here.
    const sent = ask('call');
    fill('f4');
    await pass();
    sent.cancel(new Error('gone'));
    await pass(20_000);
    expect(started).toEqual(['f1@0', 'call@100', 'f4@10100']);
  });
});

describe('a host that is held', () => {
  it('starts nothing until then, and then goes on', async () => {
    const { ask, fill, queue, started } = queueWorld();
    fill('f1');
    queue.hold(START + 5000, false);
    for (const name of ['a', 'b']) ask(name);
    await pass(4999);
    expect(started).toEqual(['f1@0']);
    await pass(1);
    expect(started).toEqual(['f1@0', 'a@5000', 'b@5000']);
  });

  it('refuses a request that has no time to wait for it, now and later', async () => {
    const { ask, end, queue, started } = queueWorld();
    for (const name of ['a', 'b', 'c', 'd']) ask(name);
    const until = START + 5000;
    const inTime = ask('in time', { deadlineAt: until + 1 });
    const tooLate = ask('too late', { deadlineAt: until });
    queue.hold(until, false);
    expect(await tooLate.outcome).toEqual(new Closed(until));
    expect(await ask('later', { deadlineAt: until }).outcome).toEqual(new Closed(until));
    await end('a');
    await pass(5000);
    expect(started.slice(4)).toEqual(['in time@5000']);
    await end('in time');
    expect(await inTime.outcome).toBe('in time');
  });

  it('refuses every request once its quota is used up, those that wait too, and takes them again on time', async () => {
    const { ask, fill, queue, started } = queueWorld();
    for (const name of ['a', 'b', 'c', 'd']) ask(name, { isShort: true });
    const waiting = [ask('e'), fill('f1'), ask('f')];
    const until = START + 3_600_000;
    queue.hold(until, true);
    expect(await Promise.all(waiting.map(({ outcome }) => outcome))).toEqual([
      new Closed(until),
      new Closed(until),
      new Closed(until),
    ]);
    expect(vi.getTimerCount()).toBe(0);
    await pass(3_599_999);
    expect(await ask('early').outcome).toEqual(new Closed(until));
    await pass(1);
    ask('on time');
    await pass();
    expect(started.slice(4)).toEqual(['on time@3600000']);
  });

  it('keeps the later of two times, and stays closed when only the first closed it', async () => {
    const { ask, queue } = queueWorld();
    const [near, far] = [START + 1000, START + 9000];
    queue.hold(near, true);
    queue.hold(far, false);
    queue.hold(near, false);
    expect(await ask('a').outcome).toEqual(new Closed(far));
  });

  it('is not closed any more by a quota that was used up in an earlier hold', async () => {
    const { ask, queue, started } = queueWorld();
    queue.hold(START + 1000, true);
    await pass(1000);
    queue.hold(START + 3000, false);
    ask('a');
    await pass(2000);
    expect(started).toEqual(['a@3000']);
  });

  it('is not held by a time that has passed', async () => {
    const { ask, queue, started } = queueWorld();
    queue.hold(START, true);
    ask('a');
    await pass();
    expect(started).toEqual(['a@0']);

    // Nor does it close a host that is only held.
    queue.hold(START + 2000, false);
    ask('b');
    queue.hold(START, true);
    await pass(2000);
    expect(started).toEqual(['a@0', 'b@2000']);
  });
});
