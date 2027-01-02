/**
 * @fileoverview Parsed documents as rows and back, the sections' full-text index, and the queue of documents the background fill has still to read.
 * @module src/services/store/document-store
 */

import { createHash } from 'node:crypto';
import type { SQLOutputValue } from 'node:sqlite';
import { z } from 'zod';
import type {
  Block,
  BlockKind,
  BodyId,
  ParsedDocument,
  ParsedSection,
  SectionRole,
  SourceStamp,
} from '../../domain/model.js';
import type { ListId } from '../sources/source-adapter.js';
import { BodyColumn } from './catalog-store.js';
import { canonicalJson, type Database, jsonColumn, readRow } from './database.js';

/** `index`: part of the corpus every search covers. `named`: read because a call named it, and searched only when a call names it. */
export type DocumentScope = 'index' | 'named';

/** `pending`: the fill is to read it, for the first time or again. `unreadable`: the fill has given up, or the adapter found no text. */
export type DocumentState = 'pending' | 'stored' | 'unreadable';

/** What is known of a document without its text. An entry has one row that is its latest text, and one for each other version a call asked for. */
export interface StoredDocument {
  /** Failed tries since the last success. */
  attempts: number;
  /** Row number of its entry. */
  entry: number;
  /** Why the last try failed, or why there is no text. */
  error?: string;
  /** `SourceAdapter.parserVersion` at the time of `error`. It is kept apart from `parser`: a text that a later parser failed on is still the earlier one's, and has to be read whole. */
  failedParser?: number;
  /** Of everything a reader sees, in `documentHash()`'s form. Absent while no text is stored. A `pending` document can have text, which stays in use until the new text is stored. */
  hash?: string;
  /** As in the stored text. */
  lacksChapters?: ParsedDocument['lacksChapters'];
  latest: boolean;
  /** Epoch milliseconds. The fill leaves the document alone until then. */
  nextTryAt?: number;
  /** `SourceAdapter.parserVersion` at the time it was parsed. */
  parser?: number;
  /** Only some of its pages are stored. */
  partial: boolean;
  priority?: number;
  /** What the other stores call the document. No other document ever gets it. */
  rowid: number;
  scope: DocumentScope;
  /** Absent while no text is stored. */
  stamp?: SourceStamp;
  state: DocumentState;
  /** A status in this version's own text. */
  status?: string;
  /** When a call last used it, ISO 8601. */
  usedAt?: string;
  /** Of the stored text. Empty while no text is stored. */
  version: string;
}

/** One section a search found. */
export interface StoredSection {
  /** Row number of its document. */
  document: number;
  /** The headings above it, outermost first, each with its number. */
  path: string[];
  rowid: number;
  section: ParsedSection;
}

/** One document the index should have, with what is stored of it. */
export interface IndexedEntry {
  body: BodyId;
  /** Absent when it has never been queued or read. */
  document?: StoredDocument;
  /** Row number of the entry. */
  entry: number;
  id: string;
  isCurrent?: boolean;
  list: ListId;
  published?: string;
  status: string;
  /** The entry's own version, as the list has it now. */
  version?: string;
}

/** How much of one publisher the index holds. */
export interface Coverage {
  body: BodyId;
  /** In the index's scope. */
  documents: number;
  indexed: number;
  /** Given up on. */
  unreadable: number;
}

/** Searched: `body` holds its blocks. The others keep their words in `json`, because every row of the table has a row in the full-text index, and theirs has to be empty. */
const SEARCHED_ROLES: ReadonlySet<SectionRole> = new Set(['body', 'changes']);
/** Between two blocks in `sections.body`, and so in the places a search gives. */
export const BLOCK_GAP = '\n\n';

/** A failed document is tried again after an hour, a day, and a week. */
const RETRY_AFTER_MS = [3_600_000, 86_400_000, 604_800_000];

/** Twice what the whole index needs. Past this, texts that calls named make room for one another. */
const MOST_BYTES = 4_000_000_000;
/** The same for a database in memory, where the texts of the index have to make room as well. */
const MOST_BYTES_IN_MEMORY = 500_000_000;

const KINDS = ['paragraph', 'list_item', 'note', 'code', 'table', 'definition'] as const;

const text = z.string().exactOptional();
const yes = z.boolean().exactOptional();
const texts = z.array(z.string()).exactOptional();

