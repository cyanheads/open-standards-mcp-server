/**
 * @fileoverview The publishers' lists as every tool uses them: which documents exist, what a citation means, whether a document still stands, and which versions it has.
 * @module src/services/catalog/catalog-service
 */

import { logger, requestContextService } from '@cyanheads/mcp-ts-core/utils';
import { BODIES } from '../../domain/bodies.js';
import type {
  BodyId,
  CatalogEntry,
  DocumentVersion,
  Erratum,
  Locator,
  ParsedDocument,
} from '../../domain/model.js';
import { type ParsedCitation, parseReference } from '../../domain/reference/parse.js';
import { type ResolvedReference, resolveReference } from '../../domain/reference/resolve.js';
import type {
  CallScope,
  DetailEntry,
  HostClient,
  ListContent,
  ListedEntry,
  ListId,
  SourceAdapter,
  StatedChange,
} from '../sources/source-adapter.js';
import type { CatalogStore, StoredEntry } from '../store/catalog-store.js';
import { type Database, storeFailure } from '../store/database.js';
import type { DefinitionStore } from '../store/definition-store.js';
import { CatalogReader } from './catalog-reader.js';
import { type ListListener, ListLoader, type UnreadList, withPublisher } from './list-loader.js';
import { ListPlan, type PlannedList } from './list-plan.js';
import {
  type Arrival,
  type Clock,
  isStopping,
  type LoadPolicy,
  SharedLoads,
  SYSTEM_CLOCK,
  sourceIo,
  throwIfCancelled,
  within,
} from './shared-loads.js';

/** How long a call waits for a document's own page when the page only adds to what the list says. */
const DETAIL_WAIT_MS = 5000;
/** A longer query isn't looked up with two of its words as one. */
const MOST_NAME_WORDS = 8;
/** A page, or a publisher's record of versions, takes a few requests. */
const PAGE_LIMIT_MS = 120_000;

export interface CatalogServiceOptions {
  /** Every adapter once. A citation that several lists could hold is looked up in them in this order. */
  adapters: readonly SourceAdapter[];
  clock?: Clock;
  database: Database;
  definitions: DefinitionStore;
  http: HostClient;
  /** Made with `entryFacts` as its `describe`. */
  store: CatalogStore;
}

/** Something a complete answer needed and did not get. */
export interface Unread {
  body: BodyId;
  /** True for a supplemental deferred list whose unread state does not make lookups unavailable. */
  deferred?: true;
  /** Why it could not be read. Absent: the time ran out, and it may still be on its way. */
  error?: unknown;
  /** Separate collections that can be absent while the main list is available. */
  list?: ListId;
  /** `page`: the publisher's page of the document. `versions`: its record of the document's versions. */
  what: 'list' | 'page' | 'versions';
}

/** What a citation means. */
export type CatalogAnswer =
  | {
      outcome: 'found';
      /** Ids that share the name and were set aside because they are not current. */
      alsoNamed: string[];
      /** Several when the citation names a group. */
      entries: CatalogEntry[];
      erratum?: Erratum;
      locator?: Locator;
      /** The version the text must have, `5.2.0`, which only reading it shows: compare it with `ParsedDocument.version`. */
      textVersion?: string;
      /** Lists that could hold another document of this name. */
      unread: Unread[];
      /** Absent: the latest. */
      version?: DocumentVersion;
    }
  | { outcome: 'ambiguous'; candidates: CatalogEntry[]; unread: Unread[] }
  | {
      /** `not_found` only when every list, page, and record that could hold it was read. Otherwise it is `unavailable`, and `unread` says what wasn't. */
      outcome: 'never_issued' | 'not_found' | 'not_covered' | 'unavailable';
      /** The publisher's name, with `not_covered` and `unavailable`. */
      body?: string;
      /** With `not_found` for an RFC: the highest number the index has. */
      highestRfc?: number;
      /** The version no entry has. */
      missingVersion?: string;
      near: CatalogEntry[];
      unread: Unread[];
      /** With `missingVersion`: the entry's versions, newest first, when its publisher lists them. */
      versions?: DocumentVersion[];
    };

