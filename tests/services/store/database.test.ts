/**
 * @fileoverview Opening the shared file, and the reads and writes that run on it.
 * @module tests/services/store/database.test
 */

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { JsonRpcErrorCode, notFound } from '@cyanheads/mcp-ts-core/errors';
import { logger } from '@cyanheads/mcp-ts-core/utils';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';
import {
  Database,
  jsonColumn,
  readRow,
  storeFailure,
} from '../../../src/services/store/database.js';
import { DATABASE_FILE_NAME } from '../../../src/services/store/schema.js';
import { newFolder, watchLog } from '../index/fill-world.js';

/** A second one on the same folder is what another process is: a connection and a lease of its own. */
async function open(folder = newFolder()): Promise<Database> {
  const database = await Database.open(folder);
  onTestFinished(() => database.close());
  return database;
}

/** Straight to the file, past the code under test. */
function direct(folder: string, name = DATABASE_FILE_NAME): DatabaseSync {
  const connection = new DatabaseSync(join(folder, name));
  onTestFinished(() => {
    if (connection.isOpen) connection.close();
  });
  return connection;
}

const note = (database: Database, id: string) =>
  database.prepare('INSERT INTO never_issued (id) VALUES (?)').run(id);
const noted = (database: Database) =>
  database
    .read(() => database.prepare('SELECT id FROM never_issued ORDER BY id').all())
    .map((row) => row.id);

