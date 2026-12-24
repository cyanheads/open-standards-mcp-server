/**
 * @fileoverview The server's own variables on every surface that names them: the registry entry, the bundle, both plugins, the README, and `.env.example`. Each one names all of them and no other, with the defaults that the server uses.
 * @module tests/config/surfaces
 */

import { readFileSync } from 'node:fs';
import type { parseEnvConfig } from '@cyanheads/mcp-ts-core/config';
import { describe, expect, it, vi } from 'vitest';
import claudePlugin from '../../.claude-plugin/plugin.json' with { type: 'json' };
import codexPlugin from '../../.codex-plugin/plugin.json' with { type: 'json' };
import bundle from '../../manifest.json' with { type: 'json' };
import registry from '../../server.json' with { type: 'json' };
import { getServerConfig } from '../../src/config/server-config.js';

/** Keeps what the server passes it, and reads no variable. */
const parse = vi.hoisted(() => vi.fn<typeof parseEnvConfig>());
vi.mock('@cyanheads/mcp-ts-core/config', () => ({ parseEnvConfig: parse }));

getServerConfig();
const [schema, variables = {}] = parse.mock.calls[0] ?? [];
const OWN = Object.values(variables).sort();

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** The framework's variables, which each surface names as it sees fit. */
const FRAMEWORK = /^(?:DO_NOT_TRACK|LOGS_DIR|NODE_ENV|(?:LOG|MCP|OTEL|STORAGE)_\w+)$/;
const ownOf = (names: readonly string[]) => names.filter((name) => !FRAMEWORK.test(name)).sort();

type Values = Record<string, string | undefined>;

/** The values a host puts in place of `${user_config.x}` when nobody has changed a setting. */
function untouched(env: Values, settings: Record<string, { default: boolean | string }>): Values {
  return Object.fromEntries(
    Object.entries(env).map(([name, value]) => {
      const setting = /^\$\{user_config\.(\w+)\}$/.exec(value ?? '')?.[1];
      return [name, setting === undefined ? value : String(settings[setting]?.default)];
    }),
  );
}

const rows = [...read('README.md').matchAll(/^\| `([A-Z_]+)` \| .+ \| (?:`([^`]+)`|[^|]+) \|$/gm)];
const [plain, http] = registry.packages.map(
  ({ environmentVariables }): Values =>
    Object.fromEntries(environmentVariables.map((each) => [each.name, each.default])),
);

/** Each surface with its variables and the defaults it states. */
const SURFACES: [string, Values][] = [
  ['server.json, over STDIO', plain ?? {}],
  ['server.json, over HTTP', http ?? {}],
  ['manifest.json', untouched(bundle.server.mcp_config.env, bundle.user_config)],
  [
    '.claude-plugin/plugin.json',
    untouched(claudePlugin.mcpServers['open-standards-mcp-server'].env, claudePlugin.userConfig),
  ],
  ['the README', Object.fromEntries(rows.map(([, name, value]) => [name, value]))],
];

describe('the variables of the server', () => {
  it('are four', () => {
    expect(OWN).toEqual([
      'GITHUB_TOKEN',
      'STANDARDS_CLAMP_LIMITS',
      'STANDARDS_DATA_DIR',
      'STANDARDS_INDEX',
    ]);
  });

  it.each(SURFACES)('are all in %s, and no other', (_, values) => {
    expect(ownOf(Object.keys(values))).toEqual(OWN);
  });

  it('are all passed on by the Codex plugin, and no other', () => {
    // The path is from the root of the plugin, which is that of the repository.
    const { 'open-standards-mcp-server': server } = JSON.parse(read(codexPlugin.mcpServers));
    expect(server.env_vars.toSorted()).toEqual(OWN);
    expect(server.env).toEqual({ MCP_TRANSPORT_TYPE: 'stdio' });
  });

  it('are all in .env.example, and no other', () => {
    const names = [...read('.env.example').matchAll(/^# ([A-Z_]+)=/gm)].map(
      ([, name = '']) => name,
    );
    expect(ownOf(names)).toEqual(OWN);
  });
});

describe('the defaults of the server', () => {
  it.each(SURFACES)('are the ones that %s states', async (_, values) => {
    const { parseEnvConfig: real } = await vi.importActual<
      typeof import('@cyanheads/mcp-ts-core/config')
    >('@cyanheads/mcp-ts-core/config');
    const config = (env: Values) => schema && real(schema, variables, env);
    expect(config(values)).toMatchObject({ index: true, clampLimits: true });
    expect(config(values)).toEqual(config({}));
    // Each states both, so that the ones compared above are its own.
    const { STANDARDS_CLAMP_LIMITS: clamps, STANDARDS_INDEX: index } = values;
    expect([clamps, index]).toEqual(['true', expect.stringMatching(/^(?:on|true)$/)]);
  });
});

describe('the kind of each setting', () => {
  const kinds = (settings: Record<string, { sensitive?: boolean; type: string }>) =>
    Object.fromEntries(
      Object.entries(settings).map(([name, { sensitive = false, type }]) => [
        name,
        sensitive ? `secret ${type}` : type,
      ]),
    );

  it.each([
    ['manifest.json', bundle.user_config],
    ['.claude-plugin/plugin.json', claudePlugin.userConfig],
  ])('in %s: two switches, and a token that is secret', (_, settings) => {
    expect(kinds(settings)).toEqual({
      standards_data_dir: 'string',
      standards_index: 'boolean',
      standards_clamp_limits: 'boolean',
      github_token: 'secret string',
    });
  });

  it('in server.json: only the token is secret, and none is required', () => {
    for (const { environmentVariables } of registry.packages) {
      const named = environmentVariables.filter(({ name }) => OWN.includes(name));
      expect(named).toHaveLength(OWN.length);
      expect(named.filter(({ isSecret }) => isSecret).map(({ name }) => name)).toEqual([
        'GITHUB_TOKEN',
      ]);
      expect(named.map(({ isRequired }) => isRequired)).toEqual([false, false, false, false]);
    }
  });
});
