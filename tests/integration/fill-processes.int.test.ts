/**
 * @fileoverview The background fill in real processes that share one file: how it ends in the middle of each kind of work, and how the next process goes on.
 * @module tests/integration/fill-processes
 */

import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { DATABASE_FILE_NAME } from '../../src/services/store/schema.js';
import { newFolder, numbered } from '../services/index/fill-world.js';

/** Things that have happened, and a way to wait for one that hasn't. */
class Events<T> {
  readonly seen: T[] = [];
  readonly #waiting = new Set<{ isIt: (event: T) => boolean; resolve: (event: T) => void }>();

  add(event: T): void {
    this.seen.push(event);
    for (const waiter of this.#waiting) {
      if (!waiter.isIt(event)) continue;
      this.#waiting.delete(waiter);
      waiter.resolve(event);
    }
  }

  /** The first such event, past or to come. */
  async first(isIt: (event: T) => boolean): Promise<T> {
    const past = this.seen.find(isIt);
    if (past !== undefined) return past;
    const { promise, resolve } = Promise.withResolvers<T>();
    this.#waiting.add({ isIt, resolve });
    return promise;
  }
}

/** `path` is `/list` or `/doc/RFC1`, and `by` the name of the process that asked. */
interface Request {
  by: string;
  path: string;
}

let requests = new Events<Request>();
/** Answered only when a test lets go of them. */
let held = new Map<string, ServerResponse | undefined>();
/** Six, since one host is asked four times a second at most. Most tests need the first alone. */
const hosts = Array.from({ length: 6 }, () =>
  createServer((request, response) => {
    const { pathname: path, searchParams } = new URL(request.url ?? '/', 'http://localhost');
    if (held.has(path)) held.set(path, response);
    else response.end(`The words of ${path}`);
    requests.add({ by: searchParams.get('by') ?? '', path });
  }),
);
const originOf = (host: ReturnType<typeof createServer>) =>
  `http://127.0.0.1:${(host.address() as AddressInfo).port}`;
const allOrigins = () => hosts.map(originOf).join(' ');

beforeAll(async () => {
  for (const host of hosts) {
    host.listen(0, '127.0.0.1');
    await once(host, 'listening');
  }
});
afterAll(() => {
  for (const host of hosts) {
    host.closeAllConnections();
    host.close();
  }
});
beforeEach(() => {
  requests = new Events();
  held = new Map();
});

const askedBy = (name: string) =>
  requests.seen.flatMap(({ by, path }) => (by === name ? [path.replace('/doc/', '')] : []));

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
const CHILD = join(import.meta.dirname, 'fill-child.ts');
const CLOCK_START = String(Date.now());

interface Server {
  child: ChildProcessWithoutNullStreams;
  /** Its exit code, or the signal that ended it. */
  end: Promise<number | string | null>;
  lines: Events<string>;
  /** Waits for a line it prints. Fails when it ends without one. */
  says: (line: string) => Promise<void>;
}

function start(name: string, folder: string, env: Record<string, string> = {}): Server {
  const args = process.versions.bun ? [CHILD] : ['--import', NODE_HOOK, CHILD];
  const child = spawn(process.execPath, args, {
    cwd: folder,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: folder,
      LOGS_DIR: join(folder, 'logs'),
      MCP_TRANSPORT_TYPE: 'stdio',
      STANDARDS_DATA_DIR: folder,
      CLOCK_START,
      COUNT: '4',
      IS_SEARCHED: 'true',
      NAME: name,
      ORIGINS: allOrigins().split(' ', 1).join(),
      ...env,
    },
  });
  const lines = new Events<string>();
  let rest = '';
  child.stdout.resume();
  child.stderr.on('data', (data: Buffer) => {
    const parts = (rest + data).split('\n');
    rest = parts.pop() ?? '';
    for (const line of parts) lines.add(line.replace(/^@ /, ''));
  });
  const end = once(child, 'close').then(([code, signal]) => {
    lines.add('has ended');
    return code ?? signal;
  });
  onTestFinished(() => void child.kill('SIGKILL'));
  return {
    child,
    end,
    lines,
    async says(line) {
      const seen = await lines.first((each) => each.includes(line) || each === 'has ended');
      if (!seen.includes(line)) {
        throw new Error(`${name} ended without "${line}":\n${lines.seen.slice(-30).join('\n')}`);
      }
    },
  };
}

