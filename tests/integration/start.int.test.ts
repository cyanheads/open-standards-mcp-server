/**
 * @fileoverview The server as a client starts it: a process of its own over STDIO, with good settings and bad ones, from the environment and from a `.env` file. It ends when its input does.
 * @module tests/integration/start
 */

import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from '@cyanheads/mcp-ts-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import packageJson from '../../package.json' with { type: 'json' };
import { DATABASE_FILE_NAME } from '../../src/services/store/schema.js';

const ENTRY_POINT = join(import.meta.dirname, '../../src/index.ts');
/** In place of the network: it serves CommonMark's list and leaves every other request unanswered. */
const PRELOAD = join(import.meta.dirname, '../fixtures/start/preload.mjs');

const Reply = z.object({ id: z.number(), result: z.record(z.string(), z.unknown()) });
const Tools = z.object({
  tools: z.array(
    z.object({
      name: z.string(),
      inputSchema: z.object({ properties: z.record(z.string(), z.unknown()) }),
    }),
  ),
});
const LogLine = z.object({ level: z.number(), msg: z.string() });

const running = new Set<Server>();

class Server {
  /** What it asked publishers for, by address, with the `Authorization` it sent. */
  readonly asked: string[] = [];
  /** Its exit code, or the signal that ended it. */
  readonly end: Promise<number | string | null>;
  readonly errors: string[] = [];
  /** All it has written to its output. */
  output = '';
  readonly #child: ChildProcessWithoutNullStreams;
  #lastId = 0;
  readonly #requested = new Map<string, () => void>();
  readonly #waiting = new Map<number, PromiseWithResolvers<Record<string, unknown>>>();

  constructor(folder: string, env: Record<string, string>) {
    const flag = process.versions.bun ? '--preload' : '--import';
    this.#child = spawn(process.execPath, [flag, PRELOAD, ENTRY_POINT], {
      cwd: join(folder, 'work'),
      env: {
        PATH: process.env.PATH ?? '',
        HOME: join(folder, 'home'),
        LOGS_DIR: join(folder, 'logs'),
        ...env,
      },
    });
    running.add(this);
    this.#lines(this.#child.stderr, (line) => {
      this.errors.push(line);
      const address = /^asks (.+)$/.exec(line)?.[1];
      if (address === undefined) return;
      this.asked.push(address);
      this.#requested.get(address)?.();
    });
    this.#lines(this.#child.stdout, (line) => {
      this.output += line;
      const { data } = Reply.safeParse(JSON.parse(line));
      if (data) this.#waiting.get(data.id)?.resolve(data.result);
    });
    this.end = once(this.#child, 'close').then(([code, signal]) => {
      running.delete(this);
      for (const { reject } of this.#waiting.values()) {
        reject(new Error(`It ended with ${code ?? signal}:\n${this.errors.slice(-20).join('\n')}`));
      }
      return code ?? signal;
    });
  }

  /** What its log says at the level of a warning or above. */
  get complaints(): string[] {
    return this.errors.flatMap((line) => {
      if (!line.startsWith('{')) return [];
      const { level, msg } = LogLine.parse(JSON.parse(line));
      return level >= 40 ? [msg] : [];
    });
  }

  #lines(stream: NodeJS.ReadableStream, take: (line: string) => void): void {
    let rest = '';
    stream.setEncoding('utf8').on('data', (text: string) => {
      const lines = (rest + text).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) if (line !== '') take(line);
    });
  }

  #send(message: object): void {
    this.#child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  }

  request(method: string, params: object = {}): Promise<Record<string, unknown>> {
    const waiter = Promise.withResolvers<Record<string, unknown>>();
    this.#lastId += 1;
    this.#waiting.set(this.#lastId, waiter);
    this.#send({ id: this.#lastId, method, params });
    return waiter.promise;
  }

  async initialize(): Promise<Record<string, unknown>> {
    const answer = await this.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'start-test', version: '0' },
    });
    this.#send({ method: 'notifications/initialized' });
    return answer;
  }

  call(name: string, args: object): Promise<Record<string, unknown>> {
    return this.request('tools/call', { name, arguments: args });
  }

  /** Resolves when it asks a publisher for this address, or when it has done so. */
  asks(address: string): Promise<void> {
    if (this.asked.includes(address)) return Promise.resolve();
    return new Promise((resolve) => this.#requested.set(address, resolve));
  }

  /** Closes its input, as a client does that is done with it. */
  close(): Promise<number | string | null> {
    this.#child.stdin.end();
    return this.end;
  }

  kill(): Promise<number | string | null> {
    this.#child.kill('SIGKILL');
    return this.end;
  }
}

