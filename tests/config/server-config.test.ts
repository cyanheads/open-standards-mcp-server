/**
 * @fileoverview The server's own environment variables: defaults, blanks, and values it refuses.
 * @module tests/config/server-config
 */

import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const FOLDER = 'open-standards-mcp-server';
const platform = process.platform;
const start = process.cwd();

/** The module keeps the first values it read, so each test loads its own copy. */
async function configWith(env: Record<string, string> = {}, on: NodeJS.Platform = 'linux') {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  Object.defineProperty(process, 'platform', { value: on });
  vi.resetModules();
  const { getServerConfig } = await import('../../src/config/server-config.js');
  return getServerConfig();
}

// The framework reads `./.env` once, and a developer's own must not reach these tests.
beforeAll(() => process.chdir(tmpdir()));
afterAll(() => process.chdir(start));

beforeEach(() => {
  for (const name of [
    'STANDARDS_DATA_DIR',
    'STANDARDS_INDEX',
    'STANDARDS_CLAMP_LIMITS',
    'GITHUB_TOKEN',
    'XDG_CACHE_HOME',
    'LOCALAPPDATA',
  ]) {
    vi.stubEnv(name, undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  Object.defineProperty(process, 'platform', { value: platform });
});

describe('getServerConfig', () => {
  const defaults = {
    dataDir: join(homedir(), '.cache', FOLDER),
    index: true,
    clampLimits: true,
  };

  it('has a default for everything but the token', async () => {
    const config = await configWith();
    expect(config).toEqual(defaults);
    expect(config.githubToken).toBeUndefined();
  });

  it('reads a blank variable as one that is not set', async () => {
    const blank = {
      STANDARDS_DATA_DIR: '',
      STANDARDS_INDEX: '',
      STANDARDS_CLAMP_LIMITS: '',
      GITHUB_TOKEN: '',
    };
    expect(await configWith(blank)).toEqual(defaults);
  });

  it('reads every variable', async () => {
    const config = await configWith({
      STANDARDS_DATA_DIR: ' /srv/standards/ ',
      STANDARDS_INDEX: 'off',
      STANDARDS_CLAMP_LIMITS: 'false',
      GITHUB_TOKEN: ' ghp_example\n',
    });
    expect(config).toEqual({
      dataDir: '/srv/standards',
      index: false,
      clampLimits: false,
      githubToken: 'ghp_example',
    });
  });

  it('makes a relative data folder absolute', async () => {
    const { dataDir } = await configWith({ STANDARDS_DATA_DIR: 'var/standards' });
    expect(dataDir).toBe(resolve(process.cwd(), 'var', 'standards'));
  });

  it('names the variable that holds a value it can not read', async () => {
    await expect(configWith({ STANDARDS_INDEX: 'maybe' })).rejects.toMatchObject({
      code: JsonRpcErrorCode.ConfigurationError,
      message: expect.stringMatching(/^ {2}- STANDARDS_INDEX \(index\): /m),
    });
  });

  it.each<[string, NodeJS.Platform, Record<string, string>, string]>([
    ['macOS', 'darwin', {}, join(homedir(), 'Library', 'Caches', FOLDER)],
    ['macOS with XDG_CACHE_HOME', 'darwin', { XDG_CACHE_HOME: '/xdg' }, `/xdg/${FOLDER}`],
    ['Linux with XDG_CACHE_HOME', 'linux', { XDG_CACHE_HOME: '/xdg' }, `/xdg/${FOLDER}`],
    [
      'Linux with a relative XDG_CACHE_HOME',
      'linux',
      { XDG_CACHE_HOME: 'xdg' },
      join(homedir(), '.cache', FOLDER),
    ],
    [
      'Linux with an empty XDG_CACHE_HOME',
      'linux',
      { XDG_CACHE_HOME: '' },
      join(homedir(), '.cache', FOLDER),
    ],
    [
      'Windows',
      'win32',
      { LOCALAPPDATA: '/local', XDG_CACHE_HOME: '/xdg' },
      `/local/${FOLDER}/Cache`,
    ],
    [
      'Windows with a blank LOCALAPPDATA',
      'win32',
      { LOCALAPPDATA: ' ' },
      join(homedir(), 'AppData', 'Local', FOLDER, 'Cache'),
    ],
  ])('keeps its files in the cache folder of %s', async (_, on, env, folder) => {
    expect((await configWith(env, on)).dataDir).toBe(folder);
  });

  it('reads the variables once', async () => {
    await configWith({ STANDARDS_INDEX: 'off' });
    const { getServerConfig } = await import('../../src/config/server-config.js');
    vi.stubEnv('STANDARDS_INDEX', 'on');
    expect(getServerConfig().index).toBe(false);
  });
});
