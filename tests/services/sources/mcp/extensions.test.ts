/**
 * @fileoverview The list `mcp-extensions`: which repositories the overview names, the stage of each extension, and the versions found among the files. The overview and the lists of files are GitHub's answers of 2026-12-23.
 * @module tests/services/sources/mcp/extensions
 */

import { describe, expect, it } from 'vitest';
import { currencyOf } from '../../../../src/domain/currency.js';
import { mcpAdapter } from '../../../../src/services/sources/mcp.js';
import type { ListedEntry } from '../../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import {
  DPOP,
  type ExtensionRepository,
  extensionFile,
  extensions,
  extensionTree,
  json,
  markdown,
  OVERVIEW,
  WORKLOAD,
} from '../../../helpers/mcp-repository.js';
import { replaced } from '../../../helpers/nist-site.js';

const GITHUB = 'https://github.com/modelcontextprotocol/';
const PAGE = fixtureText('mcp/lists/extensions-overview.mdx');

function load(changed: Record<string, FakePage> = {}) {
  const { io, requests } = fakeHosts({ ...extensions(), ...changed });
  const have = { etag: '"a"', readAt: '2026-12-23T00:00:00.000Z' };
  return { list: mcpAdapter.loadList('mcp-extensions', have, io), requests };
}
async function loaded(changed?: Record<string, FakePage>) {
  const list = await load(changed).list;
  if (list.state !== 'loaded') throw new Error(`The list is ${list.state}.`);
  return list;
}
async function entry(id: string, changed?: Record<string, FakePage>): Promise<ListedEntry> {
  const [found, ...more] = (await loaded(changed)).entries.filter((each) => each.id === id);
  if (!found || more.length > 0) throw new Error(`${id} is there ${more.length + 1} times.`);
  return found;
}

interface Tree {
  tree: { path: string; type: string }[];
}
/** A repository with a change to its files. */
function filesOf(repo: ExtensionRepository, change: (paths: string[]) => string[]) {
  const answer = JSON.parse(fixtureText(`mcp/lists/${repo}-tree.json`)) as Tree;
  const [file] = answer.tree.filter(({ type }) => type === 'blob');
  const paths = answer.tree.filter(({ type }) => type === 'blob').map(({ path }) => path);
  const tree = change(paths).map((path) => ({ ...file, path }));
  return { [extensionTree(repo)]: json(JSON.stringify({ ...answer, tree })) };
}
const withOverview = (body: string) => ({ [OVERVIEW]: markdown(body) });
const failure = (url: string) => ({ code: -32000, data: { reason: 'source_unavailable', url } });

describe('how the list is read', () => {
  it('asks for the overview, then for the files of each repository, then for two titles', async () => {
    const { list, requests } = load({ [OVERVIEW]: { ...markdown(PAGE), etag: '"b"' } });
    // A repository can change while the overview doesn't, so there is no stamp that stands for all.
    expect(await list).toMatchObject({ state: 'loaded', stamp: { readAt: READ_AT } });
    expect((await list).stamp).toEqual({ readAt: READ_AT });
    const urls = requests.map(({ url }) => url);
    expect(requests).toEqual(urls.map((url) => ({ url })));
    expect(urls[0]).toBe(OVERVIEW);
    expect(new Set(urls.slice(1, 7))).toEqual(
      new Set([
        'https://api.github.com/repos/modelcontextprotocol/ext-auth/git/trees/main?recursive=1',
        'https://api.github.com/repos/modelcontextprotocol/ext-apps/git/trees/main?recursive=1',
        'https://api.github.com/repos/modelcontextprotocol/ext-tasks/git/trees/main?recursive=1',
        'https://api.github.com/repos/modelcontextprotocol/ext-skills/git/trees/main?recursive=1',
        'https://api.github.com/repos/modelcontextprotocol/ext-server-card/git/trees/main?recursive=1',
        'https://api.github.com/repos/modelcontextprotocol/ext-events/git/trees/main?recursive=1',
      ]),
    );
    expect(new Set(urls.slice(7))).toEqual(new Set([DPOP, WORKLOAD]));
    expect(urls).toHaveLength(9);
  });
});