/** What the file holds, read by a process that has no part in it. */
function look(folder: string) {
  const file = new DatabaseSync(join(folder, DATABASE_FILE_NAME));
  try {
    // It throws when the full-text index and the text don't agree.
    file.exec("INSERT INTO sections_fts (sections_fts) VALUES ('integrity-check')");
    const idsWhere = (what: string) =>
      file
        .prepare(
          `SELECT e.id FROM documents d JOIN entries e ON e.rowid = d.entry WHERE ${what} ORDER BY e.rowid`,
        )
        .all()
        .map(({ id }) => id);
    return {
      check: file.prepare('PRAGMA integrity_check').get()?.integrity_check,
      hasHolder: file.prepare('SELECT holder FROM lease').get()?.holder != null,
      marked: idsWhere('d.attempts > 0'),
      stored: idsWhere("d.state = 'stored'"),
    };
  } finally {
    file.close();
  }
}

/** Takes the write lock, as a process does that writes for long. The function it returns gives it back. */
function lock(folder: string): () => void {
  const file = new DatabaseSync(join(folder, DATABASE_FILE_NAME), { timeout: 5000 });
  file.exec('BEGIN IMMEDIATE');
  return () => {
    file.exec('ROLLBACK');
    file.close();
  };
}

/** As if a minute had passed since the holder was killed. */
function endLease(folder: string): void {
  const file = new DatabaseSync(join(folder, DATABASE_FILE_NAME));
  file.exec('UPDATE lease SET expires_at = 0');
  file.close();
}

/** What a server says of services that did not close as they should. */
const complaints = ({ lines }: Server) =>
  lines.seen.filter((line) => line.includes('Stopping the server:'));

describe('a server that is stopped', () => {
  const kinds: [string, () => Record<string, string>, (server: Server) => Promise<unknown>][] = [
    [
      'while it reads a list',
      () => {
        held.set('/list', undefined);
        return {};
      },
      () => requests.first(({ path }) => path === '/list'),
    ],
    [
      'while it reads a document',
      () => {
        held.set('/doc/RFC3', undefined);
        return {};
      },
      () => requests.first(({ path }) => path === '/doc/RFC3'),
    ],
    ['while it parses one', () => ({ PARSE_MS: '300' }), (server) => server.says('parses RFC2')],
    [
      'while it keeps to the pace of a host',
      () => ({ CRAWL_DELAY_MS: '60000' }),
      (server) => server.says('Documents to read in the background: 4 of IETF'),
    ],
    [
      'while it writes one after the other',
      () => ({ COUNT: '200', ORIGINS: allOrigins() }),
      () => requests.first(({ path }) => path === '/doc/RFC20'),
    ],
    ['when it has read all', () => ({}), (server) => server.says('is complete')],
    [
      'that nobody has searched',
      () => ({ IS_SEARCHED: 'false' }),
      (server) => server.says('ready'),
    ],
  ];
  it.each(
    kinds.flatMap((kind) =>
      (['stdin closes', 'SIGTERM'] as const).map((how) => [how, ...kind] as const),
    ),
  )(
    'by %s %s ends in time, and leaves the file sound and the lease free',
    async (how, _, prepare, isReady) => {
      const folder = newFolder();
      const env = prepare();
      const server = start('a', folder, env);
      await isReady(server);
      if (how === 'SIGTERM') server.child.kill('SIGTERM');
      else server.child.stdin.end();
      // The framework ends the process with 1 when a service has not closed after 10 seconds.
      expect(await server.end).toBe(0);
      await server.says('closed');
      expect(complaints(server)).toEqual([]);
      expect(look(folder)).toMatchObject({ check: 'ok', hasHolder: false, marked: [] });
      expect(requests.seen.length === 0).toBe(env.IS_SEARCHED === 'false');
    },
  );

  it('ends in time while another process has the file locked, and leaves its lease to run out', async () => {
    held.set('/doc/RFC3', undefined);
    const folder = newFolder();
    const server = start('a', folder);
    await requests.first(({ path }) => path === '/doc/RFC3');
    const unlock = lock(folder);
    server.child.kill('SIGTERM');
    expect(await server.end).toBe(0);
    unlock();
    expect(complaints(server)).toEqual([
      expect.stringContaining('lease could not be closed: The local database is busy'),
    ]);
    expect(look(folder)).toMatchObject({ check: 'ok', hasHolder: true, stored: ['RFC1', 'RFC2'] });
  });
});

