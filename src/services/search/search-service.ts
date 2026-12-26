/**
 * @fileoverview The two searches: over the text of documents, section by section, and over the catalog's entries. This file holds the first, and the second is in `document-search.ts`.
 * @module src/services/search/search-service
 */

import { validationError } from '@cyanheads/mcp-ts-core/errors';
import { findKeywords, keywordRule } from '../../domain/keywords.js';
import type {
  BodyId,
  CatalogEntry,
  DocumentVersion,
  KeywordConvention,
  ParsedSection,
} from '../../domain/model.js';
import { parseReference } from '../../domain/reference/parse.js';
import type { CatalogService } from '../catalog/catalog-service.js';
import type { UnreadList } from '../catalog/list-loader.js';
import { type Clock, SYSTEM_CLOCK, throwIfCancelled } from '../catalog/shared-loads.js';
import type { LibraryService } from '../library/library-service.js';
import type { CallScope } from '../sources/source-adapter.js';
import type { CatalogStore } from '../store/catalog-store.js';
import type { Database } from '../store/database.js';
import type { DocumentStore } from '../store/document-store.js';
import type {
  PageRequest,
  SearchQuery,
  SearchStore,
  SectionPage,
  SectionScope,
} from '../store/search-store.js';
import { type DescribedDocument, DescribedDocuments } from './described-documents.js';
import { type DocumentRequest, type DocumentResults, DocumentSearch } from './document-search.js';
import { type Passage, passageOf } from './passages.js';
import {
  type BodyCoverage,
  folded,
  given,
  type NotSearched,
  nothingSearched,
  SearchReads,
} from './search-reads.js';
import { confirmCounts, decodeWalk, encodeWalk, type WalkStart } from './walk-cursor.js';

/** What a search needs of the background fill. */
export interface SearchFill {
  /**
   * How many of a publisher's documents wait to be read, for the first time or again. One that waits to be read again is searched in its old words, so its publisher isn't covered until then.
   *
   * It is asked for each publisher on every search, so the number has to be at hand.
   */
  waiting(body: BodyId): number;
  /** Takes documents whose latest text a search wanted and didn't get in time, or could not store. They go ahead of everything else. Some don't belong in the index. It returns at once and doesn't throw. */
  want(entries: readonly CatalogEntry[]): void;
}

export interface SearchServiceOptions {
  catalog: CatalogService;
  clock?: Clock;
  database: Database;
  documents: DocumentStore;
  entries: CatalogStore;
  fill: SearchFill;
  library: LibraryService;
  search: SearchStore;
}

/** A search over sections. A blank string and an empty list count as not given. */
export interface SectionRequest {
  /** Absent: every publisher. Not looked at when `documents` is given. */
  bodies?: readonly BodyId[] | undefined;
  cursor?: string | undefined;
  /** Citations, as the caller wrote them. The search then goes through these documents, current or not. */
  documents?: readonly string[] | undefined;
  /** Not looked at when `documents` is given. */
  includeSuperseded: boolean;
  limit: number;
  query: string;
}

/** One section that matches. */
export interface SectionResult {
  document: DescribedDocument;
  /** Distinct requirement keywords in the section's normative text, as written, in order. Those its author tagged are among them. */
  keywords: string[];
  /** The words and phrases of the query that are not in the section or the names and headings around it, as the caller wrote them. Empty: it has every one. */
  missing: string[];
  /** Absent when the section has no text of its own, only a heading. */
  passage?: Passage;
  /** The headings above it, outermost first. */
  path: string[];
  section: ParsedSection;
}

/** One page of a search over sections. */
export interface SectionResults {
  /** Documents that the query itself cites, when it searches no named ones. Only on the first page. */
  cited: CatalogEntry[];
  /** By publisher, as the search ran. Absent after the first page: the walk goes on through what was there then, and that isn't counted again. */
  coverage?: BodyCoverage[];
  /** Those that `results` are from, in the order they first appear. */
  documents: DescribedDocument[];
  /** Set when the walk ends here with results left, because a cursor can't name more rows: how many are left. */
  leftAtEnd?: number;
  nextCursor?: string;
  /** Only on the first page. */
  notSearched: NotSearched[];
  /** What was searched for, and which words were not. */
  query: SearchQuery;
  /** Best first. Those with every word come before the others. */
  results: SectionResult[];
  /** Sections with every word that are in documents no longer current, and left out for that. */
  supersededMatches: number;
  /** Sections with every word, on all pages. */
  total: number;
  /** Sections with some of the words, on all pages. */
  totalSomeWords: number;
  /** When nothing matched: documents whose title, names, or abstract have every word and whose text is not in the index, the likeliest first. At most three. */
  unindexed: CatalogEntry[];
}

