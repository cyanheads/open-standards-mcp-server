/**
 * @fileoverview Building and closing the services: once at a time, on a folder that can or can't be written, and while a call is waiting.
 * @module tests/services/services
 */

import { existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import { BODY_IDS } from '../../src/domain/bodies.js';
import type { CallScope } from '../../src/services/sources/source-adapter.js';
import { DATABASE_FILE_NAME } from '../../src/services/store/schema.js';
import {
  type FakePublishers,
  Gate,
  list,
  MINUTE,
  newFolder,
  numbered,
  publishers,
  watchLog,
} from './index/fill-world.js';

type Module = typeof import('../../src/services/services.js');
type Core = Parameters<Module['createServices']>[0];

const core = (mcpTransportType: 'http' | 'stdio' = 'stdio', mcpServerVersion = '1.0.0') =>
  ({ config: { mcpServerVersion, mcpTransportType } }) as Core;
const scopeOf = (signal = new AbortController().signal): CallScope => ({
  deadlineAt: Date.now() + MINUTE,
  priority: 'call',
  signal,
});

/** The module and the settings it reads are kept for the life of a process, so each test loads its own copy. */
async function load(env: Record<string, string>): Promise<Module> {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  vi.resetModules();
  const module = await import('../../src/services/services.js');
  onTestFinished(() => module.closeServices());
  return module;
}

/** Services over made-up publishers, in a folder of their own. */
async function services(fakes: FakePublishers, env: Record<string, string> = {}) {
  const folder = newFolder();
  const module = await load({ STANDARDS_DATA_DIR: folder, ...env });
  const { adapters, loads, reads } = publishers(fakes);
  const holder = () => {
    const file = new DatabaseSync(join(folder, DATABASE_FILE_NAME));
    try {
      return file.prepare('SELECT holder FROM lease').get()?.holder ?? undefined;
    } finally {
      file.close();
    }
  };
  return { ...module, adapters, folder, holder, loads, reads };
}

const rfcs = (count: number) => ({ rfc: list('ietf', numbered('RFC', count)) });
/** Once every list is read, as a call sees to it. */
async function entryOf({ getServices }: Module, id: string) {
  const { catalog } = getServices();
  await catalog.load({ gives: 'entries' }, scopeOf());
  const entry = catalog.entry(id);
  if (!entry) throw new Error(`No list has ${id}.`);
  return entry;
}

const start = process.cwd();
// The framework reads `./.env` once, and a developer's own must not reach these tests.
beforeAll(async () => {
  process.chdir(tmpdir());
  // The first import takes the longest by far.
  await import('../../src/services/services.js');
});
afterAll(() => process.chdir(start));

let log: string[];
beforeEach(() => {
  log = watchLog();
  vi.stubEnv('STANDARDS_INDEX', undefined);
  vi.stubEnv('GITHUB_TOKEN', undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe('createServices', () => {
  it('makes the services that getServices gives, until closeServices', async () => {
    const { adapters, closeServices, createServices, getServices } = await services({
      lists: rfcs(1),
    });
    expect(getServices).toThrow('The services are not running');
    await createServices(core(), { adapters });
    expect(getServices()).toBe(getServices());
    await closeServices();
    expect(getServices).toThrow('The services are not running');
  });

  it('has a list read again when an older version stored it', async () => {
    const own = await services({ lists: rfcs(1) });
    for (const [version, count] of [
      ['1.0.0', 1],
      ['1.0.0', 1],
      ['1.0.1', 2],
    ] as const) {
      await own.createServices(core('stdio', version), { adapters: own.adapters });
      await entryOf(own, 'RFC1');
      await vi.waitFor(() => expect(own.loads).toHaveLength(count));
      await own.closeServices();
    }
  });

  it('refuses to run twice, and runs again after closeServices', async () => {
    const module = await services({ lists: rfcs(2) });
    const { adapters, closeServices, createServices, getServices } = module;
    await createServices(core(), { adapters });
    const first = getServices();
    await expect(createServices(core(), { adapters })).rejects.toThrow(
      'The services are already running.',
    );
    expect(getServices()).toBe(first);
    const entry = await entryOf(module, 'RFC2');
    await first.library.open({ entry }, scopeOf());
    await closeServices();

    await createServices(core(), { adapters });
    expect(getServices()).not.toBe(first);
    expect(getServices().library.stored({ entry })?.version).toBe('2020-01-01');
    expect(module.loads).toHaveLength(1);
  });

  it('has every publisher, and sends nothing before a call', async () => {
    const send = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('A request was sent.'));
    onTestFinished(() => send.mockRestore());
    const { createServices, getServices } = await services({ lists: {} });
    await createServices(core());
    const bodies = getServices()
      .catalog.lists()
      .flatMap((each) => (each.gives.includes('entries') ? each.bodies : []));
    expect(new Set(bodies)).toEqual(new Set(BODY_IDS));
    expect(send).not.toHaveBeenCalled();
  });

  it('leaves nothing open when the lists do not fit together', async () => {
    const { adapters, createServices, folder, getServices } = await services({ lists: rfcs(1) });
    await expect(createServices(core(), { adapters: [...adapters, ...adapters] })).rejects.toThrow(
      'rfc',
    );
    expect(getServices).toThrow('The services are not running');
    // SQLite deletes this file when the last connection closes.
    expect(existsSync(join(folder, `${DATABASE_FILE_NAME}-wal`))).toBe(false);
    await createServices(core(), { adapters });
    expect(existsSync(join(folder, `${DATABASE_FILE_NAME}-wal`))).toBe(true);
    expect(getServices().fill.state('ietf')).toBe('waiting');
  });

  it('names the variable that holds a value it can not read', async () => {
    const { adapters, createServices } = await services(
      { lists: rfcs(1) },
      { STANDARDS_INDEX: 'maybe' },
    );
    await expect(createServices(core(), { adapters })).rejects.toMatchObject({
      code: JsonRpcErrorCode.ConfigurationError,
      message: expect.stringContaining('STANDARDS_INDEX'),
    });
  });

  it('works in memory, without the background fill, when the folder can not be written', async () => {
    const taken = join(newFolder(), 'taken');
    writeFileSync(taken, '');
    const module = await services({ lists: rfcs(3) }, { STANDARDS_DATA_DIR: join(taken, 'data') });
    const { adapters, closeServices, createServices, getServices, loads, reads } = module;
    await createServices(core('http'), { adapters });
    const entry = await entryOf(module, 'RFC2');
    const { library, search } = getServices();
    await library.open({ entry }, scopeOf());
    const { total } = await search.sections(
      { query: 'words', includeSuperseded: false, limit: 5 },
      scopeOf(),
    );
    expect(total).toBe(1);
    expect(getServices().fill.state('ietf')).toBe('off');
    expect([loads.length, reads.map(({ id }) => id)]).toEqual([1, ['RFC2']]);
    expect(log.filter((line) => line.startsWith('error: The database file'))).toHaveLength(1);
    await closeServices();
  });
});

describe('the background fill', () => {
  const isDone = ({ getServices }: Module) =>
    vi.waitFor(() => expect(getServices().fill.state('ietf')).toBe('complete'), 4000);

  it('starts by itself over HTTP', async () => {
    const module = await services({ lists: rfcs(3) });
    await module.createServices(core('http'), module);
    await isDone(module);
    expect(module.reads.map(({ id, lane }) => `${id} ${lane}`)).toEqual([
      ...['RFC1 fill', 'RFC2 fill', 'RFC3 fill'],
    ]);
  });

  it('stays off with STANDARDS_INDEX=off', async () => {
    const module = await services({ lists: rfcs(3) }, { STANDARDS_INDEX: 'off' });
    await module.createServices(core('http'), module);
    expect(module.getServices().fill.state('ietf')).toBe('off');
    await module.closeServices();
    expect([module.loads, module.reads]).toEqual([[], []]);
  });

  it.each<[string, (services: ReturnType<Module['getServices']>) => Promise<unknown>]>([
    [
      'a search over sections',
      ({ search }) =>
        search.sections({ query: 'words', includeSuperseded: false, limit: 5 }, scopeOf()),
    ],
    [
      'a search for a definition',
      ({ definitions }) =>
        definitions.find({ term: 'word', includeSuperseded: false, limit: 5 }, scopeOf()),
    ],
  ])('starts over STDIO with %s, and with nothing before it', async (_, search) => {
    const module = await services({ lists: rfcs(3) });
    const { closeServices, createServices, getServices, holder, reads } = module;
    await createServices(core(), module);
    const entry = await entryOf(module, 'RFC2');
    await getServices().library.open({ entry }, scopeOf());
    await getServices().search.documents(
      { query: 'title', includeDrafts: false, limit: 5 },
      scopeOf(),
    );
    expect(holder()).toBeUndefined();

    await search(getServices());
    await isDone(module);
    expect(reads.map(({ id }) => id).toSorted()).toEqual(['RFC1', 'RFC2', 'RFC3']);
    await closeServices();

    // From now on any call resumes it.
    await createServices(core(), module);
    expect(holder()).toBeUndefined();
    getServices();
    await vi.waitFor(() => expect(holder()).toBeDefined(), 4000);
    expect(reads).toHaveLength(3);
  });
});

describe('a call that is cancelled', () => {
  /** A call for the only document, and a read of it that waits. */
  async function reading(transport: 'http' | 'stdio') {
    const gate = new Gate();
    const module = await services({
      lists: rfcs(1),
      read: ({ id }, { signal }) => gate.wait(id, signal),
    });
    await module.createServices(core(transport), module);
    const entry = await entryOf(module, 'RFC1');
    if (transport === 'http') await vi.waitFor(() => expect(gate.held).toEqual(['RFC1']), 4000);
    const caller = new AbortController();
    const call = module.getServices().library.open({ entry }, scopeOf(caller.signal));
    call.catch(() => undefined);
    await vi.waitFor(() => expect(gate.held).toEqual(['RFC1']), 4000);
    return { ...module, call, caller, entry, gate };
  }

  it('ends with the reason of its own signal, and so does the read that it alone began', async () => {
    const { call, caller, gate } = await reading('stdio');
    const reason = new Error('The caller has left.');
    caller.abort(reason);
    await expect(call).rejects.toBe(reason);
    await vi.waitFor(() => expect(gate.held).toEqual([]), 4000);
    expect(gate.cut.get('RFC1')).toBe(reason);
  });

  it('leaves the read going that the background fill began', async () => {
    const { call, caller, entry, gate, getServices, reads } = await reading('http');
    const reason = new Error('The caller has left.');
    caller.abort(reason);
    await expect(call).rejects.toBe(reason);
    expect([gate.held, gate.cut.size]).toEqual([['RFC1'], 0]);
    gate.open('RFC1');
    await vi.waitFor(
      () => expect(getServices().library.stored({ entry })?.state).toBe('stored'),
      4000,
    );
    expect(reads).toHaveLength(1);
  });

  it('because the server stops is told so, and closeServices waits for all of it', async () => {
    const { call, caller, closeServices, gate, holder } = await reading('http');
    expect(holder()).toBeDefined();
    const first = closeServices();
    const second = closeServices();
    const stopped = { code: JsonRpcErrorCode.RequestCancelled, message: 'The server is stopping.' };
    await expect(call).rejects.toMatchObject(stopped);
    expect(caller.signal.aborted).toBe(false);
    await second;
    expect(gate.held).toEqual([]);
    expect(gate.cut.get('RFC1')).toMatchObject(stopped);
    expect(holder()).toBeUndefined();
    await first;
    await closeServices();
  });
});

describe('closeServices', () => {
  it('leaves no timer behind', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    onTestFinished(() => void vi.useRealTimers());
    const module = await services({ lists: rfcs(2) });
    await module.createServices(core('http'), module);
    while (module.getServices().fill.state('ietf') !== 'complete') await nextTurn();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    await module.closeServices();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does nothing when no service was made', async () => {
    const { closeServices } = await services({ lists: {} });
    await expect(closeServices()).resolves.toBeUndefined();
    await expect(closeServices()).resolves.toBeUndefined();
  });

  it('waits 8 seconds for a read that does not end, and closes the file all the same', async () => {
    const begun = Promise.withResolvers<void>();
    const module = await services({
      lists: rfcs(1),
      read() {
        begun.resolve();
        return new Promise(() => undefined);
      },
    });
    const { closeServices, createServices, folder, getServices } = module;
    await createServices(core(), module);
    const entry = await entryOf(module, 'RFC1');
    const call = getServices().library.open({ entry }, scopeOf());
    call.catch(() => undefined);
    await begun.promise;

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => void vi.useRealTimers());
    let isClosed = false;
    const closing = closeServices().then(() => {
      isClosed = true;
    });
    await vi.advanceTimersByTimeAsync(7999);
    expect(isClosed).toBe(false);
    await expect(call).rejects.toMatchObject({ code: JsonRpcErrorCode.RequestCancelled });
    await vi.advanceTimersByTimeAsync(1);
    await closing;
    expect(log).toContain(
      'warning: Stopping the server: library was still busy when the time ran out.',
    );
    expect(existsSync(join(folder, `${DATABASE_FILE_NAME}-wal`))).toBe(false);
  });
});
