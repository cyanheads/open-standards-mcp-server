/**
 * @fileoverview The lists as the background fill keeps them: each one read once, and again when its interval has passed.
 * @module src/services/index/list-upkeep
 */

import type { BodyId } from '../../domain/model.js';
import type { CatalogService } from '../catalog/catalog-service.js';
import type { Clock } from '../catalog/shared-loads.js';
import type { CallScope, ListContent, ListId, SourceAdapter } from '../sources/source-adapter.js';
import type { CatalogStore, ListState } from '../store/catalog-store.js';
import { Backoff } from './backoff.js';
import { type Blame, blameFor } from './read-failure.js';

const HOUR_MS = 3_600_000;
/** A list has 10 minutes and the parts of one 30, by the catalog's own limits. */
const LOAD_LIMIT_MS = 45 * 60_000;
/** NIST's and OASIS's take minutes at their hosts' pace, and leave room for the others. */
const MOST_LOADS = 4;
const WAITS_MS = [60_000, 300_000, 1_800_000, 7_200_000] as const;
/** A refresh that keeps failing is tried again after as long as it has been failing, up to this. The catalog itself waits an hour at least. */
const LONGEST_REFRESH_WAIT_MS = 6 * HOUR_MS;
/** After this a refresh without an outcome no longer holds up the next one. */
const REFRESH_LIMIT_MS = 30 * 60_000;

interface Item {
  /** When it was last asked for, in epoch milliseconds. */
  askedAt: number;
  bodies: readonly BodyId[];
  deferred: boolean;
  gives: ListContent;
  id: ListId;
  isLoading: boolean;
  needs: readonly ListId[];
  refreshMs: number;
  /** Between tries of the first load. */
  waits: Backoff;
}

export interface ListUpkeepOptions {
  adapters: readonly SourceAdapter[];
  catalog: CatalogService;
  clock: Clock;
  entries: CatalogStore;
  /** Told how each first load ended. Without `blame` its publisher answered. `startedAt` is in epoch milliseconds. */
  onEnd: (list: ListId, startedAt: number, blame?: Blame) => void;
}

/** Loads what is missing, a few lists side by side, and refreshes the rest one after the other. */
export class ListUpkeep {
  /** The refresh whose outcome is awaited. */
  #asked: Item | undefined;
  readonly #items: readonly Item[];
  readonly #options: ListUpkeepOptions;
  /** One for all refreshes: when three publishers in a row fail, it is hardly their fault. */
  readonly #refreshes: Backoff;

  constructor(options: ListUpkeepOptions) {
    const { adapters, clock } = options;
    this.#options = options;
    this.#refreshes = new Backoff({ clock, patience: 3, waitsMs: WAITS_MS });
    this.#items = adapters
      .flatMap(({ lists }) => lists)
      .map(
        ({
          bodies,
          deferred = false,
          gives: [gives = 'entries'] = [],
          id,
          needs = [],
          refreshHours,
        }) => ({
          askedAt: 0,
          bodies,
          deferred,
          gives,
          id,
          isLoading: false,
          needs,
          refreshMs: refreshHours * HOUR_MS,
          waits: new Backoff({ clock, patience: 1, waitsMs: WAITS_MS }),
        }),
      )
      .sort((a, b) => Number(b.gives === 'entries') - Number(a.gives === 'entries'));
  }

  /** How many first loads are in progress. */
  get loading(): number {
    return this.#items.filter(({ isLoading }) => isLoading).length;
  }

