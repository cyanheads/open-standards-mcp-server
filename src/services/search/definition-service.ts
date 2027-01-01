/**
 * @fileoverview The definitions of a term: where the publishers' lists and the documents themselves have one, with the words of the document that has it.
 * @module src/services/search/definition-service
 */

import { validationError } from '@cyanheads/mcp-ts-core/errors';
import { blockRun } from '../../domain/address.js';
import type {
  Block,
  BodyId,
  CatalogEntry,
  Definition,
  ParsedDocument,
  ParsedSection,
} from '../../domain/model.js';
import { nistDefinitionText } from '../../domain/statements.js';
import { normaliseText, termKey } from '../../domain/text.js';
import type { CatalogService } from '../catalog/catalog-service.js';
import type { UnreadList } from '../catalog/list-loader.js';
import { type Clock, SYSTEM_CLOCK, throwIfCancelled, within } from '../catalog/shared-loads.js';
import type { LibraryService } from '../library/library-service.js';
import type { CallScope } from '../sources/source-adapter.js';
import type { CatalogStore } from '../store/catalog-store.js';
import type { Database } from '../store/database.js';
import type {
  DefinitionScope,
  DefinitionStore,
  FoundDefinition,
} from '../store/definition-store.js';
import type { DocumentStore } from '../store/document-store.js';
import type { PageRequest, SearchStore } from '../store/search-store.js';
import { type DescribedDocument, DescribedDocuments } from './described-documents.js';
import {
  type BodyCoverage,
  folded,
  given,
  type NotSearched,
  nothingSearched,
  readWhole,
  SearchReads,
} from './search-reads.js';
import type { SearchFill } from './search-service.js';
import { confirmCounts, decodeWalk, encodeWalk, type WalkStart } from './walk-cursor.js';

export interface DefinitionServiceOptions {
  catalog: CatalogService;
  clock?: Clock;
  database: Database;
  definitions: DefinitionStore;
  documents: DocumentStore;
  entries: CatalogStore;
  fill: SearchFill;
  library: LibraryService;
  search: SearchStore;
}

/** A search for the definitions of a term. A blank string and an empty list count as not given. */
export interface DefinitionRequest {
  /** Absent: every publisher. Not looked at when `documents` is given. */
  bodies?: readonly BodyId[] | undefined;
  cursor?: string | undefined;
  /** Citations, as the caller wrote them. The search then goes through these documents, current or not. */
  documents?: readonly string[] | undefined;
  /** Not looked at when `documents` is given. */
  includeSuperseded: boolean;
  limit: number;
  term: string;
}

/** One place where the term is defined. */
export interface DefinitionResult {
  /** `text` is the document's own, with the list it introduces, a line feed between blocks. Without `text` the place is known and the words could not be read. */
  definition: Definition;
  /** Absent when the source is outside the catalog. Then `definition.source` is its printed name. */
  document?: DescribedDocument;
  /** Of the source, as its glossary or its publisher says. Absent when neither does. */
  isCurrent?: boolean;
  isDraft?: boolean;
  /** The page of the PDF file its words are on. */
  page?: number;
  /** In the words of whoever says it. */
  status?: string;
  /** The term names an algorithm. `definition.text` is what stands before its steps. */
  stepsFollow: boolean;
}

/** A section whose heading is the term. */
export interface HeadedSection {
  document: DescribedDocument;
  section: ParsedSection;
}

