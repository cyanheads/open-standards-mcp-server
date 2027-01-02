/**
 * @fileoverview Opens the one SQLite file and runs every read and every write on it. Several processes share the file, so nothing here assumes that this one is alone.
 * @module src/services/store/database
 */

import { randomBytes } from 'node:crypto';
import { accessSync, constants, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import {
  databaseError,
  McpError,
  requestCancelled,
  serviceUnavailable,
} from '@cyanheads/mcp-ts-core/errors';
import { logger, requestContextService } from '@cyanheads/mcp-ts-core/utils';
import { z } from 'zod';
import { Lease, leaseHasEnded } from './lease.js';
import { CONNECTION_SQL, DATABASE_FILE_NAME, SCHEMA_SQL, SCHEMA_VERSION } from './schema.js';

/** How long a write waits for its turn. */
const WRITE_WAIT_MS = 5000;
/** SQLite waits up to 200 ms by itself and holds the whole process up meanwhile, so the pause between two tries is longer than that. */
const PAUSE_MS = 250;

/**
 * Why the store could not do what was asked, as `data.reason` of the error.
 *
 * `store_busy`: another process kept the write lock for 5 seconds. `store_full`: the disk is. `store_damaged`: the file is not a sound database any more. `store_failed`: the file can't be read or written. `lease_lost`: another process has taken the lease. `store_closed`: the server is stopping.
 */
export type StoreFailure =
  'store_busy' | 'store_full' | 'store_damaged' | 'store_failed' | 'lease_lost' | 'store_closed';

function storeError(reason: StoreFailure, cause?: unknown): McpError {
  const options = { cause };
  switch (reason) {
    case 'store_busy':
      return serviceUnavailable(
        'The local database is busy: another process is writing to it.',
        { reason },
        options,
      );
    case 'store_full':
      return databaseError('The disk that holds the local database is full.', { reason }, options);
    case 'store_damaged':
      return databaseError(
        'The local database is damaged. Stop every copy of the server and delete the database file in its data folder (STANDARDS_DATA_DIR): the next start makes a new one.',
        { reason },
        options,
      );
    case 'store_failed':
      return databaseError('The local database could not be used.', { reason }, options);
    case 'lease_lost':
      return databaseError(
        'Another process has taken over the background work.',
        { reason },
        options,
      );
    case 'store_closed':
      return requestCancelled('The server is stopping.', { reason }, options);
    default:
      return reason satisfies never;
  }
}

const FAILURES: ReadonlySet<unknown> = new Set<StoreFailure>([
  'store_busy',
  'store_full',
  'store_damaged',
  'store_failed',
  'lease_lost',
  'store_closed',
]);

function isStoreFailure(reason: unknown): reason is StoreFailure {
  return FAILURES.has(reason);
}

/** The reason the store gave, or undefined for an error from anywhere else. */
export function storeFailure(error: unknown): StoreFailure | undefined {
  if (!(error instanceof McpError)) return;
  const reason = error.data?.reason;
  return isStoreFailure(reason) ? reason : undefined;
}

/** SQLite's primary result codes for trouble with the file. A mistake in the SQL has another code and stays as it is. */
const FILE_TROUBLE: ReadonlyMap<number, StoreFailure> = new Map([
  [3, 'store_failed'], // PERM
  [5, 'store_busy'], // BUSY
  [8, 'store_failed'], // READONLY
  [10, 'store_failed'], // IOERR
  [11, 'store_damaged'], // CORRUPT
  [13, 'store_full'], // FULL
  [14, 'store_failed'], // CANTOPEN
  [26, 'store_damaged'], // NOTADB
]);

function fileTrouble(error: unknown): StoreFailure | undefined {
  if (!(error instanceof Error && 'errcode' in error && typeof error.errcode === 'number')) return;
  return FILE_TROUBLE.get(error.errcode & 0xff);
}

/** The error to pass on: typed when the file is at fault. */
function classified(error: unknown): unknown {
  const reason = fileTrouble(error);
  return reason === undefined ? error : storeError(reason, error);
}

/**
 * A stored row, checked. Logs a warning and returns undefined for a row this version of the server cannot read (for example, one written in an incompatible shape by a newer version).
 */
export function readRow<T>(schema: z.ZodType<T>, row: unknown, what?: string): T | undefined {
  const { success, data, error } = schema.safeParse(row);
  if (success) return data;
  logger.warning(
    `Ignored an unreadable stored row${what ? ` (${what})` : ''}: ${error.issues[0]?.message ?? error.message}`,
    requestContextService.createRequestContext({
      operation: 'readRow',
      additionalContext: {
        ...(what !== undefined && { what }),
        issues: error.issues
          .slice(0, 3)
          .map(({ code, message, path }) => ({ code, message, path })),
      },
    }),
  );
  return undefined;
}

/** A column that holds JSON. */
export function jsonColumn<T>(schema: z.ZodType<T>) {
  return z
    .string()
    .transform((text, context): unknown => {
      try {
        return JSON.parse(text);
      } catch {
        context.addIssue('not JSON');
        return z.NEVER;
      }
    })
    .pipe(schema);
}

/** JSON with the keys of every object in one order, so that equal values give equal text. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, part: unknown) =>
    part !== null && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part,
  );
}

/** A transaction can't wait for a promise: another statement would run inside it meanwhile. */
type Synchronous<T> = T extends PromiseLike<unknown> ? never : T;

export interface WriteOptions {
  /** The write belongs to the background work: it fails with `lease_lost` when another process has taken the lease since this one had it. */
  lease?: boolean;
  /** Leaves the wait for a turn. A transaction that has started always ends. */
  signal?: AbortSignal | undefined;
}

/** Tables whose row numbers leave the process, in cursors and in other tables. */
export type NumberedTable = 'entries' | 'documents' | 'sections' | 'definitions';

/**
 * The database file. One object per process.
 *
 * Everything inside `read()` and `write()` is synchronous, so two of them never overlap on the one connection.
 */
export class Database {
  /** Random, and set when the file was made: rows of another file have the same numbers. */
  readonly indexId: string;
  readonly lease: Lease;
  /** Why the file could not be used. The database is then in memory, starts empty, and is gone when the process ends. */
  readonly problem: StoreFailure | undefined;
  readonly #closing = new AbortController();
  /** Transactions this connection has committed. `data_version` counts only those of the others. */
  #commits = 0;
  readonly #connection: DatabaseSync;
  readonly #folder: string | undefined;
  /** Ends when every write asked for so far has. */
  #lastWrite: Promise<void> = Promise.resolve();
  readonly #statements = new Map<string, StatementSync>();
  #writing = false;

  private constructor(
    opened: { connection: DatabaseSync; indexId: string },
    place: { folder: string } | { problem: StoreFailure },
  ) {
    this.#connection = opened.connection;
    this.indexId = opened.indexId;
    this.#folder = 'folder' in place ? place.folder : undefined;
    this.problem = 'problem' in place ? place.problem : undefined;
    this.lease = new Lease(this);
  }

  /**
   * Opens the file in `folder`, and makes both when they aren't there.
   *
   * When that can't be done (the folder or the file can't be written, the disk is full, the file is damaged), it logs why, sets `problem`, and opens an empty database in memory. It never deletes a damaged file, since another process can be using it.
   */
  static async open(folder: string): Promise<Database> {
    const path = join(folder, DATABASE_FILE_NAME);
    try {
      mkdirSync(folder, { recursive: true });
      // SQLite opens a file that it can only read like any other, and then fails at every write.
      if (existsSync(path)) accessSync(path, constants.W_OK);
      return new Database(await connect(path), { folder });
    } catch (error) {
      const problem =
        storeFailure(error) ?? (isFileSystemError(error) ? 'store_failed' : undefined);
      if (problem === undefined) throw error;
      const advice =
        problem === 'store_damaged'
          ? 'Stop every copy of the server, delete the file with its -wal and -shm files, and start again.'
          : 'Check the folder and the disk, and start again.';
      logger.error(
        `The database file could not be opened, so nothing will be kept after this process ends and the index will not be filled. ${advice}`,
        requestContextService.createRequestContext({
          operation: 'openDatabase',
          additionalContext: { path, problem, error: reasonOf(error) },
        }),
      );
      return new Database(await connect(':memory:'), { problem });
    }
  }

  /** The statement for this SQL, prepared once. The text must be constant: pass lists as one JSON parameter, through `json_each(?)`. */
  prepare(sql: string): StatementSync {
    let statement = this.#statements.get(sql);
    if (statement === undefined) {
      statement = this.#connection.prepare(sql);
      this.#statements.set(sql, statement);
    }
    return statement;
  }

  /** Runs `work` on one state of the file, whatever other processes commit meanwhile. Inside another `read()` or a `write()` it joins that transaction. */
  read<T>(work: () => Synchronous<T>): T {
    this.#closing.signal.throwIfAborted();
    if (this.#connection.isTransaction) return work();
    return this.#transaction('BEGIN', work);
  }

  /**
   * Runs `work` in one transaction, which commits when `work` returns and leaves nothing behind when it throws.
   *
   * The wait for the write lock lasts up to 5 seconds and doesn't hold up the process. Writes of one process take turns in the order they were asked for.
   *
   * @throws McpError whose reason `storeFailure()` gives. After `store_busy` nothing was run, so the caller can go on without having stored anything.
   */
  async write<T>(work: () => Synchronous<T>, options: WriteOptions = {}): Promise<T> {
    const { lease = false, signal } = options;
    const giveUpAt = performance.now() + WRITE_WAIT_MS;
    const ahead = this.#lastWrite;
    const turn = Promise.withResolvers<void>();
    this.#lastWrite = ahead.then(() => turn.promise);
    try {
      await this.#wait(ahead, giveUpAt, signal);
      while (!this.#lock()) {
        if (performance.now() + PAUSE_MS > giveUpAt) throw storeError('store_busy');
        await this.#wait(undefined, performance.now() + PAUSE_MS, signal);
      }
      this.#writing = true;
      try {
        return this.#transaction(undefined, () => {
          if (lease && !this.lease.confirm()) throw storeError('lease_lost');
          return work();
        });
      } finally {
        this.#writing = false;
        this.#commits += 1;
      }
    } finally {
      turn.resolve();
    }
  }

  /**
   * Keeps what `load` returns for as long as the file stays the same, and loads it again after any process has written to it.
   *
   * Only for `load` functions that read this database and nothing else.
   */
  remember<T>(load: () => Synchronous<T>): () => T {
    let kept: { stamp: string; value: T } | undefined;
    return () => {
      // A transaction that is still open can be undone, and what it wrote must not outlive it.
      if (this.#writing) return load();
      return this.read<T>(() => {
        const others = this.prepare('PRAGMA data_version').get()?.data_version;
        const stamp = `${others} ${this.#commits}`;
        if (kept?.stamp !== stamp) kept = { stamp, value: load() };
        return kept.value as Synchronous<T>;
      });
    };
  }

  /**
   * Sets `count` row numbers of a table aside and returns the first. A number is never given out twice, even after its row is gone, so that a cursor or another table can't end up pointing at a stranger. Call it inside `write()`.
   */
  takeRowids(table: NumberedTable, count: number): number {
    const row = this.prepare(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = CAST(value AS INTEGER) + CAST(excluded.value AS INTEGER) RETURNING CAST(value AS INTEGER) AS last',
    ).get(`last_rowid:${table}`, String(count));
    return Number(row?.last) - count + 1;
  }

  /** How much of the file, or of the memory in its place, is taken up. Pages that deleted rows have left don't count: new rows go there first, and the file never gets shorter. */
  usedBytes(): number {
    const row = this.prepare(
      'SELECT (page_count - freelist_count) * page_size AS bytes FROM pragma_page_count, pragma_freelist_count, pragma_page_size',
    ).get();
    return Number(row?.bytes);
  }

  /**
   * Deletes the files that earlier versions of the server left in the folder. A file stays while its own lease runs or any process has it open. A newer version's file is never touched.
   *
   * Only the holder of the lease does anything here.
   *
   * @returns The names of the deleted files.
   */
  deleteOlderFiles(): string[] {
    const folder = this.#folder;
    if (folder === undefined || !this.lease.held) return [];
    const older = readdirSync(folder).filter((name) => {
      const version = /^standards-v(\d+)\.db$/.exec(name)?.[1];
      return version !== undefined && Number(version) < SCHEMA_VERSION;
    });
    return older.filter((name) => {
      const path = join(folder, name);
      if (!isAbandoned(path)) return false;
      for (const file of [path, `${path}-wal`, `${path}-shm`]) rmSync(file, { force: true });
      return true;
    });
  }

  /** Ends every wait for the write lock with `store_closed`, and closes the file. Release the lease first. */
  close(): void {
    if (this.#closing.signal.aborted) return;
    this.#closing.abort(storeError('store_closed'));
    this.#statements.clear();
    this.#connection.close();
  }

  /** Whether the write lock is now this connection's. */
  #lock(): boolean {
    this.#closing.signal.throwIfAborted();
    try {
      this.#connection.exec('BEGIN IMMEDIATE');
      return true;
    } catch (error) {
      if (fileTrouble(error) === 'store_busy') return false;
      throw classified(error);
    }
  }

  #transaction<T>(begin: string | undefined, work: () => T): T {
    try {
      if (begin !== undefined) this.#connection.exec(begin);
      const result = work();
      this.#connection.exec('COMMIT');
      return result;
    } catch (error) {
      // SQLite has already rolled back by itself after some errors, such as a full disk.
      if (this.#connection.isTransaction) this.#connection.exec('ROLLBACK');
      throw classified(error);
    }
  }

  /** Waits for `event`, or for `until` when there is none. `until` is on the clock of `performance.now()`. */
  #wait(
    event: Promise<void> | undefined,
    until: number,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const closing = this.#closing.signal;
      const settle = (finish: () => void) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onCancel);
        closing.removeEventListener('abort', onClose);
        finish();
      };
      const onCancel = () => settle(() => reject(signal?.reason));
      const onClose = () => settle(() => reject(closing.reason));
      const timer = setTimeout(
        () => settle(event === undefined ? resolve : () => reject(storeError('store_busy'))),
        Math.max(0, until - performance.now()),
      );
      signal?.addEventListener('abort', onCancel, { once: true });
      closing.addEventListener('abort', onClose, { once: true });
      if (closing.aborted) onClose();
      else if (signal?.aborted) onCancel();
      event?.then(() => settle(resolve));
    });
  }
}

