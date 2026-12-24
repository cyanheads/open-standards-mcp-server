/**
 * @fileoverview The client over real connections to servers on the loopback address: what a runtime's own `fetch` makes of compressed, cut, stalled, and oversized bodies, what goes over the wire, and that a call which ends early closes its connection.
 *
 * The timers are the test's, so that no pause and no time limit takes real time. The sockets are not.
 * @module tests/integration/host-client
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { logger } from '@cyanheads/mcp-ts-core/utils';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { type HostRule, PacedHostClient } from '../../src/services/http/host-client.js';
import type { CallScope } from '../../src/services/sources/source-adapter.js';

const LANES = ['call', 'fill'] as const;
const LIMIT_MS = 20_000;
const TEXT = 'All that the file holds. '.repeat(4000);

/** Set to false where a test is about the pause itself. */
let skipsPauses: boolean;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
  skipsPauses = true;
  // `withRetry` says that it is about to wait, and then does, for 2.5 seconds at most. Node's `fetch` has timers of its own among these.
  vi.spyOn(logger, 'debug').mockImplementation((message) => {
    if (skipsPauses && message.startsWith('Retry ')) {
      setImmediate(() => vi.advanceTimersByTime(2500));
    }
  });
  vi.spyOn(logger, 'warning').mockImplementation(() => {});
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
});

/** Waits for something that a socket brings about. The runner's own time limit ends a wait for what never comes. */
async function until(isSo: () => boolean): Promise<void> {
  while (!isSo()) await nextTurn();
}

interface Seen {
  headers: IncomingMessage['headers'];
  /** Whether the client closed the connection before the answer had ended. */
  isCut: boolean;
  url: string;
}

/** A server on a port of its own, and every request it saw. */
async function serve(
  answer: (response: ServerResponse, nth: number, request: IncomingMessage) => void,
  rule: Partial<HostRule> = {},
) {
  const seen: Seen[] = [];
  let open = 0;
  let mostOpen = 0;
  const server = createServer((request, response) => {
    const one: Seen = { headers: request.headers, isCut: false, url: request.url ?? '' };
    seen.push(one);
    open += 1;
    mostOpen = Math.max(mostOpen, open);
    response.on('error', () => {});
    response.on('close', () => {
      open -= 1;
      one.isCut = !response.writableFinished;
    });
    answer(response, seen.length, request);
  });
  await new Promise<void>((listening) => {
    server.listen(0, '127.0.0.1', listening);
  });
  const stop = () =>
    new Promise<void>((stopped) => {
      server.close(() => stopped());
      server.closeAllConnections();
    });
  onTestFinished(stop);
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The server has no port.');
  const origin = `http://127.0.0.1:${address.port}`;
  return {
    host: `127.0.0.1:${address.port}`,
    rule: { origin, crawlDelayMs: 0, ...rule },
    seen,
    stop,
    url: `${origin}/page?key=hidden`,
    mostOpen: () => mostOpen,
  };
}

function clientOf(...servers: { rule: HostRule }[]): PacedHostClient {
  const client = new PacedHostClient({
    version: '9.9.9',
    githubToken: 'test-only',
    hosts: servers.map(({ rule }) => rule),
  });
  onTestFinished(() => client.close());
  return client;
}

const scope = ({
  ms = 45_000,
  priority = 'call',
  signal = new AbortController().signal,
}: {
  ms?: number;
  priority?: CallScope['priority'];
  signal?: AbortSignal;
} = {}): CallScope => ({ deadlineAt: Date.now() + ms, priority, signal });

const failure = (host: string, data: Record<string, unknown> = {}) =>
  expect.objectContaining({
    code: JsonRpcErrorCode.ServiceUnavailable,
    data: { reason: 'source_unavailable', host, ...data },
  });

/** Sends the head and the first bytes of a longer body, and leaves it there. */
function begin(response: ServerResponse, headers: Record<string, string> = {}): void {
  response.writeHead(200, { 'content-length': `${TEXT.length}`, ...headers });
  response.write(TEXT.slice(0, 1000));
}

/** Resolves when a download that can be resumed has read its first bytes. The client sets the limit on silence after the head of the answer, and anew after each piece. */
function firstBytes(): Promise<void> {
  const { mock } = vi.spyOn(globalThis, 'setTimeout');
  const limits = () => mock.calls.filter(([, ms]) => ms === LIMIT_MS).length;
  const before = limits();
  return until(() => limits() >= before + 2);
}

