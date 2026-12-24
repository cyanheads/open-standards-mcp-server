/**
 * @fileoverview What is read before a search runs: the documents a call names, or the likeliest ones the index still lacks. It also says what became of each, and how much of every publisher the search covers.
 * @module src/services/search/search-reads
 */

import { type McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { BODIES, BODY_IDS } from '../../domain/bodies.js';
import type { BodyId, CatalogEntry, DocumentVersion } from '../../domain/model.js';
import { normaliseText } from '../../domain/text.js';
import type { CatalogAnswer, CatalogService } from '../catalog/catalog-service.js';
import type { UnreadList } from '../catalog/list-loader.js';
import type { Clock } from '../catalog/shared-loads.js';
import { quotaEndsAt } from '../http/host-client.js';
import type { LibraryService, Miss, OpenOutcome } from '../library/library-service.js';
import type { CallScope } from '../sources/source-adapter.js';
import type { DocumentStore, StoredDocument } from '../store/document-store.js';
import type { IndexScope, SearchQuery, SearchStore } from '../store/search-store.js';
import type { SearchFill } from './search-service.js';

/** The most documents one call names and searches. */
const MOST_NAMED = 25;
/** The most documents a search reads that names none. */
const MOST_UNNAMED = 4;
/** Limits on parts of a call, each inside the deadline of the whole. */
const CITATIONS_MS = 15_000;
const NAMED_MS = 20_000;
const UNNAMED_MS = 10_000;

/** What a citation came to that names no document. */
export type UnresolvedAnswer = Exclude<CatalogAnswer, { outcome: 'found' | 'ambiguous' }>;

/** Why a document was not searched. */
export type NotSearchedReason =
  /** The citation names nothing in the catalog. `answer` says what is known: near matches, a publisher that isn't covered, or a version that doesn't exist. */
  | { reason: 'not_found'; answer: UnresolvedAnswer }
  | { reason: 'ambiguous'; candidates: CatalogEntry[] }
  /** The publisher has no text that can be read. */
  | { reason: 'link_only'; entry: CatalogEntry; why: Extract<Miss, { state: 'unreadable' }>['why'] }
  /** The publisher failed. `entry` is absent when the citation could not even be looked up. */
  | { reason: 'unavailable'; body?: BodyId; entry?: CatalogEntry; error?: unknown }
  /** `isReading`: the read goes on, so a later call finds the text. */
  | { reason: 'out_of_time'; body?: BodyId; entry?: CatalogEntry; isReading: boolean }
  /** It was read, and another process kept the index locked for so long that it could not be stored. */
  | { reason: 'not_stored'; entry: CatalogEntry }
  /** Definitions are kept for the latest text of a document, and the citation names an older one. */
  | { reason: 'older_version'; entry: CatalogEntry; version: DocumentVersion }
  | { reason: 'over_the_cap' };

/** A document that was not searched, though the call names it or it was the likeliest to have the answer. */
export type NotSearched = NotSearchedReason & {
  /** As the caller wrote it. For a member of a named group, and for a document the caller didn't name, its id. */
  reference: string;
};

/** How much of one publisher a search covers, or of what the call names of it. */
export interface BodyCoverage {
  body: BodyId;
  /** Those that belong in the index. 0 while the publisher's list has never been read. For a call that names documents, those it names. */
  documents: number;
  /** Whole texts in the index as the search ran, those of `readNow` included. */
  indexed: number;
  /** False while anything is waiting to be read, can't be read, or isn't listed yet. */
  isComplete: boolean;
  /** Whether the publisher's lists have been read. */
  isListed: boolean;
  /** Read from the publisher for this call. */
  readNow: number;
  /** Given up on, or without a text that can be read. */
  unreadable: number;
}

/** A document that a call names, with its text in the store. */
export interface NamedDocument {
  entry: CatalogEntry;
  stored: StoredDocument;
  /** The version the citation names, when that isn't the latest. */
  version?: DocumentVersion;
}

export interface NamedReads {
  coverage: BodyCoverage[];
  /** What each citation means that names something, whether or not it could be read, once each. */
  entries: CatalogEntry[];
  /** Once each, in the order they are cited. */
  found: NamedDocument[];
  notSearched: NotSearched[];
}

export interface ReadsOptions {
  catalog: CatalogService;
  clock: Clock;
  documents: DocumentStore;
  fill: SearchFill;
  library: LibraryService;
  search: SearchStore;
}

/** One text that is wanted, and the citation it is for. */
interface Wanted {
  /** Position of the citation. */
  at: number;
  entry: CatalogEntry;
  reference: string;
  textVersion?: string | undefined;
  version?: DocumentVersion | undefined;
}
/** One that wasn't searched, by the position of its citation. */
type Missed = { at: number; not: NotSearched };

/** The values that aren't blank. Undefined when there are none, since a blank argument is one that wasn't given. */
export function given<T extends string>(values: readonly T[] | undefined): T[] | undefined {
  const written = values?.filter((value) => value.trim() !== '');
  return written && written.length > 0 ? written : undefined;
}

/** One form for a list of words, whatever their order, case, and repeats: for the arguments in a cursor. */
export const folded = (values: readonly string[]): string[] =>
  [...new Set(values.map((value) => normaliseText(value).toLowerCase()))].sort();

/** The call's scope, ending `ms` from now at the latest. */
export const within = (
  { deadlineAt, priority, signal }: CallScope,
  clock: Clock,
  ms: number,
): CallScope => ({ deadlineAt: Math.min(deadlineAt, clock.now() + ms), priority, signal });

const listed = new Intl.ListFormat('en');

/**
 * The error for a search that had nothing to go through, from what stood in its way. Undefined when some of that won't pass, such as a citation of no document: the caller has to be told of it instead.
 */
export function nothingSearched(
  notSearched: readonly NotSearched[],
  unread: readonly UnreadList[],
): McpError | undefined {
  const late: string[] = [];
  const failed: string[] = [];
  const unstored: string[] = [];
  const errors: unknown[] = [];
  let isAnyIdle = false;
  const publishers = (bodies: readonly BodyId[]) =>
    listed.format(bodies.map((body) => BODIES[body].name));
  for (const { bodies, error } of unread) {
    (error === undefined ? late : failed).push(`the list of ${publishers(bodies)}`);
    if (error !== undefined) errors.push(error);
  }
  for (const missed of notSearched) {
    if (missed.reason === 'not_stored') unstored.push(missed.entry.id);
    else if (missed.reason === 'out_of_time') {
      late.push(missed.reference);
      if (!missed.isReading) isAnyIdle = true;
    } else if (missed.reason === 'unavailable') {
      failed.push(missed.reference);
      errors.push(missed.error);
    } else if (missed.reason !== 'over_the_cap') return;
  }
  const sentences = [
    ['could not be read', failed],
    ['could not be stored', unstored],
    ['did not arrive in time', late],
  ] as const;
  const said = sentences.flatMap(([what, names]) =>
    names.length > 0 ? `${listed.format(new Set(names))} ${what}` : [],
  );
  if (said.length === 0) return;
  const isReading = late.length > 0 && failed.length === 0 && !isAnyIdle;
  const opensAt = errors.map(quotaEndsAt).find((at) => at !== undefined);
  return serviceUnavailable(
    `Nothing could be searched: ${said.join('; ')}.`,
    {
      reason: 'source_unavailable',
      isReading,
      ...(isReading && {
        recovery: { hint: 'It is still being read. Call again in a minute.' },
      }),
      ...(opensAt !== undefined && {
        recovery: { hint: `The site takes no more requests until ${opensAt}. Call again then.` },
      }),
    },
    { cause: errors.find((error) => error !== undefined) },
  );
}

/** Reads for searches, within the time each kind has. */
export class SearchReads {
  readonly #options: ReadsOptions;

  constructor(options: ReadsOptions) {
    this.#options = options;
  }

  /**
   * Looks up what a call cites and opens it: from the store, or from the publisher within 20 seconds. The first 25 documents are taken, a group counting as its members and a document cited twice as one.
   *
   * @param latestOnly Whether older versions are of no use to the search.
   */
  async named(
    references: readonly string[],
    scope: CallScope,
    { latestOnly = false } = {},
  ): Promise<NamedReads> {
    const { clock, fill } = this.#options;
    const { wanted, missed } = await this.#lookUp(references, scope);
    const usable = wanted.filter(({ at, entry, reference, version }) => {
      if (!latestOnly || !version) return true;
      missed.push({ at, not: { reason: 'older_version', reference, entry, version } });
      return false;
    });
    const { outcomes, wasStored } = await this.#openNamed(usable, within(scope, clock, NAMED_MS));

    const found = new Map<number, NamedDocument>();
    const late: CatalogEntry[] = [];
    const tally = new Tally();
    for (const [i, outcome] of outcomes.entries()) {
      const want = usable[i];
      if (!want) continue;
      const { at, reference, version } = want;
      const { entry } = outcome;
      if (outcome.state === 'open' && outcome.stored) {
        const { stored } = outcome;
        if (found.has(stored.rowid)) continue;
        found.set(stored.rowid, { entry, stored, ...(version && !stored.latest && { version }) });
        const isWhole = !outcome.miss && !outcome.document.partial;
        tally.add(entry.body, { indexed: 1, isWhole, readNow: Number(!wasStored[i] && isWhole) });
        continue;
      }
      const not = missOf(outcome, reference);
      missed.push({ at, not });
      tally.add(entry.body, { isWhole: false, unreadable: Number(not.reason === 'link_only') });
      if (isWanted(not) && !version) late.push(entry);
    }
    if (late.length > 0) fill.want(late);
    return {
      coverage: tally.rows(),
      entries: [...new Map(usable.map(({ entry }) => [entry.id, entry])).values()],
      found: [...found.values()],
      notSearched: missed.toSorted((a, b) => a.at - b.at).map(({ not }) => not),
    };
  }

  /**
   * Reads the few documents that a search would most likely find something in and that the index doesn't have, within 10 seconds.
   *
   * @returns How many were read and stored, by publisher, and those that weren't.
   */
  async likeliest(
    query: SearchQuery,
    index: IndexScope,
    scope: CallScope,
  ): Promise<{ notSearched: NotSearched[]; readNow: ReadonlyMap<BodyId, number> }> {
    const { catalog, clock, fill, library, search } = this.#options;
    const rowids = search.unread(query, index, { limit: MOST_UNNAMED, now: clock.now() });
    const requests = [...catalog.entries(rowids).values()].map((entry) => ({ entry }));
    const outcomes = await library.openMany(requests, within(scope, clock, UNNAMED_MS));
    const notSearched: NotSearched[] = [];
    const late: CatalogEntry[] = [];
    for (const outcome of outcomes) {
      if (isWhole(outcome)) continue;
      const { entry } = outcome;
      const not = missOf(outcome, entry.id);
      notSearched.push(not);
      if (isWanted(not)) late.push(entry);
    }
    if (late.length > 0) fill.want(late);
    return { notSearched, readNow: readWhole(outcomes) };
  }

  /** How much of each publisher the index holds at this moment. Call it in one `read()` with the query it is for. */
  coverage(
    bodies: readonly BodyId[] | undefined,
    readNow: ReadonlyMap<BodyId, number>,
  ): BodyCoverage[] {
    const { catalog, documents, fill } = this.#options;
    const lists = catalog.lists(bodies).filter(({ gives }) => gives.includes('entries'));
    const counted = new Map(documents.coverage().map((row) => [row.body, row]));
    return BODY_IDS.filter(
      (body) => bodies?.includes(body) ?? lists.some((list) => list.bodies.includes(body)),
    ).map((body) => {
      const own = lists.filter((list) => list.bodies.includes(body));
      const isListed = own.length > 0 && own.every(({ readAt }) => readAt !== undefined);
      const { documents: all = 0, indexed = 0, unreadable = 0 } = counted.get(body) ?? {};
      return {
        body,
        documents: all,
        indexed,
        isComplete: isListed && indexed === all && fill.waiting(body) === 0,
        isListed,
        readNow: readNow.get(body) ?? 0,
        unreadable,
      };
    });
  }

  /**
   * Opens what a call names. A new latest text is stored in place of the one before it, which another citation of the same call can name by its version. That one is then opened again, and stored beside the new one.
   */
  async #openNamed(
    wanted: readonly Wanted[],
    scope: CallScope,
  ): Promise<{ outcomes: OpenOutcome[]; wasStored: boolean[] }> {
    const { library } = this.#options;
    const wasStored = wanted.map((want) => library.stored(want) !== undefined);
    const outcomes = await library.openMany(wanted, scope);
    const latest = new Map<number, string>();
    const versioned: { at: number; want: Wanted; rowid: number; text: string }[] = [];
    for (const [at, want] of wanted.entries()) {
      const outcome = outcomes[at];
      if (outcome?.state !== 'open' || !outcome.stored) continue;
      const { document, stored } = outcome;
      if (want.version) versioned.push({ at, want, rowid: stored.rowid, text: document.version });
      else latest.set(stored.rowid, document.version);
    }
    const replaced = versioned.filter(({ rowid, text }) => (latest.get(rowid) ?? text) !== text);
    if (replaced.length === 0) return { outcomes, wasStored };
    const again = await library.openMany(
      replaced.map(({ want }) => want),
      scope,
    );
    for (const [i, { at }] of replaced.entries()) {
      const outcome = again[i];
      if (outcome) outcomes[at] = outcome;
      wasStored[at] = false;
    }
    return { outcomes, wasStored };
  }

  /** What the citations mean, up to 25 documents. Past those, a citation of one that is already there still counts as that. */
  async #lookUp(
    references: readonly string[],
    scope: CallScope,
  ): Promise<{ missed: Missed[]; wanted: Wanted[] }> {
    const { catalog, clock } = this.#options;
    const wanted = new Map<string, Wanted>();
    const missed: Missed[] = [];
    const time = within(scope, clock, CITATIONS_MS);
    let next = 0;
    while (next < references.length) {
      const room = MOST_NAMED - wanted.size;
      const some = references.slice(next, room > 0 ? next + room : undefined);
      // With no time, the store alone answers, and nothing is sent for a citation that won't be used.
      const answers = await Promise.all(
        some.map((reference) =>
          catalog.resolve(reference, room > 0 ? time : { ...time, deadlineAt: 0 }),
        ),
      );
      for (const [i, answer] of answers.entries()) {
        const at = next + i;
        const reference = some[i] ?? '';
        const miss = (why: NotSearchedReason, name = reference) =>
          missed.push({ at, not: { ...why, reference: name } });
        if (answer.outcome !== 'found') {
          miss(room > 0 ? unresolved(answer) : { reason: 'over_the_cap' });
          continue;
        }
        const { entries, textVersion, version } = answer;
        const older = version?.isLatest === true ? undefined : version;
        for (const entry of entries) {
          const name = entries.length > 1 ? entry.id : reference;
          const key = `${entry.id} ${older?.version ?? textVersion ?? ''}`;
          if (wanted.has(key)) continue;
          if (wanted.size === MOST_NAMED) miss({ reason: 'over_the_cap' }, name);
          else wanted.set(key, { at, entry, reference: name, textVersion, version: older });
        }
      }
      next += some.length;
    }
    return { missed, wanted: [...wanted.values()] };
  }
}