/** Of each entry: its id, group, status, day, whether a reference with no version means it, whether it is for the index, its file, and its types. */
const ENTRIES: [
  id: string,
  group: ExtensionRepository,
  status: string,
  published: string | undefined,
  isDefault: boolean,
  isIndexed: boolean,
  path: string,
  types?: string,
][] = [
  [
    'MCP-DPOP',
    'ext-auth',
    'Experimental',
    undefined,
    true,
    true,
    'specification/experimental/dpop.mdx',
  ],
  [
    'MCP-WORKLOAD-IDENTITY-FEDERATION',
    'ext-auth',
    'Experimental',
    undefined,
    true,
    true,
    'specification/experimental/workload-identity-federation.mdx',
  ],
  [
    'MCP-ENTERPRISE-MANAGED-AUTHORIZATION-2026-07-28',
    'ext-auth',
    'Stable',
    '2026-07-28',
    true,
    true,
    'specification/stable/enterprise-managed-authorization/2026-07-28/enterprise-managed-authorization.mdx',
  ],
  [
    'MCP-ENTERPRISE-MANAGED-AUTHORIZATION-draft',
    'ext-auth',
    'Draft',
    undefined,
    false,
    false,
    'specification/stable/enterprise-managed-authorization/draft/enterprise-managed-authorization.mdx',
  ],
  [
    'MCP-OAUTH-CLIENT-CREDENTIALS-2026-07-28',
    'ext-auth',
    'Stable',
    '2026-07-28',
    true,
    true,
    'specification/stable/oauth-client-credentials/2026-07-28/oauth-client-credentials.mdx',
  ],
  [
    'MCP-OAUTH-CLIENT-CREDENTIALS-draft',
    'ext-auth',
    'Draft',
    undefined,
    false,
    false,
    'specification/stable/oauth-client-credentials/draft/oauth-client-credentials.mdx',
  ],
  [
    'MCP-APPS-2026-01-26',
    'ext-apps',
    'Stable',
    '2026-01-26',
    true,
    true,
    'specification/2026-01-26/apps.mdx',
  ],
  ['MCP-APPS-draft', 'ext-apps', 'Draft', undefined, false, false, 'specification/draft/apps.mdx'],
  [
    'MCP-TASKS-2026-07-28',
    'ext-tasks',
    'Beta, to Core',
    '2026-07-28',
    true,
    true,
    'specification/2026-07-28/tasks.md',
    'schema/2026-07-28/schema.ts',
  ],
  [
    'MCP-TASKS-draft',
    'ext-tasks',
    'Draft',
    undefined,
    false,
    false,
    'specification/draft/tasks.md',
    'schema/draft/schema.ts',
  ],
  // `skills.md` beside it only includes it.
  [
    'MCP-SKILLS',
    'ext-skills',
    'Beta, destination not yet stated',
    undefined,
    true,
    true,
    'specification/beta/skills.mdx',
    'schema/beta/schema.ts',
  ],
  [
    'MCP-EVENTS',
    'ext-events',
    'Beta, destination not yet stated',
    undefined,
    true,
    true,
    'specification/beta/events/events.mdx',
    'schema/beta/schema.ts',
  ],
];