describe('a server that ends in the middle of a document', () => {
  /** Two servers on one file. The first is ended while it reads RFC3, and the second goes on. */
  async function handOver(how: 'stdin' | NodeJS.Signals, env: Record<string, string>) {
    held.set('/doc/RFC3', undefined);
    const folder = newFolder();
    const first = start('first', folder, env);
    await requests.first(({ path }) => path === '/doc/RFC3');
    const second = start('second', folder, env);
    // That is what it says of a fill in another process.
    await second.says('is filling');
    held.clear();
    if (how === 'stdin') first.child.stdin.end();
    else first.child.kill(how);
    const end = await first.end;
    await second.says('is complete');
    second.child.stdin.end();
    expect(await second.end).toBe(0);

    expect(askedBy('first')).toEqual(['/list', 'RFC1', 'RFC2', 'RFC3']);
    expect(askedBy('second')).toEqual(['RFC3', 'RFC4']);
    expect(look(folder)).toEqual({
      check: 'ok',
      hasHolder: false,
      marked: [],
      stored: numbered('RFC', 4),
    });
    return end;
  }

  it.each([
    ['its stdin closes', 'stdin', 0],
    ['SIGTERM', 'SIGTERM', 0],
    ['SIGKILL', 'SIGKILL', 'SIGKILL'],
  ] as const)(
    'is followed by the one that waits, which reads no finished document again (%s)',
    async (_, how, end) => {
      expect(await handOver(how, { SPEED: '10' })).toBe(end);
    },
  );

  // It takes a minute and a half, so it runs only when it is asked for.
  it.runIf(process.env.STANDARDS_SLOW_TESTS === 'true')(
    'is followed at the real pace of the lease',
    async () => {
      expect(await handOver('SIGKILL', {})).toBe('SIGKILL');
    },
    120_000,
  );
});

describe('one file', () => {
  it('is sound after a SIGKILL among its writes, and the next process reads only what is missing', async () => {
    const env = { COUNT: '60', ORIGINS: allOrigins() };
    const folder = newFolder();
    const kept = new Set<unknown>();
    for (const [name, count] of [
      ['first', 9],
      ['second', 14],
    ] as const) {
      const server = start(name, folder, env);
      await requests.first(({ by }) => by === name && askedBy(name).length >= count);
      server.child.kill('SIGKILL');
      expect(await server.end).toBe('SIGKILL');
      const { check, marked, stored } = look(folder);
      expect([check, marked]).toEqual(['ok', []]);
      expect(askedBy(name).filter((id) => kept.has(id))).toEqual([]);
      for (const id of stored) kept.add(id);
      endLease(folder);
    }
    expect(kept.size).toBeGreaterThan(0);

    const last = start('last', folder, env);
    await last.says('is complete');
    last.child.stdin.end();
    expect(await last.end).toBe(0);
    const missing = numbered('RFC', 60).filter((id) => !kept.has(id));
    expect(askedBy('last').toSorted()).toEqual(missing.toSorted());
    expect(look(folder).stored).toHaveLength(60);
  });

  it('that another process keeps locked holds the fill up, and no document is marked', async () => {
    held.set('/doc/RFC3', undefined);
    const folder = newFolder();
    const server = start('a', folder, { SPEED: '10' });
    await requests.first(({ path }) => path === '/doc/RFC3');
    const unlock = lock(folder);
    held.get('/doc/RFC3')?.end('The words of RFC3');
    held.clear();
    await server.says('The index is not filled for a while: The local database is busy');
    unlock();
    await server.says('is complete');
    expect(askedBy('a')).toEqual(['/list', 'RFC1', 'RFC2', 'RFC3', 'RFC3', 'RFC4']);
    expect(look(folder)).toMatchObject({ marked: [], stored: numbered('RFC', 4) });
  });
});
