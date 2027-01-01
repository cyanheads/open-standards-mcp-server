/**
 * @fileoverview The client over a fake `fetch` and a clock that the test moves: what it sends, what it makes of each answer, when it asks again, whom it never asks, and how a call ends early. Real sockets are in `tests/integration/host-client.int.test.ts`.
 * @module tests/services/http/host-client.test
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { createFetchMock } from '@cyanheads/mcp-ts-core/testing';
import { logger } from '@cyanheads/mcp-ts-core/utils';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  type HostRule,
  PacedHostClient,
  quotaEndsAt,
} from '../../../src/services/http/host-client.js';
import type { CallScope } from '../../../src/services/sources/source-adapter.js';

const START = Date.parse('2026-12-24T12:00:00.000Z');
const DAY = 86_400_000;
const PUBLISHER = 'https://publisher.example.com';
const OTHER = 'https://other.example.com';
const API = 'https://api.github.com';
const PAGE = `${PUBLISHER}/page`;
const FILE = `${PUBLISHER}/file.pdf`;
const TOKEN = 'test-only';
const HOSTS: HostRule[] = [
  { origin: PUBLISHER, crawlDelayMs: 10_000, disallow: ['/private/', '/*?draft='] },
  { origin: OTHER },
  { origin: API, isGitHubApi: true },
];
const LANES = ['call', 'fill'] as const;

/** Every message that was logged, with all that goes with it. */
let logged: { level: string; text: string }[];
beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
  // The pause before a retry is then just 1 second, and 2 before the next.
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  logged = [];
  for (const level of ['debug', 'info', 'warning', 'error'] as const) {
    vi.spyOn(logger, level).mockImplementation((...all: unknown[]) => {
      logged.push({ level, text: all.map(textOf).join(' ') });
    });
  }
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
});

/** All there is to read in a value, the causes and stacks of an error too. */
function textOf(value: unknown): string {
  if (value instanceof Error) {
    const data = value instanceof McpError ? JSON.stringify(value.data) : '';
    return [value.name, value.message, value.stack, data, textOf(value.cause)].join('\n');
  }
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
}

/** Answers one request. `nth` counts those to the same address from 1. */
type Answer = (request: Request, nth: number) => Response | Promise<Response>;

/** A client, and a `fetch` that knows these addresses and no other. The client has the hosts above, or its own table. */
function world(
  answers: Record<string, Answer>,
  { githubToken, hasOwnTable = false }: { githubToken?: string; hasOwnTable?: boolean } = {},
) {
  /** When each request was sent, in milliseconds from the start, and its address without the origin when that is the publisher's. */
  const sent: string[] = [];
  const counts = new Map<string, number>();
  const http = createFetchMock(
    Object.entries(answers).map(([address, answer]) => ({
      match: address,
      respond: (request: Request) => {
        const nth = (counts.get(address) ?? 0) + 1;
        counts.set(address, nth);
        const { origin, pathname } = new URL(address);
        sent.push(`${origin === PUBLISHER ? pathname : address}@${Date.now() - START}`);
        return answer(request, nth);
      },
    })),
  );
  http.install();
  const client = new PacedHostClient({
    version: '9.9.9',
    githubToken,
    ...(!hasOwnTable && { hosts: HOSTS }),
  });
  onTestFinished(() => {
    client.close();
    http.restore();
    expect(http.calls.filter(({ route }) => !route).map(({ request }) => request.url)).toEqual([]);
  });
  /** The headers of a request, by its place among all. */
  const headers = (at: number) => {
    const call = http.calls[at];
    if (!call) throw new Error(`There were only ${http.calls.length} requests.`);
    return Object.fromEntries(call.request.headers);
  };
  return { client, headers, http, sent };
}

function scope({
  ms = 45_000,
  priority = 'call',
  signal = new AbortController().signal,
}: {
  ms?: number;
  priority?: CallScope['priority'];
  signal?: AbortSignal;
} = {}): CallScope {
  return { deadlineAt: Date.now() + ms, priority, signal };
}

/** Lets everything happen that needs no time. */
async function settle(): Promise<void> {
  for (let turns = 0; turns < 20; turns += 1) await nextTurn();
}
async function pass(ms: number): Promise<void> {
  await settle();
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
}

/** Goes from timer to timer until a call has ended, and tells how, and after how many milliseconds. */
async function finish<T>(call: Promise<T>): Promise<{ error?: unknown; ms: number; value?: T }> {
  const from = Date.now();
  let end: { error: unknown } | { value: T } | undefined;
  call.then(
    (value) => {
      end = { value };
    },
    (error: unknown) => {
      end = { error };
    },
  );
  await settle();
  for (let timers = 0; end === undefined; timers += 1) {
    if (timers === 200 || vi.getTimerCount() === 0) throw new Error('The call goes on for ever.');
    vi.advanceTimersToNextTimer();
    await settle();
  }
  return { ...end, ms: Date.now() - from };
}

/** The one way in which a publisher's failure is told. `data` is all there is besides the host. */
const failure = (data: Record<string, unknown> = {}, host = 'publisher.example.com') =>
  expect.objectContaining({
    code: JsonRpcErrorCode.ServiceUnavailable,
    data: { reason: 'source_unavailable', host, ...data },
  });

const ok =
  (body = 'text', headers: Record<string, string> = {}): Answer =>
  () =>
    new Response(body, { headers });
const status =
  (code: number, headers: Record<string, string> = {}): Answer =>
  () =>
    new Response(code === 304 ? null : 'A page about it.', { status: code, headers });
const moved = (location: string, code = 302) => status(code, { location });
/** One answer after another, the last for all that follow. */
const inTurn =
  (...answers: [Answer, ...Answer[]]): Answer =>
  (request, nth) =>
    (answers[nth - 1] ?? answers.at(-1) ?? answers[0])(request, nth);

/** Never answers, and gives up as `fetch` does. */
const silent: Answer = ({ signal }) =>
  new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
/** Sends these pieces and then goes silent, or breaks off. A number is a pause in milliseconds. */
const pieces =
  (
    parts: readonly (string | number)[],
    end: 'close' | 'silent' | 'broken',
    headers: Record<string, string> = {},
    code = 200,
  ): Answer =>
  ({ signal }) => {
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        let isOver = false;
        signal.addEventListener('abort', () => {
          if (!isOver) controller.error(signal.reason);
          isOver = true;
        });
        for (const part of parts) {
          if (typeof part === 'number') await new Promise((go) => setTimeout(go, part));
          if (isOver) return;
          if (typeof part === 'string') controller.enqueue(new TextEncoder().encode(part));
        }
        if (end === 'silent') return;
        isOver = true;
        if (end === 'close') controller.close();
        else setImmediate(() => controller.error(coded('ECONNRESET')));
      },
    });
    return new Response(body, { status: code, headers });
  };
const coded = (code: string) => Object.assign(new Error('socket trouble'), { code });