describe('the extensions', () => {
  it('are one entry for each version, with the stage of the tables before that of the folder', async () => {
    const { entries } = await loaded();
    expect(
      entries.map(
        ({
          group,
          id,
          indexable,
          pages,
          published,
          seriesDefault,
          status,
          textUrl,
          url,
          version,
        }) => {
          expect(version).toBe(published);
          const path = url.replace(`${GITHUB}${group}/blob/main/`, '');
          expect(textUrl).toBe(extensionFile(group as ExtensionRepository, path));
          const types = pages?.[1]?.path;
          if (pages) {
            expect(pages).toEqual([
              { id: 'front', path },
              { id: 'schema', path: types },
            ]);
          }
          return [
            id,
            group,
            status,
            published,
            seriesDefault,
            indexable,
            path,
            ...(types ? [types] : []),
          ];
        },
      ),
    ).toEqual(ENTRIES);
  });

  it('have the names people use, the identifier, and the address on GitHub', async () => {
    expect(await entry('MCP-TASKS-2026-07-28')).toEqual({
      id: 'MCP-TASKS-2026-07-28',
      body: 'mcp',
      series: 'MCP-TASKS',
      seriesDefault: true,
      title: 'MCP Tasks',
      aliases: [
        'MCP Tasks 2026-07-28',
        'Tasks extension',
        'MCP Tasks extension',
        'io.modelcontextprotocol/tasks',
      ],
      group: 'ext-tasks',
      version: '2026-07-28',
      published: '2026-07-28',
      status: 'Beta, to Core',
      newerInSeries: ['MCP-TASKS-draft'],
      url: `${GITHUB}ext-tasks/blob/main/specification/2026-07-28/tasks.md`,
      textUrl:
        'https://raw.githubusercontent.com/modelcontextprotocol/ext-tasks/09781e83a0ff0367b7df591ceb21ad9562d0e229/specification/2026-07-28/tasks.md',
      indexable: true,
      pages: [
        { id: 'front', path: 'specification/2026-07-28/tasks.md' },
        { id: 'schema', path: 'schema/2026-07-28/schema.ts' },
      ],
    });
  });

  it('are named as in the tables, or as their file is titled', async () => {
    const { entries } = await loaded();
    const shown = entries
      .filter(({ seriesDefault }) => seriesDefault)
      .map(({ aliases, series, title }) => [series, title, aliases]);
    expect(shown).toEqual([
      [
        'MCP-DPOP',
        'DPoP Profile for MCP',
        [
          'MCP DPoP Profile',
          'DPoP Profile extension',
          'MCP DPoP Profile extension',
          'MCP DPoP',
          'DPoP extension',
          'MCP DPoP extension',
        ],
      ],
      [
        'MCP-WORKLOAD-IDENTITY-FEDERATION',
        'Workload Identity Federation',
        [
          'MCP Workload Identity Federation',
          'Workload Identity Federation extension',
          'MCP Workload Identity Federation extension',
        ],
      ],
      [
        'MCP-ENTERPRISE-MANAGED-AUTHORIZATION',
        'Enterprise-Managed Authorization',
        [
          'MCP Enterprise-Managed Authorization 2026-07-28',
          'Enterprise-Managed Authorization extension',
          'MCP Enterprise-Managed Authorization extension',
          'io.modelcontextprotocol/enterprise-managed-authorization',
        ],
      ],
      [
        'MCP-OAUTH-CLIENT-CREDENTIALS',
        'OAuth Client Credentials',
        [
          'MCP OAuth Client Credentials 2026-07-28',
          'OAuth Client Credentials extension',
          'MCP OAuth Client Credentials extension',
          'io.modelcontextprotocol/oauth-client-credentials',
        ],
      ],
      [
        'MCP-APPS',
        'MCP Apps',
        [
          'MCP Apps 2026-01-26',
          'Apps extension',
          'MCP Apps extension',
          'io.modelcontextprotocol/ui',
        ],
      ],
      [
        'MCP-TASKS',
        'MCP Tasks',
        [
          'MCP Tasks 2026-07-28',
          'Tasks extension',
          'MCP Tasks extension',
          'io.modelcontextprotocol/tasks',
        ],
      ],
      [
        'MCP-SKILLS',
        'Skills over MCP',
        [
          'MCP Skills',
          'Skills extension',
          'MCP Skills extension',
          'io.modelcontextprotocol/skills',
        ],
      ],
      [
        'MCP-EVENTS',
        'Events',
        [
          'MCP Events',
          'Events extension',
          'MCP Events extension',
          'io.modelcontextprotocol/events',
        ],
      ],
    ]);
  });

  it('stand as the tables say, and those in Beta or below are drafts', async () => {
    const { entries } = await loaded();
    const byId = new Map(entries.map((each) => [each.id, each]));
    const rows = entries.map((each) => {
      const { isCurrent, isDraft, newerInSeries } = currencyOf(each, (id) => byId.get(id), READ_AT);
      return [each.id, isCurrent, isDraft, newerInSeries.map(({ document }) => document)];
    });
    expect(rows).toEqual([
      ['MCP-DPOP', true, true, []],
      ['MCP-WORKLOAD-IDENTITY-FEDERATION', true, true, []],
      [
        'MCP-ENTERPRISE-MANAGED-AUTHORIZATION-2026-07-28',
        true,
        false,
        ['MCP-ENTERPRISE-MANAGED-AUTHORIZATION-draft'],
      ],
      ['MCP-ENTERPRISE-MANAGED-AUTHORIZATION-draft', true, true, []],
      [
        'MCP-OAUTH-CLIENT-CREDENTIALS-2026-07-28',
        true,
        false,
        ['MCP-OAUTH-CLIENT-CREDENTIALS-draft'],
      ],
      ['MCP-OAUTH-CLIENT-CREDENTIALS-draft', true, true, []],
      ['MCP-APPS-2026-01-26', true, false, ['MCP-APPS-draft']],
      ['MCP-APPS-draft', true, true, []],
      ['MCP-TASKS-2026-07-28', true, true, ['MCP-TASKS-draft']],
      ['MCP-TASKS-draft', true, true, []],
      ['MCP-SKILLS', true, true, []],
      ['MCP-EVENTS', true, true, []],
    ]);
  });

  it('of authorization are one group, by their default versions', async () => {
    expect((await loaded()).groups).toEqual([
      {
        id: 'MCP-AUTH',
        members: [
          'MCP-DPOP',
          'MCP-WORKLOAD-IDENTITY-FEDERATION',
          'MCP-ENTERPRISE-MANAGED-AUTHORIZATION-2026-07-28',
          'MCP-OAUTH-CLIENT-CREDENTIALS-2026-07-28',
        ],
      },
    ]);
  });

  it('are only what the overview puts in a repository of its own', async () => {
    // Server Cards are in a table, and their repository has a `schema.ts` and no specification.
    expect(PAGE).toContain('| [Server Cards](/seps/2127-mcp-server-cards) |');
    expect(PAGE).toContain('| [experimental-ext-variants](https://github.com/');
    const { entries } = await loaded();
    expect(new Set(entries.map(({ group }) => group))).toEqual(
      new Set(['ext-auth', 'ext-apps', 'ext-tasks', 'ext-skills', 'ext-events']),
    );
  });
});

