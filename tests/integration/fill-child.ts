/**
 * @fileoverview A server of its own over STDIO, with one made-up publisher that reads from the loopback address its parent names. It prints what happens to it, a line each, and its parent waits for those lines. Started by fill-processes.int.test.ts.
 * @module tests/integration/fill-child
 */

import { writeSync } from 'node:fs';
import type { ListedEntry, SourceAdapter } from '../../src/services/sources/source-adapter.js';

const { CLOCK_START, COUNT, CRAWL_DELAY_MS, NAME, ORIGINS = '', PARSE_MS, SPEED } = process.env;
/** Hosts that share the documents evenly. Each one is asked four times a second at most. */
const origins = ORIGINS.split(' ');

/** To the parent, at once: a pipe that is written later can lose what a dying process has said. */
function say(line: string): void {
  try {
    writeSync(2, `@ ${line}\n`);
  } catch {
    // The parent has gone first.
  }
}

/**
 * Makes the hours of this process pass faster, for the lease and the fill: a lease of 60 seconds ends after 6. The framework's and the server's own limits for stopping, 10 seconds and less, stay as they are.
 */
function speedUp(speed: number, since: number): void {
  const { setInterval, setTimeout } = globalThis;
  const now = Date.now;
  /** The HTTP client gives a request 20 seconds, with `setTimeout`. Shortened, that limit cuts off a request a test holds up, and the retry looks like a second read. */
  const REQUEST_LIMIT_MS = 20_000;
  const shortened = (ms = 0) => (ms > 10_000 ? ms / speed : ms);
  Date.now = () => Math.round(since + (now() - since) * speed);
  Object.assign(globalThis, {
    // Node's own HTTP client passes arguments through its timers.
    setInterval: (work: (...given: unknown[]) => void, ms?: number, ...given: unknown[]) =>
      setInterval(() => work(...given), shortened(ms)),
    setTimeout: (work: (...given: unknown[]) => void, ms?: number, ...given: unknown[]) =>
      setTimeout(() => work(...given), ms === REQUEST_LIMIT_MS ? ms : shortened(ms)),
  });
}
if (SPEED !== undefined) speedUp(Number(SPEED), Number(CLOCK_START));

// The services take their timers from the global scope as they are now.
const { createApp } = await import('@cyanheads/mcp-ts-core');
const { logger } = await import('@cyanheads/mcp-ts-core/utils');
const { closeServices, createServices, getServices } = await import(
  '../../src/services/services.js'
);

for (const level of ['info', 'warning', 'error'] as const) {
  logger[level] = (message: string) => say(`${level}: ${message}`);
}

const entries = Array.from({ length: Number(COUNT) }, (_, i): ListedEntry => {
  const id = `RFC${i + 1}`;
  const address = `${origins[i % origins.length]}/doc/${id}`;
  return {
    id,
    aliases: [],
    body: 'ietf',
    indexable: true,
    published: '2020-01-01',
    status: 'Proposed Standard',
    title: `Title of ${id}`,
    url: address,
    textUrl: address,
  };
});

const adapter: SourceAdapter = {
  parserVersion: 1,
  lists: [{ id: 'rfc', bodies: ['ietf'], refreshHours: 24 }],
  async loadList(_id, _have, io) {
    const { stamp } = await io.http.text({ url: `${origins[0]}/list?by=${NAME}` }, io);
    return { state: 'loaded', stamp, entries };
  },
  async read({ entry: { id, url } }, io) {
    const { body, stamp } = await io.http.text({ url: `${url}?by=${NAME}` }, io);
    if (PARSE_MS !== undefined) {
      say(`parses ${id}`);
      const end = performance.now() + Number(PARSE_MS);
      while (performance.now() < end);
    }
    const sections = Array.from({ length: 40 }, (_, i) => ({
      id: `${i + 1}`,
      number: `${i + 1}`,
      heading: `Part ${i + 1}`,
      informative: false,
      level: 1,
      role: 'body' as const,
      url: `${url}#${i + 1}`,
      blocks: [{ kind: 'paragraph' as const, text: `${body} ${i + 1}. `.repeat(20) }],
    }));
    const version = '2020-01-01';
    return {
      state: 'read',
      document: { entryId: id, version, isLatest: true, partial: false, sections, stamp },
    };
  },
};

await createApp({
  name: 'fill-child',
  tools: [],
  async setup(core) {
    const crawlDelayMs = Number(CRAWL_DELAY_MS ?? 0);
    await createServices(core, {
      adapters: [adapter],
      hosts: origins.map((origin) => ({ origin, crawlDelayMs })),
    });
  },
  async teardown() {
    say('stops');
    await closeServices();
    say('closed');
  },
});

let state = '';
setInterval(() => {
  try {
    const now = getServices().fill.state('ietf');
    if (now !== state) say(`is ${now}`);
    state = now;
  } catch {
    // It is closing.
  }
}, 10).unref();
say('ready');
if (process.env.IS_SEARCHED === 'true') {
  const signal = AbortSignal.timeout(20_000);
  const scope = { deadlineAt: Date.now() + 20_000, priority: 'call', signal } as const;
  await getServices()
    .definitions.find({ term: 'word', includeSuperseded: false, limit: 1 }, scope)
    .catch((error: unknown) => say(`search failed: ${error}`));
}