describe('an answer', () => {
  it('has the body, what the host said about it, and when and where it was read', async () => {
    const { client, headers, http } = world({
      [`${PAGE}?a=1`]: ok('café', {
        etag: 'W/"1"',
        'last-modified': 'Thu, 02 Feb 2023 20:19:20 GMT',
        'content-type': 'text/plain; charset=utf-8',
      }),
    });
    const asked = { url: `${PAGE}?a=1` };
    const rest = {
      state: 'ok',
      contentType: 'text/plain; charset=utf-8',
      stamp: {
        etag: 'W/"1"',
        lastModified: 'Thu, 02 Feb 2023 20:19:20 GMT',
        readAt: '2026-12-24T12:00:00.000Z',
      },
      url: `${PAGE}?a=1`,
    };
    expect((await finish(client.text(asked, scope()))).value).toEqual({ ...rest, body: 'café' });
    const bytes = await finish(client.bytes({ ...asked, accept: 'text/html' }, scope()));
    expect(bytes.value).toEqual({ ...rest, body: new Uint8Array([99, 97, 102, 0xc3, 0xa9]) });

    expect(headers(0)).toEqual({
      'user-agent':
        'open-standards-mcp-server/9.9.9 (+https://github.com/cyanheads/open-standards-mcp-server)',
    });
    expect(headers(1)).toMatchObject({ accept: 'text/html' });
    expect(http.calls.map(({ request }) => [request.method, request.redirect])).toEqual([
      ['GET', 'manual'],
      ['GET', 'manual'],
    ]);
  });

  it('has no more in its stamp than the host gave', async () => {
    const { client } = world({ [PAGE]: () => new Response(new Uint8Array()) });
    const { value } = await finish(client.bytes({ url: PAGE }, scope()));
    expect(value).toEqual({
      state: 'ok',
      body: new Uint8Array(),
      stamp: { readAt: '2026-12-24T12:00:00.000Z' },
      url: PAGE,
    });
  });

  it('is decoded by its own character set', async () => {
    const { client } = world({
      [PAGE]: () =>
        new Response(new Uint8Array([0x93, 0xe9, 0x94]), {
          headers: { 'content-type': 'text/html; charset=windows-1252' },
        }),
    });
    expect((await finish(client.text({ url: PAGE }, scope()))).value?.body).toBe('“é”');
  });

  it('is parsed as JSON, with a byte order mark or not', async () => {
    const { client } = world({ [PAGE]: ok('\ufeff{"a":[1,null]}') });
    const { value } = await finish(client.json({ url: PAGE }, scope()));
    expect(value?.body).toEqual({ a: [1, null] });
  });

  it('that isn’t JSON is a failure that quotes nothing and is not asked for again', async () => {
    const { client, sent } = world({ [`${PAGE}?key=hidden`]: ok('<html>marked-body') });
    const { error } = await finish(client.json({ url: `${PAGE}?key=hidden` }, scope()));
    expect(error).toEqual(failure({ retryable: false }));
    expect(textOf(error)).not.toMatch(/marked-body|hidden/);
    expect(sent).toEqual(['/page@0']);
  });

  describe.each(LANES)('in the %s lane', (priority) => {
    it('says that a stored copy still stands', async () => {
      const { client, headers, sent } = world({ [PAGE]: status(304) });
      const have = {
        etag: 'W/"1"',
        lastModified: 'Thu, 02 Feb 2023 20:19:20 GMT',
        readAt: '2026-01-01T00:00:00.000Z',
      };
      const { value } = await finish(client.text({ url: PAGE, have }, scope({ priority })));
      expect(value).toEqual({
        state: 'unchanged',
        stamp: { ...have, readAt: '2026-12-24T12:00:00.000Z' },
      });
      expect(have.readAt).toBe('2026-01-01T00:00:00.000Z');
      expect(headers(0)).toMatchObject({
        'if-none-match': 'W/"1"',
        'if-modified-since': 'Thu, 02 Feb 2023 20:19:20 GMT',
      });
      expect(sent).toHaveLength(1);
    });

    it('is a status where that is expected, and else a failure that is final', async () => {
      const { client, sent } = world({ [PAGE]: status(404) });
      const expected = client.text({ url: PAGE, expect: [404, 410] }, scope({ priority }));
      expect((await finish(expected)).value).toEqual({ state: 'status', status: 404 });
      const other = client.text({ url: PAGE, expect: [410] }, scope({ priority }));
      expect((await finish(other)).error).toEqual(failure({ status: 404, retryable: false }));
      expect(sent).toHaveLength(2);
    });

    it('comes from the second try after a 503', async () => {
      const { client, sent } = world({ [PAGE]: inTurn(status(503), ok()) });
      const { value } = await finish(client.text({ url: PAGE }, scope({ priority })));
      expect(value?.body).toBe('text');
      // The retry of a fill request waits for the crawl delay as well.
      expect(sent).toEqual(['/page@0', priority === 'call' ? '/page@1000' : '/page@10000']);
    });
  });

  it('that nothing changed is a failure when nothing was said about a copy', async () => {
    const { client, headers, sent } = world({ [PAGE]: status(304) });
    for (const have of [undefined, { readAt: '2026-01-01T00:00:00.000Z' }]) {
      const { error } = await finish(client.text({ url: PAGE, have }, scope()));
      expect(error).toEqual(failure({ status: 304, retryable: false }));
    }
    expect(sent).toHaveLength(2);
    expect(headers(1)).not.toHaveProperty('if-none-match');
  });
});

