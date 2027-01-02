/**
 * @fileoverview The publishers' lists as they are stored: entries with the names, addresses, and groups that lead to them, errata, and numbers never given to a document. It keeps what a list says and decides nothing about it.
 * @module src/services/store/catalog-store
 */

import type { SQLInputValue, SQLOutputValue } from 'node:sqlite';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { z } from 'zod';
import { BODIES } from '../../domain/bodies.js';
import type { BodyId, DocumentPage, Erratum, SourceStamp } from '../../domain/model.js';
import { isLaterVersion } from '../../domain/reference/versions.js';
import type {
  ListedEntry,
  ListId,
  ListLoad,
  ListScanCheckpoint,
  RelationTarget,
  ScannedRoot,
} from '../sources/source-adapter.js';
import { canonicalJson, type Database, jsonColumn, readRow } from './database.js';

/** What the catalog works out about an entry, and the store keeps in columns to look up and sort by. */
export interface EntryFacts {
  /** Absent when it isn't known. */
  isCurrent?: boolean;
  /** Absent when it isn't known. */
  isDraft?: boolean;
  /** From `nameKey()`: every name the entry answers to. */
  keys: readonly string[];
  /** Place in the order of a document search, 1 first: current published documents, drafts a working group adopted, documents no longer current, other drafts. */
  tier: 1 | 2 | 3 | 4;
  /** Every address that means the entry, in the form a citation's address is brought to before it is looked up. `version` is set when the address names one. */
  urls: readonly { url: string; version?: string }[];
}

/** An entry as it stands: what the list says, with what the document's own page said over it. */
export interface StoredEntry {
  /** When the document's own page was last read, ISO 8601. */
  detailReadAt?: string;
  entry: ListedEntry;
  isCurrent?: boolean;
  isDraft?: boolean;
  list: ListId;
  /** False when the list doesn't have the entry and only its own page does. */
  listed: boolean;
  /** What the other stores call the entry. It stays with the id for as long as the entry is stored, and no other entry ever gets it. */
  rowid: number;
}

/** What is known of one list or part of a list. */
export interface ListState {
  /** What went wrong at the last try, when that was after the last success. */
  error?: string;
  errorAt?: string;
  /** Whether `error` is a refusal, by `rejectList()`, and not a failure. */
  isRefusal: boolean;
  list: ListId;
  /** Refusals since a copy was last taken. */
  rejected: number;
  /** Absent when it has never been read. */
  stamp?: SourceStamp;
}

/** Row numbers of the entries that a new copy of a list touched. */
export interface ListChange {
  added: number[];
  /** Any stored field differs, the publisher's own words or `EntryFacts`. */
  changed: number[];
  removed: number[];
  /** Ids that a group or an erratum names and no entry has. Those members and errata were not stored. */
  unmatched: string[];
}

/** About 10 ms of work. */
const ENTRIES_AT_ONCE = 1000;

const isBody = (value: unknown): value is BodyId =>
  typeof value === 'string' && Object.hasOwn(BODIES, value);
export const BodyColumn = z.custom<BodyId>(isBody);

const Relations: z.ZodType<RelationTarget[]> = z.array(
  z.union([z.string(), z.object({ title: z.string(), url: z.string() })]),
);
const Page: z.ZodType<DocumentPage> = z.object({
  id: z.string(),
  path: z.string(),
  was: z.array(z.string()).exactOptional(),
});

/** Fields of an entry with a column of their own. */
const COLUMN_FIELDS = {
  abstract: z.string().exactOptional(),
  aliases: z.array(z.string()),
  body: BodyColumn,
  group: z.string().exactOptional(),
  id: z.string(),
  indexable: z.boolean(),
  keywords: z.array(z.string()).exactOptional(),
  published: z.string().exactOptional(),
  series: z.string().exactOptional(),
  seriesDefault: z.boolean().exactOptional(),
  status: z.string(),
  title: z.string(),
  version: z.string().exactOptional(),
};
/** The others, which `entries.json` holds. */
const OTHER_FIELDS = {
  adopted: z.boolean().exactOptional(),
  authors: z.array(z.string()).exactOptional(),
  editionInForce: z.string().exactOptional(),
  expiresOn: z.string().exactOptional(),
  newerInSeries: z.array(z.string()).exactOptional(),
  otherUrls: z.array(z.string()).exactOptional(),
  pages: z.array(Page).exactOptional(),
  publisherNote: z.string().exactOptional(),
  supersededBy: Relations.exactOptional(),
  textUrl: z.string().exactOptional(),
  updatedBy: Relations.exactOptional(),
  url: z.string(),
  withdrawnOn: z.string().exactOptional(),
};
const OtherFields = z.object(OTHER_FIELDS) satisfies z.ZodType<
  Omit<ListedEntry, keyof typeof COLUMN_FIELDS>