const TOOL = 'standards_search_sections';
const MOST_UNINDEXED = 3;

/** Full-text search, for the tools. */
export class SearchService {
  readonly #described: DescribedDocuments;
  readonly #documentSearch: DocumentSearch;
  readonly #options: SearchServiceOptions;
  readonly #reads: SearchReads;

  constructor(options: SearchServiceOptions) {
    const { clock = SYSTEM_CLOCK } = options;
    this.#options = options;
    this.#reads = new SearchReads({ ...options, clock });
    this.#described = new DescribedDocuments({ ...options, clock });
    this.#documentSearch = new DocumentSearch(options);
  }

  /** Searches titles, names, abstracts, and keywords of documents. `DocumentSearch.find()` says how. */
  documents(request: DocumentRequest, scope: CallScope): Promise<DocumentResults> {
    return this.#documentSearch.find(request, scope);
  }

  /**
   * Searches the text of documents. The first page reads what the index lacks, within the call's deadline, and stores it before the search runs, so that there is one order over everything. Later pages read nothing.
   *
   * What could not be searched is in the result. Rejects with `source_unavailable` only when there was nothing at all to search, with `invalid_input` for a query without a word, with `invalid_cursor`, and for the caller's cancellation.
   */
  async sections(request: SectionRequest, scope: CallScope): Promise<SectionResults> {
    throwIfCancelled(scope);
    const query = this.#query(request.query);
    const bodies = given(request.bodies);
    const names = given(request.documents);
    const { includeSuperseded, limit } = request;
    const args = {
      query: query.terms.map(({ stems }) => stems.join(' ')).sort(),
      ...(names
        ? { documents: folded(names) }
        : { includeSuperseded, ...(bodies && { bodies: folded(bodies) }) }),
    };
    const index = { bodies, includeSuperseded };

    const cursor = request.cursor?.trim();
    if (cursor) {
      const { indexId } = this.#options.database;
      const { start, walk } = decodeWalk(TOOL, args, indexId, cursor);
      const named = start.texts && { documents: start.texts.map(({ rowid }) => rowid) };
      const page = this.#page(query, named ?? index, { after: walk, limit }, start, args);
      return { ...page, cited: [], notSearched: [], unindexed: [] };
    }
    return names
      ? await this.#inDocuments(query, names, { args, limit }, scope)
      : await this.#inIndex(request, query, { args, bodies, limit }, scope);
  }

