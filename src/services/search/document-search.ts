/**
 * @fileoverview The search over the catalog: documents by the words of their titles, names, abstracts, and keywords, and by publisher, status, group, and date.
 * @module src/services/search/document-search
 */

import { validationError } from '@cyanheads/mcp-ts-core/errors';
import { BODY_IDS } from '../../domain/bodies.js';
import type { BodyId, CatalogEntry } from '../../domain/model.js';
import { isoDate, lastDay } from '../../domain/reference/versions.js';
import { statusRule } from '../../domain/statuses.js';
import { nameKey, normaliseText } from '../../domain/text.js';
import type { UnreadList } from '../catalog/list-loader.js';
import { throwIfCancelled } from '../catalog/shared-loads.js';
import { UNREADABLE_REASONS } from '../library/library-service.js';
import type { CallScope } from '../sources/source-adapter.js';
import type { StoredEntry } from '../store/catalog-store.js';
import type { StoredDocument } from '../store/document-store.js';
import type { DocumentFilter, SearchQuery } from '../store/search-store.js';
import { folded, given, nothingSearched } from './search-reads.js';
import type { SearchServiceOptions } from './search-service.js';
import { confirmCounts, decodeWalk, encodeWalk } from './walk-cursor.js';

/** A search over documents. A blank string and an empty list count as not given. At least one of the fields without a default has to be. */
export interface DocumentRequest {
  /** Absent: every publisher. */
  bodies?: readonly BodyId[] | undefined;
  cursor?: string | undefined;
  group?: string | undefined;
  includeDrafts: boolean;
  limit: number;
  /** `YYYY`, `YYYY-MM`, or `YYYY-MM-DD`, or a date with the month's English name. Inclusive, as is `publishedBefore`. */
  publishedAfter?: string | undefined;
  publishedBefore?: string | undefined;
  query?: string | undefined;
  /** Absent: `relevance`. Without a query it is always `newest`. */
  sort?: 'relevance' | 'newest' | undefined;
  statuses?: readonly string[] | undefined;
}

/** `indexed`: part of what every search over sections goes through. `live`: read when a call asks for it. `link_only`: the publisher has no text that can be read. */
export type TextAccess = 'indexed' | 'live' | 'link_only';

export interface DocumentResult {
  entry: CatalogEntry;
  /** The words and phrases of the query that nothing the catalog says of it has, as the caller wrote them. */
  missing: string[];
  text: TextAccess;
}

/** An argument that narrows a search over documents. */
export type FilterName =
  | 'query'
  | 'bodies'
  | 'statuses'
  | 'group'
  | 'publishedAfter'
  | 'publishedBefore'
  | 'includeDrafts';

/** One page of a search over documents. */
export interface DocumentResults {
  /** Set when `publishedAfter` starts after `publishedBefore` ends, so no date can fit both. */
  backwardsDates?: { after: string; before: string };
  /** Set when the walk ends here with results left, because a cursor can't name more rows: how many are left. */
  leftAtEnd?: number;
  nextCursor?: string;
  /** Absent when the call has no words to search for. */
  query?: SearchQuery;
  /** When nothing matched: the argument without which the most documents do, and how many. Absent when none helps, or only one was given. */
  relaxed?: { total: number; without: FilterName };
  results: DocumentResult[];
  /** Those with every word, on all pages. */
  total: number;
  /** Those with some of the words, on all pages. They are looked for, and are the results, only when no document has every word. */
  totalSomeWords?: number;
  /** The call's `group` when every relevant group-bearing entry list has been read and no document in scope has it. `scoped`: checked only against the requested `bodies` because other group-bearing lists are unread. */
  unknownGroup?: { group: string; scoped: boolean };
  /** Those of the call's statuses that no document in scope has and no publisher in scope is known to use. */
  unknownStatuses: string[];
  /** Lists in scope that have never been read, so that their documents are missing here. Only on the first page. */
  unread: UnreadList[];
  /** Internet-Drafts that match too and were left out because they have expired, or were replaced or withdrawn. */
  withoutStaleDrafts: number;
}

const TOOL = 'standards_search_documents';
const GROUP_BODIES: readonly BodyId[] = ['ietf', 'oasis', 'mcp', 'opentelemetry'];