>;
const Listed = z.object({
  ...COLUMN_FIELDS,
  ...OTHER_FIELDS,
}) satisfies z.ZodType<ListedEntry>;

const optionalFlag = z
  .number()
  .nullable()
  .transform((value) => (value === null ? undefined : value !== 0));
const optionalText = z
  .string()
  .nullable()
  .transform((value) => value ?? undefined);

const EntryRow = z.object({
  rowid: z.number(),
  id: z.string(),
  list: z.string(),
  body: BodyColumn,
  listed: z.number(),
  detail_at: optionalText,
  series: optionalText,
  series_default: optionalFlag,
  title: z.string(),
  names: jsonColumn(z.array(z.string())),
  abstract: optionalText,
  keywords: jsonColumn(z.array(z.string())).nullable(),
  grp: optionalText,
  published: optionalText,
  version: optionalText,
  status: z.string(),
  is_current: optionalFlag,
  is_draft: optionalFlag,
  indexable: z.number(),
  json: jsonColumn(OtherFields),
});

const ListRow = z.object({
  list: z.string(),
  etag: optionalText,
  last_modified: optionalText,
  read_at: optionalText,
  rejected: z.number(),
  error: optionalText,
  error_at: optionalText,
  is_refusal: z.number(),
});

/** The newest version of the server that has used the file, and since when. */
const ServerRow = z.object({
  value: jsonColumn(z.object({ since: z.string(), version: z.string() })),
});

const ScannedRootSchema: z.ZodType<ScannedRoot> = z.object({
  entries: z.array(Listed),
  latest: z.string(),
  root: z.string(),
});

const ScanCheckpointRow = z.object({
  value: jsonColumn(
    z.object({
      roots: z.array(ScannedRootSchema),
      startedAt: z.string(),
    }),
  ),
});

const scanCheckpointKey = (list: ListId) => `${list}:scan`;

const StoredErratum = z.object({
  corrected: z.string().exactOptional(),
  entryId: z.string(),
  id: z.string(),
  notes: z.string().exactOptional(),
  original: z.string().exactOptional(),
  sections: z.array(z.string()),
  sectionText: z.string().exactOptional(),
  status: z.enum(['verified', 'held', 'reported', 'rejected']),
  submitted: z.string().exactOptional(),
  type: z.string().exactOptional(),
  url: z.string(),
}) satisfies z.ZodType<Erratum>;
const ErratumRow = z.object({ json: jsonColumn(StoredErratum) });

const SELECT_ENTRY =
  'SELECT e.rowid, e.id, e.list, e.body, e.listed, e.detail_at, e.series, e.series_default, e.title, e.names, e.abstract, e.keywords, e.grp, e.published, e.version, e.status, e.is_current, e.is_draft, e.indexable, e.json FROM entries e';

function decodeEntry(stored: unknown): StoredEntry | undefined {
  const row = readRow(EntryRow, stored, 'entries');
  if (!row) return;
  const [id = row.id, ...aliases] = row.names;
  return {
    rowid: row.rowid,
    list: row.list,
    listed: row.listed === 1,
    ...(row.detail_at !== undefined && { detailReadAt: row.detail_at }),
    ...(row.is_current !== undefined && { isCurrent: row.is_current }),
    ...(row.is_draft !== undefined && { isDraft: row.is_draft }),
    entry: {
      ...row.json,
      id,
      aliases,
      body: row.body,
      indexable: row.indexable === 1,
      status: row.status,
      title: row.title,
      ...(row.abstract !== undefined && { abstract: row.abstract }),
      ...(row.grp !== undefined && { group: row.grp }),
      ...(row.keywords !== null && { keywords: row.keywords }),
      ...(row.published !== undefined && { published: row.published }),
      ...(row.series !== undefined && { series: row.series }),
      ...(row.series_default !== undefined && { seriesDefault: row.series_default }),
      ...(row.version !== undefined && { version: row.version }),
    },
  };
}

const flag = (value: boolean | undefined) => (value === undefined ? null : Number(value));

/** The columns that an entry and its facts decide. */
function encodeEntry(entry: ListedEntry, facts: EntryFacts) {
  const { abstract, aliases, body, group, id, indexable, keywords, published, ...rest } = entry;
  const { series, seriesDefault, status, title, version, ...others } = rest;
  return {
    id,
    body,
    series: series ?? null,
    series_default: flag(seriesDefault),
    title,
    // The tokenizer skips JSON's punctuation, so these two columns are searched and read back alike.
    names: JSON.stringify([id, ...aliases]),
    abstract: abstract ?? null,
    keywords: keywords === undefined ? null : JSON.stringify(keywords),
    grp: group ?? null,
    published: published ?? null,
    version: version ?? null,
    status,
    is_current: flag(facts.isCurrent),
    is_draft: flag(facts.isDraft),
    tier: facts.tier,
    indexable: Number(indexable),
    json: canonicalJson(others),
  } satisfies Record<string, SQLInputValue>;
}
type EncodedEntry = ReturnType<typeof encodeEntry>;