/** What a block has besides its kind and text. */
const BlockExtras = z.object({
  algorithm: yes,
  anchor: text,
  defines: z.array(z.object({ id: text, term: z.string() })).exactOptional(),
  depth: z.number().exactOptional(),
  headerRows: z.number().exactOptional(),
  ids: texts,
  informative: yes,
  keywords: texts,
  label: z.enum(['example', 'counter-example', 'issue', 'warning']).exactOptional(),
  language: text,
  marker: text,
  mergedCells: z
    .array(
      z.object({
        column: z.number(),
        columns: z.number(),
        row: z.number(),
        rows: z.number(),
      }),
    )
    .exactOptional(),
  page: z.number().exactOptional(),
  requirements: z.array(z.object({ id: z.string(), text: z.string() })).exactOptional(),
  terms: texts,
}) satisfies z.ZodType<Omit<Block, 'kind' | 'text'>>;

/** What a section has besides its text. `blocks` gives each block's kind and the length of its text in UTF-16 units. */
const SectionJson = z.object({
  anchor: text,
  blocks: z.array(z.tuple([z.enum(KINDS), z.number()]).rest(BlockExtras)),
  /** Set only on a section that isn't searched. */
  body: text,
  conformanceLevel: z.enum(['A', 'AA', 'AAA']).exactOptional(),
  /** Set only on a section that isn't searched. */
  heading: text,
  ids: texts,
  informative: z.boolean(),
  level: z.number(),
  number: text,
  parent: text,
  profiles: texts,
  replacedBy: z.array(z.object({ document: z.string(), section: z.string() })).exactOptional(),
  role: z.enum([
    'body',
    'front',
    'toc',
    'references',
    'boilerplate',
    'acknowledgements',
    'back-index',
    'changes',
  ]),
  terminology: yes,
  url: z.string(),
  withdrawn: yes,
}) satisfies z.ZodType<
  Omit<ParsedSection, 'id' | 'heading' | 'blocks'> & { blocks: [BlockKind, number, ...unknown[]][] }
>;
type SectionJson = z.infer<typeof SectionJson>;

/** Why the file with a publication's chapters can't be read. */
const LacksChapters = z.enum(['no_text', 'too_large', 'too_long', 'broken_link']);

/** SQL predicate for a `documents` row (`d`) whose `json` is valid, whole (`partial: false`), and decodable by this server's `LacksChapters` enum. */
export const VALID_WHOLE_JSON =
  "CASE WHEN json_valid(d.json) THEN d.json ->> 'partial' END IS 0 AND (CASE WHEN json_valid(d.json) THEN d.json ->> 'lacksChapters' END IS NULL OR CASE WHEN json_valid(d.json) THEN d.json ->> 'lacksChapters' END IN ('no_text', 'too_large', 'too_long', 'broken_link'))";

/** What a document has besides its sections and its stamp. */
const DocumentJson = z.object({
  convention: z
    .object({
      caseRule: z.enum(['upper', 'any']),
      quote: z.string(),
      url: z.string(),
      words: texts,
    })
    .exactOptional(),
  copyright: text,
  lacksChapters: LacksChapters.exactOptional(),
  legal: text,
  licence: z.object({ name: z.string(), url: z.string() }).exactOptional(),
  partial: z.boolean(),
  status: text,
  statusText: text,
}) satisfies z.ZodType<
  Omit<ParsedDocument, 'entryId' | 'isLatest' | 'sections' | 'stamp' | 'version'>
>;

const DocumentRow = z.object({
  rowid: z.number(),
  entry: z.number(),
  version: z.string(),
  latest: z.number(),
  scope: z.enum(['index', 'named']),
  state: z.enum(['pending', 'stored', 'unreadable']),
  priority: z.number().nullable(),
  attempts: z.number().nullable(),
  next_try_at: z.number().nullable(),
  error: z.string().nullable(),
  failed_parser: z.number().nullable(),
  parser: z.number().nullable(),
  hash: z.string().nullable(),
  etag: z.string().nullable(),
  last_modified: z.string().nullable(),
  read_at: z.string().nullable(),
  used_at: z.string().nullable(),
  /** 1 or 0, read out of `json`. */
  partial: z.union([z.literal(0), z.literal(1)]).nullable(),
  /** Read out of `json`. */
  lacks_chapters: LacksChapters.nullable(),
  text_status: z.string().nullable(),
  /** 1 when `json` is null or a valid JSON object; 0 otherwise. */
  json_ok: z.literal(1),
});

const SectionRow = z.object({
  rowid: z.number(),
  document: z.number(),
  id: z.string(),
  heading: z.string(),
  context: z.string(),
  body: z.string(),
  json: jsonColumn(SectionJson),
});

const IndexedRow = z.object({
  entry_rowid: z.number(),
  id: z.string(),
  list: z.string(),
  body: BodyColumn,
  status: z.string(),
  is_current: z.number().nullable(),
  published: z.string().nullable(),
  entry_version: z.string().nullable(),
});

const CoverageRow = z.object({
  body: BodyColumn,
  documents: z.number(),
  indexed: z.number(),
  unreadable: z.number(),
}) satisfies z.ZodType<Coverage>;

