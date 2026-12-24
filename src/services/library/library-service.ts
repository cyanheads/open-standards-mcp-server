/**
 * @fileoverview The documents as every tool reads them: the text of an entry out of the store, or read from its publisher and stored.
 * @module src/services/library/library-service
 */

import { McpError, notFound, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { BODIES } from '../../domain/bodies.js';
import type { CatalogEntry, DocumentVersion, Locator, ParsedDocument } from '../../domain/model.js';
import {
  type Clock,
  isStopping,
  type LoadPolicy,
  type LoadScope,
  logFailure,
  SharedLoads,
  SYSTEM_CLOCK,
  throwIfCancelled,
} from '../catalog/shared-loads.js';
import type { CallScope, ReadResult } from '../sources/source-adapter.js';
import { storeFailure } from '../store/database.js';
import type { StoredDocument } from '../store/document-store.js';
import {
  DocumentReader,
  type FreshText,
  isParsedAlike,
  type ReaderOptions,
  type Reading,
  type Target,
} from './document-reader.js';
import { type Held, hasAll, hasSome, hold, isComplete } from './held-text.js';
import { isCheckDue, isListedVersion, isStillLatest } from './text-standing.js';

/** How long a read that a call began may go on, whoever waits for it. */
const READ_LIMIT_MS = 300_000;
/** How long a read of the background fill may go on. DITA 1.3 is 982 pages, at two a second. */
export const FILL_READ_LIMIT_MS = 900_000;
/** How long a call waits when what is stored would do. */
const CHECK_WAIT_MS = 5000;
/** A host has room for four requests, and the documents of one call are often of two publishers. */
const MOST_AT_ONCE = 8;
/** A document is kept for 30 days after its last use, so its day is enough. */
const USE_NOTED_FOR_MS = 86_400_000;

export interface LibraryServiceOptions extends Omit<ReaderOptions, 'clock'> {
  clock?: Clock;
}

/** One text of one document. `CatalogAnswer` gives `version` and `textVersion`. */
export interface OpenRequest {
  /** The places that are wanted. Of a document its publisher keeps as several pages, only the pages that hold them are then read. Absent or empty: the whole document. */
  addresses?: readonly Locator[] | undefined;
  entry: CatalogEntry;
  /** What the latest text has to call its version, when the list doesn't say: `5.2.0`. */
  textVersion?: string | undefined;
  /** Absent: the latest. */
  version?: DocumentVersion | undefined;
}

type Unreadable = Extract<ReadResult, { state: 'unreadable' }>;

/** Why there is no text, or no newer one. */
export type Miss =
  /** The deadline came first. `isReading`: the read goes on, so a later call finds the text. */
  | { state: 'late'; isReading: boolean }
  /** `error` is the publisher's failure, with its `reason` and publisher in `data`, or the store's. */
  | { state: 'failed'; error: unknown }
  /** The publisher has no text that can be read. */
  | Unreadable
  /** The publisher has no such version. `found` is what the latest text calls its version, when `textVersion` was asked for. */
  | { state: 'no_such_version'; found?: string };

/** A document with its text. */
export interface Opened {
  /** `partial` when only some of its pages were read. */
  document: ParsedDocument;
  /** As the catalog has it now. */
  entry: CatalogEntry;
  /** Set when the publisher was to be asked and didn't give everything: `document` is what there was without that, as of `document.stamp.readAt`. */
  miss?: Miss;
  state: 'open';
  /** Absent when the text could not be stored, so that no search finds it. */
  stored?: StoredDocument;
  /** Those of `addresses` that can be on a page that wasn't read, so nobody knows whether they exist. Any other address that `document` lacks doesn't exist. */
  unread: readonly Locator[];
}

export type OpenOutcome = Opened | (Miss & { entry: CatalogEntry });

/** What the store has for a request. */
interface Kept {
  /** Nothing has to be asked first. */
  isSound: boolean;
  /** Absent when there is only `why`. */
  stored?: StoredDocument;
  /** The publisher was found to have no text that can be read, not long ago. */
  why?: Unreadable['why'];
}

const REASONS: ReadonlyMap<string | undefined, Unreadable['why']> = new Map(
  (['no_text', 'too_large', 'too_long', 'broken_link'] as const).map((why) => [why, why]),
);

/** The texts of documents, as the tools use them. */
export class LibraryService {
  readonly #clock: Clock;
  /** The addresses that a failed read was for, by its error. A call that waited for it can have wanted other pages. */
  readonly #failed = new WeakMap<object, string>();
  readonly #options: LibraryServiceOptions;
  readonly #reader: DocumentReader;
  readonly #reads: SharedLoads<Reading>;
  /** Texts that wait for the write lock, by the key of their read. */
  readonly #unwritten = new Map<string, FreshText>();
  /** Rows whose use is still to be noted. */
  readonly #used = new Set<number>();
  readonly #uses: SharedLoads<void>;

  constructor(options: LibraryServiceOptions) {
    const { clock = SYSTEM_CLOCK } = options;
    this.#clock = clock;
    this.#options = options;
    this.#reader = new DocumentReader({ ...options, clock });
    this.#reads = new SharedLoads(clock);
    this.#uses = new SharedLoads(clock);
  }

  /** The stored text that `open()` would answer a call with at once. Undefined when it would ask the publisher first, and when there is no text. It reads the store and loads nothing. */
  stored(request: OpenRequest): StoredDocument | undefined {
    const target = this.#target(request);
    if (!target) return;
    const kept = this.#kept(target, request, 'call');
    if (!kept?.stored || !kept.isSound) return;
    if (!kept.stored.partial) return kept.stored;
    const held = this.#load(target, kept.stored, request);
    return held && isComplete(held) ? kept.stored : undefined;
  }

  /** What is stored of a document's latest version: its text, even when the publisher has to be asked first whether that has changed, or the note that it has none. Undefined when the list names a later version. It reads the store and loads nothing. */
  latest(entry: CatalogEntry): StoredDocument | undefined {
    const target = this.#target({ entry });
    const stored = target && this.#options.documents.find(target.row);
    if (!stored) return;
    const { stamp, state, version } = stored;
    const isListed = stamp
      ? isStillLatest({ stamp, version }, target.entry, this.#clock.now())
      : state === 'unreadable';
    return isListed ? stored : undefined;
  }

  /**
   * A document's text: the stored one while it answers for what is asked, else read from the publisher and stored.
   *
   * Calls for the same text share one read. A call that runs out of time leaves the read going, for five minutes at most, or fifteen when the background fill began it. When a stored text has to be checked or parsed again, a call waits five seconds for that and then takes what is stored.
   *
   * With `fill` as its priority it also reads a text again that is `pending`, writes under the lease, and never falls back on what is stored.
   *
   * @throws McpError `source_unavailable`, the publisher's own failure or a deadline that came first (`data.isReading` says whether the read goes on), when nothing stored will do. `document_not_found` when the entry has left the catalog. `lease_lost`, for the fill alone. The caller's cancellation, as its signal has it.
   */
  async open(
    request: OpenRequest,
    scope: CallScope,
  ): Promise<Extract<OpenOutcome, { state: 'open' | 'unreadable' | 'no_such_version' }>> {
    const outcome = await this.#open(request, scope);
    if (outcome.state === 'failed') throw outcome.error;
    if (outcome.state !== 'late') return outcome;
    const { body, id } = outcome.entry;
    const { isReading } = outcome;
    throw serviceUnavailable(
      isReading
        ? `${id} is still being read from ${BODIES[body].name}.`
        : `No time was left to read ${id} from ${BODIES[body].name}.`,
      { reason: 'source_unavailable', body, document: id, isReading },
    );
  }

  /**
   * Opens several documents within one deadline, in the order given, some of them side by side. Each request has its outcome at its own place, whatever became of the others. Once the time is up, those that are stored are still answered.
   *
   * Rejects only for the caller's cancellation, when the server stops, and when the store can't be read.
   */
  async openMany(requests: readonly OpenRequest[], scope: CallScope): Promise<OpenOutcome[]> {
    const outcomes: OpenOutcome[] = [];
    const waiting = requests.entries();
    const work = async () => {
      for (const [i, request] of waiting) {
        const outcome = await this.#open(request, scope);
        if (outcome.state === 'failed') logMistake(outcome.error, outcome.entry);
        outcomes[i] = outcome;
      }
    };
    const ends = await Promise.allSettled(Array.from({ length: MOST_AT_ONCE }, work));
    for (const end of ends) if (end.status === 'rejected') throw end.reason;
    return outcomes;
  }

  /** Stops every read and waits for it. Close it before the catalog. */
  async close(): Promise<void> {
    await Promise.all([this.#reads.close(), this.#uses.close()]);
  }

  /** The store's answer when it will do, else the publisher's. */
  async #open(request: OpenRequest, scope: CallScope): Promise<OpenOutcome> {
    throwIfCancelled(scope);
    const target = this.#target(request);
    if (!target) {
      const { entry } = request;
      const error = notFound(`${entry.id} is no longer in its publisher's list.`, {
        reason: 'document_not_found',
        body: entry.body,
        document: entry.id,
      });
      return { state: 'failed', entry, error };
    }
    const kept = this.#kept(target, request, scope.priority);
    const held = kept?.stored && this.#load(target, kept.stored, request);
    const miss: Miss | undefined = kept?.why && { state: 'unreadable', why: kept.why };
    if (kept?.isSound && held && isComplete(held)) return this.#opened(held, target, scope, miss);
    if (miss && !held) return { ...miss, entry: target.entry };

    const outcome = await this.#read(target, request, scope, held, kept?.isSound);
    const { textVersion } = request;
    if (outcome.state !== 'open' || textVersion === undefined || target.version) return outcome;
    const { document, entry } = outcome;
    return document.version === textVersion
      ? outcome
      : { state: 'no_such_version', entry, found: document.version };
  }

  /** What to read, and from which source. Undefined when the entry has left the catalog. */
  #target({ entry: { id }, version }: OpenRequest): Target | undefined {
    const { catalog, database, entries } = this.#options;
    return database.read(() => {
      const row = entries.byId(id)?.rowid;
      const entry = catalog.entry(id);
      const source = catalog.sourceOf(id);
      if (row === undefined || !entry || !source) return;
      // The version that the list has for the latest is read as the latest, so that it is stored and checked as that.
      const isLatest = version?.isLatest === true && isListedVersion(entry, version.version);
      const { adapter, refreshMs } = source;
      return { adapter, entry, refreshMs, row, ...(version && !isLatest && { version }) };
    });
  }

  /** What is stored for a request: a text, a note that there is none to read, or both. Undefined when only the publisher can tell. */
  #kept(
    { adapter, entry, refreshMs, row, version }: Target,
    { textVersion }: OpenRequest,
    priority: CallScope['priority'],
  ): Kept | undefined {
    const { documents } = this.#options;
    const name = version?.version ?? textVersion;
    if (name !== undefined) {
      const stored = documents.find(row, name);
      return stored?.stamp && { isSound: isParsedAlike(stored, adapter), stored };
    }

    const stored = documents.find(row);
    if (!stored) return;
    const { stamp, state } = stored;
    const now = this.#clock.now();
    const why = state === 'unreadable' ? REASONS.get(stored.error) : undefined;
    // Asking for a broken link again costs one request, and it can have been mended.
    const isNoted =
      why !== undefined && why !== 'broken_link' && this.#age(stored.usedAt) < refreshMs;
    if (!stamp || !isStillLatest({ stamp, version: stored.version }, entry, now)) {
      return isNoted ? { isSound: true, why } : undefined;
    }
    if (isNoted) return { isSound: true, stored, why };
    // The fill has been told to read it again.
    const isQueued = priority === 'fill' && state === 'pending';
    const isDue = isCheckDue({ stamp }, entry, { now, refreshMs });
    return { isSound: !isQueued && !isDue && isParsedAlike(stored, adapter), stored };
  }

  #load({ entry }: Target, stored: StoredDocument, request: OpenRequest): Held | undefined {
    const document = this.#options.documents.load(stored.rowid);
    if (!document) return;
    const isLatest = document.isLatest && isStillLatest(document, entry, this.#clock.now());
    return hold(
      { document: { ...document, isLatest }, stored },
      request.addresses ?? [],
      entry.pages,
    );
  }

  /**
   * Asks the publisher until the request is met or can't be: with the calls that already wait for this text, then for the pages that are wanted, then for the whole document, since a section that some pages lack can be on another.
   *
   * @param held What is stored, when it is the right text. It is the answer when the publisher gives none.
   * @param isSound Whether `held` can stand as it is, and only lacks pages.
   */
  async #read(
    target: Target,
    request: OpenRequest,
    scope: CallScope,
    held: Held | undefined,
    isSound = false,
  ): Promise<OpenOutcome> {
    const { entry, row, version } = target;
    const { addresses = [] } = request;
    const key = `${entry.id} ${version?.version ?? ''}`;
    const latest = version ? undefined : this.#options.documents.find(row);
    // Pages of a new text are not stored in place of the whole of an old one, so then the whole is read.
    const canReadPages = !latest?.stamp || latest.partial;
    let best = held;
    let wanted = canReadPages ? (held && isSound ? held.unsettled : addresses) : [];
    for (;;) {
      const asked = JSON.stringify(wanted);
      const isMine = this.#reads.startedAt(key) === undefined;
      const isSpare = scope.priority === 'call' && best !== undefined && hasAll(best);
      const waitUntil = isSpare ? this.#clock.now() + CHECK_WAIT_MS : scope.deadlineAt;
      const wait: CallScope = {
        deadlineAt: Math.min(scope.deadlineAt, waitUntil),
        priority: scope.priority,
        signal: scope.signal,
      };
      const reading = await this.#join(target, key, wanted, scope, wait);
      if (reading.state === 'failed' && !isMine) {
        const { error } = reading;
        const other = error instanceof Error ? this.#failed.get(error) : undefined;
        if (other !== undefined && other !== asked) continue;
      }
      // The time can also be up while the text waits for the write lock.
      const unwritten = reading.state === 'late' ? this.#unwritten.get(key) : undefined;
      const text = reading.state === 'read' ? reading : unwritten;
      if (text) {
        const now = hold(text, addresses, this.#entryNow(entry).pages);
        const isAnswer = isMine && (wanted.length === 0 || (text.isAnswer && hasAll(now)));
        if (isAnswer || isComplete(now)) return this.#opened(now, target, scope);
        // Another caller's pages are no better to fall back on than a whole older text.
        const isLess = best && (!best.document.partial || now.missing.length > best.missing.length);
        if (!isLess) best = now;
        wanted = isMine || !canReadPages ? [] : now.unsettled;
      }
      if (reading.state === 'read') continue;
      const miss: Miss =
        reading.state === 'late'
          ? { state: 'late', isReading: this.#reads.startedAt(key) !== undefined }
          : reading;
      // The fill has to hear that its read failed. A caller has a use for the older text.
      if (!best || !hasSome(best) || scope.priority === 'fill') {
        return { ...miss, entry: this.#entryNow(entry) };
      }
      if (miss.state === 'failed') logMistake(miss.error, entry);
      return this.#opened(best, target, scope, miss);
    }
  }

  /** Waits for the read of a text, and starts it when there is none. Tells a failure and a spent deadline, which are answers, from a cancellation, which ends the call. */
  async #join(
    target: Target,
    key: string,
    wanted: readonly Locator[],
    scope: CallScope,
    wait: CallScope,
  ): Promise<Reading | { state: 'failed'; error: unknown } | { state: 'late' }> {
    try {
      const arrival = await this.#reads.join(key, wait, readPolicy(target.entry.id, wait), (own) =>
        this.#run(target, key, wanted, own),
      );
      return arrival.state === 'late' ? arrival : arrival.value;
    } catch (error) {
      throwIfCancelled(scope);
      if (isStopping(error)) throw error;
      return { state: 'failed', error };
    }
  }

  /** The work of one shared read. */
  async #run(
    target: Target,
    key: string,
    wanted: readonly Locator[],
    own: LoadScope,
  ): Promise<Reading> {
    let mine: FreshText | undefined;
    try {
      const pages = wanted.length > 0 ? wanted : undefined;
      return await this.#reader.read(target, pages, own, (text) => {
        mine = text;
        this.#unwritten.set(key, text);
      });
    } catch (error) {
      if (error instanceof Error) this.#failed.set(error, JSON.stringify(wanted));
      throw error;
    } finally {
      // A read that was stopped can end after the next one for this text has begun.
      if (mine && this.#unwritten.get(key) === mine) this.#unwritten.delete(key);
    }
  }

  #opened(
    { document, missing, stored }: Held,
    { entry }: Target,
    { priority }: CallScope,
    miss?: Miss,
  ): Opened {
    const now = this.#entryNow(entry);
    if (stored && priority === 'call') this.#noteUse(stored, now);
    return {
      state: 'open',
      document,
      entry: now,
      unread: missing,
      ...(miss && { miss }),
      ...(stored && { stored }),
    };
  }

  #entryNow(entry: CatalogEntry): CatalogEntry {
    return this.#options.catalog.entry(entry.id) ?? entry;
  }

  /** Milliseconds since a time, or until it when the clock has been set back. */
  #age(at: string | undefined): number {
    if (at === undefined) return Number.POSITIVE_INFINITY;
    return Math.abs(this.#clock.now() - Date.parse(at));
  }

  /** Keeps a document from being deleted that isn't part of the index. Nobody waits for it. */
  #noteUse({ rowid, scope, state, usedAt }: StoredDocument, { indexable }: CatalogEntry): void {
    if (scope === 'index' && indexable) return;
    // Then it says since when there is nothing to read.
    if (state === 'unreadable' || this.#age(usedAt) < USE_NOTED_FOR_MS) return;
    this.#used.add(rowid);
    this.#uses.start('used', USE_POLICY, ({ signal }) => this.#writeUses(signal));
  }

  async #writeUses(signal: AbortSignal): Promise<void> {
    const { database, documents } = this.#options;
    while (this.#used.size > 0) {
      const rowids = [...this.#used];
      const at = new Date(this.#clock.now()).toISOString();
      try {
        await database.write(() => documents.markUsed(rowids, at), { signal });
      } catch (error) {
        if (storeFailure(error) === undefined) throw error;
        // They stay in the set, and go along with the next one.
        return;
      }
      for (const rowid of rowids) this.#used.delete(rowid);
    }
  }
}

const readPolicy = (id: string, { priority }: Pick<CallScope, 'priority'>): LoadPolicy => ({
  goesOnAlone: false,
  limitMs: priority === 'fill' ? FILL_READ_LIMIT_MS : READ_LIMIT_MS,
  name: nameOf(id),
});

const USE_POLICY: LoadPolicy = {
  goesOnAlone: true,
  limitMs: READ_LIMIT_MS,
  name: 'The list of documents just used',
};

/** For the log. */
const nameOf = (id: string) => `The text of ${id}`;

/** A failure that ends up in a result is the publisher's or the store's. Anything else is a mistake in this server, and nobody would hear of it. */
function logMistake(error: unknown, { id }: CatalogEntry): void {
  if (!(error instanceof McpError)) logFailure(nameOf(id), error);
}