/** The columns of `entries_fts`, in its order. */
const SEARCHED = ['title', 'names', 'abstract', 'keywords'] as const;

/** An entry on its way into a row. */
interface ReadyEntry {
  entry: ListedEntry;
  facts: EntryFacts;
  row: EncodedEntry;
}

/** A new copy of a list that only has to be compared and written. From `prepareList()`. */
export interface PreparedList {
  /** By id in lower case, in the list's order. */
  entries: ReadonlyMap<string, ReadyEntry>;
  load: LoadedList;
}
type LoadedList = Extract<ListLoad, { state: 'loaded' }>;

/** A row before a write. */
interface OldRow {
  columns: Readonly<Record<string, SQLOutputValue>>;
  /** Absent when the stored row could not be decoded; it is replaced or removed by rowid. */
  current?: StoredEntry;
  id: string;
  list: ListId;
  listed: boolean;
  rowid: number;
  /** What the list last said, when the document's page has added to it. */
  under: ListedEntry | null;
}

const isUnchanged = (old: OldRow['columns'], row: EncodedEntry) =>
  Object.entries(row).every(([column, value]) => old[column] === value);

/** Two values that JSON writes alike. */
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** `current` after its list changed from `before` to `after`. What the list left alone keeps the value the document's own page gave it. */
function rebase(current: ListedEntry, before: ListedEntry | null, after: ListedEntry): ListedEntry {
  if (before === null) return { ...after, ...current };
  const old = new Map<string, unknown>(Object.entries(before));
  const next = new Map<string, unknown>(Object.entries(after));
  const kept = Object.entries(current).filter(([field]) => same(old.get(field), next.get(field)));
  return { ...after, ...Object.fromEntries(kept) };
}

/** SQL of the `entries`, `aliases`, `groups`, `urls`, `errata`, `never_issued`, and `lists` tables. Every lookup is by an exact key with an index. */
export class CatalogStore {
  readonly #database: Database;
  readonly #describe: (entry: ListedEntry) => EntryFacts;
  /** Every list and part that is known, read or not. */
  readonly lists: () => ReadonlyMap<ListId, ListState>;
  /** The newest version of the server that has used the file, and since when, ISO 8601. */
  readonly server: () => { since: string; version: string } | undefined;

  /** `describe` gives an entry's facts from the entry alone. It runs inside the write that stores the entry. */
  constructor(database: Database, describe: (entry: ListedEntry) => EntryFacts) {
    this.#database = database;
    this.#describe = describe;
    this.lists = database.remember<ReadonlyMap<ListId, ListState>>(() => {
      const rows = database.prepare('SELECT * FROM lists ORDER BY rowid').all();
      return new Map(
        rows.flatMap((row) => {
          const state = decodeList(row);
          return state ? ([[state.list, state]] as const) : [];
        }),
      );
    });
    this.server = database.remember(() => {
      const row = database.prepare("SELECT value FROM meta WHERE key = 'server'").get();
      return row === undefined ? undefined : readRow(ServerRow, row, 'meta.server')?.value;
    });
  }