describe('a try that fails', () => {
  it.each([408, 500, 502, 503, 504])('is made again after %i', async (code) => {
    const { client, sent } = world({ [PAGE]: inTurn(status(code), status(code), ok()) });
    const { value } = await finish(client.text({ url: PAGE }, scope()));
    expect(value?.body).toBe('text');
    expect(sent).toEqual(['/page@0', '/page@1000', '/page@3000']);
  });

  it.each([400, 401, 403, 405, 410, 451, 501, 505])('is the only one after %i', async (code) => {
    const { client, sent } = world({ [PAGE]: status(code) });
    const { error } = await finish(client.text({ url: PAGE }, scope()));
    expect(error).toEqual(failure({ status: code, retryable: false }));
    expect(sent).toHaveLength(1);
  });

  it('is made three times in all, and the last failure is told and logged without the query', async () => {
    const { client, sent } = world({ [`${PAGE}?key=hidden`]: status(503) });
    const { error } = await finish(client.text({ url: `${PAGE}?key=hidden` }, scope()));
    expect(error).toEqual(failure({ status: 503 }));
    expect(error).toHaveProperty('message', 'publisher.example.com answered HTTP 503 for /page.');
    expect(sent).toHaveLength(3);
    const warnings = logged.filter(({ level }) => level === 'warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.text).toMatch(/HTTP 503.*"path":"\/page".*"attempts":3/);
    expect(`${textOf(error)}${logged.map(({ text }) => text)}`).not.toContain('hidden');
  });

  it('is one try with all its redirects', async () => {
    const { client, sent } = world({ [PAGE]: moved('/b'), [`${PUBLISHER}/b`]: status(503) });
    const { error } = await finish(client.text({ url: PAGE }, scope()));
    expect(error).toHaveProperty('message', 'publisher.example.com answered HTTP 503 for /b.');
    expect(sent).toHaveLength(6);
    expect(logged.at(-1)?.text).toMatch(/"path":"\/page".*"attempts":3/);
  });

  it.each<[string, Answer, string]>([
    [
      'the host can’t be reached',
      () => Promise.reject(new TypeError('fetch failed', { cause: coded('ECONNREFUSED') })),
      'Reading /page from publisher.example.com failed: ECONNREFUSED.',
    ],
    [
      'the connection breaks part-way',
      pieces(['some'], 'broken'),
      'Reading /page from publisher.example.com failed: ECONNRESET.',
    ],
    [
      'the body is shorter than its length',
      ok('some', { 'content-length': '10' }),
      'publisher.example.com sent 4 of the 10 bytes of /page.',
    ],
  ])('is made again when %s', async (_, broken, message) => {
    const { client, sent } = world({ [PAGE]: inTurn(broken, broken, ok()) });
    expect((await finish(client.text({ url: PAGE }, scope()))).value?.body).toBe('text');
    expect(sent).toHaveLength(3);

    const never = world({ [PAGE]: broken });
    const { error } = await finish(never.client.text({ url: PAGE }, scope()));
    expect(error).toEqual(failure());
    expect(error).toHaveProperty('message', message);
    expect(never.sent).toHaveLength(3);
  });

  it('keeps the address out of what a runtime’s own error says of it', async () => {
    const quoted = Object.assign(new Error(`Unable to connect to ${PAGE}?key=hidden`), {
      code: 'ConnectionRefused',
    });
    const { client } = world({ [`${PAGE}?key=hidden`]: () => Promise.reject(quoted) });
    const { error } = await finish(client.text({ url: `${PAGE}?key=hidden` }, scope()));
    expect(error).toHaveProperty(
      'message',
      'Reading /page from publisher.example.com failed: ConnectionRefused.',
    );
    expect(textOf(error)).toContain('Unable to connect');
    expect(`${textOf(error)}${logged.map(({ text }) => text)}`).not.toContain('hidden');
  });

  it('is not one for a length that counts the bytes of a compressed copy', async () => {
    // Both runtimes hand the body over decoded and leave the two headers as they were sent.
    const { client, sent } = world({
      [PAGE]: ok('text', { 'content-length': '900', 'content-encoding': 'gzip' }),
      [`${PAGE}2`]: ok('text', { 'content-length': '4', 'content-encoding': 'identity' }),
    });
    expect((await finish(client.text({ url: PAGE }, scope()))).value?.body).toBe('text');
    expect((await finish(client.text({ url: `${PAGE}2` }, scope()))).value?.body).toBe('text');
    expect(sent).toHaveLength(2);
  });
});

describe('a host that asks for fewer requests', () => {
  const later = (ms: number) => new Date(START + ms).toUTCString();

  it.each<[string, number, Record<string, string>, number]>([
    ['429, in seconds', 429, { 'retry-after': '7' }, 7000],
    ['429, as a date', 429, { 'retry-after': later(7000) }, 7000],
    ['503, in seconds', 503, { 'retry-after': ' 7 ' }, 7000],
    ['429, for the longest pause', 429, { 'retry-after': '30' }, 30_000],
    ['429, until a time that has passed', 429, { 'retry-after': later(-5000) }, 0],
    // What isn't a number of seconds or an HTTP date says nothing, and nor does a status that isn't a refusal.
    ['503, in another form', 503, { 'retry-after': '2026-12-24T12:00:07Z' }, 1000],
    ['503, with part of a second', 503, { 'retry-after': '7.5' }, 1000],
    ['500, in seconds', 500, { 'retry-after': '7' }, 1000],
  ])('is asked again when it says so: %s', async (_, code, headers, wait) => {
    const { client, sent } = world({ [PAGE]: inTurn(status(code, headers), ok()) });
    const { value, ms } = await finish(client.text({ url: PAGE }, scope()));
    expect(value?.body).toBe('text');
    expect(ms).toBe(wait);
    expect(sent).toEqual(['/page@0', `/page@${wait}`]);
  });

  it('is asked nothing by anyone until then, and no other host has to wait', async () => {
    const { client, sent } = world({
      [PAGE]: inTurn(status(429, { 'retry-after': '7' }), ok()),
      [`${PUBLISHER}/b`]: ok('b'),
      [`${OTHER}/c`]: ok('c'),
    });
    const calls = [client.text({ url: PAGE }, scope())];
    await pass(2000);
    calls.push(client.text({ url: `${PUBLISHER}/b` }, scope()));
    calls.push(client.text({ url: `${OTHER}/c` }, scope()));
    // This one can't wait so long, and is told at once.
    const short = await finish(client.text({ url: `${PUBLISHER}/b` }, scope({ ms: 4000 })));
    expect(short.ms).toBe(0);
    expect(short.error).toEqual(failure({ retryAt: '2026-12-24T12:00:07.000Z' }));
    await finish(Promise.all(calls));
    expect(sent.slice(0, 2)).toEqual(['/page@0', `${OTHER}/c@2000`]);
    expect(sent.slice(2).sort()).toEqual(['/b@7000', '/page@7000']);
  });

  it.each(LANES)(
    'for longer than 30 seconds is closed until then to the %s lane',
    async (priority) => {
      const { client, sent } = world({
        [PAGE]: inTurn(status(429, { 'retry-after': '31' }), ok()),
      });
      const closed = failure({ retryAt: '2026-12-24T12:00:31.000Z' });
      const first = await finish(client.text({ url: PAGE }, scope({ priority })));
      expect(first).toEqual({ ms: 0, error: closed });
      await pass(30_999);
      expect((await finish(client.text({ url: PAGE }, scope({ priority })))).error).toEqual(closed);
      expect(sent).toHaveLength(1);
      await pass(1);
      expect((await finish(client.text({ url: PAGE }, scope({ priority })))).value?.body).toBe(
        'text',
      );
    },
  );

  it.each<[string, Record<string, string>]>([
    ['no time', {}],
    ['a time in another form', { 'retry-after': '2026-12-24T12:00:07Z' }],
    ['part of a second', { 'retry-after': '7.5' }],
  ])('with a 429 that gives %s is closed for a minute, without another try', async (_, headers) => {
    const { client, sent } = world({
      [PAGE]: inTurn(status(429, headers), ok()),
      [`${PUBLISHER}/b`]: ok('b'),
    });
    const closed = failure({ retryAt: '2026-12-24T12:01:00.000Z' });
    const first = await finish(client.text({ url: PAGE }, scope({ priority: 'fill' })));
    expect(first).toEqual({ ms: 0, error: closed });
    await pass(59_999);
    expect((await finish(client.text({ url: `${PUBLISHER}/b` }, scope()))).error).toEqual(closed);
    expect(sent).toEqual(['/page@0']);
    await pass(1);
    expect((await finish(client.text({ url: PAGE }, scope()))).value?.body).toBe('text');
  });

  it('is asked again after a day, whatever it said', async () => {
    const { client } = world({ [PAGE]: status(503, { 'retry-after': '99999999999' }) });
    const { error } = await finish(client.text({ url: PAGE }, scope()));
    expect(error).toEqual(failure({ retryAt: '2026-12-25T12:00:00.000Z' }));
  });

  it('is heard where its status is expected, which says nothing of the document then', async () => {
    const { client, sent } = world({
      [PAGE]: inTurn(status(429, { 'retry-after': '3' }), status(503)),
    });
    const { value } = await finish(client.text({ url: PAGE, expect: [429, 503] }, scope()));
    expect(value).toEqual({ state: 'status', status: 503 });
    expect(sent).toEqual(['/page@0', '/page@3000']);
  });
});

describe('the GitHub API', () => {
  const RESET = START / 1000 + 600;
  const spent = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': `${RESET}` };
  const closed = failure({ retryAt: '2026-12-24T12:10:00.000Z' }, 'api.github.com');

  it('is closed by an answer that says it was the last, to those who wait and to those who come', async () => {
    const { client, sent } = world({ [`${API}/last`]: ok('last', spent), [`${API}/b`]: ok('b') });
    const open = Array.from({ length: 4 }, () => client.text({ url: `${API}/last` }, scope()));
    const waiting = LANES.map((priority) => client.text({ url: `${API}/b` }, scope({ priority })));
    const ended = await Promise.all([...open, ...waiting].map(finish));
    expect(ended.slice(0, 4).map(({ value }) => value?.body)).toEqual([
      'last',
      'last',
      'last',
      'last',
    ]);
    expect(ended.slice(4)).toEqual([
      { ms: 0, error: closed },
      { ms: 0, error: closed },
    ]);
    await pass(599_999);
    expect((await finish(client.text({ url: `${API}/b` }, scope()))).error).toEqual(closed);
    expect(sent).toHaveLength(4);
    await pass(1);
    expect((await finish(client.text({ url: `${API}/b` }, scope()))).value?.body).toBe('b');
  });

  it.each([403, 429])('is not asked again when it refuses with %i', async (code) => {
    const { client, sent } = world({ [`${API}/a`]: status(code, spent) });
    const asked = { url: `${API}/a`, expect: [code] };
    expect(await finish(client.text(asked, scope()))).toEqual({ ms: 0, error: closed });
    expect(sent).toHaveLength(1);
  });

  it('is asked again after a burst, when it says how long to wait', async () => {
    const { client, sent } = world({
      [`${API}/a`]: inTurn(status(403, { 'retry-after': '5' }), ok()),
    });
    expect(await finish(client.text({ url: `${API}/a` }, scope()))).toMatchObject({ ms: 5000 });
    expect(sent).toHaveLength(2);
  });

  it('can forbid something without a word on requests', async () => {
    const { client, sent } = world({ [`${API}/a`]: status(403) });
    const { error } = await finish(client.text({ url: `${API}/a` }, scope()));
    expect(error).toEqual(failure({ status: 403, retryable: false }, 'api.github.com'));
    expect(sent).toHaveLength(1);
  });

  it('alone is read so', async () => {
    const { client, sent } = world({
      [PAGE]: inTurn(ok('one', spent), status(403, { ...spent, 'retry-after': '5' })),
    });
    expect((await finish(client.text({ url: PAGE }, scope()))).value?.body).toBe('one');
    const { error } = await finish(client.text({ url: PAGE }, scope()));
    expect(error).toEqual(failure({ status: 403, retryable: false }));
    expect(sent).toHaveLength(2);
  });
});

describe('when a closed host opens', () => {
  it.each<[string, number, string]>([
    ['a time within a minute, as the next one', 600.001, '2026-12-24 12:11 UTC'],
    ['a full minute, as itself', 600, '2026-12-24 12:10 UTC'],
    ['a time in the last minute of the day', DAY / 2000 - 1, '2026-12-25 00:00 UTC'],
  ])('is told to the minute: %s', async (_, seconds, expected) => {
    const reset = `${START / 1000 + seconds}`;
    const { client } = world({
      [`${API}/a`]: status(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }),
    });
    const { error } = await finish(client.text({ url: `${API}/a` }, scope()));
    expect(quotaEndsAt(error)).toBe(expected);
  });

  it('is not told of any other failure', async () => {
    const { client } = world({ [PAGE]: status(404) });
    const { error } = await finish(client.text({ url: PAGE }, scope()));
    expect(error).toBeInstanceOf(McpError);
    for (const other of [error, new Error('gone'), undefined]) {
      expect(quotaEndsAt(other)).toBeUndefined();
    }
  });
});