/** An entry with what its own page adds. */
export interface DetailedEntry {
  entry: CatalogEntry;
  /** Why the page could not be read. */
  error?: unknown;
  /** False when the publisher has a page for the document and it failed, took too long, or wasn't there. `entry` is then what was stored before, and its `detailReadAt` says when the page was last read, if ever. */
  isChecked: boolean;
  /** Its publisher has no page at that address. */
  isGone?: true;
}

/** The versions of one entry. */
export type VersionList =
  | {
      state: 'read';
      /** The publisher has more versions than are here: one for every change. `versionOn()` finds one by its date. */
      isPartial: boolean;
      /** Newest first. */
      versions: DocumentVersion[];
    }
  /** Without `error` the time ran out. */
  | { state: 'unread'; error?: unknown };

/** The version in force on a day. */
export type VersionOnDate =
  | { state: 'read'; version: DocumentVersion }
  /** The day is before the first version. `versions` are those the publisher lists, newest first. */
  | { state: 'none'; versions: DocumentVersion[] }
  /** Without `error` the time ran out. */
  | { state: 'unread'; error?: unknown };

/** What a publisher itself says changed between two texts. */
export type ChangeList =
  /** `changes` is empty when it keeps no such list, or has nothing for these two. `more` is the address of its whole list when that holds more than is here. `limited` is set when a fixed cap cut the list short. */
  | {
      state: 'read';
      changes: StatedChange[];
      limited?: { count: number; oldest: string };
      more?: string;
    }
  /** Without `error` the time ran out. */
  | { state: 'unread'; error?: unknown };

/** What is known of one list. */
export interface ListStatus {
  bodies: readonly BodyId[];
  /** True for a supplemental deferred list that starts in the background without blocking calls. */
  deferred?: true;
  gives: readonly ListContent[];
  /** Its refresh is two intervals late. */
  isLate: boolean;
  list: ListId;
  /** For a list that comes in parts. `isReading`: this process is reading them now, one after the other. */
  parts?: { isReading?: true; read: number; total: number };
  /** ISO 8601. Absent when it has never been read. */
  readAt?: string;
}

/** A page that was read. What it says is in the store, or else in `unstored`, when the store could not be written. */
interface PageRead {
  unstored?: StoredEntry;
}