describe('a body', () => {
  it.each<[string, Record<string, string>, Buffer]>([
    ['gzip', { 'content-encoding': 'gzip' }, gzipSync(TEXT)],
    ['brotli', { 'content-encoding': 'br' }, brotliCompressSync(TEXT)],
    ['nothing', {}, Buffer.from(TEXT)],
  ])('comes back whole, once, when it was sent with %s', async (_, headers, body) => {
    const server = await serve((response) => {
      response.writeHead(200, { ...headers, 'content-length': `${body.length}` });
      response.end(body);
    });
    const { body: read } = await clientOf(server).bytes({ url: server.url }, scope());
    expect(new TextDecoder().decode(read)).toBe(TEXT);
    // A PDF reader takes the buffer over, so there is nothing else in it.
    expect(read.buffer.byteLength).toBe(TEXT.length);
    expect(server.seen).toHaveLength(1);
  });

  it.each<[string, (response: ServerResponse) => void]>([
    ['with its length', (response) => begin(response)],
    [
      'in chunks',
      (response) => {
        response.writeHead(200);
        response.write(TEXT.slice(0, 1000));
      },
    ],
    [
      'compressed',
      (response) => {
        const body = gzipSync(TEXT);
        response.writeHead(200, {
          'content-encoding': 'gzip',
          'content-length': `${body.length}`,
        });
        response.write(body.subarray(0, 100));
      },
    ],
  ])('that breaks off is asked for again, and three times at most: sent %s', async (_, start) => {
    const breakOff = (response: ServerResponse) => {
      start(response);
      setImmediate(() => response.destroy());
    };
    const server = await serve((response, nth) => {
      if (nth === 3) response.end(TEXT);
      else breakOff(response);
    });
    const { body } = await clientOf(server).text({ url: server.url }, scope());
    expect(body).toBe(TEXT);
    expect(server.seen).toHaveLength(3);

    const broken = await serve(breakOff);
    const call = clientOf(broken).text({ url: broken.url }, scope());
    const error = await call.catch((thrown: unknown) => thrown);
    expect(error).toEqual(failure(broken.host));
    expect(broken.seen).toHaveLength(3);
    // Bun's own error has the whole address in it.
    const all = error instanceof McpError ? `${error.stack}${String(error.cause)}` : '';
    expect(all).toContain('/page');
    expect(all).not.toContain('hidden');
  });

  it('that stops coming is left after 20 seconds, with its connection, and asked for again', async () => {
    const server = await serve((response, nth) => {
      if (nth === 1) begin(response);
      else response.end('second');
    });
    const call = clientOf(server).text({ url: server.url }, scope());
    await until(() => server.seen.length === 1);
    vi.advanceTimersByTime(LIMIT_MS - 1);
    await nextTurn();
    expect(server.seen).toEqual([expect.objectContaining({ isCut: false })]);
    vi.advanceTimersByTime(1);
    expect((await call).body).toBe('second');
    await until(() => server.seen[0]?.isCut === true);
    expect(server.seen).toHaveLength(2);
  });

  it.each<[string, Record<string, string>]>([
    ['its length says so', { 'content-length': '5000000' }],
    ['it turns out to be', {}],
  ])('that is too large is left with its connection when %s', async (_, headers) => {
    const server = await serve((response) => {
      response.writeHead(200, headers);
      response.write('x'.repeat(3000));
    });
    const answer = await clientOf(server).bytes({ url: server.url, maxBytes: 2999 }, scope());
    expect(answer).toEqual({ state: 'too_large' });
    await until(() => server.seen[0]?.isCut === true);
    expect(server.seen).toHaveLength(1);
  });

  it('of an answer that is a status here is not read', async () => {
    const server = await serve((response) => {
      response.writeHead(404);
      response.write('A page that never ends.');
    });
    const answer = await clientOf(server).text({ url: server.url, expect: [404] }, scope());
    expect(answer).toEqual({ state: 'status', status: 404 });
    await until(() => server.seen[0]?.isCut === true);
  });
});

it('asks conditionally, and is told in a word that nothing changed', async () => {
  const have = {
    etag: 'W/"1"',
    lastModified: 'Thu, 02 Feb 2023 20:19:20 GMT',
    readAt: '2026-01-01T00:00:00.000Z',
  };
  const server = await serve((response, _nth, { headers }) => {
    const isSame =
      headers['if-none-match'] === have.etag && headers['if-modified-since'] === have.lastModified;
    response.writeHead(isSame ? 304 : 200, { etag: have.etag });
    response.end();
  });
  const client = clientOf(server);
  expect(await client.text({ url: server.url, have }, scope())).toMatchObject({
    state: 'unchanged',
    stamp: { etag: have.etag, lastModified: have.lastModified },
  });
  expect(await client.text({ url: server.url }, scope())).toMatchObject({ state: 'ok', body: '' });
  expect(server.seen).toHaveLength(2);
});

