/**
 * @fileoverview The two MCP lists read through the server's own HTTP client, with GitHub's limits as it states them: 60 requests an hour, and a pause after a burst. The headers are those GitHub sent on 2026-12-24. What the client does with each header by itself is in `../http/host-client.test.ts`.
 * @module tests/services/sources/mcp.limits
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import { createFetchMock } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { PacedHostClient } from '../../../src/services/http/host-client.js';
import { mcpAdapter } from '../../../src/services/sources/mcp.js';
import type { ListLoad, SourceIo } from '../../../src/services/sources/source-adapter.js';
import type { FakePage } from '../../helpers/fake-hosts.js';
import {
  DPOP,
  extensions,
  head,
  MAIN,
  NAVIGATION,
  OVERVIEW,
  PROPOSALS,
  site,
  WORKLOAD,
} from '../../helpers/mcp-repository.js';

const START = Date.parse('2026-12-24T05:25:11.000Z');
/** `x-ratelimit-reset` of that answer. */
const RESET = 1_798_091_651;
const RESET_AT = '2026-12-24T05:54:11.000Z';
const API = 'https://api.github.com/';
const TOKEN = 'test-only';

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
});

const quota = (remaining: number) => ({
  'x-ratelimit-limit': '60',
  'x-ratelimit-remaining': `${remaining}`,
  'x-ratelimit-used': `${60 - remaining}`,
  'x-ratelimit-resource': 'core',
  'x-ratelimit-reset': `${RESET}`,
});
/** What GitHub says to a request over the limit. */
const refused = (headers: Record<string, string>) =>
  Response.json({ message: 'API rate limit exceeded' }, { status: 403, headers });

/** An answer for the nth request to the API, or undefined for the page itself with 50 requests left. */
type Limits = (nth: number) => Response | undefined;

/** The client over hosts with these pages, and what was sent. */
function world(pages: Record<string, FakePage>, limits: Limits = () => undefined, token?: string) {
  const sent: { headers: Record<string, string>; url: string }[] = [];
  let asked = 0;
  const http = createFetchMock(
    Object.entries(pages).map(([url, { body = '', contentType = '', etag, status = 200 }]) => ({
      match: url,
      respond: (request: Request) => {
        sent.push({ url, headers: Object.fromEntries(request.headers) });
        const isApi = url.startsWith(API);
        if (isApi) asked += 1;
        const limited = isApi ? limits(asked) : undefined;
        if (limited && limited.status !== 200) return limited;
        // A 304 can't have a body, not even an empty one.
        const sentBody = typeof body === 'string' ? body : body.slice().buffer;
        return new Response(status === 304 ? null : sentBody, {
          status,
          headers: {
            'content-type': contentType,
            ...(etag !== undefined && { etag }),
            ...(isApi && quota(50)),
            ...(limited && Object.fromEntries(limited.headers)),
          },
        });
      },
    })),
  );
  http.install();
  const client = new PacedHostClient({ version: '9.9.9', githubToken: token });
  onTestFinished(() => {
    client.close();
    http.restore();
    expect(http.calls.filter(({ route }) => !route).map(({ request }) => request.url)).toEqual([]);
  });
  const io: SourceIo = {
    http: client,
    priority: 'call',
    signal: new AbortController().signal,
    deadlineAt: START + 45_000,
  };
  return { io, sent, toApi: () => sent.filter(({ url }) => url.startsWith(API)) };
}

/** Moves the clock until a list has been read or has failed, and tells after how many milliseconds. */
async function end(list: Promise<ListLoad>) {
  const from = Date.now();
  let outcome: PromiseSettledResult<ListLoad> | undefined;
  void Promise.allSettled([list]).then(([settled]) => {
    outcome = settled;
  });
  for (let turns = 0; !outcome && turns < 2000; turns += 1) {
    await nextTurn();
    if (turns % 20 === 19) await vi.advanceTimersByTimeAsync(100);
  }
  if (!outcome) throw new Error('The list was still being read after ten seconds.');
  return { outcome, ms: Date.now() - from };
}
const failed = (data: Record<string, unknown>) => ({
  status: 'rejected',
  reason: { code: -32000, data: { reason: 'source_unavailable', ...data } },
});