  /** Whether every required list with documents of a publisher has been read. */
  hasEntriesOf(body: BodyId): boolean {
    const lists = this.#options.entries.lists();
    return this.#items.every(
      ({ bodies, deferred, gives, id }) =>
        deferred ||
        gives !== 'entries' ||
        !bodies.includes(body) ||
        lists.get(id)?.stamp !== undefined,
    );
  }

  /** Whether a required list with documents of a publisher is being read for the first time. */
  isLoadingEntriesOf(body: BodyId): boolean {
    return this.#items.some(
      ({ bodies, deferred, gives, isLoading }) =>
        !deferred && isLoading && gives === 'entries' && bodies.includes(body),
    );
  }

  /** Forgets the failures of every list, once it is known that the machine was offline. */
  forgive(): void {
    for (const { waits } of this.#items) waits.succeed();
    this.#refreshes.succeed();
  }

  /**
   * Starts the first loads that may start. They end by themselves, or when `signal` fires. Those that are due go in the order of their adapters, with the lists of documents first.
   *
   * @param isProbe Starts one alone, the one not asked for the longest, whatever its own waits.
   * @returns What was started. None of it rejects, except for a mistake in this server.
   */
  load(signal: AbortSignal, isProbe = false): Promise<void>[] {
    const lists = this.#options.entries.lists();
    const ready = this.#items.filter(
      ({ id, isLoading, needs, waits }) =>
        !isLoading &&
        (isProbe || waits.isOpen) &&
        needs.every((need) => lists.get(need)?.stamp) &&
        !this.#isRead(id, lists.get(id)),
    );
    const next = isProbe ? ready.sort((a, b) => a.askedAt - b.askedAt).slice(0, 1) : ready;
    return next
      .slice(0, Math.max(0, MOST_LOADS - this.loading))
      .map((item) => this.#load(item, signal));
  }

  /**
   * Starts the refresh of one list that is due, once the one before it has ended. The catalog runs it, and nobody waits for it.
   *
   * @returns The start of it, which rejects only for a mistake in this server. Undefined when nothing is due.
   */
  refresh(signal: AbortSignal): Promise<void> | undefined {
    const now = this.#options.clock.now();
    const lists = this.#options.entries.lists();
    if (this.#asked && !this.#hasEnded(this.#asked, lists.get(this.#asked.id), now)) return;
    this.#asked = undefined;
    if (!this.#refreshes.isOpen) return;
    const [next] = this.#items
      .filter((item) => this.#isRefreshDue(item, lists.get(item.id), now))
      .sort((a, b) => a.askedAt - b.askedAt);
    if (!next) return;
    next.askedAt = now;
    this.#asked = next;
    return this.#ask(next, signal).then(() => undefined);
  }

  /** Whether a list has been read with all of its parts. */
  #isRead(id: ListId, state: ListState | undefined): boolean {
    if (!state?.stamp) return false;
    return this.#options.entries.parts(id).every(({ stamp }) => stamp !== undefined);
  }

  async #load(item: Item, signal: AbortSignal): Promise<void> {
    const { clock, entries, onEnd } = this.#options;
    const { id, waits } = item;
    const startedAt = clock.now();
    item.askedAt = startedAt;
    item.isLoading = true;
    try {
      const unread = await this.#ask(item, signal);
      if (!unread) return;
      if (this.#isRead(id, entries.lists().get(id))) {
        waits.succeed();
        onEnd(id, startedAt);
        return;
      }
      waits.fail();
      const error = unread.find(({ list }) => list === id)?.error;
      if (error !== undefined) onEnd(id, startedAt, blameFor(error, clock.now()));
    } finally {
      item.isLoading = false;
    }
  }

  /** Undefined when the work was stopped meanwhile. */
  async #ask({ bodies, gives }: Item, signal: AbortSignal) {
    const { catalog, clock } = this.#options;
    const scope: CallScope = {
      deadlineAt: clock.now() + LOAD_LIMIT_MS,
      priority: 'fill',
      signal,
    };
    try {
      return await catalog.load({ bodies, gives }, scope);
    } catch (error) {
      if (signal.aborted) return;
      throw error;
    }
  }

  /** Whether nothing more is to be expected of a refresh, whose outcome is then noted. */
  #hasEnded(item: Item, state: ListState | undefined, now: number): boolean {
    if (state?.errorAt !== undefined && Date.parse(state.errorAt) >= item.askedAt) {
      this.#refreshes.fail();
      return true;
    }
    if (!this.#isRefreshDue(item, state, now)) {
      this.#refreshes.succeed();
      return true;
    }
    return Math.abs(now - item.askedAt) >= REFRESH_LIMIT_MS;
  }

  #isRefreshDue({ id, refreshMs }: Item, state: ListState | undefined, now: number): boolean {
    if (!state?.stamp) return false;
    return [state, ...this.#options.entries.parts(id)].some((each) => isLate(each, refreshMs, now));
  }
}

/** Whether a stored list is past its interval, and long enough past its last failure: a copy that the catalog refused is a whole interval's matter, as it is there. A time ahead of the clock is as old as it is far off, since the clock has been set back. */
function isLate({ errorAt, isRefusal, stamp }: ListState, refreshMs: number, now: number): boolean {
  if (!stamp) return false;
  const late = Math.abs(now - Date.parse(stamp.readAt)) - refreshMs;
  if (late < 0) return false;
  if (errorAt === undefined) return true;
  const sinceError = Math.abs(now - Date.parse(errorAt));
  if (isRefusal) return sinceError >= refreshMs;
  const failingFor = late - sinceError;
  return sinceError >= Math.min(LONGEST_REFRESH_WAIT_MS, Math.max(HOUR_MS, failingFor));
}
