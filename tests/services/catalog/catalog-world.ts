/**
 * @fileoverview The real catalog and library over a real database file, with publishers and a clock that a test moves by hand.
 * @module tests/services/catalog/catalog-world
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { logger } from '@cyanheads/mcp-ts-core/utils';
import { onTestFinished, vi } from 'vitest';
import type {
  BodyId,
  CatalogEntry,
  ParsedDocument,
  ParsedSection,
  SourceStamp,
} from '../../../src/domain/model.js';
import { CatalogService } from '../../../src/services/catalog/catalog-service.js';
import { entryFacts } from '../../../src/services/catalog/entry-facts.js';
import type { Clock } from '../../../src/services/catalog/shared-loads.js';
import { LibraryService } from '../../../src/services/library/library-service.js';
import type {
  CallScope,
  HostClient,
  ListedEntry,
  ListId,
  ListLoad,
  ListSpec,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from '../../../src/services/sources/source-adapter.js';
import { CatalogStore } from '../../../src/services/store/catalog-store.js';
import { Database } from '../../../src/services/store/database.js';
import { DefinitionStore } from '../../../src/services/store/definition-store.js';
import { DocumentStore } from '../../../src/services/store/document-store.js';

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** When every test begins. */
export const START = Date.parse('2026-12-24T12:00:00Z');

/** ISO 8601, `ms` after the beginning. */
export const at = (ms: number) => new Date(START + ms).toISOString();

/** Time that passes only when a test says so. Each load in progress and each caller who waits has one timer, so `timers` counts them. */
export class FakeClock implements Clock {
  #idle: (() => void)[] = [];
  #now = START;
  readonly #timers = new Set<{ at: number; wake: () => void }>();

  get timers(): number {
    return this.#timers.size;
  }

