/**
 * @fileoverview Every full-text query: over the sections of stored documents, and over the titles, names, abstracts, and keywords of catalog entries.
 * @module src/services/store/search-store
 */

import { randomBytes } from 'node:crypto';
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from 'node:sqlite';
import { z } from 'zod';
import type { Walk } from '../../domain/cursor.js';
import type { BodyId, ParsedSection } from '../../domain/model.js';
import { MAX_QUERY_WORDS, type QueryTerm, queryTerms } from '../../domain/text.js';
import { type Database, readRow } from './database.js';
import { BLOCK_GAP } from './document-store.js';
import { SCHEMA_SQL } from './schema.js';

/** One word or phrase to search for. */
export interface SearchTerm extends QueryTerm {
  /** What the index holds for `words`, in order. Never empty. */
  stems: readonly string[];
}

/** A caller's words as the index can look for them. Made by `SearchStore.query()`. */
export interface SearchQuery {
  /** Words past the limit, as written. */
  leftOut: readonly string[];
  /** No two have the same stems. Empty when nothing in the query can be searched for, and then nothing is found. */
  terms: readonly SearchTerm[];
  /** Words in which the index sees no letter or digit, as written. They are not searched for. */
  unsearchable: readonly string[];
}

/** One page of a walk through results. */
export interface PageRequest {
  /** From the caller's cursor. Absent on the first page. */
  after?: Walk | undefined;
  limit: number;
}

/** The documents of the index. */
export interface IndexScope {
  /** Absent: every publisher. */
  bodies?: readonly BodyId[] | undefined;
  includeSuperseded: boolean;
}
/** Which sections to search: those of the index, or those of the documents a call names, by row number, whatever their scope and standing. */
export type SectionScope = IndexScope | { documents: readonly number[] };

/** A stretch of text that a search matched, in UTF-16 units. */
export interface TextMatch {
  end: number;
  start: number;
  /** Which of the query's terms it is, by position in `SearchQuery.terms`. More than one when phrases overlap. */
  terms: readonly number[];
}

/** One section that a search found. It has every term when `missing` is empty. */
export interface SectionHit {
  /** In order, as places in the text of the section: `blockMatches()` finds the block of each. Empty when only the heading or a heading above it matched. */
  matches: readonly TextMatch[];
  /** The terms that are neither in the section, nor in its heading, nor in the names, title, and headings above it, by position in `SearchQuery.terms`. */
  missing: readonly number[];
  /** For `DocumentStore.sections()`. */
  rowid: number;
}

/** All counts are of the rows that were there when the walk began. */
export interface SectionPage {
  /** Best first. Those with every term come before the others. */
  hits: SectionHit[];
  /** Set while matches are left. */
  next?: Walk;
  /** Of the row numbers of all matches, those with every term counted twice. With the same counts and another sum, one match has taken another's place. */
  rowSum: number;
  /** How many more sections with every term are in documents that are no longer current. 0 when the scope includes those. */
  supersededMatches: number;
  /** Sections with every term, those on earlier pages included. */
  total: number;
  /** Sections with some of the terms and not all, those on earlier pages included. */
  totalSomeTerms: number;
}

/** What to look for among the catalog's entries. */
export interface DocumentFilter {
  /** Absent: every publisher. */
  bodies?: readonly BodyId[] | undefined;
  /** A working group, committee, or series, in any case. */
  group?: string | undefined;
  includeDrafts: boolean;
  /** `YYYY`, `YYYY-MM`, or `YYYY-MM-DD`, that day, month, or year included. An entry whose date is less precise matches when any day in it does, and one with no date doesn't. */
  publishedAfter?: string | undefined;
  publishedBefore?: string | undefined;
  /** Every term has to be in the entry. Absent: all entries that fit the rest. */
  query?: SearchQuery | undefined;
  /** `relevance` puts current published documents first, then drafts a working group adopted, then documents no longer current, then other drafts, and ranks within each. Without a query there is nothing to rank by, and the order is `newest`. */
  sort: 'relevance' | 'newest';
  /** The publishers' own terms, in any case. */
  statuses?: readonly string[] | undefined;
}