describe('a download that breaks off', () => {
  const ranged = (response: ServerResponse, request: IncomingMessage, etag: string) => {
    const from = Number(/^bytes=(\d+)-$/.exec(request.headers.range ?? '')?.[1]);
    response.writeHead(206, {
      etag,
      'content-length': `${TEXT.length - from}`,
      'content-range': `bytes ${from}-${TEXT.length - 1}/${TEXT.length}`,
    });
    response.end(TEXT.slice(from));
  };

  it('goes on from the byte it had, uncompressed', async () => {
    const server = await serve((response, nth, request) => {
      if (nth === 2) return ranged(response, request, '"v1"');
      begin(response, { etag: '"v1"' });
      firstBytes().then(() => response.destroy());
    });
    const { body, stamp } = await clientOf(server).text(
      { url: server.url, download: true },
      scope(),
    );
    expect(body).toBe(TEXT);
    expect(stamp.etag).toBe('"v1"');
    expect(server.seen).toHaveLength(2);
    expect(server.seen[1]?.headers).toMatchObject({ range: 'bytes=1000-', 'if-range': '"v1"' });
    for (const { headers } of server.seen) {
      expect(headers['accept-encoding']).toMatch(/^identity(?:, identity)?$/);
    }
  });

  it('begins again when the whole file comes back, or the rest of another', async () => {
    const server = await serve((response, nth, request) => {
      if (nth === 2) return ranged(response, request, '"v2"');
      if (nth === 3 || nth === 5) {
        response.writeHead(200, { etag: '"v2"' });
        return response.end('The second edition.');
      }
      begin(response, { etag: '"v1"' });
      firstBytes().then(() => response.destroy());
    });
    const client = clientOf(server);
    for (const requests of [3, 5]) {
      vi.advanceTimersByTime(5000);
      const answer = await client.text({ url: server.url, download: true }, scope());
      expect(answer).toMatchObject({ body: 'The second edition.', stamp: { etag: '"v2"' } });
      expect(server.seen).toHaveLength(requests);
    }
    expect(server.seen.map(({ headers }) => headers.range)).toEqual([
      undefined,
      'bytes=1000-',
      undefined,
      undefined,
      'bytes=1000-',
    ]);
  });

  it('goes on after 20 seconds of silence too, over another connection', async () => {
    const server = await serve((response, nth, request) => {
      if (nth === 2) return ranged(response, request, '"v1"');
      begin(response, { etag: '"v1"' });
      firstBytes().then(() => vi.advanceTimersByTime(LIMIT_MS));
    });
    const asked = { url: server.url, download: true };
    expect((await clientOf(server).text(asked, scope())).body).toBe(TEXT);
    await until(() => server.seen[0]?.isCut === true);
    expect(server.seen[1]?.headers.range).toBe('bytes=1000-');
  });
});

describe('a redirect', () => {
  it('goes to a host in the table without the token, and to no other host at all', async () => {
    const other = await serve((response) => response.end('b'));
    const stranger = await serve((response) => response.end('stranger'));
    const targets = [`${other.rule.origin}/b`, `${stranger.rule.origin}/c`];
    const api = await serve(
      (response, nth) => {
        response.writeHead(302, { location: targets[nth - 1] });
        response.end();
      },
      { isGitHubApi: true },
    );
    const client = clientOf(api, other);
    expect(await client.text({ url: api.url }, scope())).toMatchObject({
      body: 'b',
      url: targets[0],
    });
    await expect(client.text({ url: api.url }, scope())).rejects.toEqual(
      failure(api.host, { retryable: false }),
    );
    expect(api.seen.map(({ headers }) => headers.authorization)).toEqual([
      'Bearer test-only',
      'Bearer test-only',
    ]);
    expect(other.seen).toEqual([expect.objectContaining({ url: '/b' })]);
    expect(JSON.stringify(other.seen)).not.toMatch(/test-only|authorization/i);
    expect(stranger.seen).toEqual([]);
  });
});

it('has four connections to a host at most', async () => {
  const waiting: ServerResponse[] = [];
  const server = await serve((response) => {
    waiting.push(response);
  });
  const client = clientOf(server);
  const calls = Array.from({ length: 6 }, () => client.text({ url: server.url }, scope()));
  await until(() => waiting.length === 4);
  // The pace alone would let the others go now.
  vi.advanceTimersByTime(5000);
  for (let turns = 0; turns < 50; turns += 1) await nextTurn();
  expect(server.seen).toHaveLength(4);
  for (const response of waiting) response.end();
  await until(() => waiting.length === 6);
  for (const response of waiting.slice(4)) response.end();
  expect(await Promise.all(calls)).toHaveLength(6);
  expect(server.mostOpen()).toBe(4);
});