/** One page of definitions. */
export interface DefinitionResults {
  /** By publisher, as the search ran. A publisher whose terms come from a list isn't complete before that list is read. Absent after the first page. */
  coverage?: BodyCoverage[];
  /** In the order of `DefinitionStore.find()`. */
  definitions: DefinitionResult[];
  /** Those that `definitions` are from, in the order they first appear. */
  documents: DescribedDocument[];
  /** Sections whose heading is the term, at most ten, those of current documents first and then the newest. They are looked for only on the first page, and only when nothing defines the term. */
  headed: HeadedSection[];
  /** How many specifications' lists of marked terms have been read, of those there are. Absent when no list in scope comes in such parts, or it hasn't been read, and after the first page. */
  marked?: { read: number; total: number };
  nextCursor?: string;
  /** Only on the first page. A named document can be here and still have definitions in the results, whose places a publisher's list knows. */
  notSearched: NotSearched[];
  /** Other terms with every word of this one, shortest first, at most twenty. They are not answers. Only on the first page. */
  similarTerms: string[];
  similarTotal: number;
  /** More definitions, in documents no longer current. */
  supersededMatches: number;
  /** On all pages. */
  total: number;
  /** Lists of terms or documents that have never been read. Only on the first page. */
  unread: UnreadList[];
}

const TOOL = 'standards_find_definitions';
const MOST_SIMILAR = 20;
const MOST_HEADED = 10;
/** Documents read for the words of the definitions a page shows, and the time for it. */
const MOST_READ = 5;
const WORDS_MS = 10_000;

/** What a document says at the place of a definition. */
interface Words extends Pick<DefinitionResult, 'page' | 'stepsFollow'> {
  text: string;
}

/** A definition as the store has it, with what its document adds. */
interface Row extends Pick<DefinitionResult, 'page' | 'stepsFollow'> {
  found: FoundDefinition;
}

/** What is known after the lists and the named documents have been read. */
interface Prepared {
  /** `readNow`: how many documents the call has read, by publisher. Named ones are counted already. */
  coverage: (readNow: ReadonlyMap<BodyId, number>) => BodyCoverage[];
  notSearched: NotSearched[];
  scope: DefinitionScope;
  start: WalkStart;
  unread: UnreadList[];
}

/** Definitions of terms, for the tools. */
export class DefinitionService {
  readonly #clock: Clock;
  readonly #described: DescribedDocuments;
  readonly #options: DefinitionServiceOptions;
  readonly #reads: SearchReads;

  constructor(options: DefinitionServiceOptions) {
    const { clock = SYSTEM_CLOCK } = options;
    this.#clock = clock;
    this.#options = options;
    this.#reads = new SearchReads({ ...options, clock });
    this.#described = new DescribedDocuments({ ...options, clock });
  }

  /**
   * Finds where a term is defined, whatever its case and the number of its last word. The first page waits for the lists of terms, opens the documents the call names, and reads up to five more for the words of what it shows. Later pages read nothing.
   *
   * What could not be searched is in the result. Rejects with `source_unavailable` only when there was nothing at all to search, with `invalid_input` for a blank term, with `invalid_cursor`, and for the caller's cancellation.
   */
  async find(request: DefinitionRequest, call: CallScope): Promise<DefinitionResults> {
    throwIfCancelled(call);
    const { database, definitions } = this.#options;
    const term = normaliseText(request.term);
    if (term === '') {
      throw validationError('The term is blank.', { reason: 'invalid_input' });
    }
    const bodies = given(request.bodies);
    const names = given(request.documents);
    const { includeSuperseded, limit } = request;
    const args = {
      term: termKey(term),
      ...(names
        ? { documents: folded(names) }
        : { includeSuperseded, ...(bodies && { bodies: folded(bodies) }) }),
    };
    const index: DefinitionScope = {
      bodies,
      includeSuperseded,
      // NIST's glossary is the only list with sources that the catalog lacks.
      includeUncatalogued: bodies?.includes('nist') ?? true,
    };

    const cursor = request.cursor?.trim();
    if (cursor) {
      const { start, walk } = decodeWalk(TOOL, args, database.indexId, cursor);
      const scope = start.texts ? { entries: start.texts.map(({ rowid }) => rowid) } : index;
      const page = this.#page(term, scope, { after: walk, limit }, start, args);
      return {
        ...page,
        headed: [],
        notSearched: [],
        similarTerms: [],
        similarTotal: 0,
        unread: [],
      };
    }

    const prepared = names
      ? await this.#openNamed(names, call)
      : await this.#loadLists(bodies, index, call);
    throwIfCancelled(call);
    // The named documents have all been opened by now.
    const readNow = names
      ? new Map<BodyId, number>()
      : await this.#readWords(term, index, limit, call);
    throwIfCancelled(call);

    const { notSearched, scope, start, unread } = prepared;
    return database.read(() => {
      const coverage = prepared.coverage(readNow);
      const page = this.#page(term, scope, { limit }, start, args);
      const isEmpty = page.total === 0 && coverage.every(({ indexed }) => indexed === 0);
      if (isEmpty && !this.#hasTerms(names ? coverage.map(({ body }) => body) : bodies)) {
        const problem = nothingSearched(notSearched, unread);
        if (problem) throw problem;
      }
      const similar = definitions.similar(term, scope, MOST_SIMILAR);
      const marked = this.#marked(coverage.map(({ body }) => body));
      return {
        ...page,
        coverage,
        headed: page.total === 0 ? this.#headed(term, scope) : [],
        notSearched,
        similarTerms: similar.terms,
        similarTotal: similar.total,
        unread,
        ...(marked && { marked }),
      };
    });
  }