/** Both counts are of the entries that were there when the walk began. */
export interface DocumentPage {
  /** Row numbers of the entries, in order, for `CatalogStore.byRowids()`. */
  entries: number[];
  /** Set while matches are left. */
  next?: Walk;
  /** Of the row numbers of all matches. */
  rowSum: number;
  /** Those on earlier pages included. */
  total: number;
  /** Internet-Drafts that match and were left out because they have expired, or were replaced or withdrawn. They are never left out when the filter names statuses. */
  withoutStaleDrafts: number;
}

const Counts = z.object({
  /** Matches that `isWanted` turns down. */
  leftOut: z.number(),
  /** Of `total`, those on no earlier page. */
  remaining: z.number(),
  rowSum: z.number(),
  total: z.number(),
});
const MarkedRow = z.object({
  rowid: z.number(),
  heading: z.string(),
  context: z.string(),
  body: z.string(),
});

/** Counts the matches, and takes the best of those not yet returned. */
interface ListSql {
  counts: string;
  page: string;
}

/**
 * The two statements of one search. They go through the same rows, and run on one state of the file.
 *
 * Counting alone takes a third of the time of ranking, and a single statement that does both has to keep every match aside, which takes longer than the two together.
 */
function listSql(
  id: string,
  { from, isWanted, order }: { from: string; isWanted: string; order: string },
): ListSql {
  const isNew = `${isWanted} AND ${id} NOT IN (SELECT value FROM json_each(:returned))`;
  return {
    counts: `SELECT count(*) FILTER (WHERE ${isWanted}) AS total, coalesce(sum(${id}) FILTER (WHERE ${isWanted}), 0) AS rowSum, count(*) FILTER (WHERE NOT ${isWanted}) AS leftOut, count(*) FILTER (WHERE ${isNew}) AS remaining FROM ${from}`,
    page: `SELECT ${id} AS id FROM ${from} AND ${isNew} ORDER BY ${order} LIMIT :limit`,
  };
}

/** Of publishers with so many documents left to read, or fewer, any one is worth reading for a search that names them. */
const FEW_ENTRIES = 12;

const IN_BODIES = '(:bodies IS NULL OR e.body IN (SELECT value FROM json_each(:bodies)))';
const IS_CURRENT = '(:includeSuperseded OR e.is_current IS NOT 0)';

/** `CROSS JOIN` keeps the order of the tables: every match is looked up in the small ones, and none of the text is read. */
const MATCHING_SECTIONS =
  'sections_fts f CROSS JOIN section_document s ON s.section = f.rowid CROSS JOIN documents d ON d.rowid = s.document CROSS JOIN entries e ON e.rowid = d.entry WHERE f.sections_fts MATCH :match AND f.rowid <= :watermark';
/** `bm25()` weighs heading, context, and body. */
const BEST_SECTIONS = 'bm25(sections_fts, 8, 2, 1), f.rowid';
const SECTIONS_OF_INDEX = listSql('f.rowid', {
  from: `${MATCHING_SECTIONS} AND d.scope = 'index' AND ${IN_BODIES}`,
  isWanted: IS_CURRENT,
  order: BEST_SECTIONS,
});
const SECTIONS_OF_DOCUMENTS = listSql('f.rowid', {
  from: `${MATCHING_SECTIONS} AND s.document IN (SELECT value FROM json_each(:documents))`,
  isWanted: '1',
  order: BEST_SECTIONS,
});

/**
 * `+rowid` keeps the match itself one pass: SQLite would otherwise start it again for each row number.
 *
 * `highlight()` loses what stands between a U+0000 and the next match, so the places are right only in text without that character.
 */
const MARKED_SECTIONS =
  'SELECT rowid, highlight(sections_fts, 0, :open, :close) AS heading, highlight(sections_fts, 1, :open, :close) AS context, highlight(sections_fts, 2, :open, :close) AS body FROM sections_fts WHERE sections_fts MATCH :match AND +rowid IN (SELECT value FROM json_each(:rows))';