/** Whether a document that the index lacked is now whole in the store. */
const isWhole = (outcome: OpenOutcome): boolean =>
  outcome.state === 'open' && outcome.stored !== undefined && !outcome.document.partial;

/** How many of the documents a call has asked for are now whole in the store, by publisher. */
export function readWhole(outcomes: readonly OpenOutcome[]): ReadonlyMap<BodyId, number> {
  const read = Map.groupBy(outcomes.filter(isWhole), ({ entry }) => entry.body);
  return new Map([...read].map(([body, own]) => [body, own.length]));
}

/** Counts of a call's own documents, by publisher. */
class Tally {
  readonly #rows = new Map<BodyId, BodyCoverage>();

  add(
    body: BodyId,
    more: { indexed?: number; isWhole: boolean; readNow?: number; unreadable?: number },
  ): void {
    const row = this.#rows.get(body) ?? {
      body,
      documents: 0,
      indexed: 0,
      isComplete: true,
      isListed: true,
      readNow: 0,
      unreadable: 0,
    };
    this.#rows.set(body, {
      ...row,
      documents: row.documents + 1,
      indexed: row.indexed + (more.indexed ?? 0),
      isComplete: row.isComplete && more.isWhole,
      readNow: row.readNow + (more.readNow ?? 0),
      unreadable: row.unreadable + (more.unreadable ?? 0),
    });
  }

  rows(): BodyCoverage[] {
    return BODY_IDS.flatMap((body) => this.#rows.get(body) ?? []);
  }
}

