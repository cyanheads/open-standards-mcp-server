/**
 * @fileoverview The background fill: it reads every document that belongs in the index, in whichever process holds the lease, and reads it again when it has changed.
 * @module src/services/index/fill-service
 */

import { statfs } from 'node:fs/promises';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { requestCancelled } from '@cyanheads/mcp-ts-core/errors';
import { logger, requestContextService } from '@cyanheads/mcp-ts-core/utils';
import { BODIES } from '../../domain/bodies.js';
import type { BodyId, CatalogEntry } from '../../domain/model.js';
import type { CatalogService } from '../catalog/catalog-service.js';
import { type Clock, SYSTEM_CLOCK } from '../catalog/shared-loads.js';
import { FILL_READ_LIMIT_MS, type LibraryService } from '../library/library-service.js';
import type { SearchFill } from '../search/search-service.js';
import type { ListId, SourceAdapter } from '../sources/source-adapter.js';
import type { CatalogStore, ListChange } from '../store/catalog-store.js';
import { type Database, storeFailure } from '../store/database.js';
import type { DocumentStore, StoredDocument } from '../store/document-store.js';
import { Backoff } from './backoff.js';
import {
  hostOf,
  isDue,
  type Job,
  needsReading,
  priorityOf,
  type Source,
  toJob,
} from './fill-plan.js';
import { Hosts, type Reading } from './hosts.js';
import { ListUpkeep } from './list-upkeep.js';
import { type Blame, blameFor } from './read-failure.js';

/** `waiting`: there is something to read, and it has not begun or has to wait for its publisher. `paused`: the disk is nearly full. `off`: nothing is read in the background. */
export type IndexState = 'waiting' | 'filling' | 'complete' | 'paused' | 'off';

export interface FillServiceOptions {
  adapters: readonly SourceAdapter[];
  catalog: CatalogService;
  clock?: Clock;
  database: Database;
  documents: DocumentStore;
  entries: CatalogStore;
  /** The folder of the database. */
  folder: string;
  /** Bytes that can still be written to the volume of a folder. Absent: what the system says. */
  freeBytes?: (folder: string) => Promise<number>;
  /** `STANDARDS_INDEX`. */
  isOn: boolean;
  library: LibraryService;
}

/** Why the index still lacks a document after a try. */
interface Failure {
  blame: Blame;
  error?: unknown;
  /** For the store and the log. Of a document without a text it is the `why` of its `ReadResult`. */
  why: string;
}

const GONE: Failure = { blame: { on: 'catalog' }, why: 'It has left the catalog.' };

/** How often another process's lease is asked for. It ends 60 seconds after its holder's death, so that another process takes over within 90. */
const LEASE_RECHECK_MS = 30_000;
/** The longest the fill goes without looking around. */
const TICK_MS = 15_000;
/** A gap this long between two looks means that the machine was asleep. */
const SLEPT_MS = 60_000;
/** A minute more than the library gives a read, so that it ends by its own limit. */
const READ_LIMIT_MS = FILL_READ_LIMIT_MS + 60_000;
const TROUBLE_WAITS_MS = [30_000, 60_000, 300_000, 1_800_000, 3_600_000] as const;
const LEAST_FREE_BYTES = 2_000_000_000;
const LISTS_EVERY_MS = 5000;
/** An unchanged plan is made again after this, for texts that have become due. */
const PLAN_EVERY_MS = 3_600_000;
/** While there is work, a changed list waits this long for others that arrive with it. */
const PLAN_APART_MS = 10_000;
/** Entries in one step of making a plan, and rows in one transaction. */
const ROWS_AT_ONCE = 500;
/** How often the queue is searched for documents that a search in another process wanted. */
const WANTED_EVERY_MS = 5000;
const MOST_WANTED = 50;
/** A document outside the index is kept this long after its last use. */
const UNUSED_MS = 30 * 86_400_000;
const TIDY_EVERY_MS = 86_400_000;