describe('opening', () => {
  it('makes the folders and the file, and finds the same file again', async () => {
    const folder = join(newFolder(), 'data', 'standards');
    const first = await open(folder);
    await first.write(() => note(first, 'RFC14'));
    expect(readdirSync(folder)).toContain('standards-v1.db');
    first.close();
    const again = await open(folder);
    expect(again.problem).toBeUndefined();
    expect(again.indexId).toBe(first.indexId);
    expect(noted(again)).toEqual(['RFC14']);
  });

  it('gives every file an id of its own', async () => {
    const [one, other] = [await open(), await open()];
    expect(one.indexId).toMatch(/^[\w-]{11}$/);
    expect(other.indexId).not.toBe(one.indexId);
  });

  it('makes the tables in a file that is there and empty', async () => {
    const folder = newFolder();
    writeFileSync(join(folder, DATABASE_FILE_NAME), '');
    const database = await open(folder);
    expect(database.problem).toBeUndefined();
    await database.write(() => note(database, 'RFC14'));
    expect(statSync(join(folder, DATABASE_FILE_NAME)).size).toBeGreaterThan(0);
  });

  /** What each of them leaves in place of the folder or the file. */
  const unusable: Record<string, (folder: string) => string> = {
    'a folder that would be beneath a file': (folder) => {
      writeFileSync(join(folder, 'notes.txt'), '');
      return join(folder, 'notes.txt', 'data');
    },
    'a folder in place of the file': (folder) => {
      mkdirSync(join(folder, DATABASE_FILE_NAME));
      return folder;
    },
  };
  it.each(Object.entries(unusable))('works in memory with %s, and says so', async (_, prepare) => {
    const log = watchLog();
    const database = await open(prepare(newFolder()));
    expect(database.problem).toBe('store_failed');
    expect(log).toEqual([
      expect.stringMatching(/^error: .*nothing will be kept.*Check the folder/),
    ]);
    await database.write(() => note(database, 'RFC14'));
    expect(noted(database)).toEqual(['RFC14']);
  });

  it.skipIf(process.getuid?.() === 0).each([
    ['new', false],
    ['already used', true],
  ])('works in memory with a %s folder that it may not write to', async (_, isUsed) => {
    const folder = newFolder();
    if (isUsed) {
      const before = await open(folder);
      await before.write(() => note(before, 'RFC14'));
      before.close();
    }
    const files = readdirSync(folder);
    chmodSync(folder, 0o500);
    onTestFinished(() => chmodSync(folder, 0o700));
    watchLog();
    const database = await open(folder);
    expect(database.problem).toBe('store_failed');
    expect(noted(database)).toEqual([]);
    await database.write(() => note(database, 'RFC26'));
    expect(noted(database)).toEqual(['RFC26']);
    expect(readdirSync(folder)).toEqual(files);
  });

  it.skipIf(process.getuid?.() === 0)(
    'works in memory with a file that it may only read',
    async () => {
      const folder = newFolder();
      const before = await open(folder);
      await before.write(() => note(before, 'RFC14'));
      before.close();
      const path = join(folder, DATABASE_FILE_NAME);
      chmodSync(path, 0o400);
      watchLog();
      const database = await open(folder);
      expect(database.problem).toBe('store_failed');
      await database.write(() => note(database, 'RFC26'));
      expect(noted(database)).toEqual(['RFC26']);
    },
  );

  /** Damage done to the bytes of a sound file. */
  const damage: Record<string, (sound: Buffer) => Buffer> = {
    'is no database': () => Buffer.from('It was a database once. '.repeat(400)),
    'was cut short': (sound) => sound.subarray(0, 4096),
    'was written over behind its first page': (sound) => Buffer.from(sound).fill(0xff, 4096),
  };
  it.each(Object.entries(damage))(
    'leaves a file that %s as it is, and works in memory',
    async (_, harm) => {
      const folder = newFolder();
      (await open(folder)).close();
      const path = join(folder, DATABASE_FILE_NAME);
      const harmed = harm(readFileSync(path));
      writeFileSync(path, harmed);
      const log = watchLog();
      const database = await open(folder);
      expect(database.problem).toBe('store_damaged');
      expect(log).toEqual([
        expect.stringMatching(/^error: .*nothing will be kept.*delete the file/),
      ]);
      await database.write(() => note(database, 'RFC14'));
      expect(noted(database)).toEqual(['RFC14']);
      database.close();
      expect(readFileSync(path).equals(harmed)).toBe(true);
    },
  );

  it('calls a file without its id damaged', async () => {
    const folder = newFolder();
    (await open(folder)).close();
    const file = direct(folder);
    file.exec('DELETE FROM meta');
    file.close();
    const errors: unknown[] = [];
    const spy = vi.spyOn(logger, 'error').mockImplementation((_msg, ctx) => {
      errors.push(ctx);
    });
    onTestFinished(() => spy.mockRestore());
    expect((await open(folder)).problem).toBe('store_damaged');
    expect(errors).toEqual([
      expect.objectContaining({
        extra: expect.objectContaining({
          problem: 'store_damaged',
          error: 'meta.index_id is missing',
        }),
      }),
    ]);
  });
});

describe('damage found while the file is in use', () => {
  it('is named by the read that meets it, while unreadable rows are skipped with a warning', async () => {
    const folder = newFolder();
    const before = await open(folder);
    await before.write(() => note(before, 'RFC14'));
    const page = before.read(() =>
      before.prepare('SELECT rootpage FROM sqlite_schema WHERE name = ?').get('never_issued'),
    );
    before.close();
    const path = join(folder, DATABASE_FILE_NAME);
    const bytes = readFileSync(path);
    const start = (Number(page?.rootpage) - 1) * 4096;
    writeFileSync(path, bytes.fill(0xff, start, start + 4096));
    const database = await open(folder);
    expect(database.problem).toBeUndefined();
    expect(() => noted(database)).toThrow(
      expect.objectContaining({
        code: JsonRpcErrorCode.DatabaseError,
        data: { reason: 'store_damaged' },
      }),
    );
    // What the damage didn't reach is still read.
    expect(
      database.read(() => database.prepare('SELECT count(*) AS n FROM entries').get()),
    ).toEqual({ n: 0 });

    const log = watchLog();
    const Row = z.object({ json: jsonColumn(z.object({ level: z.number() })) });
    expect(readRow(Row, { json: '{"level":2,"future":true}' })).toEqual({ json: { level: 2 } });
    expect(log).toEqual([]);
    for (const json of ['{"level":2', '{"level":"2"}', null]) {
      expect(readRow(Row, { json }, 'test')).toBeUndefined();
    }
    expect(log).toHaveLength(3);
    expect(log.every((line) => line.startsWith('warning: '))).toBe(true);
  });
});

