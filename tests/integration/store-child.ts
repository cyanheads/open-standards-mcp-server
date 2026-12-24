/**
 * @fileoverview A process that uses the shared database file as its parent tells it to: one command a line on its standard input, and one line of JSON on its standard output for each. Between two commands it stands still, timers included. It ends when its input does. Started by store-processes.int.test.ts.
 * @module tests/integration/store-child
 */

import { readFileSync, readSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ParsedDocument } from '../../src/domain/model.js';
import { Database, storeFailure } from '../../src/services/store/database.js';
import { DocumentStore } from '../../src/services/store/document-store.js';
import { DATABASE_FILE_NAME, SCHEMA_SQL } from '../../src/services/store/schema.js';

const { FOLDER = '' } = process.env;

/** At once: what is written later can be lost with a process that is killed. */
const say = (answer: unknown) => writeSync(1, `${JSON.stringify(answer)}\n`);

const resting = new Int32Array(new SharedArrayBuffer(4));

/** One byte of the standard input, or nothing at its end. A pipe that doesn't block says so with an error when it is empty. */
function nextByte(): string {
  const byte = Buffer.alloc(1);
  for (;;) {
    try {
      return readSync(0, byte) === 1 ? byte.toString() : '';
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EAGAIN')) throw error;
      Atomics.wait(resting, 0, 0, 5);
    }
  }
}

/** The next command. It holds the whole process up, also in the middle of a transaction. Undefined when the parent has gone. */
function nextLine(): string | undefined {
  let line = '';
  for (let byte = nextByte(); byte !== ''; byte = nextByte()) {
    if (byte === '\n') return line;
    line += byte;
  }
  return;
}

const now = Date.now;
let database: Database | undefined;
/** Kept here so that nothing collects it, and with it the file it holds open. */
let connection: DatabaseSync | undefined;

function opened(): Database {
  if (!database) throw new Error('No file is open.');
  return database;
}

/** The writes a parent can ask for. */
const work: Record<string, () => unknown> = {
  note: () => opened().prepare("INSERT INTO never_issued (id) VALUES ('of the child')").run(),
  text: () => {
    const text: ParsedDocument = JSON.parse(readFileSync(join(FOLDER, 'text.json'), 'utf8'));
    return new DocumentStore(opened()).put(text, { scope: 'index', parser: 1 });
  },
};
const run = (name = '') => {
  if (!work[name]) throw new Error(`There is no work named ${name}.`);
  return work[name]();
};

const commands: Record<string, (argument?: string) => unknown> = {
  /** Sets this process's clock ahead of the machine's. */
  clock: (ms) => {
    Date.now = () => now() + Number(ms);
    return 'set';
  },
  open: async (folder = FOLDER) => {
    database = await Database.open(folder);
    return { indexId: database.indexId, problem: database.problem ?? null };
  },
  take: () => opened().lease.take(),
  write: async (name) => {
    await opened().write(() => void run(name));
    return 'written';
  },
  /** As the fill writes. */
  'write-as-holder': async (name) => {
    await opened().write(() => void run(name), { lease: true });
    return 'written';
  },
  /** Does its work and stops short of the end of the transaction, until any next line. */
  hold: async (name) => {
    // With little room in memory, SQLite writes to the file's log before the commit, as it does for a large text.
    opened().prepare('PRAGMA cache_size = 100').get();
    opened().prepare('PRAGMA cache_spill = 100').get();
    await opened().write(() => {
      run(name);
      say('holds');
      nextLine();
    });
    return 'committed';
  },
  /** The same for the making of a new file. */
  'hold-creation': () => {
    connection = new DatabaseSync(join(FOLDER, DATABASE_FILE_NAME));
    connection.exec(`PRAGMA journal_mode = WAL; BEGIN IMMEDIATE; ${SCHEMA_SQL}`);
    say('holds');
    nextLine();
    return 'left';
  },
  /** Uses any other file of the folder. */
  use: (name = '') => {
    connection = new DatabaseSync(join(FOLDER, name));
    return connection.prepare('SELECT count(*) AS n FROM lease').get()?.n;
  },
};

for (let line = nextLine(); line !== undefined; line = nextLine()) {
  const [name = '', argument] = line.split(' ');
  try {
    say(await commands[name]?.(argument));
  } catch (error) {
    say(storeFailure(error) ?? String(error));
  }
}
database?.close();
connection?.close();