/** An Internet-Draft with the status `RFC` is finished work, and still the draft of a document that has a row of its own. */
const IS_DRAFT = "(e.is_draft IS 1 OR (e.body = 'ietf' AND e.status = 'RFC'))";
/** `bm25()` weighs title, names, abstract, and keywords. */
const ENTRY_SCORE = 'bm25(entries_fts, 8, 8, 1, 4)';
const documentsSql = (matches: string, order: string) =>
  listSql('e.rowid', {
    from: `${matches} AND e.rowid <= :watermark AND ${IN_BODIES} AND (:statuses IS NULL OR e.status COLLATE NOCASE IN (SELECT value FROM json_each(:statuses))) AND (:group IS NULL OR e.grp = :group COLLATE NOCASE) AND (:after IS NULL OR e.published >= substr(:after, 1, length(e.published))) AND (:before IS NULL OR substr(e.published, 1, length(:before)) <= :before) AND (:includeDrafts OR NOT ${IS_DRAFT})`,
    isWanted: `(:statuses IS NOT NULL OR e.body <> 'ietf' OR e.is_draft IS NOT 1 OR e.is_current IS NOT 0)`,
    order,
  });
const MATCHING_ENTRIES =
  'entries_fts f CROSS JOIN entries e ON e.rowid = f.rowid WHERE f.entries_fts MATCH :match';
/** Later rows first among equal dates, since lists name their documents in the order they appeared. */
const BY_DATE = 'e.published DESC, e.rowid DESC';
const DOCUMENTS = {
  relevance: documentsSql(MATCHING_ENTRIES, `e.tier, ${ENTRY_SCORE}, e.rowid`),
  newest: documentsSql(MATCHING_ENTRIES, BY_DATE),
  /** With no words to match, it reads the whole table. */
  all: documentsSql('entries e WHERE 1', BY_DATE),
};

const IS_UNREAD = `e.indexable = 1 AND ${IN_BODIES} AND ${IS_CURRENT} AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.entry = e.rowid AND d.latest = 1 AND (d.state = 'unreadable' OR d.next_try_at > :now OR (d.hash IS NOT NULL AND d.json ->> 'partial' = 0)))`;
const UNREAD_REST = `SELECT e.rowid FROM entries e WHERE ${IS_UNREAD} ORDER BY e.tier, ${BY_DATE} LIMIT :limit`;
const UNREAD_ENTRIES = `SELECT e.rowid FROM ${MATCHING_ENTRIES} AND ${IS_UNREAD} ORDER BY f.rowid IN (SELECT rowid FROM entries_fts WHERE entries_fts MATCH :every) DESC, ${ENTRY_SCORE}, e.rowid LIMIT :limit`;

/** The terms as an FTS5 expression. Each is a quoted string of letters and digits, which FTS5 only ever reads as words. */
function matchOf(terms: readonly SearchTerm[], operator: 'AND' | 'OR'): string {
  return terms.map(({ words }) => `"${words.join(' ')}"`).join(` ${operator} `);
}

const list = (values: readonly unknown[] | undefined) =>
  values === undefined ? null : JSON.stringify(values);

/** Reads what `highlight()` marked: the places without the marks, and the text at each. */
function unmark(
  marked: string,
  { open, close }: { open: string; close: string },
): { start: number; text: string }[] {
  const [before = '', ...rest] = marked.split(open);
  let start = before.length;
  return rest.map((piece) => {
    const text = piece.slice(0, piece.indexOf(close));
    const place = { start, text };
    start += piece.length - close.length;
    return place;
  });
}

/** A word of a query, and what the index holds for it. */
interface ReadWord {
  stems: readonly string[];
  word: string;
}
const joinWords = (read: readonly ReadWord[]) => read.map(({ word }) => word).join(' ');
const joinStems = (read: readonly ReadWord[]) => read.flatMap(({ stems }) => stems).join(' ');

const holds = (stems: readonly string[], term: readonly string[]) =>
  stems.some((_, i) => term.every((stem, k) => stems[i + k] === stem));