describe('read', () => {
  it('stays on one state of the file while another process commits, and ends there', async () => {
    const folder = newFolder();
    const database = await open(folder);
    const other = direct(folder);
    const count = () => database.prepare('SELECT count(*) AS n FROM never_issued').get()?.n;
    const [before, during, nested] = database.read(() => {
      const first = count();
      other.exec("INSERT INTO never_issued (id) VALUES ('RFC14')");
      return [first, count(), database.read(count)];
    });
    expect([before, during, nested]).toEqual([0, 0, 0]);
    expect(database.read(count)).toBe(1);
  });

  it('ends its transaction when the work throws', async () => {
    const folder = newFolder();
    const database = await open(folder);
    const mistake = new Error('not a matter for the store');
    expect(() =>
      database.read(() => {
        noted(database);
        throw mistake;
      }),
    ).toThrow(mistake);
    direct(folder).exec("INSERT INTO never_issued (id) VALUES ('RFC14')");
    expect(noted(database)).toEqual(['RFC14']);
  });
});

describe('write', () => {
  it('commits what the work did and returns what it returned', async () => {
    const folder = newFolder();
    const database = await open(folder);
    const seen = await database.write(() => {
      note(database, 'RFC14');
      return noted(database);
    });
    expect(seen).toEqual(['RFC14']);
    expect(direct(folder).prepare('SELECT id FROM never_issued').all()).toEqual([{ id: 'RFC14' }]);
  });

  it('leaves nothing behind when the work throws, and passes its error on as it is', async () => {
    const database = await open();
    const mistake = notFound('No such entry.', { reason: 'not_found' });
    const failed = database.write(() => {
      note(database, 'RFC14');
      throw mistake;
    });
    await expect(failed).rejects.toBe(mistake);
    expect(storeFailure(mistake)).toBeUndefined();
    expect(noted(database)).toEqual([]);
    await database.write(() => note(database, 'RFC26'));
    expect(noted(database)).toEqual(['RFC26']);
  });

  it('leaves a mistake in the SQL as SQLite reports it', async () => {
    const database = await open();
    await database.write(() => note(database, 'RFC14'));
    const failure = await database.write(() => note(database, 'rfc14')).catch((error) => error);
    expect(failure).toMatchObject({ message: expect.stringContaining('UNIQUE') });
    expect(storeFailure(failure)).toBeUndefined();
  });

  it('takes turns in the order asked, also after one that fails', async () => {
    const database = await open();
    const ran: number[] = [];
    const turns = [1, 2, 3, 4].map((turn) =>
      database.write(() => {
        ran.push(turn);
        if (turn === 2) throw new Error('mistake');
        return turn;
      }),
    );
    const ends = await Promise.allSettled(turns);
    expect(ran).toEqual([1, 2, 3, 4]);
    expect(ends.map(({ status }) => status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
      'fulfilled',
    ]);
  });

  it('is given up by its signal while it waits, and never once it runs', async () => {
    const database = await open();
    const cancel = new AbortController();
    const reason = new Error('the caller has gone');
    const ran: string[] = [];
    const running = database.write(
      () => {
        ran.push('first');
        cancel.abort(reason);
        note(database, 'RFC14');
      },
      { signal: cancel.signal },
    );
    const waiting = database.write(() => ran.push('second'), { signal: cancel.signal });
    const behind = database.write(() => ran.push('third'));
    await expect(waiting).rejects.toBe(reason);
    await expect(database.write(() => ran.push('late'), { signal: cancel.signal })).rejects.toBe(
      reason,
    );
    await Promise.all([running, behind]);
    expect(ran).toEqual(['first', 'third']);
    expect(noted(database)).toEqual(['RFC14']);
  });

  it('says that the disk is full, and leaves the file as it was', async () => {
    const database = await open();
    await database.write(() => note(database, 'RFC14'));
    const pages = Number(database.prepare('PRAGMA page_count').get()?.page_count);
    const limitTo = (count: number) => database.prepare(`PRAGMA max_page_count = ${count}`).get();
    limitTo(pages + 2);
    const failed = database.write(() => {
      note(database, 'RFC26');
      note(database, 'x'.repeat(40_000));
    });
    await expect(failed).rejects.toMatchObject({
      code: JsonRpcErrorCode.DatabaseError,
      data: { reason: 'store_full' },
    });
    expect(noted(database)).toEqual(['RFC14']);
    limitTo(pages + 1000);
    await database.write(() => note(database, 'RFC26'));
    expect(noted(database)).toEqual(['RFC14', 'RFC26']);
  });
});

