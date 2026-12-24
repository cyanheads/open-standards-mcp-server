/**
 * @fileoverview The search over the catalog: documents by the words of their titles, names, abstracts, and keywords, and by publisher, status, group, and date.
 * @module src/services/search/document-search
 */

import { validationError } from '@cyanheads/mcp-ts-core/errors';
import { BODY_IDS } from '../../domain/bodies.js';
import type { BodyId, CatalogEntry } from '../../domain/model.js';
import { isoDate } from '../../domain/reference/versions.js';
import { statusRule } from '../../domain/statuses.js';
import { nameKey, normaliseText } from '../../domain/text.js';
import type { UnreadList } from '../catalog/list-loader.js';
import { throwIfCancelled } from '../catalog/shared-loads.js';
import type { CallScope } from '../sources/source-adapter.js';
import type { StoredEntry } from '../store/catalog-store.js';
import type { StoredDocument } from '../store/document-store.js';
import type {
  DocumentFilter,
  DocumentPage,
  PageRequest,
  SearchQuery,
} from '../store/search-store.js';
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
  /** Set when the walk ends here with results left, because a cursor can't name more rows: how many are left. */
  leftAtEnd?: number;
  nextCursor?: string;
  /** Absent when the call has no words to search for. */
  query?: SearchQuery;
  /** When nothing matched: the argument without which the most documents do, and how many. Absent when none helps, or only one was given. */
  relaxed?: { total: number; without: FilterName };
  results: DocumentResult[];
  /** On all pages. */
  total: number;
  /** Those of the call's statuses that no document in scope has and no publisher in scope is known to use. */
  unknownStatuses: string[];
  /** Lists in scope that have never been read, so that their documents are missing here. Only on the first page. */
  unread: UnreadList[];
  /** Internet-Drafts that match too and were left out because they have expired, or were replaced or withdrawn. */
  withoutStaleDrafts: number;
}

const TOOL = 'standards_search_documents';

/** Whether an entry's text is searched, can be read, or is only linked. `hasPage`: its publisher has a page of its own for each document, which can hold the address of the text. */
export function textAccess(
  entry: Pick<CatalogEntry, 'detailReadAt' | 'textUrl'>,
  stored: Pick<StoredDocument, 'hash' | 'scope' | 'state'> | undefined,
  hasPage: boolean,
): TextAccess {
  if (stored?.hash !== undefined) return stored.scope === 'index' ? 'indexed' : 'live';
  if (stored?.state === 'unreadable') return 'link_only';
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
   * With words and the order `relevance`, a document whose title or short name is just what was asked for comes first. An Internet-Draft that no working group has taken on doesn't: anyone can give one any title.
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
      const page = this.#ranked(filter, { limit, after: begun?.walk }, request.query);
      const { entries, next, rowSum, total, withoutStaleDrafts } = page;
      const counts = [total, rowSum];
      if (begun) confirmCounts(begun.start, counts);
      const relaxed = total === 0 ? this.#relaxed(filter) : undefined;
      const nextCursor = next && encodeWalk(TOOL, args, database.indexId, { counts }, next);
      return {
        results: this.#results(entries),
        total,
        unknownStatuses: this.#unknownStatuses(filter),
        unread,
        withoutStaleDrafts,
        ...(query && { query }),
        ...(relaxed && { relaxed }),
        ...(nextCursor !== undefined && { nextCursor }),
        ...(next && nextCursor === undefined && { leftAtEnd: total - next.returned.length }),
      };
    });
  }

  #filter(request: DocumentRequest): DocumentFilter {
    const words = request.query?.trim() || undefined;
    const query = words === undefined ? undefined : this.#options.search.query(words);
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

  /** A page in the store's order, with the documents that the words name exactly in front of the rest of the walk. */
  #ranked(filter: DocumentFilter, request: PageRequest, words: string | undefined): DocumentPage {
    const { search } = this.#options;
    const page = search.documents(filter, request);
    if (!filter.query || filter.sort !== 'relevance' || page.entries.length === 0) return page;
    const { after, limit } = request;
    const watermark = (after ?? page.next)?.watermark;
    const returned = new Set(after?.returned);
    const named = this.#options.entries
      .byKey(nameKey(words ?? ''))
      .filter(({ entry, isDraft, rowid }) => {
        const isAnyones = isDraft === true && entry.body === 'ietf' && entry.adopted !== true;
        return !isAnyones && !returned.has(rowid);
      })
      .filter(
        (entry) =>
          page.entries.includes(entry.rowid) ||
          (watermark !== undefined && this.#isMatch(entry, filter, watermark)),
      )
      .sort(byStanding)
      .slice(0, limit)
      .map(({ rowid }) => rowid);
    if (named.length === 0) return page;
    if (!page.next || watermark === undefined) {
      const others = page.entries.filter((rowid) => !named.includes(rowid));
      return { ...page, entries: [...named, ...others] };
    }
    const rest = search.documents(filter, {
      after: { returned: [...returned, ...named], watermark },
      limit: limit - named.length,
    });
    return { ...rest, entries: [...named, ...rest.entries] };
  }

  /** Whether a filter lets one entry through. Its id is among the words that are indexed for it, and few others have that. */
  #isMatch({ entry, rowid }: StoredEntry, filter: DocumentFilter, watermark: number): boolean {
    const { search } = this.#options;
    if (!filter.query) return false;
    const { terms } = search.query(`"${entry.id}"`);
    const query = { ...filter.query, terms: [...filter.query.terms, ...terms] };
    const after = { returned: [], watermark };
    return search.documents({ ...filter, query }, { after, limit: 100 }).entries.includes(rowid);
  }

  #results(rowids: readonly number[]): DocumentResult[] {
    const { catalog, documents } = this.#options;
    const entries = catalog.entries(rowids);
    return rowids.flatMap((rowid) => {
      const entry = entries.get(rowid);
      if (!entry) return [];
      const hasPage =
        entry.textUrl === undefined && catalog.sourceOf(entry.id)?.adapter.detail !== undefined;
      return [{ entry, text: textAccess(entry, documents.find(rowid), hasPage) }];
    });
  }

  /** What a search that found nothing finds without one of its arguments. */
  #relaxed(filter: DocumentFilter): DocumentResults['relaxed'] {
    const { catalog, search } = this.#options;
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
    const isAllListed = catalog
      .lists()
      .every(({ gives, readAt }) => !gives.includes('entries') || readAt !== undefined);
    return wider
      .filter(([name]) => name !== 'bodies' || isAllListed)
      .map(([name, each]) => ({ without: name, total: search.documents(each, { limit: 0 }).total }))
      .filter(({ total }) => total > 0)
      .reduce<DocumentResults['relaxed']>(
        (most, next) => (most && most.total >= next.total ? most : next),
        undefined,
      );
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