describe('what goes to GitHub', () => {
  it('is the token to its API and to no other host, and the form of a commit', async () => {
    const { io, sent } = world({ ...site(), ...extensions() }, undefined, TOKEN);
    const lists = [
      mcpAdapter.loadList('mcp', undefined, io),
      mcpAdapter.loadList('mcp-extensions', undefined, io),
    ];
    for (const list of lists) {
      expect((await end(list)).outcome).toMatchObject({
        status: 'fulfilled',
        value: { state: 'loaded' },
      });
    }
    const withToken = sent.filter(({ headers }) => headers.authorization !== undefined);
    expect(new Set(withToken.map(({ headers }) => headers.authorization))).toEqual(
      new Set([`Bearer ${TOKEN}`]),
    );
    expect(new Set(withToken.map(({ url }) => url))).toEqual(
      new Set([head(), ...Object.keys(extensions()).filter((url) => url.startsWith(API))]),
    );
    expect(withToken).toHaveLength(7);
    const others = sent.filter(({ headers }) => headers.authorization === undefined);
    expect(new Set(others.map(({ url }) => url))).toEqual(
      new Set([NAVIGATION, PROPOSALS, OVERVIEW, DPOP, WORKLOAD]),
    );
    const accepted = sent.find(({ url }) => url === head())?.headers.accept;
    expect(accepted).toBe('application/vnd.github.sha');
  });

  it('is the stored commit, and an answer of 304 leaves the list as it is', async () => {
    const etag = `"${MAIN}"`;
    const { io, sent } = world({ [head()]: { status: 304, etag } });
    const have = { etag, readAt: '2026-12-23T00:00:00.000Z' };
    const { outcome } = await end(mcpAdapter.loadList('mcp', have, io));
    expect(outcome).toMatchObject({
      status: 'fulfilled',
      value: { state: 'unchanged', stamp: { etag } },
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.headers).toMatchObject({ 'if-none-match': etag });
    expect(sent[0]?.headers).not.toHaveProperty('authorization');
  });
});

describe('the limit of an hour', () => {
  it('that ends in the middle of a list fails it, with the time at which it is lifted', async () => {
    // The third answer says that none is left, and GitHub refuses the next.
    const { io, toApi } = world(extensions(), (nth) =>
      nth <= 3 ? new Response(null, { headers: quota(3 - nth) }) : refused(quota(0)),
    );
    const { outcome } = await end(mcpAdapter.loadList('mcp-extensions', undefined, io));
    expect(outcome).toMatchObject(failed({ retryAt: RESET_AT }));
    // Four can be under way at once, and the last two are never sent.
    const sent = toApi().length;
    expect(sent).toBeGreaterThanOrEqual(3);
    expect(sent).toBeLessThanOrEqual(4);

    // Until then no list asks the API again, and the host of the files still answers.
    const { outcome: second } = await end(mcpAdapter.loadList('mcp', undefined, io));
    expect(second).toMatchObject(failed({ retryAt: RESET_AT }));
    expect(toApi()).toHaveLength(sent);
    const text = await io.http.text({ url: OVERVIEW }, io);
    expect(text.body).toContain('# MCP Extensions');
  });

  it('is over at that time', async () => {
    let isSpent = true;
    const { io, toApi } = world(site(), () => (isSpent ? refused(quota(0)) : undefined));
    const { outcome } = await end(mcpAdapter.loadList('mcp', undefined, io));
    expect(outcome).toMatchObject(failed({ retryAt: RESET_AT }));
    expect(toApi()).toHaveLength(1);
    isSpent = false;
    vi.setSystemTime(RESET * 1000);
    const later = { ...io, deadlineAt: Date.now() + 45_000 };
    const { outcome: second } = await end(mcpAdapter.loadList('mcp', undefined, later));
    expect(second).toMatchObject({ status: 'fulfilled', value: { state: 'loaded' } });
    expect(toApi()).toHaveLength(2);
  });
});

describe('a refusal while requests are left', () => {
  it.each([403, 429])('with %s and a short pause is asked again after it', async (status) => {
    const { io, toApi } = world(site(), (nth) =>
      nth === 1
        ? new Response('slow down', { status, headers: { ...quota(41), 'retry-after': '3' } })
        : undefined,
    );
    const { ms, outcome } = await end(mcpAdapter.loadList('mcp', undefined, io));
    expect(outcome).toMatchObject({ status: 'fulfilled', value: { state: 'loaded' } });
    expect(toApi()).toHaveLength(2);
    expect(ms).toBeGreaterThanOrEqual(3000);
  });

  it.each([403, 429])('with %s and a long pause fails with its end', async (status) => {
    const { io, toApi } = world(
      site(),
      () => new Response('', { status, headers: { ...quota(41), 'retry-after': '60' } }),
    );
    const { outcome } = await end(mcpAdapter.loadList('mcp', undefined, io));
    expect(outcome).toMatchObject(failed({ retryAt: '2026-12-24T05:26:11.000Z' }));
    expect(toApi()).toHaveLength(1);
  });

  it('with nothing about a limit fails at once, and says no time', async () => {
    const { io, toApi } = world(site(), () => refused(quota(41)));
    const { outcome } = await end(mcpAdapter.loadList('mcp', undefined, io));
    expect(outcome).toMatchObject(failed({ status: 403 }));
    if (outcome.status !== 'rejected') throw new Error('The list was read.');
    expect(outcome.reason.data).not.toHaveProperty('retryAt');
    expect(toApi()).toHaveLength(1);
    // It is about that one address, so the next request is sent.
    await end(mcpAdapter.loadList('mcp', undefined, io));
    expect(toApi()).toHaveLength(2);
  });
});