/** An empty index of its own, with the tokenizer of the real one, to learn what that makes of a text. Nothing in it outlasts a call. */
class Tokenizer {
  readonly #connection = new DatabaseSync(':memory:');

  constructor() {
    this.#connection.exec(SCHEMA_SQL);
    this.#connection.exec(
      'CREATE VIRTUAL TABLE temp.tokens USING fts5vocab(main, sections_fts, instance)',
    );
  }

  /** The stems of each text, in order. */
  stems(texts: readonly string[]): string[][] {
    const stems: string[][] = texts.map(() => []);
    const rows = this.#with(texts, 'SELECT doc, term FROM temp.tokens ORDER BY doc, offset');
    for (const { doc, term } of rows) stems[Number(doc)]?.push(String(term));
    return stems;
  }

  /** The positions of the texts that match an FTS5 expression. */
  matching(texts: readonly string[], match: string): number[] {
    const sql = 'SELECT rowid FROM sections_fts WHERE sections_fts MATCH ? ORDER BY rowid';
    return this.#with(texts, sql, match).map(({ rowid }) => Number(rowid));
  }

  #with(texts: readonly string[], sql: string, ...parameters: string[]) {
    this.#connection.exec('BEGIN');
    try {
      const add = this.#connection.prepare('INSERT INTO sections_fts (rowid, body) VALUES (?, ?)');
      for (const [i, text] of texts.entries()) add.run(i, text);
      return this.#connection.prepare(sql).all(...parameters);
    } finally {
      this.#connection.exec('ROLLBACK');
    }
  }
}

/** SQL over `sections_fts` and `entries_fts`. */
export class SearchStore {
  readonly #database: Database;
  readonly #tokenizer = new Tokenizer();

  constructor(database: Database) {
    this.#database = database;
  }

  /**
   * Prepares what a caller typed. Nothing in it can act as a search operator.
   *
   * Two spellings that the index reads alike are one term: `client`, `Clients`. At most `MAX_QUERY_WORDS` words are used, counting a word each time a phrase has it, because each one is a list to go through. A phrase that runs past the limit keeps the words before it.
   */
  query(text: string): SearchQuery {
    const { terms: written, leftOut } = queryTerms(text);
    const stems = this.#tokenizer.stems(written.flatMap(({ words }) => words)).values();
    const terms = new Map<string, SearchTerm>();
    const unsearchable: string[] = [];
    const cut: string[] = [];
    let room = MAX_QUERY_WORDS;
    for (const { text, words } of written) {
      const read = words.map((word) => ({ word, stems: stems.next().value ?? [] }));
      const known = read.filter((each) => each.stems.length > 0);
      if (known.length === 0) unsearchable.push(text);
      else for (const each of read) if (each.stems.length === 0) unsearchable.push(each.word);
      if (known.length === 0 || terms.has(joinStems(known))) continue;

      const kept: typeof known = [];
      for (const each of known) {
        if (each.stems.length > room) break;
        room -= each.stems.length;
        kept.push(each);
      }
      const rest = known.slice(kept.length);
      if (rest.length > 0) cut.push(kept.length === 0 ? text : joinWords(rest));
      if (kept.length === 0) continue;
      terms.set(joinStems(kept), {
        text: rest.length === 0 ? text : joinWords(kept),
        words: kept.map(({ word }) => word),
        stems: kept.flatMap((each) => each.stems),
      });
    }
    return { terms: [...terms.values()], unsearchable, leftOut: [...cut, ...leftOut] };
  }