/** Whether an entry's text is searched, can be read, or is only linked. `hasPage`: its publisher has a page of its own for each document, which can hold the address of the text. */
export function textAccess(
  entry: Pick<CatalogEntry, 'detailReadAt' | 'textUrl'>,
  stored: Pick<StoredDocument, 'error' | 'hash' | 'scope' | 'state'> | undefined,
  hasPage: boolean,
): TextAccess {
  if (stored?.hash !== undefined) return stored.scope === 'index' ? 'indexed' : 'live';
  // Between two tries of the background fill the document is in its queue, with the reason of the last one.
  if (stored?.state === 'unreadable' || UNREADABLE_REASONS.has(stored?.error)) return 'link_only';
  const canHaveText = entry.textUrl !== undefined || (hasPage && entry.detailReadAt === undefined);
  return canHaveText ? 'live' : 'link_only';
}

/** Those in force first, finished ones before drafts, and then the newest. */
const byStanding = (a: StoredEntry, b: StoredEntry) =>
  Number(a.isCurrent === false) - Number(b.isCurrent === false) ||
  Number(a.isDraft === true) - Number(b.isDraft === true) ||
  (b.entry.published ?? '').localeCompare(a.entry.published ?? '', 'en') ||
  a.rowid - b.rowid;

/** Search over catalog entries. */
export class DocumentSearch {
  readonly #options: SearchServiceOptions;

  constructor(options: SearchServiceOptions) {
    this.#options = options;
  }