describe('the token', () => {
  it('goes to the API alone, along a redirect within it, and nowhere from another host', async () => {
    const { client, headers, http } = world(
      {
        [`${API}/a`]: moved('/b'),
        [`${API}/b`]: moved(`${OTHER}/c`),
        [`${OTHER}/c`]: moved(`${API}/d`),
        [`${API}/d`]: moved('/e'),
        [`${API}/e`]: ok('e'),
        [PAGE]: ok(),
      },
      { githubToken: TOKEN },
    );
    await finish(client.text({ url: `${API}/a` }, scope()));
    await finish(client.text({ url: PAGE }, scope()));
    const all = http.calls.map(({ request }, i) => [request.url, headers(i).authorization]);
    expect(all).toEqual([
      [`${API}/a`, 'Bearer test-only'],
      [`${API}/b`, 'Bearer test-only'],
      [`${OTHER}/c`, undefined],
      [`${API}/d`, undefined],
      [`${API}/e`, undefined],
      [PAGE, undefined],
    ]);
  });

  it('is absent when there is none, and is never told', async () => {
    const without = world({ [`${API}/a`]: ok() });
    await finish(without.client.text({ url: `${API}/a` }, scope()));
    expect(without.headers(0)).not.toHaveProperty('authorization');

    const { client, headers } = world({ [`${API}/a`]: status(500) }, { githubToken: TOKEN });
    const { error } = await finish(client.text({ url: `${API}/a` }, scope()));
    expect(headers(2).authorization).toBe('Bearer test-only');
    expect(logged.length).toBeGreaterThan(0);
    expect(`${textOf(error)}${logged.map(({ text }) => text)}`).not.toContain(TOKEN);
  });
});