  /** Notes the version of the server that uses the file from `since` on, ISO 8601, unless one that is as new has. */
  async noteVersion(version: string, since: string): Promise<void> {
    const isNoted = () => {
      const noted = this.server()?.version;
      return noted !== undefined && !isLaterVersion(version, noted);
    };
    if (isNoted()) return;
    await this.#database.write(() => {
      if (isNoted()) return;
      this.#database
        .prepare(
          "INSERT INTO meta (key, value) VALUES ('server', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        )
        .run(JSON.stringify({ since, version }));
    });
  }

  /** The parts a list has named, most useful first. */
  parts(list: ListId): ListState[] {
    return [...this.lists().values()].filter((state) => state.list.startsWith(`${list}/`));
  }

  /** Without regard to case. */
  byId(id: string): StoredEntry | undefined {
    return this.byIds([id]).get(id);
  }

  /** By the ids as they were asked for. An id that no entry has is absent. */
  byIds(ids: readonly string[]): Map<string, StoredEntry> {
    const rows = this.#database.read(() =>
      this.#database
        .prepare(
          `SELECT wanted.value AS wanted, e.* FROM json_each(?) wanted CROSS JOIN (${SELECT_ENTRY}) e ON e.id = wanted.value`,
        )
        .all(JSON.stringify(ids)),
    );
    const found = new Map<string, StoredEntry>();
    for (const row of rows) {
      const entry = decodeEntry(row);
      if (entry) found.set(String(row.wanted), entry);
    }
    return found;
  }

  byRowids(rowids: readonly number[]): Map<number, StoredEntry> {
    const rows = this.#database.read(() =>
      this.#database
        .prepare(
          `SELECT e.* FROM json_each(?) wanted CROSS JOIN (${SELECT_ENTRY}) e ON e.rowid = wanted.value`,
        )
        .all(JSON.stringify(rowids)),
    );
    const found = new Map<number, StoredEntry>();
    for (const row of rows) {
      const entry = decodeEntry(row);
      if (entry) found.set(entry.rowid, entry);
    }
    return found;
  }

  /** The published rows of a list, without entries known only from a detail page. */
  fromList(list: ListId): ListedEntry[] {
    return this.#entries(
      `${SELECT_ENTRY} WHERE e.list = ? AND e.listed = 1 ORDER BY e.rowid`,
      list,
    ).map(({ entry }) => entry);
  }

  /** Every entry of a series, newest first. Its name is matched without regard to case. */
  bySeries(series: string): StoredEntry[] {
    return this.#entries(
      `${SELECT_ENTRY} WHERE e.series = ? COLLATE NOCASE ORDER BY e.published DESC, e.rowid`,
      series,
    );
  }

  /** Every entry that answers to a name. `key` is from `nameKey()`. */
  byKey(key: string): StoredEntry[] {
    return this.#entries(
      `${SELECT_ENTRY} JOIN aliases a ON a.entry = e.rowid WHERE a.key = ? ORDER BY e.tier, e.rowid`,
      key,
    );
  }

  /** The members of a group, in the publisher's order. Empty when there is no such group. */
  inGroup(id: string): StoredEntry[] {
    return this.#entries(
      `${SELECT_ENTRY} JOIN groups g ON g.entry = e.rowid WHERE g.id = ? ORDER BY g.position`,
      id,
    );
  }

  /** The entry an address means, and the version when the address names one. The address must have the form that `EntryFacts.urls` has. */
  byUrl(url: string): { entry: StoredEntry; version?: string } | undefined {
    return this.#database.read(() => {
      const row = this.#database.prepare('SELECT entry, version FROM urls WHERE url = ?').get(url);
      if (row == null) return;
      const entry = this.byRowids([Number(row.entry)]).get(Number(row.entry));
      if (entry === undefined) return;
      return { entry, ...(typeof row.version === 'string' && { version: row.version }) };
    });
  }

  /** Whether the publisher lists the number as never given to a document. */
  wasNeverIssued(id: string): boolean {
    return this.#database.read(
      () => this.#database.prepare('SELECT 1 FROM never_issued WHERE id = ?').get(id) != null,
    );
  }

  /** The highest number among ids of the form `prefix` and digits, such as `RFC`. Undefined when there is none. */
  highestNumber(prefix: string): number | undefined {
    const row = this.#database.read(() =>
      this.#database
        .prepare(
          `SELECT max(CAST(substr(id, length(?1) + 1) AS INTEGER)) AS highest FROM entries WHERE id >= ?1 || '0' AND id < ?1 || ':'`,
        )
        .get(prefix),
    );
    return row?.highest == null ? undefined : Number(row.highest);
  }

  /** The errata of one entry, in the order they were reported. */
  errata(entry: number): Erratum[] {
    return this.#database
      .read(() =>
        this.#database.prepare('SELECT json FROM errata WHERE entry = ? ORDER BY rowid').all(entry),
      )
      .flatMap((row) => readRow(ErratumRow, row, 'errata')?.json ?? []);
  }

  /** One report by its publisher's id, independent of a document's errata page. */
  erratum(id: string): Erratum | undefined {
    const row = this.#database.read(() =>
      this.#database.prepare('SELECT json FROM errata WHERE id = ?').get(id),
    );
    return row == null ? undefined : readRow(ErratumRow, row, `errata#${id}`)?.json;
  }

  /** How many entries the stored copy of a list has. It reads the whole table, so ask once for a refresh. */
  count(list: ListId): number {
    const row = this.#database.read(() =>
      this.#database
        .prepare('SELECT count(*) AS n FROM entries WHERE list = ? AND listed = 1')
        .get(list),
    );
    return Number(row?.n);
  }

  /** How many entries each publisher's stored lists name. It reads the whole table, as `count()` does. */
  countByBody(): Map<string, number> {
    const rows = this.#database.read(() =>
      this.#database
        .prepare('SELECT body, count(*) AS n FROM entries WHERE listed = 1 GROUP BY body')
        .all(),
    );
    return new Map(rows.map(({ body, n }) => [String(body), Number(n)]));
  }

  /**
   * Does the part of storing a list that needs no database: the facts of every entry. It lets the process do other work in between, and `replaceList()` then holds the write lock for less time.
   */
  async prepareList(load: LoadedList, signal?: AbortSignal): Promise<PreparedList> {
    const entries = new Map<string, ReadyEntry>();
    for (const [i, entry] of load.entries.entries()) {
      if (i % ENTRIES_AT_ONCE === 0) {
        await nextTurn();
        signal?.throwIfAborted();
      }
      entries.set(entry.id.toLowerCase(), this.#ready(entry));
    }
    return { entries, load };
  }

  /**
   * Puts a new copy of a list in place of the old one. Call it inside `write()`, together with `DefinitionStore.replaceList()` when the list has definitions.
   *
   * Entries are matched by id and keep their row number. One that the list no longer has goes, with its names, addresses, and errata, unless its own page has been read: then it stays as unlisted. An id that another list held moves to this one. A field that the document's own page gave keeps that value until the list itself changes the field.
   *
   * `bodies` are the publishers whose errata this copy replaces, when it has any. A group's members belong to the list that names the group.
   */
  replaceList(
    {
      id: list,
      bodies,
      protectedLists,
    }: { id: ListId; bodies: readonly BodyId[]; protectedLists?: readonly ListId[] },
    { entries, load }: PreparedList,
  ): ListChange {
    const change: ListChange = { added: [], changed: [], removed: [], unmatched: [] };
    const waiting = new Map(entries);
    const facts = new Map<number, EntryFacts>();
    const put = (old: OldRow, next: ReadyEntry) => {
      const { current, rowid } = old;
      const hasDetail = current?.detailReadAt !== undefined;
      const ready = hasDetail ? this.#ready(rebase(current.entry, old.under, next.entry)) : next;
      facts.set(rowid, ready.facts);
      const under = hasDetail ? next.entry : null;
      if (this.#update(old, ready, { list, listed: true, under })) change.changed.push(rowid);
    };
    // In the order of the row numbers: FTS5 writes a segment each time a number is lower than the one before it.
    for (const old of this.#rowsThatDiffer(list, waiting, facts)) {
      const { current, rowid } = old;
      const key = old.id.toLowerCase();
      const next = waiting.get(key);
      if (next !== undefined) {
        waiting.delete(key);
        put(old, next);
      } else if (current === undefined || current.detailReadAt === undefined) {
        this.#remove(old);
        change.removed.push(rowid);
      } else {
        const ready = this.#ready(current.entry);
        facts.set(rowid, ready.facts);
        if (this.#update(old, ready, { list, listed: false, under: old.under })) {
          change.changed.push(rowid);
        }
      }
    }
    const fresh: ReadyEntry[] = [];
    for (const next of waiting.values()) {
      const old = this.#oldRow(next.entry.id);
      if (old === undefined) fresh.push(next);
      // A prerequisite may have acquired this id while a slow supplemental scan ran.
      else if (!protectedLists?.includes(old.list)) put(old, next);
    }
    const first = this.#database.takeRowids('entries', fresh.length);
    for (const [i, next] of fresh.entries()) {
      this.#insert(first + i, next, { list, listed: true });
      facts.set(first + i, next.facts);
      change.added.push(first + i);
    }
    this.#setNames(facts);
    this.#setAddresses(facts);
    this.#dropNames(change.removed);
    const unmatched = new Set<string>();
    this.#setGroups([...facts.keys()], load.groups ?? [], unmatched);
    if (load.errata !== undefined) this.#setErrata(bodies, load.errata, unmatched);
    if (load.neverIssued !== undefined) this.#setNeverIssued(load.neverIssued);
    this.#setParts(list, load.parts);
    this.checkList(list, load.stamp);
    change.unmatched = [...unmatched];
    return change;
  }

  /**
   * Stores what a document's own page said, over what its list says, and returns the row number. An entry that no list has is stored as unlisted, under the list it was asked of. Call it inside `write()`.
   */
  putDetail(list: ListId, entry: ListedEntry, readAt: string): number {
    const old = this.#oldRow(entry.id);
    let rowid: number;
    let ready: ReadyEntry;
    if (old === undefined) {
      rowid = this.#database.takeRowids('entries', 1);
      ready = this.#ready(entry);
      this.#insert(rowid, ready, { list, listed: false, readAt });
    } else if (old.current === undefined) {
      rowid = old.rowid;
      ready = this.#ready(entry);
      this.#update(old, ready, { list: old.list, listed: old.listed, under: null, readAt });
    } else {
      const { current } = old;
      rowid = current.rowid;
      const under = current.detailReadAt === undefined ? current.entry : old.under;
      ready = this.#ready({ ...under, ...entry });
      this.#update(old, ready, { list: current.list, listed: current.listed, under, readAt });
    }
    const facts = new Map([[rowid, ready.facts]]);
    this.#setNames(facts);
    this.#setAddresses(facts);
    return rowid;
  }

  /** Notes that the stored copy of a list still stands, with the stamp the publisher gave. Call it inside `write()`. */
  checkList(list: ListId, stamp: SourceStamp): void {
    this.#database
      .prepare(
        'INSERT INTO lists (list, etag, last_modified, read_at) VALUES (?, ?, ?, ?) ON CONFLICT (list) DO UPDATE SET etag = excluded.etag, last_modified = excluded.last_modified, read_at = excluded.read_at, rejected = 0, error = NULL, error_at = NULL, is_refusal = 0',
      )
      .run(list, stamp.etag ?? null, stamp.lastModified ?? null, stamp.readAt);
  }

  /** Notes that a list could not be read. The stored copy stays as it is. Call it inside `write()`. */
  failList(list: ListId, error: string, at: string): void {
    this.#database
      .prepare(
        'INSERT INTO lists (list, error, error_at) VALUES (?, ?, ?) ON CONFLICT (list) DO UPDATE SET error = excluded.error, error_at = excluded.error_at, is_refusal = 0',
      )
      .run(list, error, at);
  }

  /** Notes that a new copy was refused, and returns how many have been since one was last taken. Call it inside `write()`. */
  rejectList(list: ListId, error: string, at: string): number {
    this.failList(list, error, at);
    const row = this.#database
      .prepare(
        'UPDATE lists SET rejected = rejected + 1, is_refusal = 1 WHERE list = ? RETURNING rejected',
      )
      .get(list);
    return Number(row?.rejected);
  }

  /** Saved progress for an interrupted list scan, or undefined when none exists or the row is unreadable. */
  scanCheckpoint(list: ListId): ListScanCheckpoint | undefined {
    const key = scanCheckpointKey(list);
    const row = this.#database.read(() =>
      this.#database.prepare('SELECT value FROM meta WHERE key = ?').get(key),
    );
    return row === undefined ? undefined : readRow(ScanCheckpointRow, row, `meta.${key}`)?.value;
  }

  /** Stores progress for an interrupted list scan in `meta`. Call it inside `write()`. */
  putScanCheckpoint(list: ListId, checkpoint: ListScanCheckpoint): void {
    this.#database
      .prepare(
        'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      )
      .run(scanCheckpointKey(list), JSON.stringify(checkpoint));
  }

  /** Clears saved scan progress for a list. Call it inside `write()`. */
  clearScanCheckpoint(list: ListId): void {
    this.#database.prepare('DELETE FROM meta WHERE key = ?').run(scanCheckpointKey(list));
  }

  #entries(sql: string, key: string): StoredEntry[] {
    return this.#database
      .read(() => this.#database.prepare(sql).all(key))
      .flatMap((row) => decodeEntry(row) ?? []);
  }

  #ready(entry: ListedEntry): ReadyEntry {
    const facts = this.#describe(entry);
    return { entry, facts, row: encodeEntry(entry, facts) };
  }

  /** The rows of a list that a new copy changes or leaves out. The others, nearly all of them on most days, go from `waiting` to `facts` without being decoded. */
  #rowsThatDiffer(
    list: ListId,
    waiting: Map<string, ReadyEntry>,
    facts: Map<number, EntryFacts>,
  ): OldRow[] {
    const rows: OldRow[] = [];
    for (const columns of this.#database
      .prepare('SELECT * FROM entries WHERE list = ? ORDER BY rowid')
      .iterate(list)) {
      const key = String(columns.id).toLowerCase();
      const next = waiting.get(key);
      const isPlain = columns.listed === 1 && columns.detail_at === null;
      if (isPlain && next !== undefined && isUnchanged(columns, next.row)) {
        waiting.delete(key);
        facts.set(Number(columns.rowid), next.facts);
      } else {
        rows.push(decodeOldRow(columns));
      }
    }
    return rows;
  }

  #oldRow(id: string): OldRow | undefined {
    const columns = this.#database.prepare('SELECT * FROM entries WHERE id = ?').get(id);
    return columns == null ? undefined : decodeOldRow(columns);
  }

  #insert(
    rowid: number,
    { row }: ReadyEntry,
    { list, listed, readAt }: { list: ListId; listed: boolean; readAt?: string },
  ): void {
    this.#database
      .prepare(
        'INSERT INTO entries (rowid, list, listed, detail_at, id, body, series, series_default, title, names, abstract, keywords, grp, published, version, status, is_current, is_draft, tier, indexable, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(rowid, list, Number(listed), readAt ?? null, ...Object.values(row));
    this.#index(rowid, row);
  }

  /** Writes what differs. Returns whether anything about the entry does, apart from when its page was read. */
  #update(
    old: OldRow,
    { row }: ReadyEntry,
    next: {
      list: ListId;
      listed: boolean;
      readAt?: string;
      /** The list's own words, when the row holds more than those. */
      under: ListedEntry | null;
    },
  ): boolean {
    const { list, listed, rowid } = old;
    const detailReadAt = old.current?.detailReadAt;
    const detail = next.under === null ? null : JSON.stringify(next.under);
    const changed = list !== next.list || listed !== next.listed || !isUnchanged(old.columns, row);
    if (!changed && next.readAt === undefined && detail === old.columns.detail) return false;
    const isSearchedAlike = SEARCHED.every((column) => old.columns[column] === row[column]);
    if (!isSearchedAlike) this.#unindex(rowid, old.columns);
    this.#database
      .prepare(
        'UPDATE entries SET list = ?, listed = ?, detail_at = ?, detail = ?, id = ?, body = ?, series = ?, series_default = ?, title = ?, names = ?, abstract = ?, keywords = ?, grp = ?, published = ?, version = ?, status = ?, is_current = ?, is_draft = ?, tier = ?, indexable = ?, json = ? WHERE rowid = ?',
      )
      .run(
        next.list,
        Number(next.listed),
        next.readAt ?? detailReadAt ?? null,
        detail,
        ...Object.values(row),
        rowid,
      );
    if (!isSearchedAlike) this.#index(rowid, row);
    return changed;
  }

  #remove(old: OldRow): void {
    const { rowid } = old;
    this.#unindex(rowid, old.columns);
    this.#database.prepare('DELETE FROM entries WHERE rowid = ?').run(rowid);
    this.#database.prepare('DELETE FROM errata WHERE entry = ?').run(rowid);
  }

  #index(rowid: number, row: Readonly<Record<string, SQLInputValue>>): void {
    this.#database
      .prepare(
        'INSERT INTO entries_fts (rowid, title, names, abstract, keywords) VALUES (?, ?, ?, ?, ?)',
      )
      .run(rowid, ...SEARCHED.map((column) => row[column] ?? null));
  }

  /** Takes a row out of the index, which needs the very text that was put in. */
  #unindex(rowid: number, row: Readonly<Record<string, SQLInputValue>>): void {
    this.#database
      .prepare(
        `INSERT INTO entries_fts (entries_fts, rowid, title, names, abstract, keywords) VALUES ('delete', ?, ?, ?, ?, ?)`,
      )
      .run(rowid, ...SEARCHED.map((column) => row[column] ?? null));
  }

  /** Makes the names of these entries what their facts say, and writes only what differs. */
  #setNames(facts: ReadonlyMap<number, EntryFacts>): void {
    const stored = new Map<number, Set<string>>();
    // Neither this table nor `urls` has an index by entry, so each is read once for the whole set.
    for (const { key, entry } of this.#database
      .prepare('SELECT key, entry FROM aliases WHERE entry IN (SELECT value FROM json_each(?))')
      .all(JSON.stringify([...facts.keys()]))) {
      const keys = stored.get(Number(entry));
      if (keys === undefined) stored.set(Number(entry), new Set([String(key)]));
      else keys.add(String(key));
    }
    const add = this.#database.prepare('INSERT INTO aliases (key, entry) VALUES (?, ?)');
    const drop = this.#database.prepare('DELETE FROM aliases WHERE key = ? AND entry = ?');
    for (const [entry, { keys }] of facts) {
      const surplus = stored.get(entry) ?? new Set();
      const wanted = new Set(keys);
      for (const key of wanted) if (!surplus.delete(key)) add.run(key, entry);
      for (const key of surplus) drop.run(key, entry);
    }
  }

  /** Makes the addresses of these entries what their facts say. One that two entries claim goes to the more current of them, and to the one that came first when they are alike. */
  #setAddresses(facts: ReadonlyMap<number, EntryFacts>): void {
    const stored = new Map(
      this.#database
        .prepare(
          'SELECT url, entry, version FROM urls WHERE entry IN (SELECT value FROM json_each(?))',
        )
        .all(JSON.stringify([...facts.keys()]))
        .map((row) => [String(row.url), row]),
    );
    const wanted = new Map<string, { entry: number; tier: number; version: string | null }>();
    for (const [entry, { tier, urls }] of facts) {
      for (const { url, version = null } of urls) {
        const rival = wanted.get(url)?.tier ?? 9;
        const isOwner = stored.get(url)?.entry === entry;
        if (tier < rival || (tier === rival && isOwner)) wanted.set(url, { entry, tier, version });
      }
    }
    const drop = this.#database.prepare('DELETE FROM urls WHERE url = ?');
    for (const [url, { entry, version }] of stored) {
      const next = wanted.get(url);
      if (next === undefined || next.entry !== entry) drop.run(url);
      else if (next.version === version) wanted.delete(url);
    }
    const put = this.#database.prepare(
      'INSERT INTO urls (url, entry, version) VALUES (?1, ?2, ?3) ON CONFLICT (url) DO UPDATE SET entry = excluded.entry, version = excluded.version WHERE entry = ?2 OR coalesce((SELECT tier FROM entries WHERE rowid = urls.entry), 9) > ?4',
    );
    for (const [url, { entry, tier, version }] of wanted) put.run(url, entry, version, tier);
  }

  #dropNames(entries: readonly number[]): void {
    if (entries.length === 0) return;
    const list = JSON.stringify(entries);
    for (const table of ['aliases', 'urls', 'groups'] as const) {
      this.#database
        .prepare(`DELETE FROM ${table} WHERE entry IN (SELECT value FROM json_each(?))`)
        .run(list);
    }
  }

  #setGroups(
    entries: readonly number[],
    groups: readonly { id: string; members: string[] }[],
    unmatched: Set<string>,
  ): void {
    this.#database
      .prepare(
        'DELETE FROM groups WHERE id IN (SELECT value FROM json_each(?)) OR id IN (SELECT id FROM groups WHERE entry IN (SELECT value FROM json_each(?)))',
      )
      .run(JSON.stringify(groups.map(({ id }) => id)), JSON.stringify(entries));
    const add = this.#database.prepare('INSERT INTO groups (id, position, entry) VALUES (?, ?, ?)');
    for (const { id, members } of groups) {
      for (const [position, member] of members.entries()) {
        const entry = this.#rowidOf(member);
        if (entry === undefined) unmatched.add(member);
        else add.run(id, position, entry);
      }
    }
  }

  #setErrata(bodies: readonly BodyId[], errata: readonly Erratum[], unmatched: Set<string>): void {
    const old = new Map(
      this.#database
        .prepare(
          'SELECT r.id, r.entry, r.json FROM errata r CROSS JOIN entries e ON e.rowid = r.entry WHERE e.body IN (SELECT value FROM json_each(?))',
        )
        .all(JSON.stringify(bodies))
        .map((row) => [String(row.id), { entry: Number(row.entry), json: String(row.json) }]),
    );
    const put = this.#database.prepare(
      'INSERT INTO errata (id, entry, status, json) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET entry = excluded.entry, status = excluded.status, json = excluded.json',
    );
    for (const erratum of errata) {
      const entry = this.#rowidOf(erratum.entryId);
      if (entry === undefined) {
        unmatched.add(erratum.entryId);
        continue;
      }
      const json = JSON.stringify(erratum);
      const stored = old.get(erratum.id);
      old.delete(erratum.id);
      if (stored?.entry !== entry || stored.json !== json) {
        put.run(erratum.id, entry, erratum.status, json);
      }
    }
    const drop = this.#database.prepare('DELETE FROM errata WHERE id = ?');
    for (const id of old.keys()) drop.run(id);
  }

  #setNeverIssued(ids: readonly string[]): void {
    this.#database.prepare('DELETE FROM never_issued').run();
    const add = this.#database.prepare('INSERT OR IGNORE INTO never_issued (id) VALUES (?)');
    for (const id of ids) add.run(id);
  }

  /** Adds the parts a list names for the first time, and drops those it no longer names, with their definitions. */
  #setParts(list: ListId, parts: readonly ListId[] = []): void {
    const named = new Set(parts);
    for (const { list: part } of this.parts(list)) {
      if (named.has(part)) continue;
      this.#database.prepare('DELETE FROM definitions WHERE origin = ?').run(part);
      this.#database.prepare('DELETE FROM lists WHERE list = ?').run(part);
    }
    const add = this.#database.prepare('INSERT OR IGNORE INTO lists (list) VALUES (?)');
    for (const part of named) add.run(part);
  }

  #rowidOf(id: string): number | undefined {
    const row = this.#database.prepare('SELECT rowid FROM entries WHERE id = ?').get(id);
    return row == null ? undefined : Number(row.rowid);
  }
}

function decodeList(stored: unknown): ListState | undefined {
  const row = readRow(ListRow, stored, 'lists');
  if (!row) return;
  return {
    list: row.list,
    isRefusal: row.is_refusal === 1,
    rejected: row.rejected,
    ...(row.error !== undefined && { error: row.error }),
    ...(row.error_at !== undefined && { errorAt: row.error_at }),
    ...(row.read_at !== undefined && {
      stamp: {
        readAt: row.read_at,
        ...(row.etag !== undefined && { etag: row.etag }),
        ...(row.last_modified !== undefined && { lastModified: row.last_modified }),
      },
    }),
  };
}

function decodeOldRow(columns: Record<string, SQLOutputValue>): OldRow {
  const rowid = Number(columns.rowid);
  const current = decodeEntry(columns);
  const under =
    columns.detail === null
      ? null
      : (readRow(jsonColumn(Listed), columns.detail, `entries#${rowid}.detail`) ?? null);
  return {
    columns,
    id: String(columns.id),
    list: String(columns.list),
    listed: columns.listed === 1,
    rowid,
    under,
    ...(current !== undefined && { current }),
  };
}