describe('the files of an extension', () => {
  const REVISION = 'specification/2025-11-25/tasks.md';

  it('of an older day are not in force, whatever their place among the files', async () => {
    for (const order of [(paths: string[]) => paths, (paths: string[]) => paths.toReversed()]) {
      const changed = filesOf('ext-tasks', (paths) => order([...paths, REVISION]));
      expect(await entry('MCP-TASKS-2025-11-25', changed)).toMatchObject({
        seriesDefault: false,
        version: '2025-11-25',
        editionInForce: 'MCP-TASKS-2026-07-28',
        newerInSeries: ['MCP-TASKS-2026-07-28'],
        indexable: true,
      });
      const newest = await entry('MCP-TASKS-2026-07-28', changed);
      expect(newest).toMatchObject({ seriesDefault: true, newerInSeries: ['MCP-TASKS-draft'] });
      expect(newest).not.toHaveProperty('editionInForce');
      expect(await entry('MCP-TASKS-draft', changed)).not.toHaveProperty('editionInForce');
    }
  });

  it('without a version come after a dated one, and before a draft', async () => {
    const bare = 'specification/experimental/tasks.md';
    const beside = filesOf('ext-tasks', (paths) => [bare, ...paths]);
    expect(await entry('MCP-TASKS', beside)).toMatchObject({
      seriesDefault: false,
      editionInForce: 'MCP-TASKS-2026-07-28',
    });
    const alone = filesOf('ext-tasks', () => ['specification/draft/tasks.md', bare]);
    expect(await entry('MCP-TASKS', alone)).toMatchObject({
      seriesDefault: true,
      newerInSeries: ['MCP-TASKS-draft'],
    });
    expect((await entry('MCP-TASKS-draft', alone)).seriesDefault).toBe(false);
  });

  it('are the default as a draft when there is nothing else', async () => {
    const changed = filesOf('ext-tasks', () => ['specification/draft/tasks.md']);
    const only = await entry('MCP-TASKS-draft', changed);
    expect(only).toMatchObject({ seriesDefault: true, status: 'Draft' });
    expect(only).not.toHaveProperty('newerInSeries');
    expect(only).not.toHaveProperty('pages');
  });

  it('have types only from the folder of their own version or stage', async () => {
    const changed = filesOf('ext-tasks', (paths) =>
      paths.filter((path) => path !== 'schema/2026-07-28/schema.ts'),
    );
    expect(await entry('MCP-TASKS-2026-07-28', changed)).not.toHaveProperty('pages');
    expect((await entry('MCP-TASKS-draft', changed)).pages?.[1]?.path).toBe(
      'schema/draft/schema.ts',
    );
  });

  it('have the types of their version before those of their stage', async () => {
    const changed = filesOf('ext-tasks', () => [
      'schema/beta/schema.ts',
      'schema/2026-07-28/schema.ts',
      'specification/beta/tasks/2026-07-28/tasks.md',
    ]);
    expect((await entry('MCP-TASKS-2026-07-28', changed)).pages).toEqual([
      { id: 'front', path: 'specification/beta/tasks/2026-07-28/tasks.md' },
      { id: 'schema', path: 'schema/2026-07-28/schema.ts' },
    ]);
  });

  it.each([
    ['ended', 'specification/archived/tasks.md'],
    ['ended, in a folder with a version', 'specification/archived/tasks/2025-11-25/tasks.md'],
    ['a part of another', 'specification/beta/events/webhooks.md'],
    ['a part of a version', 'specification/stable/events/2026-07-28/webhooks.md'],
    ['a guide to the folder', 'specification/README.md'],
    ['a guide to a stage', 'specification/beta/readme.mdx'],
    ['a picture', 'specification/beta/flow.svg'],
    ['somewhere else', 'docs/specification/beta/flow.md'],
  ])('that are %s are no specification', async (_, path) => {
    const changed = filesOf('ext-tasks', (paths) => [path, ...paths]);
    expect((await loaded(changed)).entries.map(({ id }) => id).toSorted()).toEqual(
      ENTRIES.map(([id]) => id).toSorted(),
    );
  });
});