  /**
   * Finds entries. The first page waits for the lists it needs that have never been read, and answers from the others when some can't be.
   *
   * When none has every word, the results are those with some of them, the most words first.
   *
   * A document that the words are a name of is found whether it has them or not, and comes first in the order `relevance`: `SHA-256` is FIPS 180-4.
   *
   * Rejects with `source_unavailable` when no list in scope has ever been read, with `invalid_input`, with `invalid_cursor`, and for the caller's cancellation.
   */
  async find(request: DocumentRequest, scope: CallScope): Promise<DocumentResults> {
    throwIfCancelled(scope);
    const { catalog, database } = this.#options;
    const filter = this.#filter(request);
    const { bodies, query, statuses } = filter;
    const args = {
      ...filter,
      query: query?.terms.map(({ stems }) => stems.join(' ')).sort(),
      bodies: bodies && folded(bodies),
      statuses: statuses && folded(statuses),
      group: filter.group?.toLowerCase(),
    };
    const { limit } = request;
    const cursor = request.cursor?.trim();
    const begun = cursor ? decodeWalk(TOOL, args, database.indexId, cursor) : undefined;
    const unread = begun
      ? []
      : await catalog.load({ gives: 'entries', ...(bodies && { bodies }) }, scope);
    throwIfCancelled(scope);
    if (unread.length > 0 && !this.#hasList(bodies)) {
      const problem = nothingSearched([], unread);
      if (problem) throw problem;
    }

    return database.read(() => {
      const page = { limit, after: begun?.walk };
      const named = query && this.#named(request.query);
      const every = this.#options.search.documents({ ...filter, named }, page);
      const some =
        query && query.terms.length > 1 && every.total === 0
          ? this.#options.search.documentsWithSome({ ...filter, query }, page)
          : undefined;
      const { entries, next } = some ?? every;
      const counts = [every.total, every.rowSum, ...(some ? [some.total, some.rowSum] : [])];
      if (begun) confirmCounts(begun.start, counts);
      const hasSome = some !== undefined && some.total > 0;
      const backwardsDates = isBackwardsDates(filter);
      const unknownGroup = this.#unknownGroup(filter);
      const relaxed =
        every.total === 0 && !backwardsDates ? this.#relaxed(filter, hasSome) : undefined;
      const nextCursor = next && encodeWalk(TOOL, args, database.indexId, { counts }, next);
      const left = (some ?? every).total - (next?.returned.length ?? 0);
      return {
        results: this.#results(entries).map(({ rowid, ...result }) => ({
          ...result,
          missing: (some?.missing.get(rowid) ?? []).flatMap((i) => query?.terms[i]?.text ?? []),
        })),
        total: every.total,
        unknownStatuses: this.#unknownStatuses(filter),
        unread,
        withoutStaleDrafts: every.withoutStaleDrafts,
        ...(backwardsDates && { backwardsDates }),
        ...(unknownGroup !== undefined && { unknownGroup }),
        ...(hasSome && { totalSomeWords: some.total }),
        ...(query && { query }),
        ...(relaxed && { relaxed }),
        ...(nextCursor !== undefined && { nextCursor }),
        ...(next && nextCursor === undefined && { leftAtEnd: left }),
      };
    });
  }

  #filter(request: DocumentRequest): DocumentFilter {
    const words = request.query?.trim() || undefined;
    const { search } = this.#options;
    const query = words === undefined ? undefined : search.query(words, { isQuestion: true });
    if (query?.terms.length === 0) {
      throw validationError(`There is no word to search for in "${words}".`, {
        reason: 'invalid_input',
      });
    }
    const filter = {
      bodies: given(request.bodies),
      group: request.group === undefined ? undefined : nameOf(request.group) || undefined,
      publishedAfter: dateOf(request.publishedAfter),
      publishedBefore: dateOf(request.publishedBefore),
      query,
      statuses: given(request.statuses)?.map(nameOf),
    };
    if (Object.values(filter).every((value) => value === undefined)) {
      throw validationError(
        'There is nothing to search by: give words, a publisher, a status, a group, or a date.',
        { reason: 'invalid_input' },
      );
    }
    const sort = query ? (request.sort ?? 'relevance') : 'newest';
    return { ...filter, includeDrafts: request.includeDrafts, sort };
  }

  /** Whether any list in scope has been read. */
  #hasList(bodies: readonly BodyId[] | undefined): boolean {
    return this.#options.catalog
      .lists(bodies)
      .some(({ gives, readAt }) => gives.includes('entries') && readAt !== undefined);
  }

  /**
   * Row numbers of the documents that the words are a name of: what they mean as a citation, and then those with just that title or short name.
   *
   * An Internet-Draft that no working group has taken on is none of them: anyone can give one any title.
   */
  #named(words: string | undefined): number[] {
    if (words === undefined) return [];
    const { catalog, entries } = this.#options;
    const cited = catalog.named(words).map(({ id }) => id);
    const meant = [...entries.byIds(cited).values()];
    const titled = entries.byKey(nameKey(words)).sort(byStanding);
    // Of several with that very title a citation prefers none.
    const isTitled = new Set(titled.map(({ rowid }) => rowid));
    const first = meant.length > 1 ? meant.filter(({ rowid }) => !isTitled.has(rowid)) : meant;
    const named = [...first, ...titled].filter(
      ({ entry, isCurrent, isDraft }) =>
        !(
          entry.body === 'ietf' &&
          ((isDraft === true && entry.adopted !== true) ||
            (entry.id.startsWith('draft-') && isCurrent === false))
        ),
    );
    return [...new Set(named.map(({ rowid }) => rowid))];
  }

  #results(rowids: readonly number[]): (Omit<DocumentResult, 'missing'> & { rowid: number })[] {
    const { catalog, documents } = this.#options;
    const entries = catalog.entries(rowids);
    return rowids.flatMap((rowid) => {
      const entry = entries.get(rowid);
      if (!entry) return [];
      const hasPage =
        entry.textUrl === undefined && catalog.sourceOf(entry.id)?.adapter.detail !== undefined;
      return [{ rowid, entry, text: textAccess(entry, documents.find(rowid), hasPage) }];
    });
  }

  /** What a search that found nothing finds without one of its arguments. With documents to show for some of the words, leaving out all of them is no advice. */
  #relaxed(filter: DocumentFilter, hasSome: boolean): DocumentResults['relaxed'] {
    const { search } = this.#options;
    const wider: [FilterName, DocumentFilter][] = [];
    const without = (name: FilterName, isGiven: boolean, rest: Partial<DocumentFilter>) => {
      if (isGiven) wider.push([name, { ...filter, ...rest }]);
    };
    without('query', filter.query !== undefined, { query: undefined });
    without('bodies', filter.bodies !== undefined, { bodies: undefined });
    without('statuses', filter.statuses !== undefined, { statuses: undefined });
    without('group', filter.group !== undefined, { group: undefined });
    without('publishedAfter', filter.publishedAfter !== undefined, { publishedAfter: undefined });
    without('publishedBefore', filter.publishedBefore !== undefined, {
      publishedBefore: undefined,
    });
    without('includeDrafts', !filter.includeDrafts, { includeDrafts: true });
    if (wider.length < 2) return;
    // Publishers whose lists haven't been read would make the number too small.
    const isAllListed = this.#isAllListed();
    return wider
      .filter(([name]) => (name === 'bodies' ? isAllListed : name !== 'query' || !hasSome))
      .map(([name, each]) => ({ without: name, total: search.documents(each, { limit: 0 }).total }))
      .filter(({ total }) => total > 0)
      .reduce<DocumentResults['relaxed']>(
        (most, next) => (most && most.total >= next.total ? most : next),
        undefined,
      );
  }

  /** Whether every entry list in the catalog has been read. */
  #isAllListed(): boolean {
    return this.#options.catalog
      .lists()
      .every(({ gives, readAt }) => !gives.includes('entries') || readAt !== undefined);
  }

  /** Whether every entry list for the given publishers has been read. */
  #isListed(bodies: readonly BodyId[]): boolean {
    const wanted = new Set(bodies);
    return this.#options.catalog
      .lists()
      .every(
        ({ bodies: listBodies, gives, readAt }) =>
          !gives.includes('entries') ||
          !listBodies.some((body) => wanted.has(body)) ||
          readAt !== undefined,
      );
  }

  #unknownGroup({ bodies, group }: DocumentFilter): DocumentResults['unknownGroup'] {
    if (group === undefined) return undefined;
    if (this.#isListed(GROUP_BODIES)) {
      const { total } = this.#options.search.documents(
        { includeDrafts: true, sort: 'newest', group },
        { limit: 0 },
      );
      return total === 0 ? { group, scoped: false } : undefined;
    }
    if (bodies === undefined) return undefined;
    const inScope = bodies.filter((body) => GROUP_BODIES.includes(body));
    if (inScope.length === 0 || !this.#isListed(inScope)) return undefined;
    const { total } = this.#options.search.documents(
      { bodies, includeDrafts: true, sort: 'newest', group },
      { limit: 0 },
    );
    return total === 0 ? { group, scoped: true } : undefined;
  }

  #unknownStatuses({ bodies, statuses = [] }: DocumentFilter): string[] {
    const { search } = this.#options;
    return statuses.filter(
      (status) =>
        (bodies ?? BODY_IDS).every((body) => statusRule(body, status) === undefined) &&
        search.documents(
          { bodies, includeDrafts: true, sort: 'newest', statuses: [status] },
          { limit: 0 },
        ).total === 0,
    );
  }
}