/** The columns of `sections_fts`, in its order. */
const SEARCHED = ['heading', 'context', 'body'] as const;

const DOCUMENT_COLUMNS =
  "d.rowid, d.entry, d.version, d.latest, d.scope, d.state, d.priority, d.attempts, d.next_try_at, d.error, d.failed_parser, d.parser, d.hash, d.etag, d.last_modified, d.read_at, d.used_at, CASE WHEN json_valid(d.json) THEN d.json ->> 'partial' END AS partial, CASE WHEN json_valid(d.json) THEN d.json ->> 'lacksChapters' END AS lacks_chapters, CASE WHEN json_valid(d.json) THEN d.json ->> 'status' END AS text_status, CASE WHEN d.json IS NULL THEN 1 WHEN json_valid(d.json) THEN json_type(d.json) = 'object' ELSE 0 END AS json_ok";

function decodeDocument(stored: unknown): StoredDocument | undefined {
  const row = readRow(DocumentRow, stored, 'documents');
  if (!row) return;
  return {
    rowid: row.rowid,
    entry: row.entry,
    version: row.version,
    latest: row.latest === 1,
    scope: row.scope,
    state: row.state,
    attempts: row.attempts ?? 0,
    partial: row.partial === 1,
    ...(row.text_status !== null && { status: row.text_status }),
    ...(row.lacks_chapters !== null && { lacksChapters: row.lacks_chapters }),
    ...(row.priority !== null && { priority: row.priority }),
    ...(row.next_try_at !== null && { nextTryAt: row.next_try_at }),
    ...(row.error !== null && { error: row.error }),
    ...(row.failed_parser !== null && { failedParser: row.failed_parser }),
    ...(row.parser !== null && { parser: row.parser }),
    ...(row.hash !== null && { hash: row.hash }),
    ...(row.used_at !== null && { usedAt: row.used_at }),
    ...(row.read_at !== null && {
      stamp: {
        readAt: row.read_at,
        ...(row.etag !== null && { etag: row.etag }),
        ...(row.last_modified !== null && { lastModified: row.last_modified }),
      },
    }),
  };
}

/** The columns of a section that its document alone decides. */
interface EncodedSection {
  body: string;
  heading: string;
  id: string;
  json: string;
}

/** `context` depends on the catalog as well: the document's names, its title, and each heading above the section, a line each. Empty when the section isn't searched. */
interface SectionColumns extends EncodedSection {
  context: string;
}

const numbered = ({ number, heading }: Pick<ParsedSection, 'number' | 'heading'>) =>
  number === undefined ? heading : `${number} ${heading}`;

function encodeSection(section: ParsedSection): EncodedSection {
  const { blocks, heading: printed, id, ...rest } = section;
  const heading = printed.toWellFormed();
  const isSearched = SEARCHED_ROLES.has(section.role);
  // A column is UTF-8, which has no form for half of a surrogate pair. Its replacement has the same length.
  const body = blocks
    .map((block) => block.text)
    .join(BLOCK_GAP)
    .toWellFormed();
  const json: SectionJson = {
    ...rest,
    ...(!isSearched && { heading, body }),
    blocks: blocks.map(({ kind, text: { length }, ...extras }) =>
      Object.keys(extras).length === 0 ? [kind, length] : [kind, length, extras],
    ),
  };
  return {
    id,
    heading: isSearched ? numbered({ ...section, heading }) : '',
    body: isSearched ? body : '',
    json: canonicalJson(json),
  };
}

function decodeSection(row: z.infer<typeof SectionRow>): ParsedSection {
  const { blocks, body = row.body, heading, ...rest } = row.json;
  let start = 0;
  return {
    ...rest,
    id: row.id,
    heading:
      heading ??
      (rest.number === undefined ? row.heading : row.heading.slice(rest.number.length + 1)),
    blocks: blocks.map(([kind, length, extras]) => {
      const block: Block = { ...extras, kind, text: body.slice(start, start + length) };
      start += length + BLOCK_GAP.length;
      return block;
    }),
  };
}

function encodeDocument(document: ParsedDocument) {
  const { convention, copyright, lacksChapters, legal, licence, partial, statusText } = document;
  const json = canonicalJson({
    convention,
    copyright,
    lacksChapters,
    legal,
    licence,
    partial,
    status: document.status,
    statusText,
  });
  const sections = document.sections.map(encodeSection);
  const hash = createHash('sha256').update(json);
  for (const { id, heading, body, json: rest } of sections) {
    hash.update(JSON.stringify([id, heading, body, rest]));
  }
  return { json, sections, hash: hash.digest('base64url').slice(0, 16) };
}

