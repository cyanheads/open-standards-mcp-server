/**
 * @fileoverview What the tables of a new file refuse, and which spellings its two full-text indexes read alike.
 * @module tests/services/store/schema.test
 */

import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { Database } from '../../../src/services/store/database.js';
import {
  DATABASE_FILE_NAME,
  SCHEMA_SQL,
  SCHEMA_VERSION,
} from '../../../src/services/store/schema.js';
import { newFolder } from '../index/fill-world.js';

let file: DatabaseSync;
beforeEach(() => {
  file = new DatabaseSync(':memory:');
  onTestFinished(() => file.close());
  file.exec(`BEGIN; ${SCHEMA_SQL} COMMIT;`);
});

it('gives its version to the name of the file', () => {
  expect(DATABASE_FILE_NAME).toBe(`standards-v${SCHEMA_VERSION}.db`);
});

// Files made by a released version stay in use, and nothing brings their tables up to date. When this fails, raise SCHEMA_VERSION.
it('has the tables that belong to its version', () => {
  const tables = SCHEMA_SQL.replace(/--.*/g, '').replace(/\s+/g, ' ');
  const digest = createHash('sha256').update(tables).digest('hex').slice(0, 16);
  expect({ [SCHEMA_VERSION]: digest }).toEqual({ 1: 'da4e2204cc38c279' });
});

it('is used by connections that let others read during a write and wait 200 ms for a turn', async () => {
  const database = await Database.open(newFolder());
  onTestFinished(() => database.close());
  const setting = (sql: string) => Object.values(database.prepare(sql).get() ?? {});
  expect(setting('PRAGMA journal_mode')).toEqual(['wal']);
  expect(setting('PRAGMA synchronous')).toEqual([1]);
  expect(setting('PRAGMA busy_timeout')).toEqual([200]);
});

describe('the tables', () => {
  const entry = (id: string) =>
    file
      .prepare(
        "INSERT INTO entries (id, list, body, title, tier, indexable, json) VALUES (?, 'ietf-rfc', 'ietf', 'A title', 1, 1, '{}')",
      )
      .run(id);
  const definition = (entryRow: number | null, source: string | null) =>
    file
      .prepare(
        "INSERT INTO definitions (key, term, entry, source, basis, url, origin) VALUES ('nonce', 'nonce', ?, ?, 'glossary', 'https://csrc.nist.gov/', 'nist-glossary')",
      )
      .run(entryRow, source);

  it('hold one entry for an id, however its letters are written', () => {
    entry('draft-ietf-oauth-v2-1');
    expect(() => entry('Draft-IETF-OAuth-v2-1')).toThrow(/UNIQUE/);
  });

  it('hold one lease', () => {
    const lease = file.prepare('INSERT INTO lease (id) VALUES (?)');
    lease.run(1);
    expect(() => lease.run(2)).toThrow(/CHECK/);
  });

  it('hold no definition that comes from nowhere', () => {
    definition(1, null);
    definition(null, 'CNSSI 4009-2015');
    expect(() => definition(null, null)).toThrow(/CHECK/);
  });
});

describe('the full-text indexes', () => {
  /** What is stored, and what is asked for. */
  const alike = [
    ['caf\u00e9', 'cafe\u0301'],
    ['cafe\u0301', 'caf\u00e9'],
    ['caf\u00e9', 'cafe'],
    ['the client\u2019s nonce', "client's"],
    ["the client's nonce", 'client\u2019s'],
    ['Diffie\u2013Hellman', 'Diffie-Hellman'],
    ['Diffie-Hellman', 'diffie\u2013hellman'],
    ['see \u00a715.6.4 below', '\u00a7 15.6.4'],
    ['see \u00a7 15.6.4 below', '\u00a715.6.4'],
    ['clients validated the tokens', 'client validates token'],
  ] as const;

  it.each([
    ['sections_fts', 'body'],
    ['entries_fts', 'title'],
  ])('%s reads other spellings and forms of a word alike', (table, column) => {
    for (const [stored, asked] of alike) {
      file.exec('SAVEPOINT one');
      file.prepare(`INSERT INTO ${table} (rowid, ${column}) VALUES (?, ?)`).run(7, stored);
      const find = (words: string) =>
        file
          .prepare(`SELECT rowid FROM ${table} WHERE ${table} MATCH ?`)
          .all(
            words
              .split(' ')
              .map((word) => `"${word}"`)
              .join(' '),
          )
          .map((row) => row.rowid);
      expect(find('unrelated'), stored).toEqual([]);
      expect(find(asked), `${asked} in ${stored}`).toEqual([7]);
      file.exec('ROLLBACK TO one');
    }
  });
});