function unresolved(answer: Exclude<CatalogAnswer, { outcome: 'found' }>): NotSearchedReason {
  if (answer.outcome === 'ambiguous') return { reason: 'ambiguous', candidates: answer.candidates };
  if (answer.outcome !== 'unavailable') return { reason: 'not_found', answer };
  const [first] = answer.unread;
  const failure = answer.unread.find(({ error }) => error !== undefined);
  if (failure) return { reason: 'unavailable', body: failure.body, error: failure.error };
  return { reason: 'out_of_time', isReading: true, ...(first && { body: first.body }) };
}

/** Why a document that was to be opened can't be searched. */
function missOf(outcome: OpenOutcome, reference: string): NotSearched {
  const { entry } = outcome;
  const { body } = entry;
  switch (outcome.state) {
    case 'open':
      return outcome.miss
        ? missOf({ ...outcome.miss, entry }, reference)
        : { reason: 'not_stored', reference, entry };
    case 'late':
      return { reason: 'out_of_time', reference, body, entry, isReading: outcome.isReading };
    case 'failed':
      return { reason: 'unavailable', reference, body, entry, error: outcome.error };
    case 'unreadable':
      return { reason: 'link_only', reference, entry, why: outcome.why };
    case 'no_such_version':
      return {
        reason: 'not_found',
        reference,
        answer: { outcome: 'not_found', near: [entry], unread: [] },
      };
    default:
      return outcome satisfies never;
  }
}

/** Whether the background fill can still get it. A document that failed has its own time for another try. */
const isWanted = ({ reason }: NotSearched) => reason === 'out_of_time' || reason === 'not_stored';