/** Holds `data`, `home`, and `work`, where the server runs and finds its `.env`. */
let folder: string;
let data: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'open-standards-start-'));
  data = join(folder, 'data');
  mkdirSync(join(folder, 'home'));
  mkdirSync(join(folder, 'work'));
});

afterEach(async () => {
  await Promise.all([...running].map((server) => server.kill()));
  if (existsSync(data)) chmodSync(data, 0o700);
  rmSync(folder, { recursive: true, force: true });
});

/** The lines of a `.env` file, and the variables of the process. */
interface Settings {
  env?: Record<string, string>;
  file?: string[];
}

const start = ({ env = {}, file }: Settings = {}): Server => {
  if (file) writeFileSync(join(folder, 'work', '.env'), `${file.join('\n')}\n`);
  return new Server(folder, env);
};

/** One that keeps its data in `data` and leaves the index alone, and that has been greeted. */
async function started({ env = {}, file }: Settings = {}): Promise<Server> {
  const server = start({
    env: { STANDARDS_DATA_DIR: data, STANDARDS_INDEX: 'off', ...env },
    ...(file && { file }),
  });
  await server.initialize();
  return server;
}

/** The maximum of `limit` that `tools/list` gives for a search of documents. */
async function advertisedLimit(server: Server): Promise<unknown> {
  const { tools } = Tools.parse(await server.request('tools/list'));
  const tool = tools.find(({ name }) => name === 'standards_search_documents');
  return tool?.inputSchema.properties.limit;
}

const LIST = 'https://spec.commonmark.org/';
const searchWith = (limit: number) => ({ bodies: ['commonmark'], query: '0.31.2', limit });
const FOUND = {
  id: 'COMMONMARK-0.31.2',
  title: 'CommonMark Spec 0.31.2',
  body: 'commonmark',
  published: '2024-01-28',
  is_current: true,
  is_draft: false,
  matched: 'all_words',
  status: 'Latest version',
  superseded_by: [],
  text: 'live',
  url: 'https://spec.commonmark.org/0.31.2/',
};
const FOUND_TEXT = {
  type: 'text',
  text: 'total: 1\n\n`COMMONMARK-0.31.2`: [CommonMark Spec 0.31.2](<https://spec.commonmark.org/0.31.2/>)\n\n- status: Latest version · is_current: true · is_draft: false\n- matched: all_words\n- body: commonmark · published: 2024-01-28 · text: live',
};
const LOWERED = 'limit 1001 was lowered to 1000, the most one call returns.';
const lowered = {
  content: [FOUND_TEXT, { type: 'text', text: `\n\n> ${LOWERED}\n\n` }],
  structuredContent: { total: 1, results: [FOUND], notice: LOWERED },
};

describe('a server that starts', () => {
  it('says its name and lists eight tools, and asks no publisher for anything', async () => {
    const server = start({ env: { STANDARDS_DATA_DIR: data, STANDARDS_INDEX: 'off' } });
    expect((await server.initialize()).serverInfo).toEqual({
      name: 'open-standards-mcp-server',
      title: 'open-standards-mcp-server',
      version: packageJson.version,
      description: packageJson.description,
    });
    const { tools } = Tools.parse(await server.request('tools/list'));
    expect(tools.map(({ name }) => name)).toEqual([
      'standards_search_sections',
      'standards_search_documents',
      'standards_get_documents',
      'standards_get_sections',
      'standards_list_requirements',
      'standards_find_definitions',
      'standards_compare_versions',
      'standards_list_reference',
    ]);
    expect(await server.close()).toBe(0);
    expect([server.asked, server.complaints]).toEqual([[], []]);
  });
});