function reasonOf(error: unknown): string {
  const cause = error instanceof McpError ? (error.cause ?? error) : error;
  return cause instanceof Error ? cause.message : String(cause);
}

/** An error of `node:fs`: `EACCES`, `EROFS`, `ENOTDIR`, `ENOSPC`. */
function isFileSystemError(error: unknown): boolean {
  return error instanceof Error && 'syscall' in error;
}

/** Opens one database and makes its tables when it has none. Several processes may do this to a new file at once. */
async function connect(path: string): Promise<{ connection: DatabaseSync; indexId: string }> {
  const giveUpAt = performance.now() + WRITE_WAIT_MS;
  for (;;) {
    let connection: DatabaseSync | undefined;
    try {
      connection = new DatabaseSync(path, { timeout: 200 });
      connection.exec(CONNECTION_SQL);
      return { connection, indexId: prepareTables(connection) };
    } catch (error) {
      connection?.close();
      const trouble = fileTrouble(error);
      // Changing the journal mode of a new file fails at once while another process does the same.
      if (trouble !== 'store_busy' || performance.now() > giveUpAt) throw classified(error);
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  }
}

/** Makes every table in one transaction, so that no process ever sees some of them. */
function prepareTables(connection: DatabaseSync): string {
  const tables = () => connection.prepare('SELECT count(*) AS n FROM sqlite_schema').get()?.n;
  if (tables() === 0) {
    connection.exec('BEGIN IMMEDIATE');
    try {
      if (tables() === 0) {
        connection.exec(SCHEMA_SQL);
        connection
          .prepare('INSERT INTO meta (key, value) VALUES (?, ?)')
          .run('index_id', randomBytes(8).toString('base64url'));
      }
      connection.exec('COMMIT');
    } catch (error) {
      if (connection.isTransaction) connection.exec('ROLLBACK');
      throw error;
    }
  }
  const id = connection.prepare('SELECT value FROM meta WHERE key = ?').get('index_id')?.value;
  if (typeof id !== 'string') {
    throw storeError('store_damaged', new Error('meta.index_id is missing'));
  }
  return id;
}

/** True when a file of an older version has no lease running and no other process has it open. */
function isAbandoned(path: string): boolean {
  let connection: DatabaseSync | undefined;
  try {
    connection = new DatabaseSync(path);
    const lease = connection.prepare('SELECT expires_at FROM lease').get();
    const expiresAt = lease?.expires_at == null ? null : Number(lease.expires_at);
    if (!leaseHasEnded(expiresAt, Date.now())) return false;
    // Leaving WAL mode needs the file to itself, so it fails while anyone else has it open.
    return connection.prepare('PRAGMA journal_mode = DELETE').get()?.journal_mode === 'delete';
  } catch (error) {
    logger.info(
      'A database file of an earlier version was left in place.',
      requestContextService.createRequestContext({
        operation: 'deleteOlderFiles',
        additionalContext: { path, error: reasonOf(error) },
      }),
    );
    return false;
  } finally {
    connection?.close();
  }
}
