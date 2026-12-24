/**
 * @fileoverview A real database file for a test of one store, and ways to look at it that don't go through the store.
 * @module tests/services/store/store-file
 */

import { onTestFinished } from 'vitest';
import { Database } from '../../../src/services/store/database.js';
import { newFolder } from '../index/fill-world.js';

/** The file in `folder`, or a new one. It is closed after the test. */
export async function openFile(folder = newFolder()): Promise<Database> {
  const database = await Database.open(folder);
  onTestFinished(() => database.close());
  return database;
}

type FullTextIndex = 'entries_fts' | 'sections_fts';

/** Throws unless both full-text indexes hold exactly the words of the tables beneath them. */
export function checkIndexes(database: Database): void {
  for (const index of ['entries_fts', 'sections_fts'] satisfies FullTextIndex[]) {
    // Without a rank, FTS5 checks the index alone and not whether it agrees with its table.
    database.prepare(`INSERT INTO ${index} (${index}, rank) VALUES ('integrity-check', 1)`).run();
  }
}

/** Row numbers of what holds the word. */
export const rowsWith = (database: Database, index: FullTextIndex, word: string): number[] =>
  database
    .read(() =>
      database
        .prepare(`SELECT rowid FROM ${index} WHERE ${index} MATCH ? ORDER BY rowid`)
        .all(`"${word}"`),
    )
    .map((row) => Number(row.rowid));

/** Every row of every table, by table. */
export function everything(database: Database): Record<string, unknown[]> {
  return database.read(() =>
    Object.fromEntries(
      database
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE '%_fts%'")
        .all()
        .map(({ name }) => [String(name), database.prepare(`SELECT * FROM ${name}`).all()]),
    ),
  );
}

/** How many rows of any table, those inside the full-text indexes included, a write puts, changes, or deletes. */
export async function rowsWritten(database: Database, write: () => Promise<unknown>) {
  const count = () => Number(database.prepare('SELECT total_changes() AS n').get()?.n);
  const before = count();
  await write();
  return count() - before;
}