describe('a redirect', () => {
  it.each([301, 302, 303, 307, 308])(
    'is followed after %i, and the last address is given',
    async (code) => {
      const { client, http } = world({
        [PAGE]: moved('../b/?x=1#part', code),
        [`${PUBLISHER}/b/?x=1`]: moved(`${OTHER}/c`, code),
        [`${OTHER}/c`]: ok('c', { etag: '"c"' }),
      });
      const { value } = await finish(client.text({ url: PAGE }, scope()));
      expect(value).toMatchObject({ body: 'c', url: `${OTHER}/c`, stamp: { etag: '"c"' } });
      expect(http.calls).toHaveLength(3);
    },
  );

  it('is asked without what is known of the first address', async () => {
    const { client, headers } = world({ [PAGE]: moved('/b'), [`${PUBLISHER}/b`]: status(304) });
    const have = {
      etag: '"1"',
      lastModified: 'Thu, 02 Feb 2023 20:19:20 GMT',
      readAt: '2026-01-01T00:00:00.000Z',
    };
    const { error } = await finish(client.text({ url: PAGE, have }, scope()));
    expect(headers(0)).toMatchObject({ 'if-none-match': '"1"' });
    expect(Object.keys(headers(1))).toEqual(['user-agent']);
    // Nobody asked whether that one changed.
    expect(error).toEqual(failure({ status: 304, retryable: false }));
  });

  it('from https to http stays with https', async () => {
    const { client } = world({
      [PAGE]: moved('http://publisher.example.com/b'),
      [`${PUBLISHER}/b`]: ok('b'),
    });
    const { value } = await finish(client.text({ url: PAGE }, scope()));
    expect(value?.url).toBe(`${PUBLISHER}/b`);
  });

  it.each<[string, string]>([
    ['another host', 'https://elsewhere.example.com/page'],
    ['a host whose name begins like a known one', 'https://publisher.example.com.example.net/page'],
    ['a known name with a user before another host', 'https://publisher.example.com@example.net/'],
    ['another port', 'https://publisher.example.com:8443/page'],
    ['this machine', 'http://127.0.0.1/page'],
  ])('to %s is a failure', async (_, location) => {
    const { client, sent } = world({ [PAGE]: moved(location) });
    const { error } = await finish(client.text({ url: PAGE }, scope()));
    expect(error).toEqual(failure({ retryable: false }));
    expect(error).toHaveProperty(
      'message',
      `publisher.example.com redirects /page to ${new URL(location).host}, which this server does not read from.`,
    );
    expect(sent).toHaveLength(1);
  });

  it.each(['mailto:someone', 'https://', 'http://['])('to %j is a failure', async (location) => {
    const { client, sent } = world({ [PAGE]: moved(location) });
    const { error } = await finish(client.text({ url: PAGE }, scope()));
    expect(error).toEqual(failure({ retryable: false }));
    expect(error).toHaveProperty('message', expect.stringContaining("isn't a web address"));
    expect(sent).toHaveLength(1);
  });

  it('that names no address is a failure', async () => {
    const { client } = world({ [PAGE]: status(302) });
    const { error } = await finish(client.text({ url: PAGE }, scope()));
    expect(error).toEqual(failure({ status: 302, retryable: false }));
  });

  it('is followed five times, and no sixth', async () => {
    const step = (n: number) => `${PUBLISHER}/${n}`;
    const steps = Object.fromEntries(
      Array.from({ length: 6 }, (_, i) => [step(i), moved(step(i + 1))]),
    );
    const five = world({ ...steps, [step(6)]: ok('end') });
    expect((await finish(five.client.text({ url: step(1) }, scope()))).value?.body).toBe('end');
    expect(five.sent).toHaveLength(6);
    const six = world({ ...steps, [step(6)]: ok('end') });
    const { error } = await finish(six.client.text({ url: step(0) }, scope()));
    expect(error).toEqual(failure({ retryable: false }));
    expect(six.sent).toHaveLength(6);
  });

  it('to a path the host keeps from crawlers is followed for a caller alone', async () => {
    const answers = { [PAGE]: moved('/private/b'), [`${PUBLISHER}/private/b`]: ok('b') };
    const { client, sent } = world(answers);
    const fill = await finish(client.text({ url: PAGE }, scope({ priority: 'fill' })));
    expect(fill.error).toEqual(failure({ retryable: false }));
    expect(sent).toEqual(['/page@0']);
    const call = await finish(client.text({ url: PAGE }, scope()));
    expect(call.value?.body).toBe('b');
  });

  it('takes a turn of its own', async () => {
    const { client, sent } = world({ [PAGE]: moved('/b'), [`${PUBLISHER}/b`]: ok('b') });
    await finish(client.text({ url: PAGE }, scope({ priority: 'fill' })));
    expect(sent).toEqual(['/page@0', '/b@10000']);
  });
});

describe('the pace of the two lanes', () => {
  it('lets a call go ahead of the fill requests that wait', async () => {
    const address = (name: string) => `${PUBLISHER}/${name}`;
    const names = ['f1', 'f2', 'f3', 'a', 'b'];
    const { client, sent } = world(Object.fromEntries(names.map((name) => [address(name), ok()])));
    const ask = (name: string, priority: CallScope['priority']) =>
      client.text({ url: address(name) }, scope({ priority }));
    const calls = ['f1', 'f2', 'f3'].map((name) => ask(name, 'fill'));
    await pass(3000);
    calls.push(ask('a', 'call'), ask('b', 'call'));
    await finish(Promise.all(calls));
    expect(sent).toEqual(['/f1@0', '/a@3000', '/b@3000', '/f2@13000', '/f3@23000']);
  });

  it('refuses a fill request for a path the host keeps from crawlers, and sends nothing', async () => {
    const { client, sent } = world({
      [`${PUBLISHER}/private/a`]: ok(),
      [`${PUBLISHER}/b?draft=1`]: ok(),
    });
    for (const path of ['/private/a', '/b?draft=1']) {
      const asked = { url: PUBLISHER + path };
      const { error, ms } = await finish(client.text(asked, scope({ priority: 'fill' })));
      expect(error).toEqual(failure({ retryable: false }));
      expect(ms).toBe(0);
      expect(sent).toEqual([]);
    }
    // Nothing was asked, so there is nothing to log.
    expect(logged).toEqual([]);
    expect(
      (await finish(client.text({ url: `${PUBLISHER}/b?draft=1` }, scope()))).value?.body,
    ).toBe('text');
  });

  it.each(LANES)(
    'asks nothing of a host that is not in the table, in the %s lane',
    async (priority) => {
      const { client, http } = world({});
      const { error } = await finish(
        client.text({ url: 'https://elsewhere.example.com/a' }, scope({ priority })),
      );
      expect(error).toEqual(failure({ retryable: false }, 'elsewhere.example.com'));
      expect(http.calls).toEqual([]);
    },
  );
});

/** The client's own table. Nothing is sent in any of these but through the fake `fetch`. */
describe('the publishers’ table', () => {
  it.each<[string, boolean]>([
    ['https://www.rfc-editor.org/rfc/rfc9110.txt', true],
    ['https://www.rfc-editor.org/rfc/rerendered/rfc9110.html', false],
    ['https://datatracker.ietf.org/doc/pdf/rfc9110', false],
    ['https://www.w3.org/TR/webauthn-3/', true],
    ['https://www.w3.org/TR/?status=rec', false],
    ['https://www.w3.org/2001/06/a,b', false],
    ['https://fetch.spec.whatwg.org/', true],
    ['https://fetch.spec.whatwg.org/commit-snapshots/abc/', false],
    ['https://html.spec.whatwg.org/review-drafts/2026-01/', false],
    ['https://csrc.nist.gov/publications/sp800', true],
    ['https://csrc.nist.gov/publications/search?a=1', false],
    ['https://csrc.nist.gov/pubs?x=1&keywords=a', false],
    ['https://www.oasis-open.org/committees/x/repository/temporary', false],
    ['https://www.oasis-open.org/committees/x/download.php', true],
    ['https://www.oasis-open.org/committees/download.php/1/a.pdf', false],
    ['https://www.oasis-open.org/a?b=1&replytocom=2', false],
  ])('lets the fill read %s: %s', async (url, isAllowed) => {
    const { client, http } = world({ [url]: ok() }, { hasOwnTable: true });
    const { error } = await finish(client.text({ url }, scope({ priority: 'fill' })));
    if (isAllowed) expect(error).toBeUndefined();
    else expect(error).toEqual(failure({ retryable: false }, new URL(url).host));
    expect(http.calls).toHaveLength(isAllowed ? 1 : 0);
    // A caller may read them all.
    expect((await finish(client.text({ url }, scope()))).value?.body).toBe('text');
  });

  it.each<[string, number]>([
    ['https://csrc.nist.gov', 10_000],
    ['https://262.ecma-international.org', 10_000],
    ['https://402.ecma-international.org', 10_000],
    ['https://www.oasis-open.org', 5000],
    ['https://www.w3.org', 3000],
    ['https://docs.oasis-open.org', 500],
    ['https://www.rfc-editor.org', 500],
  ])('has the crawl delay of %s: %i ms', async (origin, delay) => {
    const { client, sent } = world({ [`${origin}/a`]: ok() }, { hasOwnTable: true });
    const calls = [1, 2].map(() =>
      client.text({ url: `${origin}/a` }, scope({ priority: 'fill' })),
    );
    await finish(Promise.all(calls));
    expect(sent).toEqual([`${origin}/a@0`, `${origin}/a@${delay}`]);
  });

  it.each([
    'https://spec.whatwg.org/',
    'https://a.b.spec.whatwg.org/',
    'http://www.rfc-editor.org/',
    'https://rfc-editor.org/',
    'https://www.rfc-editor.org.example.com/',
  ])('has no %s', async (url) => {
    const { client, http } = world({}, { hasOwnTable: true });
    expect((await finish(client.text({ url }, scope()))).error).toEqual(
      failure({ retryable: false }, new URL(url).host),
    );
    expect(http.calls).toEqual([]);
  });

  it('has one host that takes the token', async () => {
    const github = 'https://raw.githubusercontent.com/a';
    const codeload = 'https://codeload.github.com/a';
    const { client, headers } = world(
      { [github]: ok(), [`${API}/a`]: ok(), [codeload]: ok() },
      { hasOwnTable: true, githubToken: TOKEN },
    );
    await finish(client.text({ url: github }, scope()));
    await finish(client.text({ url: `${API}/a` }, scope()));
    expect(headers(0)).not.toHaveProperty('authorization');
    expect(headers(1)).toHaveProperty('authorization');
    await finish(client.bytes({ url: codeload }, scope()));
    expect(headers(2)).not.toHaveProperty('authorization');
  });
});