describe('remember', () => {
  it('loads again after any commit, its own or another process’s, and not otherwise', async () => {
    const folder = newFolder();
    const database = await open(folder);
    let loads = 0;
    const ids = database.remember(() => {
      loads += 1;
      return noted(database);
    });
    expect([ids(), ids(), database.read(ids)]).toEqual([[], [], []]);
    expect(loads).toBe(1);
    await database.write(() => note(database, 'RFC14'));
    expect([ids(), ids()]).toEqual([['RFC14'], ['RFC14']]);
    expect(loads).toBe(2);
    direct(folder).exec("INSERT INTO never_issued (id) VALUES ('RFC26')");
    expect([ids(), ids()]).toEqual([
      ['RFC14', 'RFC26'],
      ['RFC14', 'RFC26'],
    ]);
    expect(loads).toBe(3);
  });

  it('shows a write its own rows, and forgets them when it is undone', async () => {
    const database = await open();
    const ids = database.remember(() => noted(database));
    expect(ids()).toEqual([]);
    const seen: unknown[] = [];
    const undone = database.write(() => {
      note(database, 'RFC14');
      seen.push(ids());
      throw new Error('mistake');
    });
    await expect(undone).rejects.toThrow('mistake');
    expect(seen).toEqual([['RFC14']]);
    expect(ids()).toEqual([]);
  });
});

describe('takeRowids', () => {
  it('never gives a number out twice, for each table by itself', async () => {
    const folder = newFolder();
    const database = await open(folder);
    const take = (table: 'entries' | 'sections', count: number) =>
      database.write(() => database.takeRowids(table, count));
    expect(await take('entries', 3)).toBe(1);
    expect(await take('entries', 1)).toBe(4);
    expect(await take('sections', 2)).toBe(1);
    database.close();
    const other = await open(folder);
    expect(await other.write(() => other.takeRowids('entries', 10))).toBe(5);
    expect(await other.write(() => other.takeRowids('entries', 1))).toBe(15);
  });

  it('takes the numbers of a write that was undone back', async () => {
    const database = await open();
    const undone = database.write(() => {
      database.takeRowids('entries', 5);
      throw new Error('mistake');
    });
    await expect(undone).rejects.toThrow('mistake');
    expect(await database.write(() => database.takeRowids('entries', 1))).toBe(1);
  });
});

