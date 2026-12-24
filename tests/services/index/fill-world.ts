/**
 * @fileoverview The background fill over its real stores, catalog, and library, with made-up publishers and a clock that a test moves.
 * @module tests/services/index/fill-world
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { logger } from '@cyanheads/mcp-ts-core/utils';
import { onTestFinished, vi } from 'vitest';
import type { BodyId, CatalogEntry } from '../../../src/domain/model.js';
import { CatalogService } from '../../../src/services/catalog/catalog-service.js';
import { entryFacts } from '../../../src/services/catalog/entry-facts.js';
import type { Clock } from '../../../src/services/catalog/shared-loads.js';
import { FillService } from '../../../src/services/index/fill-service.js';
import { LibraryService } from '../../../src/services/library/library-service.js';
import type {
  HostClient,
  ListContent,
  ListedEntry,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from '../../../src/services/sources/source-adapter.js';
import { CatalogStore } from '../../../src/services/store/catalog-store.js';
import { Database } from '../../../src/services/store/database.js';
import { DefinitionStore } from '../../../src/services/store/definition-store.js';
import { DocumentStore } from '../../../src/services/store/document-store.js';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** When every fake clock begins. */
const START = Date.parse('2026-12-24T12:00:00Z');
/** As often as the fill looks around. A step of 60 seconds or more would count as sleep. */
const STEP_MS = 15_000;
/** For hours. What becomes due is then noticed up to 55 seconds late. */
const LONG_STEP_MS = 55_000;
/** Turns of the event loop without a sign of work before a world counts as at rest. No part of the fill lets more than two pass. */
const QUIET_TURNS = 5;
/** For a mistake alone: a test that waits this long has failed. */
const PATIENCE_MS = 20_000;

/** Time that passes only when a test says so. */
export class FakeClock implements Clock {
  /** Every look at the clock and every timer set or cleared, which shows whether anything is going on. */
  uses = 0;
  readonly #timers = new Set<{ at: number; wake: () => void }>();
  #now: number;

  constructor(now = START) {
    this.#now = now;
  }

  get timers(): number {
    return this.#timers.size;
  }