/** Without special rights. */
async function freeBytesOf(folder: string): Promise<number> {
  const { bavail, bsize } = await statfs(folder);
  return bavail * bsize;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const context = (additionalContext: Record<string, unknown> = {}) =>
  requestContextService.createRequestContext({ operation: 'fillIndex', additionalContext });

/**
 * Fills the index and keeps it fresh.
 *
 * Several processes share one database, and the fill runs in the one that holds its lease. The others ask for the lease every 30 seconds, and pass on what their searches want through the queue in the database.
 */
export class FillService implements SearchFill {
  readonly #clock: Clock;
  readonly #hosts: Hosts;
  readonly #isOn: boolean;
  /** Documents left to read, by publisher, since the last plan. */
  readonly #left = new Map<BodyId, number>();
  readonly #lists: ListUpkeep;
  readonly #options: FillServiceOptions;
  readonly #sources: ReadonlyMap<ListId, Source>;
  readonly #stop = new AbortController();
  readonly #tasks = new Set<Promise<void>>();
  readonly #troubles: Backoff;
  /** Ids that a search wanted and that aren't in the queue yet. */
  readonly #wanted = new Set<string>();
  readonly #wantedRows: () => readonly StoredDocument[];
  /** Another process holds the lease. */
  #isElsewhere = false;
  /** The machine has been asleep since the loop last made sure of the lease. */
  #hasSlept = false;
  #isHolding = false;
  #isPlanStale = true;
  #isQueueing = false;
  #isShortOfRoom = false;
  #isWoken = false;
  /** When the time was last noted. This and the other times are in epoch milliseconds. */
  #lastPass = 0;
  /** Ends when the fill has stopped. Set once it has started. */
  #life: Promise<void> | undefined;
  #listsAt = 0;
  #plannedAt = 0;
  readonly #stopListening: (() => void) | undefined;
  #tidiedAt = 0;
  /** A failure of the store or a mistake in the code, met by a task. The loop deals with it. */
  #trouble: { error: unknown } | undefined;
  #troubleNoted: string | undefined;
  #waker: (() => void) | undefined;
  #wantedAt = 0;

  constructor(options: FillServiceOptions) {
    const { adapters, catalog, clock = SYSTEM_CLOCK, database, documents, entries } = options;
    this.#clock = clock;
    this.#options = options;
    // A gigabyte of text doesn't belong in memory.
    this.#isOn = options.isOn && database.problem === undefined;
    this.#hosts = new Hosts(clock);
    this.#troubles = new Backoff({ clock, patience: 1, waitsMs: TROUBLE_WAITS_MS });
    this.#sources = new Map(
      adapters.flatMap((adapter) =>
        adapter.lists.map(({ id, refreshHours }) => [
          id,
          { adapter, refreshMs: refreshHours * 3_600_000 },
        ]),
      ),
    );
    this.#lists = new ListUpkeep({
      adapters,
      catalog,
      clock,
      entries,
      onEnd: (list, startedAt, blame) => this.#onListEnd(list, startedAt, blame),
    });
    this.#wantedRows = database.remember(() => documents.wanted(clock.now(), MOST_WANTED));
    this.#stopListening = this.#isOn
      ? catalog.onListChange((_list, change) => this.#onListChange(change))
      : undefined;
  }

  /** Starts the fill, unless it runs already or is turned off. It returns before anything is read. */
  start(): void {
    if (!this.#isOn || this.#life || this.#isStopping) return;
    this.#life = this.#live();
  }

  /** Starts the fill when an earlier process has begun one in this database. */
  resume(): void {
    if (this.#isOn && !this.#life && this.#options.database.lease.wasEverTaken()) this.start();
  }

  /** How the index of a publisher is coming along. */
  state(body: BodyId): IndexState {
    if (!this.#isOn) return 'off';
    if (this.#lists.hasEntriesOf(body) && this.waiting(body) === 0) {
      const row = this.#options.documents.coverage().find((each) => each.body === body);
      if (!row || row.indexed + row.unreadable >= row.documents) return 'complete';
    }
    if (this.#isShortOfRoom) return 'paused';
    if (this.#isElsewhere) return 'filling';
    if (!this.#isHolding || this.#hosts.isOffline) return 'waiting';
    const isWorking =
      this.#isPlanStale || this.#lists.isLoadingEntriesOf(body) || this.#hosts.isWorkingOn(body);
    return isWorking ? 'filling' : 'waiting';
  }

  waiting(body: BodyId): number {
    return this.#options.documents.waiting().get(body) ?? 0;
  }

  want(entries: readonly CatalogEntry[]): void {
    if (!this.#isOn || this.#isStopping) return;
    for (const { id, indexable } of entries) if (indexable) this.#wanted.add(id);
    if (this.#isQueueing || this.#wanted.size === 0) return;
    this.#isQueueing = true;
    this.#run(
      this.#queueWanted().finally(() => {
        this.#isQueueing = false;
      }),
    );
  }

  /** Stops all of it, and waits until every read in progress has been given up. A transaction that has begun ends first. */
  async close(): Promise<void> {
    this.#stopListening?.();
    this.#stop.abort(requestCancelled('The server is stopping.'));
    this.#wake();
    await this.#life;
    await Promise.all(this.#tasks);
  }

  get #isStopping(): boolean {
    return this.#stop.signal.aborted;
  }

  /** From the start to the end of the process: waits for the lease, fills while it has it, and waits out trouble with the store. */
  async #live(): Promise<void> {
    const { lease } = this.#options.database;
    await nextTurn();
    while (!this.#isStopping) {
      try {
        if (await lease.take(this.#stop.signal)) {
          this.#isElsewhere = false;
          await this.#fill();
        }
        // The store has answered, and what this process could not write is the other one's to write now.
        this.#troubles.succeed();
        this.#isElsewhere = true;
        await this.#pause(LEASE_RECHECK_MS);
      } catch (error) {
        if (this.#isStopping) return;
        if (storeFailure(error) === 'lease_lost') continue;
        this.#noteTrouble(error);
        await this.#pause(this.#troubles.waitMs);
      }
    }
  }

  /** Runs for as long as this process holds the lease. */
  async #fill(): Promise<void> {
    const { lease } = this.#options.database;
    const end = new AbortController();
    const signal = AbortSignal.any([this.#stop.signal, end.signal]);
    this.#isHolding = true;
    this.#isPlanStale = true;
    this.#trouble = undefined;
    this.#hasSlept = false;
    this.#lastPass = this.#clock.now();
    try {
      while (!signal.aborted) {
        // Whoever is waiting for this process goes first.
        await nextTurn();
        this.#noteTime();
        // What this process remembers of the lease is as old as its last look.
        if (!(this.#hasSlept ? await lease.take(signal) : lease.held)) return;
        this.#hasSlept = false;
        this.#throwTrouble();
        if (await this.#hasRoom()) await this.#pass(signal);
        await this.#sleep(TICK_MS);
      }
    } finally {
      this.#isHolding = false;
      end.abort(requestCancelled('The background work has stopped.'));
      await Promise.all(this.#tasks);
      this.#hosts.clear();
    }
  }

  /** Looks at everything once, and starts what can be started. */
  async #pass(signal: AbortSignal): Promise<void> {
    this.#deleteOlderFiles();
    this.#keepLists(signal);
    if (this.#isPlanDue()) await this.#plan(signal);
    this.#takeWanted();
    // While the machine is offline, a list that is being asked for is question enough.
    if (this.#hosts.isOffline && this.#lists.loading > 0) return;
    for (let next = this.#hosts.next(); next; next = this.#hosts.next()) {
      this.#run(this.#read(next, signal));
    }
  }

  /** Notes the time, and whether the machine was asleep since the last time. */
  #noteTime(): void {
    const now = this.#clock.now();
    const hasSlept = Math.abs(now - this.#lastPass) >= SLEPT_MS;
    this.#lastPass = now;
    if (!hasSlept) return;
    this.#hasSlept = true;
    this.#hosts.noteSleep();
  }

  #throwTrouble(): void {
    if (this.#trouble) throw this.#trouble.error;
  }

  /** Whether the volume has room for more, asked anew before each document. */
  async #hasRoom(): Promise<boolean> {
    const { folder, freeBytes = freeBytesOf } = this.#options;
    const free = await freeBytes(folder);
    const isShort = free < LEAST_FREE_BYTES;
    if (isShort !== this.#isShortOfRoom) {
      this.#isShortOfRoom = isShort;
      const amount = `${(free / 1e9).toFixed(1)} GB`;
      if (isShort) {
        logger.warning(
          `The index is not filled any further while its volume has less than 2 GB free. It has ${amount}.`,
          context({ folder }),
        );
      } else {
        logger.info(`The volume has ${amount} free, so the index is filled again.`, context());
      }
    }
    return !isShort;
  }

  /** Once a day, since a process of the earlier version can still be running. */
  #deleteOlderFiles(): void {
    const now = this.#clock.now();
    if (Math.abs(now - this.#tidiedAt) < TIDY_EVERY_MS) return;
    this.#tidiedAt = now;
    const files = this.#options.database.deleteOlderFiles();
    if (files.length > 0) {
      logger.info(`Deleted the index of an earlier version: ${files.join(', ')}.`, context());
    }
  }

  /** Loads and refreshes the lists that are due. */
  #keepLists(signal: AbortSignal): void {
    const { isOffline, isTimeToProbe, readingCount } = this.#hosts;
    if (isOffline && (!isTimeToProbe || readingCount > 0 || this.#lists.loading > 0)) return;
    const now = this.#clock.now();
    if (Math.abs(now - this.#listsAt) < LISTS_EVERY_MS) return;
    this.#listsAt = now;
    for (const load of this.#lists.load(signal, isOffline)) this.#run(load);
    const refresh = isOffline ? undefined : this.#lists.refresh(signal);
    if (refresh) this.#run(refresh);
  }

  #onListEnd(list: ListId, startedAt: number, blame: Blame | undefined): void {
    // The next one can be a list that waited for this one.
    this.#listsAt = 0;
    if (blame === undefined || blame.on === 'document') {
      if (this.#hosts.isOffline) this.#lists.forgive();
      this.#hosts.noteAnswer();
    } else if (blame.on === 'host' && blame.how === 'silent') {
      this.#hosts.noteSilence(blame.host ?? list, startedAt);
    }
  }

  #isPlanDue(): boolean {
    const age = Math.abs(this.#clock.now() - this.#plannedAt);
    if (!this.#isPlanStale) return age >= PLAN_EVERY_MS;
    return age >= PLAN_APART_MS || !this.#hosts.hasWork();
  }

  /** Puts into the queue what the index lacks and what has to be read again, and sorts all of it by host. */
  async #plan(signal: AbortSignal): Promise<void> {
    const { catalog, database, documents } = this.#options;
    this.#isPlanStale = false;
    this.#plannedAt = this.#clock.now();
    await this.#removeExpired(signal);
    const rows = documents.indexed();
    const plan = new Map<string, Job[]>();
    const counts = new Map<BodyId, number>();
    for (let i = 0; i < rows.length; i += ROWS_AT_ONCE) {
      const some = rows.slice(i, i + ROWS_AT_ONCE);
      const entries = catalog.entries(some.map(({ entry }) => entry));
      const added: { entry: number; priority: number }[] = [];
      for (const row of some) {
        const { document, entry: rowid } = row;
        const entry = entries.get(rowid);
        const source = this.#sources.get(row.list);
        if (!entry || !source) continue;
        const isQueued = document?.state === 'pending';
        if (!isQueued && !needsReading(document, entry, source, this.#clock.now())) continue;
        const priority = isQueued && document.priority === 0 ? 0 : priorityOf(row);
        if (!isQueued) added.push({ entry: rowid, priority });
        const host = hostOf(entry);
        const job = toJob(rowid, entry, priority, isQueued ? document.nextTryAt : undefined);
        const others = plan.get(host);
        if (others) others.push(job);
        else plan.set(host, [job]);
        counts.set(entry.body, (counts.get(entry.body) ?? 0) + 1);
      }
      if (added.length > 0) {
        await database.write(() => documents.enqueue(added), { lease: true, signal });
      }
      await nextTurn();
    }
    this.#hosts.adopt(plan);
    this.#noteCounts(counts);
  }

  /** Deletes documents that have left the catalog, and those outside the index that nobody has used for 30 days. */
  async #removeExpired(signal: AbortSignal): Promise<void> {
    const { database, documents } = this.#options;
    const unusedSince = new Date(this.#clock.now() - UNUSED_MS).toISOString();
    for (const rowid of documents.expired(unusedSince)) {
      await database.write(() => documents.remove(rowid), { lease: true, signal });
      await nextTurn();
    }
  }

  /** Logs the publishers that had nothing left to read before. */
  #noteCounts(counts: ReadonlyMap<BodyId, number>): void {
    const begun = [...counts].flatMap(([body, count]) =>
      (this.#left.get(body) ?? 0) > 0 ? [] : [`${count} of ${BODIES[body].name}`],
    );
    if (begun.length > 0) {
      logger.info(`Documents to read in the background: ${begun.join(', ')}.`, context());
    }
    this.#left.clear();
    for (const [body, count] of counts) this.#left.set(body, count);
  }

  /** Moves the documents that a search wanted to the front, whichever process it ran in. */
  #takeWanted(): void {
    const now = this.#clock.now();
    if (Math.abs(now - this.#wantedAt) < WANTED_EVERY_MS) return;
    this.#wantedAt = now;
    const rowids = this.#wantedRows()
      .map(({ entry }) => entry)
      .filter((entry) => !this.#hosts.isReading(entry));
    if (rowids.length === 0) return;
    for (const [rowid, entry] of this.#options.catalog.entries(rowids)) {
      this.#hosts.hurry(hostOf(entry), toJob(rowid, entry, 0));
    }
  }

  /** Reads one document, and settles what became of it. */
  async #read(reading: Reading, signal: AbortSignal): Promise<void> {
    const { host, job } = reading;
    try {
      const stored = this.#options.documents.find(job.entry);
      // A call has read it meanwhile, or its entry is gone.
      if (stored?.state !== 'pending') return;
      // It has failed since the plan was made.
      if (!isDue(stored, this.#clock.now())) {
        this.#hosts.end(reading);
        this.#hosts.add(host, { ...job, nextTryAt: stored.nextTryAt ?? 0 });
        return;
      }
      const failure = await this.#attempt(job, signal);
      if (failure) await this.#settle(reading, failure, signal);
      else {
        this.#troubles.succeed();
        this.#troubleNoted = undefined;
        this.#hosts.answered(host, true);
        this.#noteDone(job.body);
      }
    } finally {
      this.#hosts.end(reading);
    }
  }

  /** @returns Why the index still lacks the document. Undefined when it has it. */
  async #attempt({ id }: Job, signal: AbortSignal): Promise<Failure | undefined> {
    const { catalog, database, library } = this.#options;
    try {
      const entry = catalog.entry(id);
      if (!entry) return GONE;
      const outcome = await library.open(
        { entry },
        { deadlineAt: this.#clock.now() + READ_LIMIT_MS, priority: 'fill', signal },
      );
      switch (outcome.state) {
        case 'unreadable':
          return { blame: { on: 'document' }, why: outcome.why };
        case 'no_such_version':
          return { blame: { on: 'document' }, why: 'The publisher has no such version.' };
        case 'open': {
          if (outcome.document.partial) {
            return { blame: { on: 'document' }, why: 'Only some of its pages could be read.' };
          }
          if (outcome.stored) return;
          if (!catalog.entry(id)) return GONE;
          // The library answers with a text it can't store and doesn't say why it can't. Another write does, unless the trouble has passed.
          await database.write(() => undefined, { lease: true, signal });
          return {
            blame: { on: 'store', why: 'store_busy' },
            why: `The text of ${id} could not be stored.`,
          };
        }
        default:
          return outcome satisfies never;
      }
    } catch (error) {
      return { blame: blameFor(error, this.#clock.now()), error, why: messageOf(error) };
    }
  }

  async #settle(
    reading: Reading,
    { blame, error, why }: Failure,
    signal: AbortSignal,
  ): Promise<void> {
    const { host, job } = reading;
    switch (blame.on) {
      case 'stop':
      case 'catalog':
        return;
      case 'store':
        this.#hosts.end(reading);
        this.#hosts.add(host, job);
        // Without the lease the loop ends by itself.
        if (blame.why !== 'lease_lost') this.#trouble = { error: error ?? new Error(why) };
        return;
      case 'document':
        // That a document has no text can be known without asking its host.
        if (error !== undefined || why === 'broken_link') this.#hosts.answered(host, false);
        await this.#count(reading, why, signal);
        return;
      case 'server':
        await this.#count(reading, why, signal);
        return;
      case 'host':
      case 'memory': {
        // The time that has passed tells of a sleep before the loop does.
        if (Math.abs(this.#clock.now() - this.#lastPass) >= SLEPT_MS) this.#noteTime();
        this.#hosts.end(reading);
        if (this.#hosts.setBack(reading, blame, why)) await this.#count(reading, why, signal);
        return;
      }
      default:
        return blame satisfies never;
    }
  }

  /** Counts a failure against its document, which is then tried again after an hour, a day, and a week. */
  async #count({ host, job }: Reading, why: string, signal: AbortSignal): Promise<void> {
    const { catalog, database, documents } = this.#options;
    const before = documents.find(job.entry);
    if (!before) return;
    const now = this.#clock.now();
    const parser = catalog.sourceOf(job.id)?.adapter.parserVersion;
    await database.write(() => documents.fail(before.rowid, why, now, parser), {
      lease: true,
      signal,
    });
    if (before.attempts === 0) {
      logger.warning(
        `${job.id} could not be read for the index: ${why}`,
        context({ document: job.id, host }),
      );
    }
    const nextTryAt = documents.find(job.entry)?.nextTryAt;
    if (nextTryAt === undefined) {
      this.#noteDone(job.body);
      return;
    }
    const { setback: _, ...rest } = job;
    this.#hosts.add(host, { ...rest, nextTryAt });
  }

  /** Logs the trouble once, and lengthens the wait. */
  #noteTrouble(error: unknown): void {
    this.#troubles.fail();
    const failure = storeFailure(error);
    const reason = failure ?? messageOf(error);
    if (reason === this.#troubleNoted) return;
    this.#troubleNoted = reason;
    const message = `The index is not filled for a while: ${messageOf(error)}`;
    if (failure !== undefined) logger.warning(message, context({ reason }));
    else logger.error(message, context({ ...(error instanceof Error && { stack: error.stack }) }));
  }

  #noteDone(body: BodyId): void {
    const left = (this.#left.get(body) ?? 0) - 1;
    this.#left.set(body, Math.max(0, left));
    if (left !== 0) return;
    const row = this.#options.documents.coverage().find((each) => each.body === body);
    if (!row) return;
    const missed = row.unreadable > 0 ? `, and ${row.unreadable} can't be read` : '';
    logger.info(
      `The index has ${row.indexed} of ${row.documents} documents of ${BODIES[body].name}${missed}.`,
      context(),
    );
  }

  /** Notes what a new copy of a list, stored by this process, means for the index. Definitions and errata mean nothing for it. */
  #onListChange({ added, changed, removed }: ListChange): void {
    if (added.length + changed.length + removed.length === 0) return;
    this.#isPlanStale = true;
    if (changed.length > 0) this.#run(this.#retryChanged(new Set(changed)));
    this.#wake();
  }

  /** Gives documents that failed another chance when their list entry has changed. The process that stored the list does it, with the lease or without, since no other one knows what changed. */
  async #retryChanged(changed: ReadonlySet<number>): Promise<void> {
    const { database, documents } = this.#options;
    await nextTurn();
    const items = documents.indexed().flatMap((row) => {
      const { document, entry } = row;
      const hasFailed = document && (document.state === 'unreadable' || document.attempts > 0);
      return hasFailed && changed.has(entry) ? [{ entry, priority: priorityOf(row) }] : [];
    });
    if (items.length === 0) return;
    await database.write(() => documents.enqueue(items), { signal: this.#stop.signal });
    this.#isPlanStale = true;
  }

  /** Puts what a search wanted at the head of the queue in the database, where the process that fills finds it. */
  async #queueWanted(): Promise<void> {
    const { catalog, database, documents, entries } = this.#options;
    await nextTurn();
    while (this.#wanted.size > 0) {
      const ids = [...this.#wanted];
      const write = () => {
        const now = this.#clock.now();
        const items = [...entries.byIds(ids).values()].flatMap(({ entry: { id }, list, rowid }) => {
          const document = documents.find(rowid);
          const entry = catalog.entry(id);
          const source = this.#sources.get(list);
          if (!entry || !source) return [];
          // It can have been stored meanwhile, and one that failed has its own time for another try.
          const isWanted =
            document?.state === 'pending'
              ? isDue(document, now)
              : needsReading(document, entry, source, now);
          return isWanted ? [{ entry: rowid, priority: 0 }] : [];
        });
        if (items.length > 0) documents.enqueue(items);
      };
      try {
        await database.write(write, { signal: this.#stop.signal });
      } catch (error) {
        // They stay in the set, and go along with the next ones.
        if (storeFailure(error) === 'store_busy') return;
        throw error;
      }
      for (const id of ids) this.#wanted.delete(id);
    }
    this.#wantedAt = 0;
    this.#wake();
  }

  /** Keeps a task until it ends, so that `close()` can wait for it. What it throws is left to the loop. */
  #run(work: Promise<void>): void {
    const task: Promise<void> = work
      .catch((error: unknown) => {
        if (this.#isStopping || storeFailure(error) === 'lease_lost') return;
        if (this.#isHolding) this.#trouble = { error };
        else this.#noteTrouble(error);
      })
      .finally(() => {
        this.#tasks.delete(task);
        this.#wake();
      });
    this.#tasks.add(task);
  }

  /** Waits `ms`, or until the server stops. */
  async #pause(ms: number): Promise<void> {
    const since = this.#clock.now();
    for (let passed = 0; !this.#isStopping && passed < ms; ) {
      await this.#sleep(ms - passed);
      passed = Math.abs(this.#clock.now() - since);
    }
  }

  /** Waits until something happens, `ms` at most. What happened since the last wait counts too. */
  async #sleep(ms: number): Promise<void> {
    if (!this.#isWoken && !this.#isStopping) {
      const { promise, resolve } = Promise.withResolvers<void>();
      const cancel = this.#clock.after(ms, resolve);
      this.#waker = resolve;
      await promise;
      cancel();
      this.#waker = undefined;
    }
    this.#isWoken = false;
  }

  #wake(): void {
    this.#isWoken = true;
    this.#waker?.();
  }
}