  /** The first page of a search through the documents a call names. */
  async #inDocuments(
    query: SearchQuery,
    names: readonly string[],
    { args, limit }: { args: Readonly<Record<string, unknown>>; limit: number },
    scope: CallScope,
  ): Promise<SectionResults> {
    const { coverage, found, notSearched } = await this.#reads.named(names, scope);
    throwIfCancelled(scope);
    const problem = found.length === 0 ? nothingSearched(notSearched, []) : undefined;
    if (problem) throw problem;
    const texts = found.map(({ stored: { rowid }, version }) => ({
      rowid,
      ...(version && { version }),
    }));
    const documents = texts.map(({ rowid }) => rowid);
    const page = this.#page(query, { documents }, { limit }, { counts: [], texts }, args);
    return { ...page, cited: [], coverage, notSearched, unindexed: [] };
  }

  /** The first page of a search through the index. */
  async #inIndex(
    request: SectionRequest,
    query: SearchQuery,
    call: {
      args: Readonly<Record<string, unknown>>;
      bodies: readonly BodyId[] | undefined;
      limit: number;
    },
    scope: CallScope,
  ): Promise<SectionResults> {
    const { catalog, database } = this.#options;
    const { args, bodies, limit } = call;
    const index = { bodies, includeSuperseded: request.includeSuperseded };
    const unread: UnreadList[] = await catalog.load(
      { gives: 'entries', ...(bodies && { bodies }) },
      scope,
    );
    const { notSearched, readNow } = await this.#reads.likeliest(query, index, scope);
    throwIfCancelled(scope);
    const { coverage, page } = database.read(() => ({
      coverage: this.#reads.coverage(bodies, readNow),
      page: this.#page(query, index, { limit }, { counts: [] }, args),
    }));
    const { total, totalSomeWords } = page;
    const hasNothing = total + totalSomeWords === 0;
    if (hasNothing && coverage.every(({ indexed }) => indexed === 0)) {
      const problem = nothingSearched(notSearched, unread);
      if (problem) throw problem;
    }
    return {
      ...page,
      cited: await this.#cited(request.query, scope),
      coverage,
      notSearched,
      unindexed: hasNothing ? this.#unindexed(query, bodies) : [],
    };
  }

  #query(text: string): SearchQuery {
    const query = this.#options.search.query(text, { isQuestion: true });
    if (query.terms.length === 0) {
      throw validationError(`There is no word to search for in "${text}".`, {
        reason: 'invalid_input',
      });
    }
    return query;
  }

  /** Runs the query and puts together a page. A later one has to agree with what `start` says of the first. */
  #page(
    query: SearchQuery,
    within: SectionScope,
    request: PageRequest,
    start: WalkStart,
    args: Readonly<Record<string, unknown>>,
  ): Omit<SectionResults, 'cited' | 'notSearched' | 'unindexed'> {
    const { database, documents, search } = this.#options;
    const versions = new Map<number, DocumentVersion>(
      start.texts?.flatMap(({ rowid, version }) => (version ? [[rowid, version]] : [])),
    );
    const { described, page, stored } = database.read(() => {
      const found = search.sections(query, within, request);
      const sections = documents.sections(found.hits.map(({ rowid }) => rowid));
      const rowids = new Set(sections.map(({ document }) => document));
      return {
        described: this.#described.describe([...rowids], versions),
        page: found,
        stored: new Map(sections.map((section) => [section.rowid, section])),
      };
    });
    const counts = [page.total, page.totalSomeTerms, page.rowSum];
    if (request.after) confirmCounts(start, counts);

    const results = page.hits.flatMap(({ matches, missing, rowid }): SectionResult[] => {
      const { document: of = 0, path = [], section } = stored.get(rowid) ?? {};
      const document = described.get(of);
      if (!section || !document) return [];
      const passage = passageOf(section, matches);
      return [
        {
          document,
          keywords: keywordsOf(section, document.convention),
          missing: missing.flatMap((term) => query.terms[term]?.text ?? []),
          path,
          section,
          ...(passage && { passage }),
        },
      ];
    });
    return {
      documents: [...described.values()],
      query,
      results,
      supersededMatches: page.supersededMatches,
      total: page.total,
      totalSomeWords: page.totalSomeTerms,
      ...this.#continued(page, { ...start, counts }, args),
    };
  }

  #continued(
    { next, total, totalSomeTerms }: SectionPage,
    start: WalkStart,
    args: Readonly<Record<string, unknown>>,
  ): Pick<SectionResults, 'leftAtEnd' | 'nextCursor'> {
    if (!next) return {};
    const nextCursor = encodeWalk(TOOL, args, this.#options.database.indexId, start, next);
    return nextCursor === undefined
      ? { leftAtEnd: total + totalSomeTerms - next.returned.length }
      : { nextCursor };
  }

  /** The entries behind the identifiers in a query, as far as the store knows them. */
  async #cited(text: string, scope: CallScope): Promise<CatalogEntry[]> {
    const citation = parseReference(text);
    if (!citation) return [];
    const { mentions = [], target } = citation;
    const targets = target.kind === 'name' ? mentions.map((mention) => mention.target) : [target];
    // With no time left, nothing is asked of a publisher.
    const spent = { deadlineAt: 0, priority: scope.priority, signal: scope.signal };
    const answers = await Promise.all(
      targets.map((each) => this.#options.catalog.resolve({ target: each }, spent)),
    );
    const entries = answers.flatMap((answer) => (answer.outcome === 'found' ? answer.entries : []));
    return [...new Map(entries.map((entry) => [entry.id, entry])).values()];
  }

  /** Where a query that found nothing would have found something: in the catalog's words about a document that isn't indexed. */
  #unindexed(query: SearchQuery, bodies: readonly BodyId[] | undefined): CatalogEntry[] {
    const { catalog, database, documents, search } = this.#options;
    return database.read(() => {
      const { entries } = search.documents(
        { bodies, includeDrafts: true, query, sort: 'relevance' },
        { limit: 20 },
      );
      const missing = entries.filter((rowid) => {
        const stored = documents.find(rowid);
        return stored?.hash === undefined || stored.scope !== 'index';
      });
      return [...catalog.entries(missing.slice(0, MOST_UNINDEXED)).values()];
    });
  }
}

function keywordsOf(section: ParsedSection, convention: KeywordConvention | undefined): string[] {
  if (section.informative) return [];
  const isCounted = keywordRule(convention);
  const keywords = new Set<string>();
  for (const block of section.blocks) {
    if (block.informative || block.kind === 'code' || block.kind === 'note') continue;
    for (const keyword of block.keywords ?? []) keywords.add(keyword);
    for (const keyword of findKeywords(block.text)) {
      if (isCounted(keyword)) keywords.add(keyword.text);
    }
  }
  return [...keywords];
}