  /** For a search through the index: the lists of documents and of terms, side by side. */
  async #loadLists(
    bodies: readonly BodyId[] | undefined,
    scope: DefinitionScope,
    call: CallScope,
  ): Promise<Prepared> {
    const { catalog } = this.#options;
    const some = bodies && { bodies };
    const unread = await Promise.all([
      catalog.load({ gives: 'definitions', ...some }, call),
      catalog.load({ gives: 'entries', ...some }, call),
    ]);
    return {
      coverage: (readNow) => this.#withTerms(this.#reads.coverage(bodies, readNow)),
      notSearched: [],
      scope,
      start: { counts: [] },
      unread: unread.flat(),
    };
  }

  /** For a search through named documents: those, and then the lists that can have terms of theirs. */
  async #openNamed(names: readonly string[], call: CallScope): Promise<Prepared> {
    const { catalog, entries } = this.#options;
    const named = await this.#reads.named(names, call, { latestOnly: true });
    const { coverage, entries: cited, notSearched } = named;
    const bodies = [...new Set(cited.map(({ body }) => body))];
    const unread =
      bodies.length === 0 ? [] : await catalog.load({ gives: 'definitions', bodies }, call);
    const rowids = [...entries.byIds(cited.map(({ id }) => id)).values()].map(({ rowid }) => rowid);
    return {
      coverage: () => this.#withTerms(coverage),
      notSearched,
      scope: { entries: rowids },
      start: { counts: [], texts: rowids.map((rowid) => ({ rowid })) },
      unread,
    };
  }

  /** Reads documents whose words the first page lacks, and returns how many, by publisher. What can't be read in time goes to the fill, and its rows come without words. */
  async #readWords(
    term: string,
    scope: DefinitionScope,
    limit: number,
    call: CallScope,
  ): Promise<ReadonlyMap<BodyId, number>> {
    const { catalog, definitions, documents, fill, library } = this.#options;
    const now = this.#clock.now();
    const { definitions: found } = definitions.find(term, scope, { limit });
    const lacking = new Set(
      found.flatMap(({ definition, entry }) =>
        definition.text === undefined && entry !== undefined ? entry : [],
      ),
    );
    const unread = [...lacking].filter((entry) => {
      const stored = documents.find(entry);
      if (!stored) return true;
      const isGivenUp = stored.state === 'unreadable' || (stored.nextTryAt ?? 0) > now;
      return !isGivenUp && (stored.hash === undefined || stored.partial);
    });
    const wanted = [...catalog.entries(unread.slice(0, MOST_READ)).values()];
    const outcomes = await library.openMany(
      wanted.map((entry) => ({ entry })),
      within(call, WORDS_MS, this.#clock),
    );
    const late = outcomes.flatMap((outcome): CatalogEntry[] => {
      const isLate = outcome.state === 'late' || (outcome.state === 'open' && !outcome.stored);
      return isLate ? [outcome.entry] : [];
    });
    if (late.length > 0) fill.want(late);
    return readWhole(outcomes);
  }

  #page(
    term: string,
    scope: DefinitionScope,
    request: PageRequest,
    start: WalkStart,
    args: Readonly<Record<string, unknown>>,
  ): Pick<
    DefinitionResults,
    'definitions' | 'documents' | 'nextCursor' | 'supersededMatches' | 'total'
  > {
    const { database, definitions } = this.#options;
    return database.read(() => {
      const page = definitions.find(term, scope, request);
      const counts = [page.total, page.rowSum];
      if (request.after) confirmCounts(start, counts);
      const rows = this.#withWords(page.definitions);
      const entries = new Set(rows.flatMap(({ found: { entry } }) => entry ?? []));
      const described = this.#described.describeEntries([...entries]);
      const nextCursor =
        page.next && encodeWalk(TOOL, args, database.indexId, { ...start, counts }, page.next);
      return {
        definitions: rows.map((row) =>
          toResult(row, row.found.entry === undefined ? undefined : described.get(row.found.entry)),
        ),
        documents: [...described.values()],
        supersededMatches: page.supersededMatches,
        total: page.total,
        ...(nextCursor !== undefined && { nextCursor }),
      };
    });
  }

  #headed(term: string, scope: DefinitionScope): HeadedSection[] {
    const { documents, search } = this.#options;
    const found = documents.sections(search.headed(term, scope, MOST_HEADED));
    const described = this.#described.describe(found.map(({ document }) => document));
    return found.flatMap(({ document: rowid, section }) => {
      const document = described.get(rowid);
      return document ? [{ document, section }] : [];
    });
  }

  /** Gives each definition the words of its document, as far as that is stored. A glossary has its own. */
  #withWords(definitions: readonly FoundDefinition[]): Row[] {
    const { documents } = this.#options;
    const rows = definitions.map((found): Row => ({ found, stepsFollow: false }));
    const byEntry = Map.groupBy(rows, ({ found: { definition, entry } }) =>
      definition.basis === 'glossary' ? undefined : entry,
    );
    for (const [entry, own] of byEntry) {
      const stored = entry === undefined ? undefined : documents.find(entry);
      const document = stored && documents.load(stored.rowid);
      if (!document) continue;
      const words = wordsOf(
        document,
        own.map(({ found }) => found.definition),
      );
      for (const row of own) {
        const known = words.get(row.found.definition);
        if (!known) continue;
        const { text, ...rest } = known;
        row.found = { ...row.found, definition: { ...row.found.definition, text } };
        Object.assign(row, rest);
      }
    }
    return rows;
  }

  /** Whether any list of terms in scope has been read. */
  #hasTerms(bodies: readonly BodyId[] | undefined): boolean {
    return this.#termLists(bodies).some(
      ({ parts, readAt }) => readAt !== undefined && (!parts || parts.read > 0),
    );
  }

  #termLists(bodies: readonly BodyId[] | undefined) {
    return this.#options.catalog.lists(bodies).filter(({ gives }) => gives.includes('definitions'));
  }

  #withTerms(coverage: readonly BodyCoverage[]): BodyCoverage[] {
    const lists = this.#termLists(coverage.map(({ body }) => body));
    return coverage.map((row) => {
      const hasAll = lists
        .filter(({ bodies }) => bodies.includes(row.body))
        .every(
          ({ parts, readAt }) => readAt !== undefined && (!parts || parts.read === parts.total),
        );
      return { ...row, isComplete: row.isComplete && hasAll };
    });
  }

  #marked(bodies: readonly BodyId[]): DefinitionResults['marked'] {
    const parts = this.#termLists(bodies).flatMap((list) => list.parts ?? []);
    if (parts.length === 0) return;
    return parts.reduce((sum, { read, total }) => ({
      read: sum.read + read,
      total: sum.total + total,
    }));
  }
}