/** The name of a status or a group, also when it was pasted with quotation marks around it. */
const nameOf = (text: string): string =>
  normaliseText(text)
    .replace(/^(["'])(.+)\1$/, '$2')
    .trim();

/** The first day of a partial ISO date: `2026` → `2026-01-01`, `2026-06` → `2026-06-01`. */
function firstDay(date: string): string {
  if (date.length === 4) return `${date}-01-01`;
  return date.length === 7 ? `${date}-01` : date;
}

function isBackwardsDates({
  publishedAfter: after,
  publishedBefore: before,
}: Pick<DocumentFilter, 'publishedAfter' | 'publishedBefore'>):
  | { after: string; before: string }
  | undefined {
  if (after === undefined || before === undefined) return undefined;
  return firstDay(after) > lastDay(before) ? { after, before } : undefined;
}

/** @throws McpError `invalid_input` for text that isn't a date, or a day that doesn't exist. */
function dateOf(text: string | undefined): string | undefined {
  const written = text === undefined ? '' : normaliseText(text);
  if (written === '') return;
  const date = isoDate(written, 1);
  if (date === undefined) {
    throw validationError(`"${written}" is not a date. Write it as YYYY, YYYY-MM, or YYYY-MM-DD.`, {
      reason: 'invalid_input',
    });
  }
  return date;
}
