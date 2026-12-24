/**
 * @fileoverview Several processes on one database file: who may write, what is left when one of them is killed, and how long the others wait.
 * @module tests/integration/store-processes.int.test
 */

import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { ParsedDocument } from '../../src/domain/model.js';
import { CatalogStore } from '../../src/services/store/catalog-store.js';
import type { Database } from '../../src/services/store/database.js';
import { DocumentStore } from '../../src/services/store/document-store.js';
import { DATABASE_FILE_NAME } from '../../src/services/store/schema.js';
import { listed, newFolder } from '../services/index/fill-world.js';
import { checkIndexes, everything, openFile, rowsWith } from '../services/store/store-file.js';

/** Node reads TypeScript, and leaves the names of the files it imports to a hook. */
const NODE_HOOK = `data:text/javascript,${encodeURIComponent(`
  import { registerHooks } from 'node:module';
  registerHooks({
    resolve: (name, context, next) =>
      next(
        name.startsWith('.') && !context.parentURL?.includes('/node_modules/')
          ? name.replace(/\\.js$/, '.ts')
          : name,
        context,
      ),
  });
`)}`;
const CHILD = join(import.meta.dirname, 'store-child.ts');

/** A process of its own that does what it is told. See store-child.ts for the commands. */
class Child {
  readonly #process: ChildProcessWithoutNullStreams;
  readonly #lines: string[] = [];
  readonly #waiting: PromiseWithResolvers<string>[] = [];
  readonly #end: Promise<unknown>;
  #errors = '';

  constructor(folder: string) {
    const args = process.versions.bun ? [CHILD] : ['--import', NODE_HOOK, CHILD];
    const child = spawn(process.execPath, args, {
      env: { PATH: process.env.PATH ?? '', HOME: folder, FOLDER: folder },
    });
    this.#process = child;
    let rest = '';
    child.stdout.on('data', (data: Buffer) => {
      const parts = (rest + data).split('\n');
      rest = parts.pop() ?? '';
      for (const line of parts) {
        const next = this.#waiting.shift();
        if (next) next.resolve(line);
        else this.#lines.push(line);
      }
    });
    child.stderr.on('data', (data: Buffer) => {
      this.#errors += data;
    });
    this.#end = once(child, 'close').then(() => {
      for (const { reject } of this.#waiting) reject(new Error(`It has ended. ${this.#errors}`));
    });
    onTestFinished(() => void child.kill('SIGKILL'));
  }

  tell(command: string): void {
    this.#process.stdin.write(`${command}\n`);
  }

  async answer(): Promise<unknown> {
    const past = this.#lines.shift();
    if (past !== undefined) return JSON.parse(past);
    const next = Promise.withResolvers<string>();
    this.#waiting.push(next);
    return JSON.parse(await next.promise);
  }

  ask(command: string): Promise<unknown> {
    this.tell(command);
    return this.answer();
  }

  signal(name: 'SIGSTOP' | 'SIGCONT'): void {
    this.#process.kill(name);
  }

  /** Ends it as a crash does, with no chance to clean up. */
  async kill(): Promise<void> {
    this.#process.kill('SIGKILL');
    await this.#end;
  }
}

/** A child with the file open. */
async function user(folder: string): Promise<Child> {
  const child = new Child(folder);
  expect(await child.ask('open')).toMatchObject({ problem: null });
  return child;
}

/** This process's clock. Only what the lease reads is set, and waits go on as they are. */
function setAhead(ms: number): void {
  vi.useFakeTimers({ now: Date.now() + ms, toFake: ['Date'] });
  onTestFinished(() => void vi.useRealTimers());
}

const note = (database: Database, options = {}) =>
  database.write(
    () => void database.prepare("INSERT INTO never_issued (id) VALUES ('of the parent')").run(),
    options,
  );
const noted = (database: Database) =>
  database
    .read(() => database.prepare('SELECT id FROM never_issued ORDER BY id').all())
    .map((row) => row.id);

/** One word that nothing else holds, in every section. */
const textOf = (word: string, sections: number, words: number): ParsedDocument => ({
  entryId: 'RFC1',
  isLatest: true,
  partial: false,
  sections: Array.from({ length: sections }, (_, i) => ({
    id: `${i + 1}`,
    number: `${i + 1}`,
    heading: `Part ${i + 1}`,
    informative: false,
    level: 1,
    role: 'body',
    url: `https://example.org/doc#${i + 1}`,
    blocks: [{ kind: 'paragraph', text: `${word} ${`word${i} `.repeat(words)}` }],
  })),
  stamp: { readAt: '2026-12-24T12:00:00.000Z' },
  version: '2026-01-01',
});