/** A glossary's note on its source goes before what the publisher's list says of the document. */
function toResult(
  { found: { definition }, page, stepsFollow }: Row,
  document: DescribedDocument | undefined,
): DefinitionResult {
  const { sourceStatus } = definition;
  const { isCurrent, isDraft, status } = document?.currency ?? {};
  const standing = {
    isCurrent: sourceStatus === undefined ? isCurrent : false,
    status: sourceStatus ?? status,
  };
  return {
    definition,
    stepsFollow,
    ...(document && { document }),
    ...(standing.isCurrent !== undefined && { isCurrent: standing.isCurrent }),
    ...(isDraft !== undefined && { isDraft }),
    ...(page !== undefined && { page }),
    ...(standing.status !== undefined && { status: standing.status }),
  };
}

/** Whether a block announces steps that come only after further paragraphs, as "To fetch, … run the steps below" does. */
function hasStepsBelow({ blocks }: ParsedSection, first: number): boolean {
  if (!/^To\b.*\b(?:steps|algorithm)\b/s.test(blocks[first]?.text ?? '')) return false;
  const steps = blocks.findIndex(({ algorithm }, i) => i > first && algorithm === true);
  const isOthers = ({ text }: Block) => /^To\b/.test(text);
  return steps !== -1 && !blocks.slice(first + 1, steps).some(isOthers);
}

