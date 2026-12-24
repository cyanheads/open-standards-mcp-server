/**
 * @fileoverview The SQL that makes the database file, its version, and its name. SQL strings take single quotes only: `node:sqlite` reads double quotes as names.
 * @module src/services/store/schema
 */

/** Raise it when `SCHEMA_SQL` changes. A new version starts a new file, and no file is ever migrated. */
export const SCHEMA_VERSION = 1;

/** Name of the database file inside `STANDARDS_DATA_DIR`. */
export const DATABASE_FILE_NAME = `standards-v${SCHEMA_VERSION}.db`;

/** Settings of a connection. Run them each time the file is opened and outside a transaction, where `journal_mode` can't change. */
export const CONNECTION_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 200;
`;

/**
 * Every table and index, for an empty file. Run it in one transaction.
 *
 * `entries_fts` and `sections_fts` are external-content tables, which SQLite doesn't keep in step: give a row's old values to the index's `'delete'` command before its content row changes or goes.
 *
 * Times that code compares (`expires_at`, `next_try_at`) are epoch milliseconds. Times that are shown (`read_at`, `error_at`, `detail_at`, `used_at`) are ISO 8601 text.
 */
export const SCHEMA_SQL = `
-- index_id: random, set at creation. last_rowid:<table>: the last row number given out, never reused.
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE lease (id INTEGER PRIMARY KEY CHECK (id = 1), holder TEXT, expires_at INTEGER);

-- A part of a list has a row of its own: 'webref/ed/fetch'.
CREATE TABLE lists (
  list TEXT PRIMARY KEY, etag TEXT, last_modified TEXT, read_at TEXT, rejected INTEGER NOT NULL DEFAULT 0,
  error TEXT, error_at TEXT, is_refusal INTEGER NOT NULL DEFAULT 0);
CREATE TABLE never_issued (id TEXT PRIMARY KEY COLLATE NOCASE) WITHOUT ROWID;

-- listed: 0 when the entry was found on its own page and is absent from the list.
-- detail_at: when its own page was read. detail: the list's own entry, beneath what that page changed.
-- is_current is null when unknown.
-- json: the rest of ListedEntry, with relations as ids.
CREATE TABLE entries (
  rowid INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE COLLATE NOCASE, list TEXT NOT NULL, body TEXT NOT NULL,
  listed INTEGER NOT NULL DEFAULT 1,
  detail_at TEXT, detail TEXT,
  series TEXT, series_default INTEGER, title TEXT NOT NULL, names TEXT, abstract TEXT, keywords TEXT,
  grp TEXT, published TEXT, version TEXT, status TEXT, is_current INTEGER, is_draft INTEGER,
  tier INTEGER NOT NULL, indexable INTEGER NOT NULL, json TEXT NOT NULL);
CREATE INDEX entries_series ON entries (series COLLATE NOCASE);
CREATE TABLE aliases (key TEXT, entry INTEGER, PRIMARY KEY (key, entry)) WITHOUT ROWID;
CREATE TABLE groups (id TEXT COLLATE NOCASE, position INTEGER, entry INTEGER, PRIMARY KEY (id, position)) WITHOUT ROWID;
CREATE TABLE urls (url TEXT PRIMARY KEY, entry INTEGER, version TEXT) WITHOUT ROWID;
CREATE VIRTUAL TABLE entries_fts USING fts5(title, names, abstract, keywords,
  content='entries', content_rowid='rowid', tokenize='porter unicode61 remove_diacritics 2');

-- scope: 'index' (corpus-wide search) or 'named' (only when named).
-- parser: the one that made the text. failed_parser: the one that error is from.
-- json: convention, legal, copyright, statusText, licence, partial, lacksChapters.
CREATE TABLE documents (
  rowid INTEGER PRIMARY KEY, entry INTEGER NOT NULL, version TEXT NOT NULL, latest INTEGER NOT NULL,
  scope TEXT NOT NULL,
  state TEXT NOT NULL, priority INTEGER, attempts INTEGER, next_try_at INTEGER, error TEXT, failed_parser INTEGER,
  parser INTEGER, hash TEXT, etag TEXT, last_modified TEXT, read_at TEXT, used_at TEXT,
  json TEXT,
  UNIQUE (entry, version));
-- heading: the number and the heading. json: the blocks as kinds and lengths into body.
-- A section that isn't searched has empty heading, context, and body, and keeps its words in json: every row needs one in sections_fts.
CREATE TABLE sections (
  rowid INTEGER PRIMARY KEY, document INTEGER NOT NULL, position INTEGER NOT NULL, id TEXT NOT NULL,
  heading TEXT NOT NULL, context TEXT NOT NULL, body TEXT NOT NULL, json TEXT NOT NULL,
  UNIQUE (document, id));
CREATE INDEX sections_order ON sections (document, position);
-- Apart from sections, so that filtering a match by document reads no text.
CREATE TABLE section_document (section INTEGER PRIMARY KEY, document INTEGER NOT NULL);
CREATE VIRTUAL TABLE sections_fts USING fts5(heading, context, body,
  content='sections', content_rowid='rowid', tokenize='porter unicode61 remove_diacritics 2');

-- entry, or source: the printed name of a source outside the catalog.
-- origin: the list or part it came from, or 'document'.
CREATE TABLE definitions (
  rowid INTEGER PRIMARY KEY, key TEXT NOT NULL, term TEXT NOT NULL, defined_for TEXT,
  entry INTEGER, source TEXT, source_status TEXT,
  section TEXT, heading TEXT, anchor TEXT, text TEXT, basis TEXT NOT NULL, url TEXT NOT NULL,
  origin TEXT NOT NULL,
  CHECK (entry IS NOT NULL OR source IS NOT NULL));
CREATE INDEX definitions_key ON definitions (key);
CREATE INDEX definitions_entry ON definitions (entry, anchor);
CREATE INDEX definitions_origin ON definitions (origin, entry);
-- json: Erratum, with its sections.
CREATE TABLE errata (id TEXT PRIMARY KEY, entry INTEGER NOT NULL, status TEXT NOT NULL, json TEXT NOT NULL);
CREATE INDEX errata_entry ON errata (entry);
`;