/** The lists, as the tools use them. */
export class CatalogService {
  readonly #clock: Clock;
  readonly #database: Database;
  readonly #changes: SharedLoads<{
    changes: StatedChange[];
    limited?: { count: number; oldest: string };
    more?: string;
  }>;
  readonly #details: SharedLoads<PageRead | undefined>;
  readonly #http: HostClient;
  readonly #loader: ListLoader;
  readonly #onDate: SharedLoads<DocumentVersion | undefined>;
  readonly #plan: ListPlan;
  readonly #store: CatalogStore;
  readonly #versions: SharedLoads<DocumentVersion[]>;

  /** @throws Error when the adapters' lists don't fit together. */
  constructor(options: CatalogServiceOptions) {
    const { adapters, clock = SYSTEM_CLOCK, database, definitions, http, store } = options;
    this.#clock = clock;
    this.#database = database;
    this.#http = http;
    this.#store = store;
    this.#plan = new ListPlan(adapters);
    this.#loader = new ListLoader({ clock, database, definitions, http, plan: this.#plan, store });
    this.#changes = new SharedLoads(clock);
    this.#details = new SharedLoads(clock);
    this.#onDate = new SharedLoads(clock);
    this.#versions = new SharedLoads(clock);
  }

  /**
   * Makes sure of the lists that hold something, for some publishers or for all, parts included. It waits only for what has never been read, a call for up to 15 seconds, and returns the lists that still haven't been. Deferred lists start in the background and are omitted from call-lane results unless `includeDeferred` is true.
   *
   * Rejects only for the caller's cancellation and when the server stops.
   */
  async load(
    {
      bodies,
      gives,
      includeDeferred = false,
    }: { bodies?: readonly BodyId[]; gives: ListContent; includeDeferred?: boolean },
    scope: CallScope,
  ): Promise<UnreadList[]> {
    const lists = this.#plan.giving(gives, bodies).map(({ id }) => id);
    const unread = await this.#loader.ready(lists, scope);
    await Promise.all(lists.map((list) => this.#loader.readParts(list, scope)));
    return scope.priority === 'fill' || includeDeferred
      ? unread
      : unread.filter(({ deferred }) => !deferred);
  }

  /** What is known of every list, or of those of some publishers. It reads the store and loads nothing. */
  lists(bodies?: readonly BodyId[]): ListStatus[] {
    const states = this.#store.lists();
    return this.#plan
      .all()
      .filter((list) => bodies === undefined || list.bodies.some((body) => bodies.includes(body)))
      .map(({ bodies: own, deferred, gives, id, refreshMs }) => {
        const readAt = states.get(id)?.stamp?.readAt;
        const parts = this.#store.parts(id);
        return {
          bodies: own,
          ...(deferred && { deferred: true as const }),
          gives: [...gives],
          isLate: readAt !== undefined && this.#age(readAt) >= 3 * refreshMs,
          list: id,
          ...(parts.length > 0 && {
            parts: {
              ...(this.#loader.isReadingParts(id) && { isReading: true }),
              read: parts.filter(({ stamp }) => stamp).length,
              total: parts.length,
            },
          }),
          ...(readAt !== undefined && { readAt }),
        };
      });
  }

  /** How many documents the stored lists of each publisher name, current or not. A publisher is absent while they name none. */
  documentCounts(): Map<string, number> {
    return this.#store.countByBody();
  }

  /** Calls `listener` after each new copy of a list that this process stores. The function it returns ends that. */
  onListChange(listener: ListListener): () => void {
    return this.#loader.onChange(listener);
  }

  /** By id, without regard to case. It reads the store and loads nothing. */
  entry(id: string): CatalogEntry | undefined {
    return this.#database.read(() => new CatalogReader(this.#store).entry(id));
  }

  /** By the row numbers a search gives. One that is gone is absent. */
  entries(rowids: readonly number[]): Map<number, CatalogEntry> {
    return this.#database.read(() => {
      const reader = new CatalogReader(this.#store);
      const stored = this.#store.byRowids(rowids);
      return new Map([...stored].map(([rowid, entry]) => [rowid, reader.toEntry(entry)]));
    });
  }

  /**
   * The documents that some words are a name of, in the order in which a citation gives them: `SMTP`, `TLS 1.3`, `web socket` for WebSocket. None for words that only mention one. It reads the store and loads nothing.
   */
  named(words: string): CatalogEntry[] {
    const written = words.trim().split(/\s+/);
    // A name of two words can be written as one by its publisher. Each form is several lookups, and a long query is no name.
    const pairs = written.length > MOST_NAME_WORDS ? [] : written.slice(1);
    const joined = pairs.map((word, i) =>
      written
        .with(i, `${written[i]}${word}`)
        .toSpliced(i + 1, 1)
        .join(' '),
    );
    for (const name of [words, ...joined]) {
      const citation = parseReference(name);
      if (!citation) continue;
      // Drop mentions so only a direct name/id resolves, never prose that merely mentions one.
      const { mentions: _, ...withoutMentions } = citation;
      const direct =
        citation.target.kind === 'name' && citation.mentions?.length ? withoutMentions : citation;
      const result = this.#look(direct, new Set());
      if (result.outcome === 'ambiguous') return [...result.candidates];
      if (result.outcome === 'found' && !result.locator) return [...result.entries];
    }
    return [];
  }

  /** The stored errata of a document, in the order they were reported. `load({ gives: 'errata' })` makes sure of them. */
  errata(id: string): Erratum[] {
    const stored = this.#store.byId(id);
    return stored ? this.#store.errata(stored.rowid) : [];
  }

  /** The adapter that reads an entry's text, and the interval of its list. Undefined when the entry has left the catalog. */
  sourceOf(id: string): Pick<PlannedList, 'adapter' | 'refreshMs'> | undefined {
    const stored = this.#store.byId(id);
    return stored && this.#plan.list(stored.list);
  }

  /**
   * What a citation means, with its version settled. It waits for the lists the citation needs and for no others, and for a publisher's page or record of versions when only that can tell.
   *
   * Rejects only for the caller's cancellation and when the server stops.
   */
  async resolve(reference: string | ParsedCitation, scope: CallScope): Promise<CatalogAnswer> {
    const citation = typeof reference === 'string' ? parseReference(reference) : reference;
    if (!citation) return { outcome: 'not_found', near: [], unread: [] };

    // An id copied from an earlier answer needs no more than its own list plus any deferred lists for that publisher.
    const { written = '' } = citation;
    const copied = written === '' ? undefined : this.#store.byId(written);
    const isCopied = copied?.entry.id === written && /[^\p{L}]/u.test(written);
    const rounds = isCopied
      ? [
          [
            ...new Set([
              copied.list,
              ...this.#plan
                .giving('entries', [copied.entry.body])
                .filter(({ deferred }) => deferred)
                .map(({ id }) => id),
            ]),
          ],
        ]
      : this.#plan.rounds(citation);
    // A list of a round that isn't reached was never asked for, so it is no gap in the answer.
    const asked = new Set<ListId>();
    const failures = new Map<ListId, unknown>();

    let result: ResolvedReference | undefined;
    for (const round of rounds) {
      for (const { error, list } of await this.#loader.ready(round, scope)) {
        failures.set(list, error);
      }
      for (const list of round) asked.add(list);
      result = this.#look(citation, asked);
      if (result.editorDraft) break;
      if (result.outcome !== 'not_found' && result.outcome !== 'unavailable') break;
    }
    result ??= this.#look(citation, asked);

    if (result.outcome === 'not_found' && result.needs?.kind === 'entry') {
      const { body, ids } = result.needs;
      const missed = await this.#findPage(body, ids, scope);
      if (missed) {
        return {
          outcome: 'unavailable',
          body: BODIES[body].name,
          near: result.near,
          unread: [{ what: 'page', body, ...missed }],
        };
      }
      result = this.#look(citation, asked);
    }
    return await this.#settle(result, this.#unreadLists(asked, failures), scope);
  }

  /**
   * An entry with what its own page adds. The page is read when the publisher has one and it hasn't been read within the list's interval. A failure or a spent budget gives the stored entry back, and says so.
   *
   * @param waitMs How long to wait inside the caller's deadline. The read goes on after that.
   */
  async detail(
    entry: CatalogEntry,
    scope: CallScope,
    waitMs = DETAIL_WAIT_MS,
  ): Promise<DetailedEntry> {
    const stored = this.#store.byId(entry.id);
    if (!stored) return { entry, isChecked: false };
    const planned = this.#plan.list(stored.list);
    const { detailReadAt } = stored;
    const isFresh = detailReadAt !== undefined && this.#age(detailReadAt) < planned.refreshMs;
    if (!planned.adapter.detail || isFresh) {
      return { entry: this.entry(entry.id) ?? entry, isChecked: true };
    }
    const budget = within(scope, waitMs, this.#clock);
    const read = await this.#attempt(scope, () =>
      this.#details.join(entry.id.toLowerCase(), budget, pagePolicy(entry.id), (own) =>
        this.#readPage(planned, stored, own),
      ),
    );
    const now = this.entry(entry.id) ?? entry;
    if (read.state === 'unread') return { entry: now, isChecked: false, ...read.why };
    if (!read.value) return { entry: now, isChecked: false, isGone: true };
    const { unstored } = read.value;
    return {
      entry: unstored
        ? this.#database.read(() => new CatalogReader(this.#store).toEntry(unstored))
        : now,
      isChecked: true,
    };
  }

  /** The versions of an entry. One whose publisher keeps a single text has that one. */
  async versions(entry: CatalogEntry, scope: CallScope): Promise<VersionList> {
    const source = this.#plannedOf(entry);
    const isPartial = source?.adapter.versionAt !== undefined;
    if (!source?.adapter.versions) {
      return { state: 'read', isPartial, versions: ownVersion(entry) };
    }
    const { adapter, bodies } = source;
    const read = await this.#attempt(scope, () =>
      this.#versions.join(entry.id, scope, versionPolicy(entry.id), async (own) => {
        try {
          return (await adapter.versions?.(entry, sourceIo(own, this.#http))) ?? [];
        } catch (error) {
          throw withPublisher(error, bodies);
        }
      }),
    );
    return read.state === 'unread'
      ? { state: 'unread', ...read.why }
      : { state: 'read', isPartial, versions: read.value };
  }

  /** The version of an entry in force at the end of a day, `YYYY-MM-DD`. */
  async versionOn(entry: CatalogEntry, date: string, scope: CallScope): Promise<VersionOnDate> {
    const source = this.#plannedOf(entry);
    if (!source?.adapter.versionAt) {
      const list = await this.versions(entry, scope);
      if (list.state === 'unread') return list;
      const version = list.versions.find(
        ({ published }) => published !== undefined && published <= date,
      );
      return version ? { state: 'read', version } : { state: 'none', versions: list.versions };
    }
    const { adapter, bodies } = source;
    const read = await this.#attempt(scope, () =>
      this.#onDate.join(`${entry.id} ${date}`, scope, versionPolicy(entry.id), async (own) => {
        try {
          return await adapter.versionAt?.(entry, date, sourceIo(own, this.#http));
        } catch (error) {
          throw withPublisher(error, bodies);
        }
      }),
    );
    if (read.state === 'unread') return { state: 'unread', ...read.why };
    return read.value ? { state: 'read', version: read.value } : { state: 'none', versions: [] };
  }

  /** A publisher's own list of changes between two texts of one specification, in its words. `entry` is that of the newer one. */
  async statedChanges(
    entry: CatalogEntry,
    older: ParsedDocument,
    newer: ParsedDocument,
    scope: CallScope,
  ): Promise<ChangeList> {
    const source = this.#plannedOf(entry);
    if (!source?.adapter.statedChanges) return { state: 'read', changes: [] };
    const { adapter, bodies } = source;
    const key = [older, newer].map(({ entryId, version }) => `${entryId} ${version}`).join(' ');
    const read = await this.#attempt(scope, () =>
      this.#changes.join(key, scope, versionPolicy(entry.id), async (own) => {
        try {
          return (
            (await adapter.statedChanges?.(older, newer, sourceIo(own, this.#http))) ?? {
              changes: [],
            }
          );
        } catch (error) {
          throw withPublisher(error, bodies);
        }
      }),
    );
    if (read.state === 'unread') return { state: 'unread', ...read.why };
    return { state: 'read', ...read.value };
  }

  /** Stops every load and waits for it. Close first whatever waits for these. */
  async close(): Promise<void> {
    await Promise.all([
      this.#loader.close(),
      this.#changes.close(),
      this.#details.close(),
      this.#versions.close(),
      this.#onDate.close(),
    ]);
  }

  /** Milliseconds since a time, or until it when the clock has been set back. */
  #age(at: string): number {
    return Math.abs(this.#clock.now() - Date.parse(at));
  }

  #plannedOf({ id }: CatalogEntry): PlannedList | undefined {
    const stored = this.#store.byId(id);
    return stored && this.#plan.list(stored.list);
  }

  #look(citation: ParsedCitation, asked: ReadonlySet<ListId>): ResolvedReference {
    return this.#database.read(() => {
      // Deferred lists do not turn misses into unavailable or add namesake warnings on unrelated matches.
      const unread = this.#unreadLists(asked)
        .filter(({ deferred }) => !deferred)
        .map(({ body }) => body);
      return resolveReference(citation, new CatalogReader(this.#store, () => unread));
    });
  }

  /** Those of the lists that have never been read and can hold a document, with why. */
  #unreadLists(
    lists: ReadonlySet<ListId>,
    failures: ReadonlyMap<ListId, unknown> = new Map(),
  ): Unread[] {
    const states = this.#store.lists();
    return [...lists]
      .filter((list) => !states.get(list)?.stamp)
      .flatMap((list): Unread[] => {
        const { bodies, deferred, gives } = this.#plan.list(list);
        if (!gives.has('entries') && !gives.has('errata')) return [];
        const [body] = bodies;
        const error = failures.get(list);
        const supplemental = deferred || list === 'opentelemetry-semconv' || gives.has('errata');
        return body
          ? [
              {
                what: 'list',
                body,
                ...(deferred && { deferred: true as const }),
                ...(supplemental && { list }),
                ...(error !== undefined && { error }),
              },
            ]
          : [];
      });
  }

  /** Tells a load's failure and a spent deadline, which an answer reports, from a cancellation, which ends the call. */
  async #attempt<T>(
    scope: CallScope,
    load: () => Promise<Arrival<T>>,
  ): Promise<{ state: 'read'; value: T } | { state: 'unread'; why: { error?: unknown } }> {
    try {
      const arrival = await load();
      return arrival.state === 'late'
        ? { state: 'unread', why: {} }
        : { state: 'read', value: arrival.value };
    } catch (error) {
      throwIfCancelled(scope);
      if (isStopping(error)) throw error;
      return { state: 'unread', why: { error } };
    }
  }

  /** Asks the publisher's own pages for a document no list has, and stores what it finds. Returns why, when a page could not be read. */
  async #findPage(
    body: BodyId,
    ids: readonly string[],
    scope: CallScope,
  ): Promise<{ error?: unknown } | undefined> {
    for (const id of ids) {
      const planned = this.#plan
        .holding({ kind: 'id', body, id })
        .find(({ adapter, gives }) => adapter.detail && gives.has('entries'));
      if (!planned) continue;
      const read = await this.#attempt(scope, () =>
        this.#details.join(id.toLowerCase(), scope, pagePolicy(id), (own) =>
          this.#readPage(planned, id, own),
        ),
      );
      if (read.state === 'unread') return read.why;
      if (read.value) return;
    }
    return;
  }

  /** Reads the page of a stored entry, or of an id that no list has, and stores what it says over the entry as it is by then, along with any unlisted entries read on the way to its replacements. */
  async #readPage(
    { adapter, bodies, id: list }: PlannedList,
    target: StoredEntry | string,
    scope: CallScope,
  ): Promise<PageRead | undefined> {
    const given = typeof target === 'string' ? undefined : target;
    let page: DetailEntry | undefined;
    try {
      page = await adapter.detail?.(
        typeof target === 'string'
          ? { id: target }
          : { entry: this.#database.read(() => new CatalogReader(this.#store).toEntry(target)) },
        sourceIo(scope, this.#http),
      );
    } catch (error) {
      throwIfCancelled(scope);
      throw withPublisher(error, bodies);
    }
    if (!page) return;
    const { also = [], ...found } = page;
    this.#loader.reportStatuses([found, ...also]);
    const readAt = new Date(this.#clock.now()).toISOString();
    try {
      await this.#database.write(
        () => {
          const now = this.#store.byId(found.id);
          // Another process has read the page since.
          if (now?.detailReadAt === undefined || now.detailReadAt < readAt) {
            this.#store.putDetail(
              now?.list ?? list,
              onTop(found, given?.entry, now?.entry),
              readAt,
            );
          }
          const primaryId = found.id.toLowerCase();
          for (const extra of also) {
            if (extra.id.toLowerCase() === primaryId) continue;
            const existing = this.#store.byId(extra.id);
            if (existing?.listed) continue;
            if (existing?.detailReadAt !== undefined && existing.detailReadAt >= readAt) continue;
            this.#store.putDetail(existing?.list ?? list, extra, readAt);
          }
        },
        { signal: scope.signal },
      );
      return {};
    } catch (error) {
      throwIfCancelled(scope);
      // A document that no list has can only be found in the store.
      if (!given || storeFailure(error) === undefined || isStopping(error)) throw error;
      logger.warning(
        `The page of ${found.id} was read and could not be stored: ${error instanceof Error ? error.message : String(error)}`,
        requestContextService.createRequestContext({ operation: 'storePage' }),
      );
      const now = this.#store.byId(found.id) ?? given;
      const entry = onTop(found, given.entry, now.entry);
      return { unstored: { ...now, detailReadAt: readAt, entry } };
    }
  }

  /** The answer for a resolution, once the version or the date it needs has been looked up. */
  async #settle(
    result: ResolvedReference,
    lists: Unread[],
    scope: CallScope,
  ): Promise<CatalogAnswer> {
    const required = lists.filter(({ deferred }) => !deferred);
    const deferred = lists.filter(({ deferred }) => deferred);
    const deferredFor = (entries: readonly CatalogEntry[]) =>
      deferred.filter(({ body }) => entries.some((entry) => entry.body === body));

    if (result.outcome === 'ambiguous') {
      const { candidates, unread } = result;
      return {
        outcome: 'ambiguous',
        candidates,
        unread: [...(unread ? required : []), ...deferredFor(candidates)],
      };
    }
    if (result.outcome !== 'found') {
      const { body, highestRfc, missingVersion, near, outcome } = result;
      return {
        outcome,
        near,
        unread: outcome === 'unavailable' ? required : outcome === 'not_found' ? deferred : [],
        ...(body !== undefined && { body }),
        ...(highestRfc !== undefined && { highestRfc }),
        ...(missingVersion !== undefined && { missingVersion }),
      };
    }

    const { alsoNamed, entries, locator, needs } = result;
    const answer = {
      outcome: 'found' as const,
      alsoNamed,
      entries,
      unread: [...(result.unread ? required : []), ...deferredFor(entries)],
      ...(result.erratum && { erratum: result.erratum }),
      ...(locator && { locator }),
    };
    const [entry] = entries;
    if (!needs || !entry || needs.kind === 'entry') return answer;
    if (needs.kind === 'text') return { ...answer, textVersion: needs.version };

    const asked = needs.kind === 'date' ? needs.date : needs.version;
    const found =
      needs.kind === 'date'
        ? await this.versionOn(entry, asked, scope)
        : await this.#versionNamed(entry, asked, scope);
    if (found.state === 'read') return { ...answer, version: found.version };
    const miss = { missingVersion: asked, near: [entry] };
    if (found.state === 'none') {
      return { outcome: 'not_found', ...miss, unread: [], versions: found.versions };
    }
    const { error } = found;
    const { body } = entry;
    return {
      outcome: 'unavailable',
      body: BODIES[body].name,
      ...miss,
      unread: [{ what: 'versions', body, ...(error !== undefined && { error }) }],
    };
  }

  /** The version of an entry by its printed name, or by the beginning of a commit id when only one has it. */
  async #versionNamed(entry: CatalogEntry, name: string, scope: CallScope): Promise<VersionOnDate> {
    const list = await this.versions(entry, scope);
    if (list.state === 'unread') return list;
    const { isPartial, versions } = list;
    const wanted = name.toLowerCase();
    const begun = /^[0-9a-f]{7,40}$/.test(wanted)
      ? versions.filter(({ version }) => version.toLowerCase().startsWith(wanted))
      : [];
    const version =
      versions.find((each) => each.version.toLowerCase() === wanted) ??
      (begun.length === 1 ? begun[0] : undefined);
    if (version) return { state: 'read', version };
    // Reading the text shows whether it is one of those the publisher doesn't list.
    return isPartial
      ? { state: 'read', version: { version: name, url: entry.url, isLatest: false } }
      : { state: 'none', versions };
  }
}