  after(ms: number, wake: () => void): () => void {
    this.uses += 1;
    const timer = { at: this.#now + ms, wake };
    this.#timers.add(timer);
    return () => {
      this.uses += 1;
      this.#timers.delete(timer);
    };
  }

  now(): number {
    this.uses += 1;
    return this.#now;
  }

  /** Sets the clock back. A timer runs for as long as it would have. */
  setBack(ms: number): void {
    this.#now -= ms;
    for (const timer of this.#timers) timer.at -= ms;
  }

  /** All at once, as when the machine has been asleep. */
  jump(ms: number): void {
    this.#now += ms;
    for (const timer of [...this.#timers].sort((a, b) => a.at - b.at)) {
      if (timer.at > this.#now || !this.#timers.delete(timer)) continue;
      timer.wake();
    }
  }
}

/** Holds reads up until the test lets them go on. */
export class Gate {
  /** Why each read that was cut short was, as its own signal said. */
  readonly cut = new Map<string, unknown>();
  readonly #held = new Map<string, PromiseWithResolvers<void>>();

  get held(): string[] {
    return [...this.#held.keys()];
  }

  async wait(id: string, signal: AbortSignal): Promise<undefined> {
    const turn = Promise.withResolvers<void>();
    const onAbort = () => {
      this.cut.set(id, signal.reason);
      turn.reject(signal.reason);
    };
    this.#held.set(id, turn);
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      await turn.promise;
    } finally {
      this.#held.delete(id);
      signal.removeEventListener('abort', onAbort);
    }
    return;
  }

  open(id: string): void {
    this.#turn(id).resolve();
  }

  fail(id: string, error: Error): void {
    this.#turn(id).reject(error);
  }

  #turn(id: string) {
    const turn = this.#held.get(id);
    if (!turn) throw new Error(`${id} isn't held. Held: ${this.held.join(', ')}`);
    return turn;
  }
}

/** Nobody answered. This and the next three are as `PacedHostClient` and the adapters throw them, which read-failure.test.ts proves. */
export const silence = (host: string) =>
  serviceUnavailable(`Reading / from ${host} failed: ECONNREFUSED.`, {
    reason: 'source_unavailable',
    host,
  });

export const refusal = (host: string, status: number, more: Record<string, unknown> = {}) =>
  serviceUnavailable(`${host} answered HTTP ${status}.`, {
    reason: 'source_unavailable',
    host,
    status,
    ...more,
  });

/** The host has said that it takes no more requests for `ms` from the beginning of the test. */
export const closure = (host: string, ms: number) => {
  const retryAt = new Date(START + ms).toISOString();
  return serviceUnavailable(`${host} takes no more requests until ${retryAt}.`, {
    reason: 'source_unavailable',
    host,
    retryAt,
  });
};

export const wrongPage = (id: string) =>
  serviceUnavailable(`The page of ${id} is another one.`, { reason: 'source_unavailable' });

const STATUSES: Partial<Record<BodyId, string>> = {
  ietf: 'Proposed Standard',
  w3c: 'Recommendation',
  whatwg: 'Living Standard',
  nist: 'Final',
  oasis: 'OASIS Standard',
};

/** One row of a publisher's list, on a host of its own unless `more` says otherwise. */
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

/** `RFC1` to `RFC5`: numbered ids. */
export const numbered = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);

export interface FakeList {
  bodies: readonly BodyId[];
  /** What the list has each time it is read. */
  entries?: () => ListedEntry[];
  gives?: readonly ListContent[];
  /** Runs before the list answers. What it throws is the list's failure. */
  load?: (io: SourceIo, id: string) => Promise<void> | void;
  needs?: readonly string[];
  /** Parts, by their ids: `webref/ed/fetch`. */
  parts?: readonly string[];
  refreshHours?: 24 | 168;
}

/** A list of numbered documents of one publisher. */
export const list = (body: BodyId, ids: readonly string[], more: Partial<FakeList> = {}) => ({
  bodies: [body],
  entries: () => ids.map((id) => listed(body, id)),
  ...more,
});

export interface FakePublishers {
  lists: Readonly<Record<string, FakeList>>;
  parserVersion?: number;
  /** Absent: every document has a text. */
  read?: (
    entry: CatalogEntry,
    io: SourceIo,
  ) => Promise<ReadResult | undefined> | ReadResult | undefined;
}

export interface WorldOptions extends FakePublishers {
  clock?: FakeClock;
  folder?: string;
  /** Bytes left on the volume. */
  free?: () => number;
  isOn?: boolean;
  isStarted?: boolean;
}

/** Something a publisher was asked for. `at` is in milliseconds since the publishers were made. */
export interface Asked {
  at: number;
  id: string;
  lane: SourceIo['priority'];
}

/** The whole minutes from each request to the next, which leaves out what a long step adds. */
export const waitsOf = (asked: readonly Asked[]) =>
  asked.slice(1).map(({ at }, i) => Math.floor((at - (asked[i]?.at ?? 0)) / MINUTE));

/** What the server logs during this test: `warning: The index …`. */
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
  const folder = mkdtempSync(join(tmpdir(), 'open-standards-fill-'));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** An adapter for each list, and what they were asked for. */
export function publishers(
  { lists, parserVersion = 1, read }: FakePublishers,
  now: () => number = Date.now,
) {
  const start = now();
  const loads: Asked[] = [];
  const reads: Asked[] = [];
  const note = (id: string, { priority }: SourceIo): Asked => ({
    id,
    at: now() - start,
    lane: priority,
  });
  const adapters = Object.entries(lists).map(
    ([id, { bodies, entries, gives, load, needs, parts, refreshHours = 24 }]): SourceAdapter => ({
      parserVersion,
      lists: [{ id, bodies, refreshHours, ...(gives && { gives }), ...(needs && { needs }) }],
      async loadList(asked, _have, io) {
        loads.push(note(asked, io));
        await load?.(io, asked);
        return {
          state: 'loaded',
          stamp: { readAt: new Date(now()).toISOString() },
          entries: entries?.() ?? [],
          ...(parts && asked === id && { parts: [...parts] }),
        };
      },
      async read({ entry }, io) {
        reads.push(note(entry.id, io));
        return (await read?.(entry, io)) ?? textOf(entry, now());
      },
    }),
  );
  return { adapters, loads, reads };
}

/** A client that no fake adapter uses. */
const noHttp: HostClient = {
  bytes: () => Promise.reject(new Error('A fake adapter sent a request.')),
  json: () => Promise.reject(new Error('A fake adapter sent a request.')),
  text: () => Promise.reject(new Error('A fake adapter sent a request.')),
};

/** Builds the services in the order of `services.ts`, and takes them down again after the test. */
export async function fillWorld(options: WorldOptions) {
  const { clock = new FakeClock(), folder = newFolder(), isOn = true, isStarted = true } = options;
  const start = clock.now();
  const { adapters, loads, reads } = publishers(options, () => clock.now());
  let writes = 0;
  let writing = 0;
  let isAsleep = false;

  const database = await Database.open(folder);
  // Only to see when a transaction is waited for, which can take real time.
  const write = database.write.bind(database);
  database.write = async (work, how) => {
    writes += 1;
    writing += 1;
    try {
      return await write(work, how);
    } finally {
      writing -= 1;
    }
  };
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
  const fill = new FillService({
    adapters,
    catalog,
    // The loop sets no timer but the one it sleeps on.
    clock: {
      now: () => clock.now(),
      after(ms, wake) {
        isAsleep = true;
        const cancel = clock.after(ms, () => {
          isAsleep = false;
          wake();
        });
        return () => {
          isAsleep = false;
          cancel();
        };
      },
    },
    database,
    documents,
    entries,
    folder,
    freeBytes: async () => options.free?.() ?? 1e12,
    isOn,
    library,
  });

  /** Waits until nothing is going on but what a test or the clock holds up. */
  const settle = async (turns = QUIET_TURNS): Promise<void> => {
    const giveUpAt = performance.now() + PATIENCE_MS;
    const signs = () => clock.uses + reads.length + loads.length;
    for (let quiet = 0, seen = signs(); quiet < turns; ) {
      if (performance.now() > giveUpAt) {
        throw new Error(
          `No rest: ${isAsleep ? 'asleep' : 'awake'}, ${writing} writes, ${reads.length} reads, the last of ${reads.at(-1)?.id}.`,
        );
      }
      await nextTurn();
      const isQuiet = signs() === seen && writing === 0 && (isAsleep || !world.isRunning);
      quiet = isQuiet ? quiet + 1 : 0;
      seen = signs();
    }
  };

  let closing: Promise<void> | undefined;
  const world = {
    catalog,
    clock,
    database,
    documents,
    entries,
    fill,
    folder,
    library,
    loads,
    reads,
    settle,
    /** Whether the loop is expected to sleep between two rounds. */
    isRunning: false,

    /** Starts the fill and waits until it has done what it can. */
    async run(): Promise<void> {
      world.isRunning = true;
      fill.start();
      await settle();
    },
    /** Lets time go by, in steps too short to be a sleep. */
    async pass(ms: number, step = ms > HOUR ? LONG_STEP_MS : STEP_MS): Promise<void> {
      const work = () => reads.length + loads.length + writes;
      for (let left = ms; left > 0; left -= step) {
        const before = work();
        clock.jump(Math.min(left, step));
        // A round that starts nothing is over when the loop sleeps again.
        await settle(1);
        if (work() !== before) await settle();
      }
    },
    /** Lets time go by all at once. The fill takes that for a sleep of the machine. */
    async leap(ms: number): Promise<void> {
      clock.jump(ms);
      await settle();
    },
    now: () => clock.now() - start,
    entry(id: string): CatalogEntry {
      const entry = catalog.entry(id);
      if (!entry) throw new Error(`No list has ${id}.`);
      return entry;
    },
    /** What is stored of a document. */
    row(id: string) {
      const stored = entries.byId(id);
      return stored && documents.find(stored.rowid);
    },
    /** Ids of the documents whose text is stored, in order. */
    stored: () =>
      documents
        .indexed()
        .filter(({ document }) => document?.state === 'stored')
        .map(({ id }) => id),
    /** Ids of the documents a failure has been counted against. */
    marked: () =>
      documents
        .indexed()
        .filter(({ document }) => document?.state === 'unreadable' || document?.attempts)
        .map(({ id }) => id),
    /** When a document was asked for, in minutes since the world began. */
    minutes: (id: string) => reads.filter((each) => each.id === id).map(({ at }) => at / MINUTE),
    /** Closes in the order of `closeServices()`. */
    close(): Promise<void> {
      closing ??= (async () => {
        world.isRunning = false;
        await fill.close();
        await library.close();
        await catalog.close();
        if (database.lease.held) await database.lease.release();
        database.close();
      })();
      return closing;
    },
  };
  onTestFinished(() => world.close());
  if (isStarted) await world.run();
  return world;
}

export type FillWorld = Awaited<ReturnType<typeof fillWorld>>;

/** A document of one section, whose version is the entry's. */
export function textOf(
  { id, published, url, version }: CatalogEntry,
  now: number,
  more: Partial<Extract<ReadResult, { state: 'read' }>['document']> = {},
): Extract<ReadResult, { state: 'read' }> {
  return {
    state: 'read',
    document: {
      entryId: id,
      version: version ?? published ?? 'live',
      isLatest: true,
      partial: false,
      stamp: { readAt: new Date(now).toISOString() },
      sections: [
        {
          id: '1',
          number: '1',
          heading: 'Scope',
          informative: false,
          level: 1,
          role: 'body',
          url: `${url}#1`,
          blocks: [{ kind: 'paragraph', text: `The words of ${id}.` }],
        },
      ],
      ...more,
    },
  };
}