describe('the stage', () => {
  const TASKS = '| [MCP Tasks](/extensions/tasks/overview) | Beta, to Core |';
  const untabled = withOverview(PAGE.replace(/^\| \[MCP Tasks\].*\n/m, ''));

  it('is that of the table, also when the folder says another', async () => {
    const moved = filesOf('ext-tasks', () => ['specification/experimental/tasks/tasks.md']);
    expect((await entry('MCP-TASKS', moved)).status).toBe('Beta, to Core');
    const stable = withOverview(replaced(PAGE, TASKS, TASKS.replace('Beta, to Core', 'Stable')));
    expect((await entry('MCP-TASKS-2026-07-28', stable)).status).toBe('Stable');
    expect((await entry('MCP-TASKS-draft', stable)).status).toBe('Draft');
  });

  it('is that of the folder for one that no table has, and the title is read from its file', async () => {
    const path = 'specification/beta/tasks/2026-07-28/tasks.md';
    const changed = {
      ...untabled,
      ...filesOf('ext-tasks', () => [path]),
      [extensionFile('ext-tasks', path)]: markdown(fixtureText('mcp/extensions/tasks.md')),
    };
    expect(await entry('MCP-TASKS-2026-07-28', changed)).toMatchObject({
      status: 'Beta',
      title: 'Tasks',
      aliases: [
        'MCP Tasks 2026-07-28',
        'Tasks extension',
        'MCP Tasks extension',
        'io.modelcontextprotocol/tasks',
      ],
    });
  });

  it('is not made up where neither tells', async () => {
    const path = 'specification/2026-07-28/tasks.md';
    const changed = {
      ...untabled,
      [extensionFile('ext-tasks', path)]: markdown(fixtureText('mcp/extensions/tasks.md')),
    };
    const unknown = await entry('MCP-TASKS-2026-07-28', changed);
    expect(unknown.status).toBe('Stage not stated');
    expect(currencyOf(unknown, () => undefined, READ_AT)).not.toHaveProperty('isCurrent');
  });

  it('is found by the name of its column', async () => {
    const table = /^\| Extension [^\n]*\n(?:\|.*\n)*?\| \[MCP Tasks\].*\n/m.exec(
      PAGE.slice(PAGE.indexOf('### MCP Tasks')),
    )?.[0];
    if (!table) throw new Error('The page has no table for Tasks.');
    const swapped = table.replace(/^(\|[^|]*)(\|[^|]*)(\|[^|]*)/gm, '$1$3$2');
    expect(swapped).toMatch(/^\| Extension +\| Description +\| Stage/);
    const changed = withOverview(replaced(PAGE, table, swapped));
    expect((await entry('MCP-TASKS-2026-07-28', changed)).status).toBe('Beta, to Core');
  });
});

