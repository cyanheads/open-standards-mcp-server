/**
 * @fileoverview Whose failure it is when something can't be read, asked of the errors that the real HTTP client, an adapter, and the store give.
 * @module tests/services/index/read-failure
 */

import { requestCancelled, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { createFetchMock } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PacedHostClient } from '../../../src/services/http/host-client.js';
import { type Blame, blameFor } from '../../../src/services/index/read-failure.js';
import { broken } from '../../../src/services/sources/shared/broken.js';
import { closure, refusal, silence, watchLog, wrongPage } from './fill-world.js';

const HOST = 'one.test';
const PAGE = `https://${HOST}/page`;

/** What a promise was rejected with. */
const failureOf = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => {
      throw new Error('It did not fail.');
    },
    (error: unknown) => error,
  );

describe('a request that failed', () => {
  type Respond = (request: Request) => Response | Promise<Response>;
  let http: ReturnType<typeof createFetchMock>;
  const answerWith = (respond: Respond) => {
    http = createFetchMock([{ match: PAGE, respond }]);
    http.install();
  };
  /** Longer than a request takes, and too short for a second try, which begins 750 ms later at the earliest. */
  const LEFT_MS = 700;
  const read = async (url = PAGE, client = clientOf()) => {
    const { signal } = new AbortController();
    const deadlineAt = Date.now() + LEFT_MS;
    const failure = failureOf(client.text({ url }, { deadlineAt, priority: 'fill', signal }));
    await vi.advanceTimersByTimeAsync(LEFT_MS);
    return failure;
  };
  const clientOf = () =>
    new PacedHostClient({
      version: '1.0.0',
      hosts: [{ origin: `https://${HOST}`, disallow: ['/private/'], crawlDelayMs: 0 }],
    });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    watchLog();
    answerWith(() => new Response('text'));
  });
  afterEach(() => {
    http.restore();
    vi.useRealTimers();
  });

  const respondWith =
    (status: number, headers: Record<string, string> = {}, body = 'text') =>
    () =>
      new Response(body, { status, headers });
  it.each<[string, Respond, Blame]>([
    ['HTTP 404', respondWith(404), { on: 'document' }],
    ['HTTP 410', respondWith(410), { on: 'document' }],
    ['HTTP 403', respondWith(403), { on: 'host', how: 'refusing' }],
    [
      'HTTP 429 with a short Retry-After',
      respondWith(429, { 'retry-after': '20' }),
      { on: 'host', how: 'busy', waitMs: 20_000 },
    ],
    [
      'HTTP 503 with a Retry-After',
      respondWith(503, { 'retry-after': '5' }),
      { on: 'host', how: 'busy', waitMs: 5000 },
    ],
    ['HTTP 500', respondWith(500), { on: 'host', how: 'failing' }],
    ['HTTP 503', respondWith(503), { on: 'host', how: 'failing' }],
    ['HTTP 401', respondWith(401), { on: 'host', how: 'failing' }],
    ['HTTP 408', respondWith(408), { on: 'host', how: 'failing' }],
    [
      'a redirect to a host nobody knows',
      respondWith(302, { location: 'https://two.test/' }),
      { on: 'document' },
    ],
    [
      'no connection',
      () => Promise.reject(new TypeError('fetch failed')),
      { on: 'host', how: 'silent', host: HOST },
    ],
    [
      'no answer in time',
      ({ signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
      { on: 'host', how: 'silent', host: HOST },
    ],
  ])('with %s', async (_, respond, blame) => {
    http.restore();
    answerWith(respond);
    const error = await read();
    expect(http.calls).toHaveLength(1);
    expect(blameFor(error, Date.now())).toEqual(blame);
  });

  it.each<[string, Record<string, string>, number]>([
    ['for a long pause', { 'retry-after': '3600' }, 3_600_000],
    ['for fewer requests, and gave no time', {}, 60_000],
  ])('because its host asked %s, and every one after it', async (_, headers, waitMs) => {
    http.restore();
    answerWith(respondWith(429, headers));
    const client = clientOf();
    const startedAt = Date.now();
    const errors = [await read(PAGE, client), await read(PAGE, client)];
    expect(http.calls).toHaveLength(1);
    for (const error of errors) {
      const left = (now: number) => blameFor(error, now);
      expect(left(startedAt)).toEqual({ on: 'host', how: 'busy', waitMs });
      expect(left(startedAt + waitMs + 1)).toEqual({ on: 'host', how: 'busy', waitMs: 0 });
    }
  });

  it.each(['https://one.test/private/page', 'https://two.test/page'])(
    'before it was sent, to %s',
    async (url) => {
      expect(blameFor(await read(url), Date.now())).toEqual({ on: 'document' });
      expect(http.calls).toHaveLength(0);
    },
  );

  it('is what the made-up publishers of the other tests throw', async () => {
    const seen = async (respond: Respond) => {
      http.restore();
      answerWith(respond);
      return blameFor(await read(), 0);
    };
    expect(blameFor(silence(HOST), 0)).toEqual(
      await seen(() => Promise.reject(new TypeError('fetch failed'))),
    );
    for (const status of [403, 404, 500, 503]) {
      const more = status === 403 || status === 404 ? { retryable: false } : {};
      expect(blameFor(refusal(HOST, status, more), 0)).toEqual(await seen(respondWith(status)));
    }
    expect(await seen(respondWith(429))).toMatchObject({ how: 'busy' });
    expect(blameFor(closure(HOST, 1000), Date.now())).toMatchObject({ how: 'busy' });
    expect(blameFor(wrongPage('RFC1'), 0)).toEqual(blameFor(broken(PAGE, 'another page'), 0));
  });
});

describe('any other failure', () => {
  const late = new DOMException('The time has run out.', 'TimeoutError');
  it.each<[string, unknown, Blame]>([
    ['a page that is another one', broken(PAGE, 'it is another page'), { on: 'document' }],
    ['a mistake in the code', new TypeError('x is undefined'), { on: 'server' }],
    [
      'a page nested too deep',
      new RangeError('Maximum call stack size exceeded'),
      { on: 'server' },
    ],
    ['a time limit', late, { on: 'host', how: 'failing' }],
    [
      'a read that took too long',
      serviceUnavailable('It could not be read within 15 minutes.', {}, { cause: late }),
      { on: 'host', how: 'failing' },
    ],
    [
      'a read that still goes on',
      serviceUnavailable('RFC1 is still being read.', { isReading: true }),
      { on: 'host', how: 'failing' },
    ],
    ['the end of the server', requestCancelled('The server is stopping.'), { on: 'stop' }],
    [
      'memory in Node',
      Object.assign(new Error('failed'), { code: 'ERR_MEMORY_ALLOCATION_FAILED' }),
      { on: 'memory' },
    ],
    ['memory in Bun', new RangeError('Out of memory'), { on: 'memory' }],
  ])('%s', (_, error, blame) => {
    expect(blameFor(error, 0)).toEqual(blame);
  });
});