describe('a value that can not be read', () => {
  const problem = (variable: string, field: string) =>
    `  - ${variable} (${field}): Invalid option: expected one of "true"|"1"|"yes"|"on"|"y"|"enabled"|"false"|"0"|"no"|"off"|"n"|"disabled"`;

  // Any text is a path, so STANDARDS_DATA_DIR has no such value. See "data that can not be kept".
  describe.each([
    ['STANDARDS_INDEX', 'index'],
    ['STANDARDS_CLAMP_LIMITS', 'clampLimits'],
  ])('%s', (variable, field) => {
    const settings: [string, () => Settings][] = [
      ['the environment', () => ({ env: { STANDARDS_DATA_DIR: data, [variable]: 'maybe' } })],
      ['a .env file', () => ({ env: { STANDARDS_DATA_DIR: data }, file: [`${variable}=maybe`] })],
    ];

    it.each(settings)('from %s ends the process and is named', async (_, of) => {
      const server = start(of());
      expect(await server.end).toBe(1);
      expect(server.errors.filter((line) => line.startsWith('  - '))).toEqual([
        problem(variable, field),
      ]);
      expect([server.output, existsSync(data)]).toEqual(['', false]);
    });
  });

  it.each(['STANDARDS_INDEX', 'STANDARDS_CLAMP_LIMITS'])(
    'in %s is reported with advice and without a stack',
    async (variable) => {
      const server = start({ env: { STANDARDS_DATA_DIR: data, [variable]: 'maybe' } });
      expect(await server.end).toBe(1);
      expect(server.errors).toContain(' Configuration error — server failed to start');
      expect(server.errors.filter((line) => /^\s+at /.test(line))).toEqual([]);
    },
  );
});

describe('settings in a .env file', () => {
  it('are used: a limit over the maximum is refused', async () => {
    const server = await started({ file: ['STANDARDS_CLAMP_LIMITS=false'] });
    expect(await advertisedLimit(server)).toMatchObject({ default: 20, maximum: 1000 });
    const answer = await server.call('standards_search_documents', searchWith(1001));
    const message = 'limit 1001 is over 1000, the most one call returns.';
    const hint =
      'Correct the argument named in the message and call again. Give query or at least one of bodies, statuses, group, published_after, and published_before, and write a date as YYYY, YYYY-MM, or YYYY-MM-DD.';
    const { requestId } = z
      .object({
        structuredContent: z.object({
          error: z.object({ data: z.object({ requestId: z.string() }) }),
        }),
      })
      .parse(answer).structuredContent.error.data;
    expect(answer).toEqual({
      isError: true,
      content: [
        {
          type: 'text',
          text: `Error: ${message}\n\nRecovery: ${hint}\n\n(reason invalid_input · request ${requestId})`,
        },
      ],
      structuredContent: {
        error: {
          code: -32007,
          message,
          data: { reason: 'invalid_input', recovery: { hint }, requestId },
        },
      },
    });
    // The maximum itself is no error, so the refusal is the limit's.
    expect(await server.call('standards_search_documents', searchWith(1000))).toEqual({
      content: [FOUND_TEXT],
      structuredContent: { total: 1, results: [FOUND] },
    });
    expect(server.asked).toEqual([LIST]);
  });

  it.each<[string, Settings]>([
    ['without one', {}],
    [
      'where the environment has the variable too',
      { env: { STANDARDS_CLAMP_LIMITS: 'true' }, file: ['STANDARDS_CLAMP_LIMITS=false'] },
    ],
  ])('%s, such a limit is lowered', async (_, settings) => {
    const server = await started(settings);
    const limit = await advertisedLimit(server);
    expect(limit).toMatchObject({ default: 20 });
    expect(limit).not.toHaveProperty('maximum');
    expect(await server.call('standards_search_documents', searchWith(1001))).toEqual(lowered);
  });

  it('give the token, which goes to api.github.com and to no other site', async () => {
    const server = await started({ file: ['GITHUB_TOKEN=made-up'] });
    const args = { bodies: ['oci', 'commonmark'], query: 'manifest' };
    const unanswered = expect(server.call('standards_search_documents', args)).rejects.toThrow();
    await Promise.all([
      server.asks(LIST),
      server.asks(
        'https://api.github.com/repos/opencontainers/image-spec/releases?per_page=100 Bearer made-up',
      ),
    ]);
    await server.close();
    await unanswered;
    const sites = server.asked.map((each) => new URL(each.split(' ')[0] ?? '').host);
    expect(server.asked.filter((each) => each.endsWith(' Bearer made-up'))).toHaveLength(
      sites.filter((host) => host === 'api.github.com').length,
    );
  });

  it('say where the data goes and that nothing is read in the background', async () => {
    const elsewhere = join(folder, 'elsewhere');
    const inFile = start({ file: [`STANDARDS_DATA_DIR=${elsewhere}`, 'STANDARDS_INDEX=off'] });
    const row = {
      body: 'commonmark',
      name: 'CommonMark',
      indexed: 0,
      unreadable: 0,
      url: 'https://spec.commonmark.org/',
    };
    const reference = { topic: 'bodies', bodies: ['commonmark'] };
    const rows = (state: string) => ({
      content: [
        {
          type: 'text',
          text: `topic: bodies\n\n- \`commonmark\` [CommonMark](<https://spec.commonmark.org/>) · indexed: 0 · unreadable: 0 · index_state: ${state}`,
        },
      ],
      structuredContent: { topic: 'bodies', bodies: [{ ...row, index_state: state }] },
    });
    await inFile.initialize();
    expect(await inFile.call('standards_list_reference', reference)).toEqual(rows('off'));
    expect(await inFile.close()).toBe(0);
    expect(readdirSync(elsewhere)).toEqual([DATABASE_FILE_NAME]);

    rmSync(join(folder, 'work', '.env'));
    const inEnvironment = start({ env: { STANDARDS_DATA_DIR: data } });
    await inEnvironment.initialize();
    expect(await inEnvironment.call('standards_list_reference', reference)).toEqual(
      rows('waiting'),
    );
    expect(await inEnvironment.close()).toBe(0);
    expect(readdirSync(data)).toEqual([DATABASE_FILE_NAME]);
  });
});