/** A file whose catalog has RFC1, for a text of it. */
async function withEntry(folder: string): Promise<{ database: Database; store: DocumentStore }> {
  const database = await openFile(folder);
  const catalog = new CatalogStore(database, () => ({ keys: [], tier: 1, urls: [] }));
  const prepared = await catalog.prepareList({
    state: 'loaded',
    stamp: { readAt: '2026-12-24T12:00:00.000Z' },
    entries: [listed('ietf', 'RFC1')],
  });
  await database.write(() => catalog.replaceList({ id: 'ietf-rfc', bodies: ['ietf'] }, prepared));
  return { database, store: new DocumentStore(database) };
}

/** Lets a write that was just asked for try once for its turn. The first try comes before the next turn of the event loop. */
async function hasTried(write: Promise<unknown>): Promise<void> {
  const settled = vi.fn();
  write.then(settled, settled);
  for (let i = 0; i < 3; i += 1) await nextTurn();
  expect(settled).not.toHaveBeenCalled();
}

describe('the lease', () => {
  it('passes on when its holder was killed, once it has run out', async () => {
    const folder = newFolder();
    const database = await openFile(folder);
    const holder = await user(folder);
    expect(await holder.ask('take')).toBe(true);
    await holder.kill();
    expect(await database.lease.take()).toBe(false);
    setAhead(61_000);
    expect(await database.lease.take()).toBe(true);
    await note(database, { lease: true });
    expect(noted(database)).toEqual(['of the parent']);
  });

  it('keeps a holder from writing that was stopped while another took over', async () => {
    const folder = newFolder();
    const database = await openFile(folder);
    const sleeper = await user(folder);
    expect(await sleeper.ask('take')).toBe(true);
    expect(await sleeper.ask('write-as-holder note')).toBe('written');
    sleeper.signal('SIGSTOP');
    setAhead(61_000);
    expect(await database.lease.take()).toBe(true);
    const before = everything(database);
    sleeper.tell('clock 61000');
    sleeper.tell('write-as-holder text');
    sleeper.signal('SIGCONT');
    expect(await sleeper.answer()).toBe('set');
    expect(await sleeper.answer()).toBe('lease_lost');
    expect(everything(database)).toEqual(before);
    expect(await sleeper.ask('take')).toBe(false);
  });
});