describe('a list that is not whole', () => {
  const none = (repo: ExtensionRepository) => filesOf(repo, () => ['README.md']);
  const one = (repo: ExtensionRepository, ...paths: string[]) => filesOf(repo, () => paths);

  it('has five specifications in three repositories at least', async () => {
    const three = {
      ...none('ext-auth'),
      ...none('ext-events'),
      ...none('ext-server-card'),
      ...one('ext-skills', 'specification/beta/skills.mdx'),
    };
    expect((await loaded(three)).entries).toHaveLength(5);
    const four = { ...three, ...one('ext-apps', 'specification/2026-01-26/apps.mdx') };
    await expect(load(four).list).rejects.toMatchObject(failure(OVERVIEW));
    const two = { ...three, ...none('ext-skills') };
    const [first = '', ...more] = [
      'specification/2025-06-18/apps.mdx',
      'specification/2026-01-26/apps.mdx',
      'specification/draft/apps.mdx',
    ];
    await expect(load({ ...two, ...one('ext-apps', first, ...more) }).list).rejects.toMatchObject(
      failure(OVERVIEW),
    );
  });

  it.each<[string, string, FakePage]>([
    ['an empty overview', OVERVIEW, markdown('')],
    ['an error page for an overview', OVERVIEW, markdown('<!DOCTYPE html><title>Error</title>')],
    ['no overview', OVERVIEW, { status: 404 }],
    [
      'an overview whose tables have another column in place of the stage',
      OVERVIEW,
      markdown(replaced(PAGE, '| Stage ', '| Phase ')),
    ],
    [
      'an overview whose tables link no extension',
      OVERVIEW,
      markdown(PAGE.replace(/^\| \[([^\]]+)\]\([^)]+\)/gm, '| $1')),
    ],
    ['a repository that is gone', extensionTree('ext-events'), { status: 404 }],
    ['an empty list of files', extensionTree('ext-events'), json('')],
    ['a file without a title that is gone', DPOP, { status: 404 }],
    [
      'a list cut short on its way',
      extensionTree('ext-apps'),
      {
        fails: unreachable(extensionTree('ext-apps')),
      },
    ],
  ])('fails: %s', async (_, url, page) => {
    await expect(load({ [url]: page }).list).rejects.toMatchObject(failure(url));
  });

  it('fails when GitHub cut a list of files short', async () => {
    const url = extensionTree('ext-apps');
    const answer = replaced(
      fixtureText('mcp/lists/ext-apps-tree.json'),
      '"truncated":false',
      '"truncated":true',
    );
    await expect(load({ [url]: json(answer) }).list).rejects.toMatchObject(failure(url));
  });
});

it("passes the caller's own error on when the call is cancelled", async () => {
  const cancelled = new Error('The caller left.');
  const { io } = fakeHosts(extensions(), AbortSignal.abort(cancelled));
  await expect(mcpAdapter.loadList('mcp-extensions', undefined, io)).rejects.toBe(cancelled);
});