/** What a document says at the places of some definitions, each block with the list it introduces. Of an algorithm, only what stands before its steps. A place on a heading is the text under it. */
function wordsOf(
  { entryId, sections }: ParsedDocument,
  definitions: readonly Definition[],
): Map<Definition, Words> {
  const byAnchor = Map.groupBy(definitions, ({ anchor }) => anchor);
  const unanchored = Map.groupBy(byAnchor.get(undefined) ?? [], ({ sectionId }) => sectionId);
  const words = new Map<Definition, Words>();
  for (const section of sections) {
    const read = (first: number, those: readonly Definition[] = []) => {
      const waiting = those.filter((definition) => !words.has(definition));
      if (waiting.length === 0 || first >= section.blocks.length) return;
      const { end } = blockRun(section, first);
      const [opening, ...rest] = section.blocks.slice(first, end);
      const stepsFollow =
        rest.some(({ algorithm }) => algorithm === true) || hasStepsBelow(section, first);
      const shown = stepsFollow ? [opening] : [opening, ...rest];
      const text = shown.map((block) => block?.text ?? '').join('\n');
      const page = opening?.page;
      const said = { stepsFollow, text, ...(page !== undefined && { page }) };
      for (const definition of waiting) words.set(definition, said);
    };
    for (const [i, { anchor, defines = [], ids = [], text }] of section.blocks.entries()) {
      const candidates = unanchored.get(section.id);
      if (candidates) {
        const pdf = nistDefinitionText(entryId, section.blocks, i);
        const own = candidates.filter((definition) => definition.text === (pdf ?? text));
        const page = section.blocks[i]?.page;
        if (pdf !== undefined && page !== undefined) {
          for (const definition of own)
            if (!words.has(definition))
              words.set(definition, { text: pdf, page, stepsFollow: false });
        } else read(i, own);
      }
      for (const id of [anchor, ...ids, ...defines.map((defined) => defined.id)]) {
        if (id !== undefined) read(i, byAnchor.get(id));
      }
    }
    for (const id of [section.anchor, ...(section.ids ?? [])]) {
      if (id !== undefined) read(0, byAnchor.get(id));
    }
  }
  return words;
}
