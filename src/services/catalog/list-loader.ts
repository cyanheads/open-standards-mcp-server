/**
 * @fileoverview Keeps the stored copy of each publisher's list fresh: the first load, the refresh, the guard on a list that has shrunk, and lists that come in parts.
 * @module src/services/catalog/list-loader
 */

import { McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { logger, requestContextService } from '@cyanheads/mcp-ts-core/utils';
import { BODIES } from '../../domain/bodies.js';
import type { BodyId, SourceStamp } from '../../domain/model.js';
import { statusRule } from '../../domain/statuses.js';
import type {
  CallScope,
  HostClient,
  ListedEntry,
  ListId,
  ListLoad,
  ListScanControl,
} from '../sources/source-adapter.js';
import type { CatalogStore, ListChange, ListState } from '../store/catalog-store.js';
import { type Database, storeFailure } from '../store/database.js';
import type { DefinitionStore } from '../store/definition-store.js';
import type { ListPlan, PlannedList } from './list-plan.js';
import {
  type Clock,
  isMistake,
  isStopping,
  isTimeUp,
  type LoadScope,
  logFailure,
  SharedLoads,
  sourceIo,
  throwIfCancelled,
} from './shared-loads.js';

/** How long a call waits for a list that has never been read. */
const FIRST_LOAD_WAIT_MS = 15_000;
const LIST_LIMIT_MS = 600_000;
/** 400 small files, one every half second and each tried again when it fails. */
const PARTS_LIMIT_MS = 1_800_000;
/** A list that has never been read and failed is tried again after this. Until then an answer says why it is missing. */
const FIRST_RETRY_AFTER_MS = 30_000;
/** A refresh that failed is tried again after this. One that the guard refused waits for its next interval. */
const RETRY_AFTER_MS = 3_600_000;
/** As many as a host has room for. */
const PARTS_AT_ONCE = 4;
/** After this many failures in a row the host isn't asked for the other parts. */
const MOST_FAILURES = 3;
/** The third small copy in a row is taken: the list really is shorter. */
const MOST_REFUSALS = 2;

/** A list that an answer needed and that has never been read. */
export interface UnreadList {
  bodies: readonly BodyId[];
  /** True for a supplemental deferred list that starts in the background without blocking calls. */
  deferred?: true;
  /** Why it could not be read. Absent: it is still being read. */
  error?: unknown;
  list: ListId;
}

/** Told of each new copy of a list that this process has stored. */
export type ListListener = (list: ListId, change: ListChange) => void;

export interface ListLoaderOptions {
  clock: Clock;
  database: Database;
  definitions: DefinitionStore;
  http: HostClient;
  plan: ListPlan;
  store: CatalogStore;
}

/** The names of the publishers of a list, for a message. */
export const publishers = (bodies: readonly BodyId[]) =>
  bodies.map((body) => BODIES[body].name).join(', ');

/** An adapter's failure with its publisher in `data.body`. A mistake in the code stays as it is. */
export function withPublisher(error: unknown, [body]: readonly BodyId[]): unknown {
  if (!(error instanceof McpError) || error.data?.body !== undefined) return error;
  return new McpError(error.code, error.message, { ...error.data, body }, { cause: error });
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Loads the lists into the store. */
export class ListLoader {
  readonly #options: ListLoaderOptions;
  /** The last failure of each list in this process, and when it was, ISO 8601, until the list is read. Its row holds only the message, without when a used-up quota ends, and not even that when the store can't be written. */
  readonly #failures = new Map<ListId, { at: string; error: unknown }>();
  readonly #listeners = new Set<ListListener>();
  readonly #loads: SharedLoads<void>;
  /** Statuses already logged as unknown. */
  readonly #reported = new Set<string>();

  constructor(options: ListLoaderOptions) {
    this.#options = options;
    this.#loads = new SharedLoads(options.clock);
  }

  onChange(listener: ListListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Waits until each of these lists has been read once, a call for up to 15 seconds, and returns those that haven't. A stored copy past its interval is refreshed without anyone waiting.
   *
   * Rejects only for the caller's cancellation and when the server stops.
   */
  async ready(lists: readonly ListId[], scope: CallScope): Promise<UnreadList[]> {
    throwIfCancelled(scope);
    const { clock, plan } = this.#options;
    const limit = scope.priority === 'call' ? clock.now() + FIRST_LOAD_WAIT_MS : scope.deadlineAt;
    const wait: CallScope = {
      deadlineAt: Math.min(scope.deadlineAt, limit),
      priority: scope.priority,
      signal: scope.signal,
    };
    const unread = await Promise.all(
      lists.map(async (list): Promise<UnreadList[]> => {
        const planned = plan.list(list);
        const { bodies } = planned;
        const state = this.#state(list);
        if (state?.stamp) {
          if (!isTimeUp(scope, clock)) this.refresh(list);
          return [];
        }
        const failure = this.#recentFailure(list, bodies, state);
        const defer = planned.deferred ? ({ deferred: true } as const) : {};
        if (failure) return [{ list, bodies, ...defer, error: failure }];
        if (planned.deferred && scope.priority === 'call') {
          if (!isTimeUp(scope, clock))
            this.#loads.start(list, listPolicy(list), (own) => this.#read(planned, own));
          return [{ list, bodies, deferred: true }];
        }
        try {
          const { state } = await this.#join(list, wait);
          return state === 'arrived' ? [] : [{ list, bodies, ...defer }];
        } catch (error) {
          throwIfCancelled(scope);
          if (isStopping(error)) throw error;
          return [{ list, bodies, ...defer, error }];
        }
      }),
    );
    return unread.flat();
  }

  /** Reads a stored list again when its interval has passed. Nobody waits for it. */
  refresh(list: ListId): void {
    const planned = this.#options.plan.list(list);
    const state = this.#state(list);
    if (!state?.stamp || !this.#isDue(state, planned)) return;
    this.#loads.start(list, listPolicy(list), (scope) => this.#read(planned, scope));
  }

  /**
   * Reads the parts of a list that are missing or due, most useful first. A call takes what arrives in the first 15 seconds of the run, and the rest follow in the background. After a run in which a part failed, the next one waits 30 seconds, as for a list.
   */
  async readParts(list: ListId, scope: CallScope): Promise<void> {
    const { clock, plan, store } = this.#options;
    const planned = plan.list(list);
    const parts = store.parts(list).flatMap((row) => this.#withFailure(row.list, row) ?? []);
    const due = parts.filter((part) => !part.stamp || this.#isDue(part, planned));
    if (due.length === 0 || isTimeUp(scope, clock)) return;
    const key = partsOf(list);
    const isResting = parts.some((part) => this.#hasJustFailed(part));
    if (isResting && this.#loads.startedAt(key) === undefined) return;
    const policy = {
      goesOnAlone: true,
      limitMs: PARTS_LIMIT_MS,
      name: `Parts of the list ${list}`,
    };
    const work = (own: LoadScope) => this.#readEach(planned, due, own);
    if (due.every(({ stamp }) => stamp)) {
      this.#loads.start(key, policy, work);
      return;
    }
    const windowEnd = (this.#loads.startedAt(key) ?? clock.now()) + FIRST_LOAD_WAIT_MS;
    const deadlineAt =
      scope.priority === 'call' ? Math.min(scope.deadlineAt, windowEnd) : scope.deadlineAt;
    if (clock.now() >= deadlineAt) return;
    await this.#loads.join(
      key,
      { deadlineAt, priority: scope.priority, signal: scope.signal },
      policy,
      work,
    );
  }

  /** Whether a run over the parts of a list is under way. */
  isReadingParts(list: ListId): boolean {
    return this.#loads.startedAt(partsOf(list)) !== undefined;
  }

  /** Stops every load and waits for it. */
  async close(): Promise<void> {
    await this.#loads.close();
  }

  #row(list: ListId): ListState | undefined {
    return this.#options.store.lists().get(list);
  }

  #state(list: ListId): ListState | undefined {
    return this.#withFailure(list, this.#row(list));
  }

  /** What is known of a list: its row, and over that the last failure of this process while the row lacks it, since the store could not be written. */
  #withFailure(list: ListId, row: ListState | undefined): ListState | undefined {
    const own = this.#failures.get(list);
    if (!own || (row?.errorAt !== undefined && row.errorAt >= own.at)) return row;
    const { at, error } = own;
    return {
      list,
      rejected: 0,
      ...row,
      error: messageOf(error),
      errorAt: at,
      isRefusal: false,
    };
  }

  #join(list: ListId, scope: CallScope) {
    const planned = this.#options.plan.list(list);
    return this.#loads.join(list, scope, listPolicy(list), (own) => this.#read(planned, own));
  }

  /** A time ahead of the clock is as old as it is far off, since the clock has been set back. */
  #since(at: string): number {
    return Math.abs(this.#options.clock.now() - Date.parse(at));
  }

  /** Whether an older version of the server read this copy. The publisher's page can say more to this one, and would still be called unchanged. While the clock is set back to before the update, nothing counts as older: each new copy would too. */
  #isOlderWork({ readAt }: SourceStamp): boolean {
    const { clock, store } = this.#options;
    const { since } = store.server() ?? {};
    return since !== undefined && readAt < since && Date.parse(since) <= clock.now();
  }

  #isDue({ errorAt, isRefusal, stamp }: ListState, { refreshMs }: PlannedList): boolean {
    const isFresh = stamp && !this.#isOlderWork(stamp) && this.#since(stamp.readAt) < refreshMs;
    if (isFresh) return false;
    if (errorAt === undefined) return true;
    return this.#since(errorAt) >= (isRefusal ? refreshMs : RETRY_AFTER_MS);
  }

  #hasJustFailed({ errorAt }: ListState): boolean {
    return errorAt !== undefined && this.#since(errorAt) < FIRST_RETRY_AFTER_MS;
  }

  /** Why a list that has never been read failed just now, unless another try is under way. */
  #recentFailure(list: ListId, bodies: readonly BodyId[], state: ListState | undefined) {
    if (!state || !this.#hasJustFailed(state)) return;
    if (this.#loads.startedAt(list) !== undefined) return;
    const own = this.#failures.get(list);
    // Another process can have tried since.
    const cause = own?.at === state.errorAt ? own?.error : undefined;
    if (cause instanceof McpError || (cause !== undefined && isMistake(cause))) return cause;
    const [body] = bodies;
    return serviceUnavailable(
      state.error ?? `The list of ${publishers(bodies)} could not be read.`,
      { reason: 'source_unavailable', body },
      { cause },
    );
  }

  /** Four at a time. A part that fails is noted in its row and doesn't hold up the others. */
  async #readEach(
    planned: PlannedList,
    due: readonly ListState[],
    scope: LoadScope,
  ): Promise<void> {
    const waiting = due.map(({ list }) => list);
    // While nobody waits, the rest is background work.
    const own: CallScope = {
      deadlineAt: scope.deadlineAt,
      signal: scope.signal,
      get priority() {
        return scope.isAwaited ? 'call' : 'fill';
      },
    };
    const failures: unknown[] = [];
    let inARow = 0;
    const work = async () => {
      while (inARow < MOST_FAILURES) {
        const part = waiting.shift();
        if (part === undefined) return;
        try {
          await this.#read({ ...planned, id: part, needs: [] }, own);
          inARow = 0;
        } catch (error) {
          throwIfCancelled(scope);
          if (isMistake(error)) logFailure(`The list ${part}`, error);
          else failures.push(error);
          inARow += 1;
        }
      }
    };
    const ends = await Promise.allSettled(Array.from({ length: PARTS_AT_ONCE }, work));
    for (const end of ends) if (end.status === 'rejected') throw end.reason;
    if (failures.length > 0) {
      logFailure(`${failures.length} parts of the list ${planned.id}`, failures[0]);
    }
  }

  /** Reads one list or part, and stores what it gave or why it failed. */
  async #read(planned: PlannedList, scope: CallScope): Promise<void> {
    const { http, store } = this.#options;
    const { adapter, bodies, deferred, id } = planned;
    try {
      await this.#readNeeds(planned, scope);
      const have = this.#row(id);
      const stamp = have?.stamp && !this.#isOlderWork(have.stamp) ? have.stamp : undefined;
      const base = deferred ? planned.needs.flatMap((need) => store.fromList(need)) : undefined;
      const scan = deferred ? this.#scanControl(planned) : undefined;
      const load = await adapter.loadList(id, stamp, sourceIo(scope, http), base, scan);
      if (load.state === 'loaded') await this.#store(planned, load, have, scope.signal);
      else await this.#confirm(planned, load, have, scope.signal);
      this.#failures.delete(id);
    } catch (error) {
      throwIfCancelled(scope);
      const failure = storeFailure(error) === undefined ? withPublisher(error, bodies) : error;
      await this.#noteFailure(planned, failure);
      throw failure;
    }
  }

  /** Resume state and persistence hook for a deferred list scan. Discards stale or older-server checkpoints cleanly. */
  #scanControl(planned: PlannedList): ListScanControl {
    const { clock, database, store } = this.#options;
    const saved = store.scanCheckpoint(planned.id);
    const isValid =
      saved !== undefined &&
      !Number.isNaN(Date.parse(saved.startedAt)) &&
      !this.#isOlderWork({ readAt: saved.startedAt }) &&
      this.#since(saved.startedAt) < planned.refreshMs;
    const startedAt = isValid ? saved.startedAt : new Date(clock.now()).toISOString();
    return {
      now: () => new Date(clock.now()).toISOString(),
      roots: isValid ? saved.roots : [],
      save: async (roots) => {
        try {
          // Without the load's signal, so an abort, timeout, or server stop still saves progress.
          await database.write(() => store.putScanCheckpoint(planned.id, { roots, startedAt }));
        } catch (error) {
          if (storeFailure(error) === undefined) throw error;
          logger.warning(
            `Progress of the list ${planned.id} could not be saved: ${messageOf(error)}`,
            requestContextService.createRequestContext({ operation: 'saveScanCheckpoint' }),
          );
        }
      },
    };
  }

  async #readNeeds({ bodies, id, needs }: PlannedList, scope: CallScope): Promise<void> {
    const { plan } = this.#options;
    for (const need of needs.filter((list) => !this.#row(list)?.stamp)) {
      const missing = (cause?: unknown) => {
        const [body] = plan.list(need).bodies;
        return serviceUnavailable(
          `The list ${id} of ${publishers(bodies)} needs the list ${need} of ${publishers(plan.list(need).bodies)}, which could not be read${cause instanceof Error ? `: ${cause.message}` : '.'}`,
          { reason: 'source_unavailable', body, list: need },
          { cause },
        );
      };
      try {
        const { state } = await this.#join(need, scope);
        if (state === 'late') throw missing();
      } catch (error) {
        throwIfCancelled(scope);
        // A mistake made over that list is not its publisher's failure.
        throw isStopping(error) || isMistake(error) ? error : missing(error);
      }
    }
  }

  /** The stored copy still stands, unless another process has stored a later one meanwhile. */
  async #confirm(
    { deferred, id }: PlannedList,
    { stamp }: Extract<ListLoad, { state: 'unchanged' }>,
    have: ListState | undefined,
    signal: AbortSignal,
  ): Promise<void> {
    const { database, store } = this.#options;
    await database.write(
      () => {
        if (this.#row(id)?.stamp?.readAt === have?.stamp?.readAt) {
          store.checkList(id, stamp);
          if (deferred) store.clearScanCheckpoint(id);
        }
      },
      { signal },
    );
  }

  async #store(
    { bodies, id, deferred, needs }: PlannedList,
    load: Extract<ListLoad, { state: 'loaded' }>,
    have: ListState | undefined,
    signal: AbortSignal,
  ): Promise<void> {
    const { clock, database, definitions, store } = this.#options;
    const prepared = await store.prepareList(load, signal);
    const count = prepared.entries.size;
    const outcome = await database.write(
      () => {
        const now = this.#row(id);
        // Its list no longer names the part.
        if (id.includes('/') && now === undefined) return;
        const isOvertaken =
          now?.stamp !== undefined &&
          now.stamp.readAt !== have?.stamp?.readAt &&
          now.stamp.readAt >= load.stamp.readAt;
        if (isOvertaken) return;
        const before = store.count(id);
        if (count * 10 < before * 9 && (now?.rejected ?? 0) < MOST_REFUSALS) {
          const refusal = `The new copy has ${count} entries and the stored one ${before}.`;
          store.rejectList(id, refusal, new Date(clock.now()).toISOString());
          if (deferred) store.clearScanCheckpoint(id);
          return { refusal };
        }
        const change = store.replaceList(
          { id, bodies, protectedLists: deferred ? needs : [] },
          prepared,
        );
        if (deferred) store.clearScanCheckpoint(id);
        const unmatched =
          load.definitions === undefined ? [] : definitions.replaceList(id, load.definitions);
        return { change, unmatched: [...change.unmatched, ...unmatched] };
      },
      { signal },
    );
    if (outcome === undefined) return;
    const context = requestContextService.createRequestContext({
      operation: 'storeList',
      additionalContext: { list: id, count },
    });
    if (outcome.refusal !== undefined) {
      logger.warning(`A copy of the list ${id} was refused. ${outcome.refusal}`, context);
      return;
    }
    if (outcome.unmatched.length > 0) {
      logger.info(
        `The list ${id} names ${outcome.unmatched.length} documents that no list has.`,
        context,
      );
    }
    this.reportStatuses(load.entries);
    for (const listener of this.#listeners) listener(id, outcome.change);
  }

  /** The row only says when to try again, so trouble with the store must not hide why the list failed. */
  async #noteFailure({ id }: PlannedList, failure: unknown): Promise<void> {
    const { clock, database, store } = this.#options;
    const at = new Date(clock.now()).toISOString();
    this.#failures.set(id, { at, error: failure });
    try {
      // Without the load's signal, which has fired when the load ran out of time.
      await database.write(() => {
        if (id.includes('/') && this.#row(id) === undefined) return;
        store.failList(id, messageOf(failure), at);
      });
    } catch (error) {
      if (storeFailure(error) === undefined) throw error;
    }
  }

  /** Logs each status that the table doesn't have, once, whether a list has it or a document's own page. It leaves its documents without a standing, so somebody has to add it. */
  reportStatuses(entries: readonly ListedEntry[]): void {
    const seen = new Map(entries.map((entry) => [`${entry.body}: ${entry.status}`, entry]));
    for (const [name, { body, status }] of seen) {
      if (this.#reported.has(name) || statusRule(body, status)) continue;
      this.#reported.add(name);
      logger.error(
        `"${status}" is not a status this server knows, so documents of ${BODIES[body].name} that have it are shown without saying whether they are current.`,
        requestContextService.createRequestContext({ operation: 'reportStatuses' }),
      );
    }
  }
}

/** The key of a run over the parts of a list. */
const partsOf = (list: ListId) => `${list}/*`;

const listPolicy = (list: ListId) => ({
  goesOnAlone: true,
  limitMs: LIST_LIMIT_MS,
  name: `The list ${list}`,
});