  after(ms: number, wake: () => void): () => void {
    const timer = { at: this.#now + ms, wake };
    this.#timers.add(timer);
    return () => this.#drop(timer);
  }

  now(): number {
    return this.#now;
  }

  /** Lets time go by, and wakes what is due, the earliest first, each at its own time. */
  pass(ms: number): void {
    const end = this.#now + ms;
    for (;;) {
      const [next] = [...this.#timers]
        .filter((timer) => timer.at <= end)
        .sort((a, b) => a.at - b.at);
      if (!next) break;
      this.#now = Math.max(this.#now, next.at);
      this.#drop(next);
      next.wake();
    }
    this.#now = end;
  }

  /** Sets the clock without waking anything, also back. */
  set(now: number): void {
    this.#now = now;
  }

  /** Resolves once no load is in progress and nobody waits for one. */
  idle(): Promise<void> {
    if (this.#timers.size === 0) return Promise.resolve();
    return new Promise((resolve) => this.#idle.push(resolve));
  }

  #drop(timer: { at: number; wake: () => void }): void {
    if (!this.#timers.delete(timer) || this.#timers.size > 0) return;
    for (const resolve of this.#idle.splice(0)) resolve();
  }
}

/** An answer that a publisher owes until the test gives it. Like a real request, it ends with its signal's reason when that fires first. */
export class Owed<T> {
  /** Resolves when it is asked for, for the first time. */
  readonly asked: Promise<void>;
  /** The request's own signal, once it was asked for. */
  signal: AbortSignal | undefined;
  readonly #answer = Promise.withResolvers<T>();
  readonly #asked = Promise.withResolvers<void>();

  constructor() {
    this.asked = this.#asked.promise;
    this.#answer.promise.catch(() => {});
  }

  give(value: T): void {
    this.#answer.resolve(value);
  }

  fail(error: unknown): void {
    this.#answer.reject(error);
  }

  /** What a fake adapter returns. */
  async for(io: Pick<CallScope, 'signal'>): Promise<T> {
    const { signal } = io;
    signal.throwIfAborted();
    this.signal = signal;
    this.#asked.resolve();
    const { promise, reject } = Promise.withResolvers<never>();
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      return await Promise.race([this.#answer.promise, promise]);
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

/** Waits, a turn of the event loop at a time, for something that has no event of its own. */
export async function until(isSo: () => boolean): Promise<void> {
  for (let turns = 0; !isSo(); turns += 1) {
    if (turns === 2000) throw new Error('It never came about.');
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** Whether a promise has settled by the time everything that is due has run. */
export async function isSettled(promise: Promise<unknown>): Promise<boolean> {
  let settled = false;
  const note = () => {
    settled = true;
  };
  promise.then(note, note);
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
  return settled;
}

/** As the adapters and the host client throw it. */
export const silence = (what = 'The host') =>
  serviceUnavailable(`${what} did not answer.`, { reason: 'source_unavailable' });

/** A call's deadline as the server sets it: the signal fires with this reason. */
export const timeout = () => new DOMException('The time is up.', 'TimeoutError');

type Able<T> = T | Promise<T>;

/** What one publisher's adapter does. Every function runs again for every request, so a test counts them in `World.asked`. */
export interface Publisher
  extends Omit<ListSpec, 'refreshHours'>,
    Partial<Pick<SourceAdapter, 'detail' | 'versionAt'>> {
  /** The list, or a part of it, each time it is read. An array is a list read at that moment. */
  load?: (
    io: SourceIo,
    request: { have: SourceStamp | undefined; id: ListId; times: number },
  ) => Able<readonly ListedEntry[] | ListLoad>;
  parserVersion?: number;
  /** A text each time it is read. A document is one read at that moment, whole unless it says otherwise. */
  read?: (request: ReadRequest, io: SourceIo) => Able<ParsedDocument | ReadResult>;
  refreshHours?: 24 | 168;
  statedChanges?: SourceAdapter['statedChanges'];
  versions?: SourceAdapter['versions'];
}

/** A list of one publisher that never changes. */
export const publisher = (
  id: ListId,
  body: BodyId,
  entries: readonly ListedEntry[],
  more: Partial<Publisher> = {},
): Publisher => ({ id, bodies: [body], load: () => entries, ...more });

/** One thing a publisher was asked for. */
export interface Asked {
  at: number;
  io: SourceIo;
  /** Of a document's text. */
  request?: ReadRequest;
  /** `list ietf-rfc`, `page SP1`, `read RFC1`, `read RFC1@07`, `versions X`, `date X 2020-01-01`, `changes X`. */
  what: string;
}

/** What the server logs from now on, `warning: The list …`. */
export function watchLog(): string[] {
  const lines: string[] = [];
  for (const level of ['info', 'warning', 'error'] as const) {
    const spy = vi.spyOn(logger, level).mockImplementation((message: string) => {
      lines.push(`${level}: ${message}`);
    });
    onTestFinished(() => spy.mockRestore());
  }
  return lines;
}

/** A new folder for a database, deleted after the test. */
export function newFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'open-standards-services-'));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** No fake adapter uses it. */
const noHttp: HostClient = {
  bytes: () => Promise.reject(new Error('A fake adapter sent a request.')),
  json: () => Promise.reject(new Error('A fake adapter sent a request.')),
  text: () => Promise.reject(new Error('A fake adapter sent a request.')),
};

function adapterOf(own: Publisher, clock: Clock, asked: Asked[]): SourceAdapter {
  const {
    detail,
    load,
    parserVersion = 1,
    read,
    statedChanges,
    versionAt,
    versions,
    ...rest
  } = own;
  const { bodies, deferred, gives, id, ids, isNamed, needs, refreshHours = 24 } = rest;
  const times = new Map<string, number>();
  const note = (what: string, io: SourceIo, request?: ReadRequest): number => {
    io.signal.throwIfAborted();
    asked.push({ what, io, at: clock.now() - START, ...(request && { request }) });
    const count = (times.get(what) ?? 0) + 1;
    times.set(what, count);
    return count;
  };
  const stamp = () => ({ readAt: new Date(clock.now()).toISOString() });
  return {
    parserVersion,
    lists: [
      {
        id,
        bodies,
        refreshHours,
        ...(deferred && { deferred }),
        ...(gives && { gives }),
        ...(ids && { ids }),
        ...(isNamed !== undefined && { isNamed }),
        ...(needs && { needs }),
      },
    ],
    async loadList(list, have, io) {
      const count = note(`list ${list}`, io);
      const given = (await load?.(io, { id: list, have, times: count })) ?? [];
      if ('state' in given) return given;
      return { state: 'loaded', stamp: stamp(), entries: [...given] };
    },
    ...(detail && {
      detail: async (target, io) => {
        note(`page ${'id' in target ? target.id : target.entry.id}`, io);
        return await detail(target, io);
      },
    }),
    ...(read && {
      read: async (request, io) => {
        const { entry, version } = request;
        note(`read ${entry.id}${version ? `@${version.version}` : ''}`, io, request);
        const given = await read(request, io);
        return 'state' in given ? given : { state: 'read', document: given };
      },
    }),
    ...(statedChanges && {
      statedChanges: async (older, newer, io) => {
        note(`changes ${newer.entryId}`, io);
        return await statedChanges(older, newer, io);
      },
    }),
    ...(versionAt && {
      versionAt: async (entry, date, io) => {
        note(`date ${entry.id} ${date}`, io);
        return await versionAt(entry, date, io);
      },
    }),
    ...(versions && {
      versions: async (entry, io) => {
        note(`versions ${entry.id}`, io);
        return await versions(entry, io);
      },
    }),
  };
}

export interface WorldOptions {
  clock?: FakeClock;
  folder?: string;
}

export type World = Awaited<ReturnType<typeof openWorld>>;

/** One process of the server: its services over the database file in `folder`. They are closed after the test, and a load or a timer that outlives them fails it. */
export async function openWorld(publishers: readonly Publisher[], options: WorldOptions = {}) {
  const { clock = new FakeClock(), folder = newFolder() } = options;
  const requests: Asked[] = [];
  const adapters = publishers.map((each) => adapterOf(each, clock, requests));
  const database = await Database.open(folder);
  if (database.problem) throw new Error(`The database is in memory: ${database.problem}.`);
  const entries = new CatalogStore(database, entryFacts);
  const definitions = new DefinitionStore(database);
  const documents = new DocumentStore(database);
  const catalog = new CatalogService({
    adapters,
    clock,
    database,
    definitions,
    http: noHttp,
    store: entries,
  });
  const library = new LibraryService({
    catalog,
    clock,
    database,
    definitions,
    documents,
    entries,
    http: noHttp,
  });

  let closing: Promise<void> | undefined;
  const world = {
    catalog,
    clock,
    database,
    definitions,
    documents,
    entries,
    folder,
    library,
    requests,
    /** Everything the publishers were asked for, in order. */
    asked: () => requests.map(({ what }) => what),
    /** How often something was asked for. */
    times: (what: string) => requests.filter((each) => each.what === what).length,
    /** The priority of each request for something, as it is by now. */
    lanes: (what: string) =>
      requests.filter((each) => each.what === what).map(({ io }) => io.priority),
    entry(id: string): CatalogEntry {
      const entry = catalog.entry(id);
      if (!entry) throw new Error(`No list has ${id}.`);
      return entry;
    },
    /** The next copy of a list that this process stores. */
    stored: (list: ListId): Promise<void> =>
      new Promise((resolve) => {
        const stop = catalog.onListChange((id) => {
          if (id !== list) return;
          stop();
          resolve();
        });
      }),
    /** In the order of `closeServices()`. */
    close(): Promise<void> {
      closing ??= (async () => {
        await library.close();
        await catalog.close();
        if (database.lease.held) await database.lease.release();
        database.close();
        if (clock.timers > 0) throw new Error(`${clock.timers} timers are left.`);
      })();
      return closing;
    },
  };
  onTestFinished(() => world.close());
  return world;
}

/** A caller: its signal, its deadline, and the way it leaves. */
export interface Caller {
  /** Leaves because it was cancelled, with an error of its own. Returns that error. */
  cancel(): Error;
  /** Its signal fires because its time is up. */
  runOut(): void;
  scope: CallScope;
}

/** A call with 45 seconds from now, unless `ms` says otherwise. */
export function caller(
  clock: Clock,
  { ms = 45 * SECOND, priority = 'call' as CallScope['priority'] } = {},
): Caller {
  const controller = new AbortController();
  return {
    scope: { deadlineAt: clock.now() + ms, priority, signal: controller.signal },
    cancel() {
      const reason = new Error('This caller has left.');
      controller.abort(reason);
      return reason;
    },
    runOut: () => controller.abort(timeout()),
  };
}

const STATUSES: Partial<Record<BodyId, string>> = {
  ietf: 'Proposed Standard',
  w3c: 'Recommendation',
  whatwg: 'Living Standard',
  nist: 'Final',
  oasis: 'OASIS Standard',
  mcp: 'Current',
};

/** One row of a publisher's list. */
export function listed(body: BodyId, id: string, more: Partial<ListedEntry> = {}): ListedEntry {
  const url = `https://${body}.test/${encodeURIComponent(id)}`;
  return {
    id,
    aliases: [],
    body,
    indexable: true,
    published: '2020-01-01',
    status: STATUSES[body] ?? 'Final',
    title: `Title of ${id}`,
    url,
    textUrl: url,
    ...more,
  };
}

/** `RFC1` to `RFC5`: numbered rows. */
export const numbered = (body: BodyId, prefix: string, count: number): ListedEntry[] =>
  Array.from({ length: count }, (_, i) => listed(body, `${prefix}${i + 1}`));

/** A section with one paragraph, on the page of `url`. */
export function section(
  id: string,
  text: string,
  more: Partial<ParsedSection> = {},
): ParsedSection {
  return {
    id,
    number: id,
    heading: `Heading ${id}`,
    informative: false,
    level: id.split('.').length,
    role: 'body',
    url: `https://ietf.test/one#${id}`,
    blocks: [{ kind: 'paragraph', text }],
    ...more,
  };
}

/** A section without a number, as the front matter and the references often are. */
export function unnumbered(
  id: string,
  text: string,
  more: Partial<ParsedSection> = {},
): ParsedSection {
  const { number: _, ...rest } = section(id, text, { level: 1, ...more });
  return rest;
}

/** A document, whole and the latest unless `more` says otherwise. Its version is the entry's. */
export function textOf(
  { id, published, version }: Pick<CatalogEntry, 'id' | 'published' | 'version'>,
  readAt: string,
  more: Partial<ParsedDocument> = {},
): ParsedDocument {
  return {
    entryId: id,
    version: version ?? published ?? 'live',
    isLatest: true,
    partial: false,
    stamp: { readAt },
    sections: [section('1', `The words of ${id}.`)],
    ...more,
  };
}