it('asks three times where nobody listens, and says so without the query', async () => {
  const server = await serve((response) => response.end());
  await server.stop();
  const error = await clientOf(server)
    .text({ url: server.url }, scope())
    .catch((thrown: unknown) => thrown);
  expect(error).toEqual(failure(server.host));
  expect(error).toHaveProperty(
    'message',
    expect.stringMatching(
      /^Reading \/page from [\d.:]+ failed: (?:ECONNREFUSED|ConnectionRefused)\.$/,
    ),
  );
  const said = vi.mocked(logger.warning).mock.calls;
  expect(said).toHaveLength(1);
  expect(JSON.stringify(said)).toContain('"attempts":3');
  expect(JSON.stringify(said)).not.toContain('hidden');
});

describe.each(LANES)('a call in the %s lane that is given up', (priority) => {
  /** Looks like a failure of the publisher, which would be tried again. */
  const reason = new McpError(JsonRpcErrorCode.ServiceUnavailable, 'The caller’s own.', {
    reason: 'source_unavailable',
  });

  it('closes its connection when it waits for the first byte', async () => {
    const caller = new AbortController();
    const server = await serve(() => caller.abort(reason));
    const asked = scope({ priority, signal: caller.signal });
    await expect(clientOf(server).text({ url: server.url }, asked)).rejects.toBe(reason);
    await until(() => server.seen[0]?.isCut === true);
    expect(server.seen).toHaveLength(1);
  });

  it('closes its connection in the middle of the body', async () => {
    const caller = new AbortController();
    const server = await serve((response) => {
      begin(response, { etag: '"v1"' });
      firstBytes().then(() => caller.abort(reason));
    });
    const asked = scope({ priority, signal: caller.signal });
    const call = clientOf(server).bytes({ url: server.url, download: true }, asked);
    await expect(call).rejects.toBe(reason);
    await until(() => server.seen[0]?.isCut === true);
    expect(server.seen).toHaveLength(1);
  });

  it('sends nothing more when it waits before another try', async () => {
    skipsPauses = false;
    const caller = new AbortController();
    const server = await serve((response) => {
      response.writeHead(503);
      response.end();
    });
    const asked = scope({ priority, signal: caller.signal });
    const call = clientOf(server).text({ url: server.url }, asked);
    call.catch(() => {});
    await until(() => vi.mocked(logger.debug).mock.calls.length > 0);
    caller.abort(reason);
    await expect(call).rejects.toBe(reason);
    for (let turns = 0; turns < 50; turns += 1) await nextTurn();
    expect(server.seen).toHaveLength(1);
  });

  it('sends nothing at all when it waits for its turn', async () => {
    const waiting: ServerResponse[] = [];
    const server = await serve((response) => {
      waiting.push(response);
    });
    const client = clientOf(server);
    const others = Array.from({ length: 4 }, () => client.text({ url: server.url }, scope()));
    const caller = new AbortController();
    const last = client.text(
      { url: `${server.rule.origin}/last` },
      scope({ priority, signal: caller.signal }),
    );
    last.catch(() => {});
    await until(() => waiting.length === 4);
    caller.abort(reason);
    await expect(last).rejects.toBe(reason);
    for (const response of waiting) response.end();
    await Promise.all(others);
    vi.advanceTimersByTime(5000);
    for (let turns = 0; turns < 50; turns += 1) await nextTurn();
    expect(server.seen.map(({ url }) => url)).not.toContain('/last');
    expect(server.seen).toHaveLength(4);
  });
});

it('closes every connection with the client', async () => {
  const silent = await serve(() => {});
  const halfway = await serve((response) => begin(response, { etag: '"v1"' }));
  const client = clientOf(silent, halfway);
  const calls = [
    ...Array.from({ length: 5 }, () => client.text({ url: silent.url }, scope())),
    client.text({ url: halfway.url, download: true }, scope({ priority: 'fill' })),
  ];
  const ended = Promise.allSettled(calls);
  await until(() => silent.seen.length === 4 && halfway.seen.length === 1);
  client.close();
  const stopped = expect.objectContaining({ code: JsonRpcErrorCode.RequestCancelled });
  expect(await ended).toEqual(calls.map(() => ({ status: 'rejected', reason: stopped })));
  await until(() => [...silent.seen, ...halfway.seen].every(({ isCut }) => isCut));
  await expect(client.text({ url: silent.url }, scope())).rejects.toEqual(stopped);
  expect(silent.seen).toHaveLength(4);
});