describe('the time a request has', () => {
  it('is 20 seconds to the end of its body, though something comes all the time', async () => {
    const slow = pieces(Array.from({ length: 50 }, () => ['x', 1000]).flat(), 'close');
    const { client, sent } = world({ [PAGE]: slow });
    const { error, ms } = await finish(client.text({ url: PAGE }, scope({ ms: 120_000 })));
    expect(sent).toEqual(['/page@0', '/page@21000', '/page@43000']);
    expect(ms).toBe(63_000);
    expect(error).toEqual(failure());
    expect(error).toHaveProperty(
      'message',
      'publisher.example.com did not finish sending /page within 20 seconds.',
    );
  });

  it('is enough for one that ends just before', async () => {
    const { client, sent } = world({ [PAGE]: pieces(['a', 19_999, 'b'], 'close') });
    expect((await finish(client.text({ url: PAGE }, scope()))).value?.body).toBe('ab');
    expect(sent).toHaveLength(1);
  });

  it.each(LANES)(
    'is none when the call has none left, and nothing is sent in the %s lane',
    async (priority) => {
      const { client, sent } = world({ [PAGE]: ok() });
      const timedOut = AbortSignal.abort(new DOMException('Time is up.', 'TimeoutError'));
      for (const spent of [scope({ ms: 0, priority }), scope({ priority, signal: timedOut })]) {
        const { error, ms } = await finish(client.text({ url: PAGE }, spent));
        expect(ms).toBe(0);
        expect(error).toEqual(failure());
        expect(error).toHaveProperty(
          'message',
          'The time ran out before /page could be requested from publisher.example.com.',
        );
      }
      expect(sent).toEqual([]);
      expect(logged).toEqual([]);
    },
  );

  it('ends in the queue when the call’s does, and nothing is sent', async () => {
    const { client, sent } = world({ [PAGE]: silent, [`${PUBLISHER}/b`]: ok('b') });
    const open = Array.from({ length: 4 }, () => client.text({ url: PAGE }, scope()));
    for (const call of open) call.catch(() => {});
    await settle();
    const { error, ms } = await finish(client.text({ url: `${PUBLISHER}/b` }, scope({ ms: 3000 })));
    expect(ms).toBe(3000);
    expect(error).toHaveProperty(
      'message',
      'The time ran out before /b could be requested from publisher.example.com.',
    );
    expect(sent).toHaveLength(4);
  });

  it('ends with the call’s while the host is silent', async () => {
    const { client, sent } = world({ [PAGE]: silent });
    const { error, ms } = await finish(client.text({ url: PAGE }, scope({ ms: 5000 })));
    expect(ms).toBe(5000);
    expect(error).toEqual(failure());
    expect(error).toHaveProperty(
      'message',
      'publisher.example.com did not send /page in the time that was left.',
    );
    expect(sent).toHaveLength(1);
  });

  it('is not waited for when no other try could end within it', async () => {
    const { client, sent } = world({ [PAGE]: status(503) });
    const { error, ms } = await finish(client.text({ url: PAGE }, scope({ ms: 999 })));
    expect(ms).toBe(0);
    expect(error).toEqual(failure({ status: 503 }));
    expect(sent).toHaveLength(1);
  });

  it.each<[string, Answer, { at: number; data: Record<string, unknown>; requests: number }]>([
    [
      'names a wait that is longer than that',
      status(429, { 'retry-after': '10' }),
      { at: 0, data: { status: 429, retryAfter: 10 }, requests: 1 },
    ],
    [
      'names a wait, and then is silent',
      inTurn(status(429, { 'retry-after': '2' }), silent),
      { at: 5000, data: { status: 429, retryAfter: 2 }, requests: 2 },
    ],
  ])('that runs out after a 429 leaves the 429 to tell: the host %s', async (_, answer, end) => {
    const { client, sent } = world({ [PAGE]: answer });
    const { error, ms } = await finish(client.text({ url: PAGE }, scope({ ms: 5000 })));
    expect(ms).toBe(end.at);
    expect(error).toEqual(failure(end.data));
    expect(sent).toHaveLength(end.requests);
  });
});

describe('a body over the limit', () => {
  const MB = 1_000_000;
  /** Sends pieces of a megabyte for as long as it is asked to, and counts them. */
  const endless = (count: number, headers: Record<string, string> = {}) => {
    const read = { pieces: 0 };
    const answer: Answer = () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            if (read.pieces === count) return controller.close();
            read.pieces += 1;
            controller.enqueue(new Uint8Array(MB));
          },
        }),
        { headers },
      );
    return { answer, read };
  };

  it.each<[string, Answer, unknown]>([
    ['of the limit', ok('12345'), { state: 'ok', body: '12345' }],
    ['of the limit, and says so', ok('12345', { 'content-length': '5' }), { state: 'ok' }],
    ['one longer', ok('123456'), { state: 'too_large' }],
    ['one longer, and says so', ok('123456', { 'content-length': '6' }), { state: 'too_large' }],
  ])('is not read when that was given: a body %s', async (_, answer, expected) => {
    const { client, sent } = world({ [PAGE]: answer });
    const { value } = await finish(client.text({ url: PAGE, maxBytes: 5 }, scope()));
    expect(value).toMatchObject(expected as object);
    expect(sent).toHaveLength(1);
  });

  it('is left alone from its first byte when its length says so, and else where it passes the limit', async () => {
    const told = endless(100, { 'content-length': `${100 * MB}` });
    const untold = endless(100);
    const { client } = world({ [PAGE]: told.answer, [FILE]: untold.answer });
    const limit = { maxBytes: 5 * MB };
    expect((await finish(client.bytes({ url: PAGE, ...limit }, scope()))).value).toEqual({
      state: 'too_large',
    });
    // A stream makes one piece before anyone reads it.
    expect(told.read.pieces).toBeLessThanOrEqual(1);
    expect((await finish(client.bytes({ url: FILE, ...limit }, scope()))).value).toEqual({
      state: 'too_large',
    });
    expect(untold.read.pieces).toBeLessThanOrEqual(7);
  });

  it('is a failure at 32 MB when none was given, and is not asked for again', async () => {
    const { client, sent } = world({
      [PAGE]: endless(32).answer,
      [FILE]: endless(33).answer,
      [`${PUBLISHER}/told`]: ok('x', { 'content-length': `${32 * MB + 1}` }),
    });
    expect((await finish(client.bytes({ url: PAGE }, scope()))).value?.body).toHaveLength(32 * MB);
    for (const url of [FILE, `${PUBLISHER}/told`]) {
      const { error } = await finish(client.bytes({ url }, scope()));
      expect(error).toEqual(failure({ retryable: false }));
      expect(error).toHaveProperty(
        'message',
        `${new URL(url).pathname} on publisher.example.com is larger than 32 MB.`,
      );
    }
    expect(sent).toHaveLength(3);
  });
});