describe('data that can not be kept', () => {
  const NOTHING_KEPT =
    'The database file could not be opened, so nothing will be kept after this process ends and the index will not be filled. Check the folder and the disk, and start again.';

  it.each<[string, () => void, () => unknown, unknown]>([
    [
      'the folder can not be written',
      () => {
        mkdirSync(data);
        chmodSync(data, 0o500);
      },
      () => readdirSync(data),
      [],
    ],
    [
      'a file is in its place',
      () => writeFileSync(data, 'mine'),
      () => readFileSync(data, 'utf8'),
      'mine',
    ],
  ])('since %s: the server works all the same', async (_, spoil, left, expected) => {
    spoil();
    const server = await started();
    expect(await server.call('standards_search_documents', searchWith(1001))).toEqual(lowered);
    // The list is kept as long as the process lives, so it is read once.
    expect(await server.call('standards_search_documents', searchWith(1001))).toEqual(lowered);
    expect(server.asked).toEqual([LIST]);
    expect(await server.close()).toBe(0);
    expect(server.complaints).toEqual([NOTHING_KEPT]);
    expect(left()).toEqual(expected);
  });
});

describe('a server whose input closes', () => {
  /** Closed last and cleanly, the file has no other beside it. */
  const expectCleanEnd = (server: Server) => {
    expect(server.complaints).toEqual([]);
    expect(server.errors.at(-2)).toContain('"msg":"Graceful shutdown completed successfully."');
    expect(readdirSync(data)).toEqual([DATABASE_FILE_NAME]);
  };

  it('ends with code 0, before a client has said a word', async () => {
    const server = start({ env: { STANDARDS_DATA_DIR: data, STANDARDS_INDEX: 'off' } });
    expect(await server.close()).toBe(0);
    expectCleanEnd(server);
    expect(server.output).toBe('');
  });

  it.each<[string, string, object, string]>([
    [
      'the list of a publisher',
      'standards_search_documents',
      { bodies: ['openapi'], query: 'webhooks' },
      'https://spec.openapis.org/oas/',
    ],
    [
      'the text of a document',
      'standards_get_sections',
      { document: 'CommonMark 0.31.2' },
      'https://spec.commonmark.org/0.31.2/',
    ],
  ])('ends with code 0 during a call that waits for %s', async (_, tool, args, address) => {
    const server = await started();
    const before = server.output;
    const unanswered = expect(server.call(tool, args)).rejects.toThrow('It ended with 0:');
    await server.asks(address);
    expect(await server.close()).toBe(0);
    await unanswered;
    expectCleanEnd(server);
    expect(server.output).toBe(before);
  });
});