describe('a process that is killed', () => {
  it('in the middle of a text leaves the one before it, whole', async () => {
    const folder = newFolder();
    const { database, store } = await withEntry(folder);
    await database.write(() => store.put(textOf('before', 3, 10), { scope: 'index', parser: 1 }));
    const before = everything(database);
    // So long that part of it is in the file's log before the commit.
    writeFileSync(join(folder, 'text.json'), JSON.stringify(textOf('after', 40, 8000)));
    const logSize = () => statSync(join(folder, `${DATABASE_FILE_NAME}-wal`)).size;
    const sizeBefore = logSize();
    const writer = await user(folder);
    expect(await writer.ask('hold text')).toBe('holds');
    expect(logSize()).toBeGreaterThan(sizeBefore + 1_000_000);
    await writer.kill();

    for (const reader of [database, await openFile(folder)]) {
      expect(everything(reader)).toEqual(before);
      checkIndexes(reader);
      expect(reader.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
      expect(rowsWith(reader, 'sections_fts', 'before')).toEqual([1, 2, 3]);
      expect(rowsWith(reader, 'sections_fts', 'after')).toEqual([]);
    }
    await database.write(() => store.put(textOf('later', 4, 10), { scope: 'index', parser: 1 }));
    checkIndexes(database);
    expect(rowsWith(database, 'sections_fts', 'later')).toEqual([1, 2, 3, 4]);
  });

  it('while it makes the file leaves the making to the next', async () => {
    const folder = newFolder();
    const maker = new Child(folder);
    expect(await maker.ask('hold-creation')).toBe('holds');
    const opening = openFile(folder);
    await nextTurn();
    await maker.kill();
    const database = await opening;
    expect(database.problem).toBeUndefined();
    await note(database);
    expect(noted(database)).toEqual(['of the parent']);
  });
});

it('five processes that make the same file at once share it', async () => {
  const children = Array.from({ length: 5 }, () => new Child(newFolder()));
  for (let round = 0; round < 4; round += 1) {
    const folder = newFolder();
    const answers = await Promise.all(children.map((child) => child.ask(`open ${folder}`)));
    const database = await openFile(folder);
    expect(answers).toEqual(children.map(() => ({ indexId: database.indexId, problem: null })));
    expect(everything(database).meta).toEqual([{ key: 'index_id', value: database.indexId }]);
  }
});

describe('while another process writes', () => {
  it('a call’s own write waits its turn, and the fill goes on after it', async () => {
    const folder = newFolder();
    const database = await openFile(folder);
    const filling = await user(folder);
    expect(await filling.ask('take')).toBe(true);
    expect(await filling.ask('hold note')).toBe('holds');
    const mine = note(database);
    await hasTried(mine);
    // Reads don't wait, and don't see what isn't committed.
    expect(noted(database)).toEqual([]);
    filling.tell('commit');
    await mine;
    expect(await filling.answer()).toBe('committed');
    expect(noted(database)).toEqual(['of the child', 'of the parent']);
    await expect(note(database, { lease: true })).rejects.toMatchObject({
      data: { reason: 'lease_lost' },
    });
    await database.write(() => void database.prepare('DELETE FROM never_issued').run());
    expect(await filling.ask('write-as-holder note')).toBe('written');
  });

  it('the same text stored by both is stored once', async () => {
    const folder = newFolder();
    const { database, store } = await withEntry(folder);
    const text = textOf('alpha', 5, 10);
    writeFileSync(join(folder, 'text.json'), JSON.stringify(text));
    const other = await user(folder);
    expect(await other.ask('hold text')).toBe('holds');
    // This process saw no text of the document before it began to write.
    expect(store.find(1)).toBeUndefined();
    const mine = database.write(() => store.put(text, { scope: 'index', parser: 1 }));
    await hasTried(mine);
    other.tell('commit');
    expect(await mine).toMatchObject({ rowid: 1, latest: true });
    expect(store.load(1)).toEqual(text);
    const { documents, sections } = everything(database);
    expect([documents?.length, sections?.length]).toEqual([1, 5]);
    expect(rowsWith(database, 'sections_fts', 'alpha')).toEqual([1, 2, 3, 4, 5]);
    checkIndexes(database);
  });

  /** Five seconds of waiting, without the time. SQLite's own 200 ms for each try would be real. */
  function hurry(database: Database): void {
    database.prepare('PRAGMA busy_timeout = 0').get();
    vi.useFakeTimers({
      toFake: ['performance', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    onTestFinished(() => void vi.useRealTimers());
  }

  it('close() ends a write that waits, and leaves nothing of it', async () => {
    const folder = newFolder();
    const database = await openFile(folder);
    const other = await user(folder);
    expect(await other.ask('hold note')).toBe('holds');
    // Time stands still, so the end of a pause can't be what ends the wait.
    hurry(database);
    const mine = note(database);
    await hasTried(mine);
    database.close();
    await expect(mine).rejects.toMatchObject({ data: { reason: 'store_closed' } });
    expect(await other.ask('commit')).toBe('committed');
    vi.useRealTimers();
    expect(noted(await openFile(folder))).toEqual(['of the child']);
  });

  it('a write gives up after five seconds, and not before', async () => {
    const folder = newFolder();
    const database = await openFile(folder);
    const other = await user(folder);
    expect(await other.ask('hold note')).toBe('holds');
    hurry(database);
    const ends: unknown[] = [];
    const end = (error: unknown) => ends.push(error);
    const ran = vi.fn();
    const writes = [database.write(ran), database.write(ran)].map((write) => write.catch(end));
    await vi.advanceTimersByTimeAsync(4999);
    expect(ends).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await Promise.all(writes);
    const busy = expect.objectContaining({ data: { reason: 'store_busy' } });
    expect(ends).toEqual([busy, busy]);
    expect(ran).not.toHaveBeenCalled();
    expect(await other.ask('commit')).toBe('committed');
    await note(database);
    expect(noted(database)).toEqual(['of the child', 'of the parent']);
  });

  it('a lease that can’t be renewed for once is still held, and renewed the next time', async () => {
    const folder = newFolder();
    const database = await openFile(folder);
    const other = await user(folder);
    hurry(database);
    expect(await database.lease.take()).toBe(true);
    const endsAt = () =>
      Number(
        database.read(() => database.prepare('SELECT expires_at FROM lease').get())?.expires_at,
      );
    const taken = endsAt();
    expect(await other.ask('hold note')).toBe('holds');
    // The renewal after 20 seconds gives up after 25.
    await vi.advanceTimersByTimeAsync(26_000);
    expect(endsAt()).toBe(taken);
    expect(database.lease.held).toBe(true);
    expect(await other.ask('commit')).toBe('committed');
    setAhead(30_000);
    await note(database, { lease: true });
    expect(endsAt()).toBeGreaterThan(taken);
    expect(await other.ask('take')).toBe(false);
  });
});

it('a file of an earlier version stays while another process has it open', async () => {
  const folder = newFolder();
  const older = new DatabaseSync(join(folder, 'standards-v0.db'));
  older.exec(
    'PRAGMA journal_mode = WAL; CREATE TABLE lease (id INTEGER, holder TEXT, expires_at INTEGER)',
  );
  older.close();
  const database = await openFile(folder);
  await database.lease.take();
  const other = new Child(folder);
  expect(await other.ask('use standards-v0.db')).toBe(0);
  expect(database.deleteOlderFiles()).toEqual([]);
  expect(existsSync(join(folder, 'standards-v0.db'))).toBe(true);
  await other.kill();
  expect(database.deleteOlderFiles()).toEqual(['standards-v0.db']);
});