describe('a download', () => {
  const WHOLE = 'The whole file.';
  const ETAG = '"v1"';
  const LENGTH = `${WHOLE.length}`;
  const file = { url: FILE, download: true };
  /** The first eight bytes, and then the connection breaks. */
  const half = (
    headers: Record<string, string> = { etag: ETAG },
    end: 'broken' | 'silent' = 'broken',
  ) => pieces([WHOLE.slice(0, 8)], end, { 'content-length': LENGTH, ...headers });
  const rest = (headers: Record<string, string> = {}) =>
    pieces(
      [WHOLE.slice(8)],
      'close',
      {
        etag: ETAG,
        'content-range': `bytes 8-14/${LENGTH}`,
        'content-length': '7',
        ...headers,
      },
      206,
    );
  const whole = (body = WHOLE, etag = ETAG) =>
    ok(body, { etag, 'content-length': `${body.length}` });

  it('is asked for as it is, and goes on where it broke off', async () => {
    const { client, headers, sent } = world({ [FILE]: inTurn(half(), rest()) });
    const { value } = await finish(client.bytes(file, scope()));
    expect(value).toMatchObject({ state: 'ok', stamp: { etag: ETAG }, url: FILE });
    expect(new TextDecoder().decode(value?.body)).toBe(WHOLE);
    expect(headers(0)).toMatchObject({ 'accept-encoding': 'identity' });
    expect(headers(0)).not.toHaveProperty('range');
    expect(headers(1)).toMatchObject({ range: 'bytes=8-', 'if-range': ETAG });
    expect(sent).toHaveLength(2);
  });

  it('begins again when the host sends the whole file, which may be another one', async () => {
    const { client, sent } = world({ [FILE]: inTurn(half(), whole('Another file.', '"v2"')) });
    const { value } = await finish(client.text(file, scope()));
    expect(value).toMatchObject({ body: 'Another file.', stamp: { etag: '"v2"' } });
    expect(sent).toHaveLength(2);
  });

  it.each<[string, Answer]>([
    ['another file', rest({ etag: '"v2"' })],
    [
      'a file without its validator',
      pieces([WHOLE.slice(8)], 'close', { 'content-range': `bytes 8-14/${LENGTH}` }, 206),
    ],
    ['another place', rest({ 'content-range': `bytes 7-14/${LENGTH}` })],
    ['another length', rest({ 'content-range': 'bytes 8-14/16' })],
    ['no place', rest({ 'content-range': 'none' })],
    ['a compressed piece', rest({ 'content-encoding': 'gzip' })],
    ['no such range', status(416)],
  ])('is never joined to what is not the rest of it: %s', async (_, other) => {
    const { client, headers, sent } = world({ [FILE]: inTurn(half(), other, whole()) });
    const { value } = await finish(client.text(file, scope()));
    expect(value?.body).toBe(WHOLE);
    expect(sent).toHaveLength(3);
    // The third begins at the first byte.
    expect(headers(1)).toHaveProperty('range');
    expect(headers(2)).not.toHaveProperty('range');
  });

  it('says that the file changed when it never comes to its end', async () => {
    const { client } = world({ [FILE]: inTurn(half(), rest(), half(), status(416)) });
    await finish(client.text(file, scope()));
    const { error } = await finish(client.text(file, scope({ ms: 1500 })));
    expect(error).toHaveProperty(
      'message',
      'publisher.example.com changed /file.pdf while it was being downloaded.',
    );
  });

  it('keeps what it has through an answer of another kind', async () => {
    const { client, headers } = world({ [FILE]: inTurn(half(), status(503), rest()) });
    expect((await finish(client.text(file, scope()))).value?.body).toBe(WHOLE);
    expect(headers(2)).toMatchObject({ range: 'bytes=8-' });
  });

  it('goes on at the address it was redirected to', async () => {
    const { client, http } = world({
      [FILE]: moved(`${OTHER}/f`),
      [`${OTHER}/f`]: inTurn(half(), rest()),
    });
    const { value } = await finish(client.text(file, scope()));
    expect(value).toMatchObject({ body: WHOLE, url: `${OTHER}/f` });
    expect(http.calls.map(({ request }) => request.url)).toEqual([
      FILE,
      `${OTHER}/f`,
      `${OTHER}/f`,
    ]);
  });

  const CHANGED = 'Thu, 24 Dec 2026 11:59:00 GMT';
  const AT = 'Thu, 24 Dec 2026 12:00:00 GMT';
  it.each<[string, Record<string, string>, string | undefined]>([
    ['a date of a minute ago', { 'last-modified': CHANGED, date: AT }, CHANGED],
    [
      'a date of less than a minute ago',
      { 'last-modified': 'Thu, 24 Dec 2026 11:59:01 GMT', date: AT },
      undefined,
    ],
    ['a date alone', { 'last-modified': CHANGED }, undefined],
    [
      'a weak tag, whatever the date',
      { etag: 'W/"v1"', 'last-modified': CHANGED, date: AT },
      undefined,
    ],
    ['a tag of a host without ranges', { etag: ETAG, 'accept-ranges': 'none' }, undefined],
    ['a tag of a compressed copy', { etag: ETAG, 'content-encoding': 'gzip' }, undefined],
    ['nothing', {}, undefined],
  ])('goes on only with proof that the file is the same: %s', async (_, given, proof) => {
    const { client, headers, sent } = world({
      [FILE]: inTurn(
        half(given),
        proof === undefined
          ? whole()
          : pieces([WHOLE.slice(8)], 'close', { ...given, 'content-range': 'bytes 8-14/*' }, 206),
      ),
    });
    const { value } = await finish(client.text(file, scope()));
    expect(value?.body).toBe(WHOLE);
    expect(headers(1)['if-range']).toBe(proof);
    expect('range' in headers(1)).toBe(proof !== undefined);
    expect(sent).toHaveLength(2);
  });

  it('is not joined to a file of another date, whatever was asked', async () => {
    const other = { 'last-modified': AT, 'content-range': `bytes 8-14/${LENGTH}` };
    const { client, headers } = world({
      [FILE]: inTurn(
        half({ 'last-modified': CHANGED, date: AT }),
        pieces([WHOLE.slice(8)], 'close', other, 206),
        whole(),
      ),
    });
    expect((await finish(client.text(file, scope()))).value?.body).toBe(WHOLE);
    expect(headers(1)).toMatchObject({ 'if-range': CHANGED });
    expect(headers(2)).not.toHaveProperty('range');
  });

  it('is what goes on, and no other request', async () => {
    const { client, headers } = world({ [FILE]: inTurn(half(), whole()) });
    expect((await finish(client.text({ url: FILE }, scope()))).value?.body).toBe(WHOLE);
    expect(headers(1)).not.toHaveProperty('range');
    expect(headers(1)).not.toHaveProperty('accept-encoding');
  });

  it('has all the time of the call for its first byte and for a slow body', async () => {
    const slow = pieces(['The whole', 19_000, ' file', 19_000, '.'], 'close', { etag: ETAG });
    const late: Answer = async (request, nth) => {
      await new Promise((go) => setTimeout(go, 30_000));
      return slow(request, nth);
    };
    const { client, sent } = world({ [FILE]: late });
    const { value, ms } = await finish(client.text(file, scope({ ms: 120_000 })));
    expect(value?.body).toBe(WHOLE);
    expect(ms).toBe(68_000);
    expect(sent).toHaveLength(1);
  });

  it('that goes silent for 20 seconds is taken up again, where that is possible', async () => {
    const { client, sent } = world({ [FILE]: inTurn(half({ etag: ETAG }, 'silent'), rest()) });
    expect((await finish(client.text(file, scope()))).value?.body).toBe(WHOLE);
    expect(sent).toEqual(['/file.pdf@0', '/file.pdf@21000']);

    const { client: other, sent: once } = world({ [FILE]: half({}, 'silent') });
    const { error, ms } = await finish(other.text(file, scope({ ms: 60_000 })));
    expect(ms).toBe(60_000);
    expect(error).toEqual(failure());
    expect(once).toHaveLength(1);
  });

  it('says how it went silent when it did so each time', async () => {
    const { client } = world({ [FILE]: inTurn(half({ etag: ETAG }, 'silent'), silent) });
    const { error, ms } = await finish(client.text(file, scope()));
    expect(ms).toBe(45_000);
    expect(error).toHaveProperty(
      'message',
      'publisher.example.com stopped part-way through /file.pdf and sent nothing more for 20 seconds.',
    );
  });
});