/** The `context` of every section, in order. A section's parent comes before it. */
function contextsOf(sections: readonly ParsedSection[], names: string[], title: string): string[] {
  const line = (text: string) => text.replace(/\s+/g, ' ');
  const top = [line(names.join(' ')), line(title)].join('\n');
  const below = new Map<string, string>();
  return sections.map((section) => {
    const above = (section.parent === undefined ? undefined : below.get(section.parent)) ?? top;
    below.set(section.id, `${above}\n${line(numbered(section))}`);
    return SEARCHED_ROLES.has(section.role) ? above : '';
  });
}

const WaitingRow = z.object({ body: BodyColumn, waiting: z.number() });

/** Tells one text of a document from another. The same text gives the same hash whether it was just parsed or comes out of the store. */
export function documentHash(document: ParsedDocument): string {
  return encodeDocument(document).hash;
}

/** A commit id as people shorten it. A stored one has all 40 digits. */
const SHORT_COMMIT = /^[\da-f]{7,39}$/i;

/** SQL of the `documents`, `sections`, `section_document`, and `sections_fts` tables. */
export class DocumentStore {
  /** How much of each publisher is indexed. It is counted again after each write to the file, by any process, and costs little enough to ask for on every search. */
  readonly coverage: () => readonly Coverage[];
  /** How many documents of each publisher are queued for the index. Kept like `coverage`. */
  readonly waiting: () => ReadonlyMap<BodyId, number>;
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
    this.coverage = database.remember(() => this.#countCoverage());
    this.waiting = database.remember(() => this.#countWaiting());
  }

  /** One version of an entry, or its latest text when `version` is left out. A short commit id finds the only text whose commit starts with it. */
  find(entry: number, version?: string): StoredDocument | undefined {
    const row = this.#database.read(() => {
      const select = `SELECT ${DOCUMENT_COLUMNS} FROM documents d WHERE d.entry = ?`;
      if (version === undefined) {
        return this.#database.prepare(`${select} AND d.latest = 1`).get(entry);
      }
      const named = this.#database.prepare(`${select} AND d.version = ?`).get(entry, version);
      if (named != null || !SHORT_COMMIT.test(version)) return named;
      const commits = this.#database
        .prepare(`${select} AND length(d.version) = 40 AND d.version LIKE ? LIMIT 2`)
        .all(entry, `${version}%`);
      return commits.length === 1 ? commits[0] : undefined;
    });
    return row == null ? undefined : decodeDocument(row);
  }

  byRowids(rowids: readonly number[]): Map<number, StoredDocument> {
    const rows = this.#database.read(() =>
      this.#database
        .prepare(
          `SELECT ${DOCUMENT_COLUMNS} FROM json_each(?) wanted CROSS JOIN documents d ON d.rowid = wanted.value`,
        )
        .all(JSON.stringify(rowids)),
    );
    const found = new Map<number, StoredDocument>();
    for (const row of rows) {
      const stored = decodeDocument(row);
      if (stored) found.set(stored.rowid, stored);
    }
    return found;
  }

  /** The whole text, as it was parsed. Undefined when none is stored. */
  load(rowid: number): ParsedDocument | undefined {
    return this.#load(rowid, '1');
  }

  /** What a text says of itself, without reading the rest of it: `sections` has only those with the role `boilerplate`. */
  notices(
    rowid: number,
  ):
    | Pick<
        ParsedDocument,
        'convention' | 'copyright' | 'licence' | 'sections' | 'status' | 'statusText'
      >
    | undefined {
    return this.#load(rowid, "CASE WHEN json_valid(json) THEN json ->> 'role' END = 'boilerplate'");
  }

  #load(rowid: number, wanted: string): ParsedDocument | undefined {
    return this.#database.read(() => {
      const row = this.#database
        .prepare(
          `SELECT ${DOCUMENT_COLUMNS}, d.json, e.id AS entry_id FROM documents d JOIN entries e ON e.rowid = d.entry WHERE d.rowid = ?`,
        )
        .get(rowid);
      if (row == null || row.hash === null) return;
      const stored = decodeDocument(row);
      if (!stored?.stamp) return;
      const documentJson = readRow(jsonColumn(DocumentJson), row.json, `documents#${rowid}`);
      const entryId = readRow(z.string(), row.entry_id, `documents#${rowid}.entry_id`);
      if (!documentJson || entryId === undefined) return;
      const rawSections = this.#database
        .prepare(
          `SELECT rowid, document, id, heading, context, body, json FROM sections WHERE document = ? AND ${wanted} ORDER BY position`,
        )
        .all(rowid);
      const sections: ParsedSection[] = [];
      for (const section of rawSections) {
        const parsed = readRow(SectionRow, section, `sections#${String(section.rowid)}`);
        if (!parsed) return;
        sections.push(decodeSection(parsed));
      }
      return {
        ...documentJson,
        entryId,
        isLatest: stored.latest,
        sections,
        stamp: stored.stamp,
        version: stored.version,
      };
    });
  }

  /** Sections by row number, in the order asked for. One that is gone is left out. */
  sections(rowids: readonly number[]): StoredSection[] {
    const rows = this.#database.read(() =>
      this.#database
        .prepare(
          'SELECT s.rowid, s.document, s.id, s.heading, s.context, s.body, s.json FROM json_each(?) wanted CROSS JOIN sections s ON s.rowid = wanted.value ORDER BY wanted.key',
        )
        .all(JSON.stringify(rowids)),
    );
    return rows.flatMap((stored): StoredSection[] => {
      const row = readRow(SectionRow, stored, `sections#${String(stored.rowid)}`);
      if (!row) return [];
      const [, , ...path] = row.context.split('\n');
      return [{ rowid: row.rowid, document: row.document, section: decodeSection(row), path }];
    });
  }

  /**
   * Stores a document, or its new text over the old. Call it inside `write()`, together with `DefinitionStore.replaceDocument()`.
   *
   * The latest text of an entry has one row for as long as it is stored, whatever its version, so a living document's sections keep their row numbers: they are matched by `id`, and a section that hasn't changed isn't written.
   *
   * Some pages of a document (`partial`) replace whatever was stored, so add the stored sections to them first. They are not stored over the whole text of the same version, and they leave a document in the queue that was there.
   *
   * `parser` is the adapter's `parserVersion`.
   *
   * Once the database has reached its size, documents outside the index are deleted for it, those first that nobody has used for the longest time.
   *
   * @returns The stored document, or undefined when its entry has left the catalog. Then nothing was stored.
   */
  put(
    document: ParsedDocument,
    { scope, parser }: { scope: DocumentScope; parser: number },
  ): StoredDocument | undefined {
    const { entryId, isLatest, partial, stamp, version } = document;
    const entry = this.#database
      .prepare('SELECT rowid, id, title, names FROM entries WHERE id = ?')
      .get(entryId);
    if (entry == null) return;
    const entryRowid = Number(entry.rowid);
    const rawSame = this.#rawRow(entryRowid, version);
    const rawLatest = isLatest ? this.#rawRow(entryRowid) : undefined;
    const sameVersion = this.find(entryRowid, version);
    const latest = isLatest ? this.find(entryRowid) : undefined;
    const old = isLatest ? (latest ?? (rawLatest ? undefined : sameVersion)) : sameVersion;
    if (
      partial &&
      sameVersion?.hash !== undefined &&
      !sameVersion.partial &&
      this.load(sameVersion.rowid) !== undefined
    ) {
      return sameVersion;
    }
    const targetRowid = rawLatest?.rowid ?? rawSame?.rowid;
    // A version that a call once asked for by name has become the latest.
    if (rawSame !== undefined && rawSame.rowid !== targetRowid) {
      this.remove(rawSame.rowid);
    }

    const { json, sections, hash } = encodeDocument(document);
    const rowid = targetRowid ?? this.#database.takeRowids('documents', 1);
    const staysQueued = partial && old?.state === 'pending';
    this.#database
      .prepare(
        'INSERT INTO documents (rowid, entry, version, latest, scope, state, priority, attempts, next_try_at, parser, hash, etag, last_modified, read_at, used_at, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (rowid) DO UPDATE SET version = excluded.version, latest = excluded.latest, scope = excluded.scope, state = excluded.state, priority = excluded.priority, attempts = excluded.attempts, next_try_at = excluded.next_try_at, error = NULL, failed_parser = NULL, parser = excluded.parser, hash = excluded.hash, etag = excluded.etag, last_modified = excluded.last_modified, read_at = excluded.read_at, used_at = coalesce(used_at, excluded.used_at), json = excluded.json',
      )
      .run(
        rowid,
        entryRowid,
        version,
        Number(isLatest || old?.latest === true || rawSame?.latest === true),
        old?.latest === true && !isLatest ? old.scope : scope,
        staysQueued ? 'pending' : 'stored',
        staysQueued ? (old.priority ?? null) : null,
        staysQueued ? old.attempts : 0,
        staysQueued ? (old.nextTryAt ?? null) : null,
        parser,
        hash,
        stamp.etag ?? null,
        stamp.lastModified ?? null,
        stamp.readAt,
        stamp.readAt,
        json,
      );
    const names = readRow(
      jsonColumn(z.array(z.string())),
      entry.names,
      `entries#${entryRowid}.names`,
    ) ?? [String(entry.id)];
    const contexts = contextsOf(document.sections, names, String(entry.title));
    this.#putSections(
      rowid,
      sections.map((section, i) => ({ ...section, context: contexts[i] ?? '' })),
    );
    this.#makeRoom(rowid);
    return this.find(entryRowid, version);
  }

  /** Notes that the stored text still stands, with the stamp the publisher gave. Call it inside `write()`. */
  confirm(rowid: number, stamp: SourceStamp): void {
    this.#database
      .prepare(
        "UPDATE documents SET state = 'stored', priority = NULL, attempts = 0, next_try_at = NULL, error = NULL, failed_parser = NULL, etag = ?, last_modified = ?, read_at = ? WHERE rowid = ?",
      )
      .run(stamp.etag ?? null, stamp.lastModified ?? null, stamp.readAt, rowid);
  }

  /** Notes that a call used these documents. `StoredDocument.usedAt` says when that was last noted: once a day is enough. Call it inside `write()`. */
  markUsed(rowids: readonly number[], at: string): void {
    this.#database
      .prepare('UPDATE documents SET used_at = ? WHERE rowid IN (SELECT value FROM json_each(?))')
      .run(at, JSON.stringify(rowids));
  }

  /** Deletes a document with its sections and the definitions that came from it. Call it inside `write()`. */
  remove(rowid: number): void {
    this.#putSections(rowid, []);
    this.#database
      .prepare(
        "DELETE FROM definitions WHERE origin = 'document' AND entry = (SELECT entry FROM documents WHERE rowid = ? AND latest = 1)",
      )
      .run(rowid);
    this.#database.prepare('DELETE FROM documents WHERE rowid = ?').run(rowid);
  }

  /**
   * Documents to delete: those whose entry is gone, and those outside the index that no call has used since `unusedSince`, ISO 8601. Delete each in a transaction of its own.
   */
  expired(unusedSince: string): number[] {
    return this.#database
      .read(() =>
        this.#database
          .prepare(
            "SELECT d.rowid FROM documents d LEFT JOIN entries e ON e.rowid = d.entry WHERE e.rowid IS NULL OR ((d.scope = 'named' OR e.indexable = 0) AND coalesce(d.used_at, '') < ?)",
          )
          .all(unusedSince),
      )
      .map((row) => Number(row.rowid));
  }

  /** Every entry that belongs in the index, with what is stored of it: what the fill plans from. It reads both tables whole, so ask after a list changed, not for each document. */
  indexed(): IndexedEntry[] {
    const rows = this.#database.read(() =>
      this.#database
        .prepare(
          `SELECT e.rowid AS entry_rowid, e.id, e.list, e.body, e.status, e.is_current, e.published, e.version AS entry_version, ${DOCUMENT_COLUMNS} FROM entries e LEFT JOIN documents d ON d.entry = e.rowid AND d.latest = 1 WHERE e.indexable = 1`,
        )
        .all(),
    );
    return rows.flatMap((stored): IndexedEntry[] => {
      const row = readRow(IndexedRow, stored, 'entries');
      if (!row) return [];
      const document = stored.rowid === null ? undefined : decodeDocument(stored);
      return [
        {
          entry: row.entry_rowid,
          id: row.id,
          list: row.list,
          body: row.body,
          status: row.status,
          ...(row.is_current !== null && { isCurrent: row.is_current === 1 }),
          ...(row.published !== null && { published: row.published }),
          ...(row.entry_version !== null && { version: row.entry_version }),
          ...(document && { document }),
        },
      ];
    });
  }

  /**
   * Puts the latest text of these entries in the queue, 0 first, as a part of the index. Text that is already stored stays in use until it is replaced, and earlier failures no longer count. Call it inside `write()`.
   */
  enqueue(items: readonly { entry: number; priority: number }[]): void {
    const update = this.#database.prepare(
      "UPDATE documents SET scope = 'index', state = 'pending', priority = ?, attempts = 0, next_try_at = NULL, error = NULL, failed_parser = NULL WHERE entry = ? AND latest = 1",
    );
    const missing = items.filter(({ entry, priority }) => {
      if (Number(update.run(priority, entry).changes) === 0) return true;
      // An unreadable stored payload can't stay in use and would hide the queued row from find().
      if (!this.#isReadable(this.find(entry))) this.#clearUnreadable(entry);
      return false;
    });
    const first = this.#database.takeRowids('documents', missing.length);
    const insert = this.#database.prepare(
      "INSERT INTO documents (rowid, entry, version, latest, scope, state, priority, attempts) VALUES (?, ?, '', 1, 'index', 'pending', ?, 0)",
    );
    for (const [i, { entry, priority }] of missing.entries()) {
      insert.run(first + i, entry, priority);
    }
  }

  /** Documents in the queue that a search wanted, which have the priority 0, `limit` at most. Those waiting for a later try are left out. `now` is in epoch milliseconds. */
  wanted(now: number, limit: number): StoredDocument[] {
    return this.#database
      .read(() =>
        this.#database
          .prepare(
            `SELECT ${DOCUMENT_COLUMNS} FROM documents d WHERE d.state = 'pending' AND d.priority = 0 AND coalesce(d.next_try_at, 0) <= ? ORDER BY d.rowid LIMIT ?`,
          )
          .all(now, limit),
      )
      .flatMap((row) => decodeDocument(row) ?? []);
  }

  /** Notes that a document could not be read. It is tried again after an hour, a day, and a week, and after that it is `unreadable`. `parser` is the adapter's `parserVersion`: a later one tries again. Call it inside `write()`. */
  fail(rowid: number, error: string, now: number, parser?: number): void {
    const row = this.#database
      .prepare(
        'UPDATE documents SET attempts = coalesce(attempts, 0) + 1, error = ?, failed_parser = ? WHERE rowid = ? RETURNING attempts',
      )
      .get(error, parser ?? null, rowid);
    if (row == null) return;
    const wait = RETRY_AFTER_MS[Number(row.attempts) - 1];
    this.#database
      .prepare('UPDATE documents SET state = ?, next_try_at = ? WHERE rowid = ?')
      .run(
        wait === undefined ? 'unreadable' : 'pending',
        wait === undefined ? null : now + wait,
        rowid,
      );
  }

  /**
   * Notes that an entry's latest text can't be read at all, and why: the `why` of a `ReadResult`. Text stored before that stays. `at` is ISO 8601, and `parser` as in `fail()`. Call it inside `write()`.
   */
  markUnreadable(
    entry: number,
    { why, scope, at, parser }: { why: string; scope: DocumentScope; at: string; parser: number },
  ): void {
    const { changes } = this.#database
      .prepare(
        "UPDATE documents SET state = 'unreadable', priority = NULL, next_try_at = NULL, error = ?, failed_parser = ? WHERE entry = ? AND latest = 1",
      )
      .run(why, parser, entry);
    if (Number(changes) > 0) {
      if (!this.#isReadable(this.find(entry))) this.#clearUnreadable(entry);
      return;
    }
    this.#database
      .prepare(
        "INSERT INTO documents (rowid, entry, version, latest, scope, state, attempts, error, failed_parser, used_at) VALUES (?, ?, '', 1, ?, 'unreadable', 0, ?, ?, ?)",
      )
      .run(this.#database.takeRowids('documents', 1), entry, scope, why, parser, at);
  }

  /** True when the row has no stored payload yet or its stored document and sections all decode cleanly. */
  #isReadable(kept: StoredDocument | undefined): boolean {
    return kept !== undefined && (kept.hash === undefined || this.load(kept.rowid) !== undefined);
  }

  /** Clears an unreadable latest payload and its indexed sections and definitions so stale text is never served after the row is reset. */
  #clearUnreadable(entry: number): void {
    const raw = this.#rawRow(entry);
    if (!raw) return;
    this.#putSections(raw.rowid, []);
    this.#database
      .prepare("DELETE FROM definitions WHERE origin = 'document' AND entry = ?")
      .run(entry);
    this.#database
      .prepare(
        'UPDATE documents SET parser = NULL, hash = NULL, etag = NULL, last_modified = NULL, read_at = NULL, json = NULL WHERE rowid = ?',
      )
      .run(raw.rowid);
  }

  /** Row identity without decoding `json`, so `put()` overwrites an unreadable row in place. */
  #rawRow(entry: number, version?: string): { rowid: number; latest: boolean } | undefined {
    const row =
      version === undefined
        ? this.#database
            .prepare('SELECT rowid, latest FROM documents WHERE entry = ? AND latest = 1')
            .get(entry)
        : this.#database
            .prepare('SELECT rowid, latest FROM documents WHERE entry = ? AND version = ?')
            .get(entry, version);
    return row == null ? undefined : { rowid: Number(row.rowid), latest: row.latest === 1 };
  }

  /** Keeps the database within its size, whoever asks for one document after another. The one with the row number `kept` stays. */
  #makeRoom(kept: number): void {
    const isInMemory = this.#database.problem !== undefined;
    const most = isInMemory ? MOST_BYTES_IN_MEMORY : MOST_BYTES;
    if (this.#database.usedBytes() <= most) return;
    const unused = this.#database
      .prepare(
        "SELECT rowid FROM documents WHERE hash IS NOT NULL AND rowid <> ? AND (? OR scope = 'named') ORDER BY used_at, rowid",
      )
      .all(kept, Number(isInMemory));
    for (const { rowid } of unused) {
      this.remove(Number(rowid));
      if (this.#database.usedBytes() <= most) return;
    }
  }

  /** Makes the stored sections of a document these, writing only what differs. Ids are unique in a document. */
  #putSections(document: number, sections: readonly SectionColumns[]): void {
    const waiting = new Map(sections.map((section, position) => [section.id, position]));
    const update = this.#database.prepare(
      'UPDATE sections SET position = ?, heading = ?, context = ?, body = ?, json = ? WHERE rowid = ?',
    );
    // In the order of the row numbers: FTS5 writes a segment each time a number is lower than the one before it.
    const stored = this.#database
      .prepare(
        'SELECT rowid, position, id, heading, context, body, json FROM sections WHERE document = ? ORDER BY rowid',
      )
      .all(document);
    for (const old of stored) {
      const rowid = Number(old.rowid);
      const position = waiting.get(String(old.id));
      const next = position === undefined ? undefined : sections[position];
      if (position === undefined || next === undefined) {
        this.#unindex(rowid, old);
        this.#database.prepare('DELETE FROM sections WHERE rowid = ?').run(rowid);
        this.#database.prepare('DELETE FROM section_document WHERE section = ?').run(rowid);
        continue;
      }
      waiting.delete(next.id);
      const isSearchedAlike = SEARCHED.every((column) => old[column] === next[column]);
      if (isSearchedAlike && old.position === position && old.json === next.json) continue;
      if (!isSearchedAlike) this.#unindex(rowid, old);
      update.run(position, next.heading, next.context, next.body, next.json, rowid);
      if (!isSearchedAlike) this.#index(rowid, next);
    }

    const first = this.#database.takeRowids('sections', waiting.size);
    const insert = this.#database.prepare(
      'INSERT INTO sections (rowid, document, position, id, heading, context, body, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    const link = this.#database.prepare(
      'INSERT INTO section_document (section, document) VALUES (?, ?)',
    );
    let rowid = first;
    for (const [position, next] of sections.entries()) {
      if (waiting.size < sections.length && !waiting.has(next.id)) continue;
      const { id, heading, context, body, json } = next;
      insert.run(rowid, document, position, id, heading, context, body, json);
      link.run(rowid, document);
      this.#index(rowid, next);
      rowid += 1;
    }
  }

  #index(rowid: number, { heading, context, body }: SectionColumns): void {
    this.#database
      .prepare('INSERT INTO sections_fts (rowid, heading, context, body) VALUES (?, ?, ?, ?)')
      .run(rowid, heading, context, body);
  }

  /** Takes a section out of the index, which needs the very text that was put in. */
  #unindex(rowid: number, row: Readonly<Record<string, SQLOutputValue>>): void {
    this.#database
      .prepare(
        "INSERT INTO sections_fts (sections_fts, rowid, heading, context, body) VALUES ('delete', ?, ?, ?, ?)",
      )
      .run(rowid, ...SEARCHED.map((column) => row[column] ?? null));
  }

  #countCoverage(): Coverage[] {
    const counts = this.#database
      .prepare('SELECT body, count(*) AS documents FROM entries WHERE indexable = 1 GROUP BY body')
      .all();
    // Apart from the first count, because joining from the entries takes three times as long.
    const read = this.#database
      .prepare(
        `SELECT e.body, count(CASE WHEN d.hash IS NOT NULL AND ${VALID_WHOLE_JSON} THEN 1 END) AS indexed, count(CASE WHEN d.hash IS NULL AND d.state = 'unreadable' THEN 1 END) AS unreadable FROM documents d CROSS JOIN entries e ON e.rowid = d.entry WHERE d.latest = 1 AND d.scope = 'index' AND e.indexable = 1 GROUP BY e.body`,
      )
      .all();
    const byBody = new Map(read.map((row) => [row.body, row]));
    return counts.flatMap(({ body, documents }) => {
      const row = byBody.get(body ?? null);
      const coverage = readRow(
        CoverageRow,
        {
          body,
          documents,
          indexed: row?.indexed ?? 0,
          unreadable: row?.unreadable ?? 0,
        },
        'documents.coverage',
      );
      return coverage ? [coverage] : [];
    });
  }

  #countWaiting(): ReadonlyMap<BodyId, number> {
    const rows = this.#database
      .prepare(
        "SELECT e.body, count(*) AS waiting FROM documents d CROSS JOIN entries e ON e.rowid = d.entry WHERE d.state = 'pending' AND d.latest = 1 AND e.indexable = 1 GROUP BY e.body",
      )
      .all()
      .flatMap((row) => readRow(WaitingRow, row, 'documents.waiting') ?? []);
    return new Map(rows.map(({ body, waiting }) => [body, waiting]));
  }
}