  /**
   * Sections with every term, best first, and then those with some of them while the page has room.
   *
   * Call it in one `Database.read()` with `DocumentStore.sections()`: `matches` are places in the text as it is now.
   */
  sections(query: SearchQuery, scope: SectionScope, { after, limit }: PageRequest): SectionPage {
    const { terms } = query;
    if (terms.length === 0) {
      return { hits: [], rowSum: 0, total: 0, totalSomeTerms: 0, supersededMatches: 0 };
    }
    return this.#database.read(() => {
      const watermark = after?.watermark ?? this.#highestRow('sections');
      const [sql, filter] =
        'documents' in scope
          ? [SECTIONS_OF_DOCUMENTS, { documents: list(scope.documents) }]
          : [
              SECTIONS_OF_INDEX,
              {
                bodies: list(scope.bodies),
                includeSuperseded: Number(scope.includeSuperseded),
              },
            ];
      let returned = after?.returned ?? [];
      const find = (operator: 'AND' | 'OR', room: number) => {
        const match = matchOf(terms, operator);
        const found = this.#list(sql, { ...filter, match }, { watermark, returned }, room);
        returned = [...returned, ...found.rows];
        return found;
      };
      const every = find('AND', limit);
      const some = terms.length === 1 ? undefined : find('OR', limit - every.rows.length);
      const { total, remaining, rowSum, rows } = some ?? every;
      const hasSome = some !== undefined && some.rows.length > 0;
      return {
        hits: hasSome
          ? this.#marked(terms, [...every.rows, ...some.rows], 'OR')
          : this.#marked(terms, every.rows, 'AND'),
        rowSum: rowSum + every.rowSum,
        total: every.total,
        totalSomeTerms: total - every.total,
        supersededMatches: every.leftOut,
        ...(remaining > rows.length && { next: { watermark, returned } }),
      };
    });
  }

  /** Entries of the catalog that fit a filter. */
  documents(filter: DocumentFilter, { after, limit }: PageRequest): DocumentPage {
    const { query, sort } = filter;
    if (query?.terms.length === 0)
      return { entries: [], rowSum: 0, total: 0, withoutStaleDrafts: 0 };
    return this.#database.read(() => {
      const watermark = after?.watermark ?? this.#highestRow('entries');
      const returned = after?.returned ?? [];
      const { total, leftOut, remaining, rowSum, rows } = this.#list(
        DOCUMENTS[query === undefined ? 'all' : sort],
        {
          ...(query !== undefined && { match: matchOf(query.terms, 'AND') }),
          bodies: list(filter.bodies),
          statuses: list(filter.statuses),
          group: filter.group ?? null,
          after: filter.publishedAfter ?? null,
          before: filter.publishedBefore ?? null,
          includeDrafts: Number(filter.includeDrafts),
        },
        { watermark, returned },
        limit,
      );
      return {
        entries: rows,
        rowSum,
        total,
        withoutStaleDrafts: leftOut,
        ...(remaining > rows.length && { next: { watermark, returned: [...returned, ...rows] } }),
      };
    });
  }

  /**
   * Entries that belong in the index and have no whole text there yet, the likeliest to answer first: those with every term, then those with some. Of publishers that are named and have few such entries, the rest follow, newest first: a title says little of what one long document defines.
   *
   * Left out are documents nothing could be read from, and those that failed and are to be left alone until later than `now`, in epoch milliseconds.
   *
   * @returns Row numbers.
   */
  unread(
    { terms }: SearchQuery,
    { bodies, includeSuperseded }: IndexScope,
    { limit, now }: { limit: number; now: number },
  ): number[] {
    if (terms.length === 0) return [];
    const filter = { bodies: list(bodies), includeSuperseded: Number(includeSuperseded), now };
    const rowids = (rows: Record<string, SQLOutputValue>[]) =>
      rows.map(({ rowid }) => Number(rowid));
    return this.#database.read(() => {
      const match = matchOf(terms, 'OR');
      const every = matchOf(terms, 'AND');
      const likely = rowids(
        this.#database.prepare(UNREAD_ENTRIES).all({ ...filter, match, every, limit }),
      );
      if (bodies === undefined || likely.length >= limit) return likely;
      const few = rowids(
        this.#database.prepare(UNREAD_REST).all({ ...filter, limit: FEW_ENTRIES + 1 }),
      );
      if (few.length > FEW_ENTRIES) return likely;
      return [...new Set([...likely, ...few])].slice(0, limit);
    });
  }

  /** Which of some texts have every term, in the word forms a search finds. By position, in order. */
  matching({ terms }: SearchQuery, texts: readonly string[]): number[] {
    return terms.length === 0 ? [] : this.#tokenizer.matching(texts, matchOf(terms, 'AND'));
  }

  /** `rows` are the best `limit` of what no earlier page held. */
  #list(
    { counts, page }: ListSql,
    filter: Readonly<Record<string, SQLInputValue>>,
    { returned, watermark }: Walk,
    limit: number,
  ): z.infer<typeof Counts> & { rows: number[] } {
    const parameters = { ...filter, returned: list(returned), watermark };
    const found = readRow(Counts, this.#database.prepare(counts).get(parameters));
    if (limit === 0 || found.remaining === 0) return { ...found, rows: [] };
    const rows = this.#database.prepare(page).all({ ...parameters, limit });
    return { ...found, rows: rows.map(({ id }) => Number(id)) };
  }

  #highestRow(table: 'sections' | 'entries'): number {
    const row = this.#database.prepare(`SELECT max(rowid) AS highest FROM ${table}`).get();
    return Number(row?.highest ?? 0);
  }

  /** Where the terms are in each of these sections, in the order given. */
  #marked(
    terms: readonly SearchTerm[],
    rowids: readonly number[],
    operator: 'AND' | 'OR',
  ): SectionHit[] {
    if (rowids.length === 0) return [];
    // Made for this call, so that no text can hold them.
    const marks = {
      open: `<${randomBytes(9).toString('base64url')}>`,
      close: `</${randomBytes(9).toString('base64url')}>`,
    };
    const sections = this.#database
      .prepare(MARKED_SECTIONS)
      .all({ ...marks, match: matchOf(terms, operator), rows: list(rowids) })
      .map((stored) => {
        const { rowid, heading, context, body } = readRow(MarkedRow, stored);
        return {
          rowid,
          around: [...unmark(heading, marks), ...unmark(context, marks)],
          inside: unmark(body, marks),
        };
      });
    const spellings = sections.flatMap(({ around, inside }) => [...around, ...inside]);
    const termsOf = this.#termsOf(terms, new Set(spellings.map(({ text }) => text)));
    const hits = sections.map(({ rowid, around, inside }): SectionHit => {
      const found = new Set([...around, ...inside].flatMap(({ text }) => termsOf(text)));
      return {
        rowid,
        missing: [...terms.keys()].filter((i) => !found.has(i)),
        matches: inside.map(({ start, text }) => ({
          start,
          end: start + text.length,
          terms: termsOf(text),
        })),
      };
    });
    const byRowid = new Map(hits.map((hit) => [hit.rowid, hit]));
    return rowids.flatMap((rowid) => byRowid.get(rowid) ?? []);
  }

  /** Which terms a marked stretch of text holds. A few spellings make up nearly all of them, so each is read once. */
  #termsOf(
    terms: readonly SearchTerm[],
    spellings: ReadonlySet<string>,
  ): (text: string) => readonly number[] {
    const texts = [...spellings];
    const stems = this.#tokenizer.stems(texts);
    const known = new Map(
      texts.map((text, i) => [
        text,
        [...terms.entries()]
          .filter(([, term]) => holds(stems[i] ?? [], term.stems))
          .map(([position]) => position),
      ]),
    );
    return (text) => known.get(text) ?? [];
  }
}

/** The matches of a section by block, as places in the text of each. A phrase that starts in one block and ends in the next is in both. */
export function blockMatches(
  { blocks }: Pick<ParsedSection, 'blocks'>,
  matches: readonly TextMatch[],
): TextMatch[][] {
  let next = 0;
  let from = 0;
  return blocks.map(({ text }) => {
    const to = from + text.length;
    const inBlock: TextMatch[] = [];
    for (let match = matches[next]; match !== undefined; match = matches[next]) {
      const start = Math.max(match.start, from);
      const end = Math.min(match.end, to);
      if (start < end) inBlock.push({ start: start - from, end: end - from, terms: match.terms });
      if (match.end > to) break;
      next += 1;
    }
    from = to + BLOCK_GAP.length;
    return inBlock;
  });
}