describe('a call that is given up', () => {
  const upstream = () =>
    new McpError(JsonRpcErrorCode.ServiceUnavailable, 'The caller’s own.', {
      reason: 'source_unavailable',
      host: 'publisher.example.com',
    });

  /** How far the request had come, what the host does, and how many requests it saw. */
  const STAGES: [string, Answer, { requests: number; wait: number }][] = [
    ['waits for the first byte', silent, { requests: 1, wait: 0 }],
    ['is in the middle of the body', pieces(['some'], 'silent'), { requests: 1, wait: 0 }],
    ['waits before another try', status(503), { requests: 1, wait: 500 }],
    [
      'waits as long as the host said',
      status(429, { 'retry-after': '9' }),
      { requests: 1, wait: 500 },
    ],
  ];
  it.each(
    LANES.flatMap((priority) =>
      STAGES.flatMap(([stage, answer, how]) =>
        [new Error('gone'), upstream()].map((reason) => ({
          priority,
          stage,
          answer,
          reason,
          ...how,
        })),
      ),
    ),
  )(
    'ends at once with its own reason, and no other try: $priority, $stage, $reason.message',
    async ({ answer, priority, reason, requests, wait }) => {
      const { client, http } = world({ [PAGE]: answer });
      const caller = new AbortController();
      const call = client.text({ url: PAGE }, scope({ priority, signal: caller.signal }));
      call.catch(() => {});
      await pass(wait);
      expect(http.calls).toHaveLength(requests);
      caller.abort(reason);
      const { error, ms } = await finish(call);
      expect(error).toBe(reason);
      expect(ms).toBe(0);
      expect(http.calls[0]?.request.signal.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
      await pass(60_000);
      expect(http.calls).toHaveLength(requests);
      // It is no failure of the publisher.
      expect(logged.filter(({ level }) => level === 'warning')).toEqual([]);
    },
  );

  it.each(LANES)(
    'is never sent when it still waits for its turn in the %s lane',
    async (priority) => {
      const { client, sent } = world({ [PAGE]: silent, [`${PUBLISHER}/b`]: ok('b') });
      const others = new AbortController();
      const open = Array.from({ length: 4 }, () =>
        client.text({ url: PAGE }, scope({ signal: others.signal })),
      );
      for (const call of open) call.catch(() => {});
      const caller = new AbortController();
      const waiting = client.text(
        { url: `${PUBLISHER}/b` },
        scope({ priority, signal: caller.signal }),
      );
      waiting.catch(() => {});
      await settle();
      const reason = upstream();
      caller.abort(reason);
      expect(await finish(waiting)).toEqual({ ms: 0, error: reason });
      others.abort(new Error('gone'));
      await pass(30_000);
      expect(sent).toEqual(['/page@0', '/page@0', '/page@0', '/page@0']);
    },
  );

  it('was never made when it was given up before', async () => {
    const { client, sent } = world({ [PAGE]: ok() });
    const reason = upstream();
    const call = client.text({ url: PAGE }, scope({ signal: AbortSignal.abort(reason) }));
    expect((await finish(call)).error).toBe(reason);
    expect(sent).toEqual([]);
  });

  it('leaves nothing on a signal that goes on, however it ended', async () => {
    const { client } = world({ [PAGE]: inTurn(ok(), status(404), status(503), ok()) });
    const { signal } = new AbortController();
    const added = vi.spyOn(signal, 'addEventListener');
    const removed = vi.spyOn(signal, 'removeEventListener');
    for (let calls = 0; calls < 3; calls += 1) {
      await finish(client.text({ url: PAGE }, scope({ signal })));
    }
    expect(added.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(removed.mock.calls.map(([, listener]) => listener)).toEqual(
      added.mock.calls.map(([, listener]) => listener),
    );
  });
});

describe('the end of the client', () => {
  it('ends every call, and leaves no timer and sends nothing after it', async () => {
    const { client, sent } = world({
      [PAGE]: silent,
      [`${PUBLISHER}/b`]: ok('b'),
      [`${OTHER}/busy`]: status(503),
      [`${OTHER}/body`]: pieces(['some'], 'silent'),
    });
    const urls = [
      ...Array.from({ length: 4 }, () => PAGE),
      `${PUBLISHER}/b`,
      `${OTHER}/busy`,
      `${OTHER}/body`,
    ];
    const calls = urls.map((url) => client.text({ url }, scope()));
    calls.push(client.text({ url: `${PUBLISHER}/b` }, scope({ priority: 'fill' })));
    for (const call of calls) call.catch(() => {});
    await pass(100);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    client.close();
    const stopped = expect.objectContaining({
      code: JsonRpcErrorCode.RequestCancelled,
      message: 'The server is stopping.',
    });
    const ended = await Promise.all(calls.map(finish));
    expect(ended).toHaveLength(8);
    expect(ended).toEqual(calls.map(() => ({ ms: 0, error: stopped })));
    expect(vi.getTimerCount()).toBe(0);

    expect(await finish(client.text({ url: PAGE }, scope()))).toEqual({ ms: 0, error: stopped });
    await pass(60_000);
    expect(sent).toHaveLength(6);
  });
});

it('sends nothing after a time in which the process was too busy to hear of its end', async () => {
  const { client, sent } = world({ [PAGE]: ok() });
  const ask = () => client.text({ url: PAGE }, scope({ ms: 2000 }));
  await finish(Promise.all([ask(), ask(), ask(), ask()]));
  const fifth = ask();
  fifth.catch(() => {});
  await settle();
  expect(sent).toHaveLength(4);
  // It is past the deadline, and the timers are only heard now, the one of its turn first.
  vi.setSystemTime(START + DAY);
  const { error } = await finish(fifth);
  expect(error).toEqual(failure());
  expect(sent).toHaveLength(4);
});