const pagePolicy = (id: string): LoadPolicy => ({
  goesOnAlone: false,
  limitMs: PAGE_LIMIT_MS,
  name: `The page of ${id}`,
});

const versionPolicy = (id: string): LoadPolicy => ({
  goesOnAlone: false,
  limitMs: PAGE_LIMIT_MS,
  name: `The versions of ${id}`,
});

/** The one version of an entry that has no others. None when the publisher prints neither a version nor a date. */
function ownVersion(entry: CatalogEntry): DocumentVersion[] {
  const { currency, published, textUrl, url } = entry;
  const version = entry.version ?? published;
  if (version === undefined) return [];
  return [
    {
      isLatest: true,
      status: currency.status,
      url,
      version,
      ...(published !== undefined && { published }),
      ...(textUrl !== undefined && { textUrl }),
    },
  ];
}

/** What a page changed in the entry it was read for, over the entry as it is now: its list can have been refreshed meanwhile. */
function onTop(
  page: ListedEntry,
  given: ListedEntry | undefined,
  now: ListedEntry | undefined,
): ListedEntry {
  if (!given || !now) return page;
  const before = new Map<string, unknown>(Object.entries(given));
  const changed = Object.entries(page).filter(
    ([field, value]) => JSON.stringify(before.get(field)) !== JSON.stringify(value),
  );
  return { ...now, ...Object.fromEntries(changed) };
}