describe('files of other versions', () => {
  /** A file of an earlier version as its last user left it: closed, with a lease that ends then. */
  function older(folder: string, leaseEnds: number | null, name = 'standards-v0.db'): void {
    const file = new DatabaseSync(join(folder, name));
    file.exec(
      'PRAGMA journal_mode = WAL; CREATE TABLE lease (id INTEGER, holder TEXT, expires_at INTEGER)',
    );
    file.prepare('INSERT INTO lease VALUES (1, ?, ?)').run('someone', leaseEnds);
    file.close();
  }

  it('goes with its companions, once the lease is held here and nobody uses it', async () => {
    const folder = newFolder();
    older(folder, Date.now() - 1);
    older(folder, null, 'standards-v2.db');
    older(folder, null, 'standards-v0.db.bak');
    writeFileSync(join(folder, 'standards-v0.db-shm'), '');
    const database = await open(folder);
    expect(database.deleteOlderFiles()).toEqual([]);
    expect(existsSync(join(folder, 'standards-v0.db'))).toBe(true);
    await database.lease.take();
    expect(database.deleteOlderFiles()).toEqual(['standards-v0.db']);
    database.close();
    expect(readdirSync(folder).sort()).toEqual([
      'standards-v0.db.bak',
      'standards-v1.db',
      'standards-v2.db',
    ]);
  });

  it('stays while its lease runs, while a process has it open, and when it can’t be read', async () => {
    const folder = newFolder();
    const database = await open(folder);
    await database.lease.take();
    const log = watchLog();
    const path = join(folder, 'standards-v0.db');

    older(folder, Date.now() + 60_000);
    expect(database.deleteOlderFiles()).toEqual([]);
    const user = direct(folder, 'standards-v0.db');
    user.exec('UPDATE lease SET expires_at = 0');
    expect(database.deleteOlderFiles()).toEqual([]);
    expect(user.prepare('SELECT holder FROM lease').get()).toEqual({ holder: 'someone' });
    user.close();

    const sound = readFileSync(path);
    writeFileSync(path, 'It was a database once.');
    log.length = 0;
    expect(database.deleteOlderFiles()).toEqual([]);
    expect(log).toEqual([expect.stringContaining('was left in place')]);
    expect(existsSync(path)).toBe(true);

    writeFileSync(path, sound);
    expect(database.deleteOlderFiles()).toEqual(['standards-v0.db']);
  });

  it('is no concern of a server that works in memory', async () => {
    const folder = newFolder();
    older(folder, null);
    writeFileSync(join(folder, DATABASE_FILE_NAME), 'It was a database once.');
    watchLog();
    const database = await open(folder);
    expect(await database.lease.take()).toBe(true);
    expect(database.deleteOlderFiles()).toEqual([]);
    expect(existsSync(join(folder, 'standards-v0.db'))).toBe(true);
  });
});

describe('close', () => {
  it('ends the writes that wait, and everything asked for later', async () => {
    const folder = newFolder();
    const database = await open(folder);
    const ran: string[] = [];
    const waiting = ['first', 'second'].map((name) => database.write(() => ran.push(name)));
    const ends = Promise.allSettled(waiting);
    database.close();
    database.close();
    const stopping = { code: JsonRpcErrorCode.RequestCancelled, data: { reason: 'store_closed' } };
    expect(await ends).toEqual([
      { status: 'rejected', reason: expect.objectContaining(stopping) },
      { status: 'rejected', reason: expect.objectContaining(stopping) },
    ]);
    await expect(database.write(() => ran.push('late'))).rejects.toMatchObject(stopping);
    expect(() => noted(database)).toThrow(expect.objectContaining(stopping));
    expect(ran).toEqual([]);
    // Nothing of it is left on the file.
    const file = direct(folder);
    expect(file.prepare('PRAGMA journal_mode = DELETE').get()).toEqual({ journal_mode: 'delete' });
  });
});

describe('usedBytes()', () => {
  it('grows and shrinks with the rows, inside a transaction too', async () => {
    const database = await Database.open(newFolder());
    onTestFinished(() => database.close());
    const empty = database.usedBytes();
    const put = 'INSERT INTO meta (key, value) VALUES (?, ?)';
    await database.write(() => {
      database.prepare(put).run('big', 'x'.repeat(1_000_000));
      expect(database.usedBytes() - empty).toBeGreaterThan(990_000);
    });
    const full = database.usedBytes();
    expect(full - empty).toBeLessThan(1_100_000);
    await database.write(() => database.prepare('DELETE FROM meta WHERE key = ?').run('big'));
    expect(full - database.usedBytes()).toBeGreaterThan(990_000);
  });
});
