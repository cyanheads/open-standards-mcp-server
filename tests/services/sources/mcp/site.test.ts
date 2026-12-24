/**
 * @fileoverview The list `mcp`: the versions of the protocol and the proposals, read from the site's navigation and its index of proposals as they were on 2026-12-23.
 * @module tests/services/sources/mcp/site
 */

import { describe, expect, it } from 'vitest';
import { currencyOf } from '../../../../src/domain/currency.js';
import { mcpAdapter } from '../../../../src/services/sources/mcp.js';
import type { ListedEntry } from '../../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import {
  head,
  headAnswer,
  json,
  MAIN,
  markdown,
  NAVIGATION,
  PROPOSALS,
  raw,
  site,
} from '../../../helpers/mcp-repository.js';
import { replaced } from '../../../helpers/nist-site.js';

const SITE = 'https://modelcontextprotocol.io/';
const INDEX = fixtureText('mcp/lists/seps-index.mdx');
const MENU = fixtureText('mcp/lists/docs.json');

function load(changed: Record<string, FakePage> = {}, have?: string) {
  const { io, requests } = fakeHosts({ ...site(), ...changed });
  const stamp = have === undefined ? undefined : { etag: have, readAt: '2026-12-23T00:00:00.000Z' };
  return { list: mcpAdapter.loadList('mcp', stamp, io), requests };
}
async function entriesOf(changed?: Record<string, FakePage>): Promise<ListedEntry[]> {
  const list = await load(changed).list;
  if (list.state !== 'loaded') throw new Error(`The list is ${list.state}.`);
  return list.entries;
}
/** With another navigation, or another index of proposals. */
const withMenu = (body: string) => ({ [NAVIGATION]: json(body) });
const withIndex = (body: string) => ({ [PROPOSALS]: markdown(body) });
const isVersion = ({ id }: ListedEntry) => id.startsWith('MCP-');
const entry = async (id: string, changed?: Record<string, FakePage>) => {
  const found = (await entriesOf(changed)).filter((each) => each.id === id);
  if (found.length !== 1) throw new Error(`${found.length} entries have the id ${id}.`);
  return found[0];
};
/** Whether each entry stands, by the rules of the catalog. */
async function standing(changed?: Record<string, FakePage>) {
  const entries = await entriesOf(changed);
  const byId = new Map(entries.map((each) => [each.id, each]));
  return new Map(entries.map((each) => [each.id, currencyOf(each, (id) => byId.get(id), READ_AT)]));
}

const failure = (url: string) => ({ code: -32000, data: { reason: 'source_unavailable', url } });

interface Menu {
  navigation: {
    tabs: { tab: string; versions?: { version: string; default?: boolean; pages: unknown[] }[] }[];
  };
}
/** The navigation with a change to the versions of its tab `Specification`. */
function menuWith(
  change: (versions: NonNullable<Menu['navigation']['tabs'][0]['versions']>) => void,
) {
  const menu = JSON.parse(MENU) as Menu;
  const versions = menu.navigation.tabs.find(({ tab }) => tab === 'Specification')?.versions;
  if (versions?.length !== 6) throw new Error('The tab does not have its six versions.');
  change(versions);
  return withMenu(JSON.stringify(menu));
}

/** The lines of the table of proposals. */
const ROWS = INDEX.match(/^\| \[SEP-.*\n/gm) ?? [];
const row = (number: number) => ROWS.find((line) => line.startsWith(`| [SEP-${number}]`)) ?? '';
/** The mark of a status, as the publisher sets it where it explains them all. */
function badge(status: string): string {
  const mark = new RegExp(`^\\| (<Badge [^>]*>${status}</Badge>) +\\| SEP`, 'm').exec(INDEX)?.[1];
  if (mark === undefined) throw new Error(`The page does not explain ${status}.`);
  return mark;
}
const FINAL = '<Badge color="green" shape="pill">Final</Badge>';

describe('how the list is read', () => {
  it('asks for the commit of main first, and then for two files at that commit', async () => {
    const { list, requests } = load();
    expect(await list).toMatchObject({
      state: 'loaded',
      stamp: {
        readAt: READ_AT,
        etag: `"${MAIN}"`,
        lastModified: 'Tue, 22 Dec 2026 03:10:08 GMT',
      },
    });
    expect(requests[0]).toEqual({ url: head() });
    expect(new Set(requests.slice(1).map(({ url }) => url))).toEqual(
      new Set([raw('docs/docs.json'), raw('docs/seps/index.mdx')]),
    );
    expect(requests).toHaveLength(3);
  });

  it('asks for nothing more when main is where it was', async () => {
    const { list, requests } = load({}, `"${MAIN}"`);
    expect(await list).toEqual({
      state: 'unchanged',
      stamp: { readAt: READ_AT, etag: `"${MAIN}"` },
    });
    expect(requests).toEqual([{ url: head(), ifNoneMatch: `"${MAIN}"` }]);
  });

  it('reads both files again when main has moved', async () => {
    const { list, requests } = load({}, '"00000000000000000000000000000000000000aa"');
    expect(await list).toMatchObject({ state: 'loaded' });
    expect(requests).toHaveLength(3);
  });

  it('holds six versions and 46 proposals, each once', async () => {
    const entries = await entriesOf();
    expect(entries.filter(isVersion)).toHaveLength(6);
    expect(new Set(entries.map(({ id }) => id)).size).toBe(52);
  });
});

/** The pages of 2026-07-28 in the order of the menu, and the names that some had before. */
const PAGES: [id: string, path: string, was?: string[]][] = [
  ['index', 'index'],
  ['changelog', 'changelog', ['basic/utilities/ping']],
  ['deprecated', 'deprecated'],
  ['architecture', 'architecture/index'],
  ['basic', 'basic/index'],
  ['basic/versioning', 'basic/versioning', ['basic/lifecycle']],
  ['basic/patterns', 'basic/patterns/index'],
  ['basic/patterns/mrtr', 'basic/patterns/mrtr'],
  ['basic/patterns/subscriptions', 'basic/patterns/subscriptions'],
  ['basic/patterns/cancellation', 'basic/patterns/cancellation', ['basic/utilities/cancellation']],
  ['basic/patterns/progress', 'basic/patterns/progress', ['basic/utilities/progress']],
  ['basic/transports', 'basic/transports/index'],
  ['basic/transports/stdio', 'basic/transports/stdio'],
  ['basic/transports/streamable-http', 'basic/transports/streamable-http'],
  ['basic/authorization', 'basic/authorization/index'],
  [
    'basic/authorization/authorization-server-discovery',
    'basic/authorization/authorization-server-discovery',
  ],
  ['basic/authorization/client-registration', 'basic/authorization/client-registration'],
  ['basic/authorization/security-considerations', 'basic/authorization/security-considerations'],
  ['client/roots', 'client/roots'],
  ['client/sampling', 'client/sampling'],
  ['client/elicitation', 'client/elicitation'],
  ['server', 'server/index'],
  ['server/discover', 'server/discover'],
  ['server/prompts', 'server/prompts'],
  ['server/resources', 'server/resources'],
  ['server/tools', 'server/tools'],
  ['server/utilities/caching', 'server/utilities/caching'],
  ['server/utilities/completion', 'server/utilities/completion'],
  ['server/utilities/logging', 'server/utilities/logging'],
  ['server/utilities/pagination', 'server/utilities/pagination'],
];

describe('the versions of the protocol', () => {
  it('have the one that the site shows first as the default, with all of its pages', async () => {
    expect(await entry('MCP-2026-07-28')).toEqual({
      id: 'MCP-2026-07-28',
      body: 'mcp',
      series: 'MCP',
      seriesDefault: true,
      title: 'Model Context Protocol 2026-07-28',
      aliases: ['MCP 2026-07-28', 'MCP spec 2026-07-28'],
      version: '2026-07-28',
      published: '2026-07-28',
      status: 'Current',
      newerInSeries: ['MCP-draft'],
      url: `${SITE}specification/2026-07-28`,
      textUrl: raw('docs/specification/2026-07-28/index.mdx'),
      indexable: true,
      pages: [
        ...PAGES.map(([id, path, was]) => ({
          id,
          path: `docs/specification/2026-07-28/${path}.mdx`,
          ...(was && { was }),
        })),
        { id: 'schema', path: 'schema/2026-07-28/schema.ts' },
      ],
    });
  });

  it('have an older one without a page of types, which are then its last page', async () => {
    const { pages = [], ...rest } = (await entry('MCP-2024-11-05')) ?? {};
    expect(rest).toEqual({
      id: 'MCP-2024-11-05',
      body: 'mcp',
      series: 'MCP',
      seriesDefault: false,
      title: 'Model Context Protocol 2024-11-05',
      aliases: ['MCP 2024-11-05', 'MCP spec 2024-11-05'],
      version: '2024-11-05',
      published: '2024-11-05',
      status: 'Final',
      editionInForce: 'MCP-2026-07-28',
      newerInSeries: ['MCP-2026-07-28'],
      url: `${SITE}specification/2024-11-05`,
      textUrl: raw('docs/specification/2024-11-05/index.mdx'),
      indexable: true,
    });
    expect(pages.map(({ id }) => id)).toEqual([
      'index',
      'architecture',
      'basic',
      'basic/lifecycle',
      'basic/messages',
      'basic/transports',
      'basic/utilities/cancellation',
      'basic/utilities/ping',
      'basic/utilities/progress',
      'client/roots',
      'client/sampling',
      'server',
      'server/prompts',
      'server/resources',
      'server/tools',
      'server/utilities/completion',
      'server/utilities/logging',
      'server/utilities/pagination',
      'schema',
    ]);
    expect(pages.at(-1)).toEqual({ id: 'schema', path: 'schema/2024-11-05/schema.ts' });
  });

  it('have the draft without a date, and not for the index', async () => {
    const { pages = [], ...rest } = (await entry('MCP-draft')) ?? {};
    expect(rest).toEqual({
      id: 'MCP-draft',
      body: 'mcp',
      series: 'MCP',
      seriesDefault: false,
      title: 'Model Context Protocol draft',
      aliases: ['MCP draft', 'MCP spec draft'],
      status: 'Draft',
      url: `${SITE}specification/draft`,
      textUrl: raw('docs/specification/draft/index.mdx'),
      indexable: false,
    });
    expect(pages).toHaveLength(31);
    expect(pages.filter(({ was }) => was)).toEqual([
      {
        id: 'changelog',
        path: 'docs/specification/draft/changelog.mdx',
        was: ['basic/utilities/ping'],
      },
      {
        id: 'basic/versioning',
        path: 'docs/specification/draft/basic/versioning.mdx',
        was: ['basic/lifecycle'],
      },
      {
        id: 'basic/patterns/cancellation',
        path: 'docs/specification/draft/basic/patterns/cancellation.mdx',
        was: ['basic/utilities/cancellation'],
      },
      {
        id: 'basic/patterns/progress',
        path: 'docs/specification/draft/basic/patterns/progress.mdx',
        was: ['basic/utilities/progress'],
      },
    ]);
  });

  it('stand as the publisher says', async () => {
    const all = await standing();
    const rows = [...all]
      .filter(([id]) => id.startsWith('MCP-'))
      .map(([id, { isCurrent, isDraft, newerInSeries, status, supersededBy }]) => [
        id,
        status,
        isCurrent,
        isDraft,
        newerInSeries.map(({ document, inForce = false }) => [document, inForce]),
        supersededBy,
      ]);
    const inForce = [['MCP-2026-07-28', true]];
    expect(rows).toEqual([
      ['MCP-2026-07-28', 'Current', true, false, [['MCP-draft', false]], []],
      ['MCP-2025-11-25', 'Final', false, false, inForce, []],
      ['MCP-2025-06-18', 'Final', false, false, inForce, []],
      ['MCP-2025-03-26', 'Final', false, false, inForce, []],
      ['MCP-2024-11-05', 'Final', false, false, inForce, []],
      ['MCP-draft', 'Draft', true, true, [], []],
    ]);
  });

  it('have no name from a page that went to another version', async () => {
    const redirect = {
      source: '/specification/2025-06-18/basic/utilities/tasks',
      destination: '/specification/2025-11-25/basic/lifecycle',
    };
    const menu = JSON.parse(MENU);
    const changed = withMenu(JSON.stringify({ ...menu, redirects: [redirect, ...menu.redirects] }));
    for (const id of ['MCP-2025-06-18', 'MCP-2025-11-25']) {
      const { pages = [] } = (await entry(id, changed)) ?? {};
      expect(pages.map((page) => page.id)).toContain('basic/lifecycle');
      expect(pages.filter(({ was }) => was)).toEqual([]);
    }
  });

  it('go by the mark of the default, and not by the label or the place', async () => {
    const changed = menuWith((versions) => {
      delete versions[0]?.default;
      if (versions[1]) versions[1].default = true;
      versions.reverse();
    });
    expect(await entry('MCP-2025-11-25', changed)).toMatchObject({
      status: 'Current',
      seriesDefault: true,
      newerInSeries: ['MCP-draft'],
    });
    expect(await entry('MCP-2026-07-28', changed)).toMatchObject({
      status: 'Final',
      seriesDefault: false,
      editionInForce: 'MCP-2025-11-25',
    });
  });

  it('are only the dated ones and the draft', async () => {
    const pages = ['specification/2027-01-26-RC/index'];
    const changed = menuWith((versions) => {
      versions.unshift({ version: 'Version 2027-01-26-RC', pages });
      versions.unshift({ version: 'Version 2027-01-26 (release candidate)', pages });
    });
    expect((await entriesOf(changed)).filter(isVersion).map(({ id }) => id)).toEqual([
      'MCP-2026-07-28',
      'MCP-2025-11-25',
      'MCP-2025-06-18',
      'MCP-2025-03-26',
      'MCP-2024-11-05',
      'MCP-draft',
    ]);
  });
});

/** The cells of a row, by another way than the reader's: cut at the bars, without marks. */
const cells = (line: string) =>
  line
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.replace(/<[^>]*>|`/g, '').trim());

describe('the proposals', () => {
  it('have the number, title, status, type, and day of every row', async () => {
    expect(ROWS).toHaveLength(46);
    const proposals = (await entriesOf()).filter((each) => !isVersion(each));
    expect(
      proposals.map(({ group, id, published, status, title, url }) => [
        `[${id}](${url.replace(SITE, '/')})`,
        title.replace(`${id}: `, ''),
        status,
        group,
        published,
      ]),
    ).toEqual(ROWS.map(cells));
  });

  it('are records once they are Final', async () => {
    expect(await entry('SEP-2106')).toEqual({
      id: 'SEP-2106',
      body: 'mcp',
      title: 'SEP-2106: Tools inputSchema & outputSchema Conform to JSON Schema 2020-12',
      aliases: ['SEP 2106', 'SEP2106', 'MCP SEP-2106'],
      group: 'Standards Track',
      published: '2026-01-06',
      status: 'Final',
      publisherNote:
        'This SEP has reached Final status and is preserved as a historical record of the design as accepted. Refer to the current specification and its changelog for authoritative requirements.',
      url: `${SITE}seps/2106-json-schema-2020-12`,
      textUrl: raw('docs/seps/2106-json-schema-2020-12.mdx'),
      indexable: false,
    });
  });

  it('take the name of the file from the link', async () => {
    expect(await entry('SEP-1034')).toMatchObject({
      url: `${SITE}seps/1034--support-default-values-for-all-primitive-types-in`,
      textUrl: raw('docs/seps/1034--support-default-values-for-all-primitive-types-in.mdx'),
    });
    expect((await entry('SEP-1024'))?.textUrl).toBe(
      raw('docs/seps/1024-mcp-client-security-requirements-for-local-server-.mdx'),
    );
  });

  // The page explains eight statuses and uses two.
  it.each([
    ['Draft', true, true],
    ['In-Review', true, true],
    ['Accepted', true, true],
    ['Final', false, false],
    ['Rejected', false, false],
    ['Withdrawn', false, false],
    ['Superseded', false, false],
    ['Dormant', false, false],
  ])('that are %s: current %s, draft %s', async (status, isCurrent, isDraft) => {
    const line = replaced(row(2663), FINAL, badge(status));
    const changed = withIndex(replaced(INDEX, row(2663), line));
    expect((await standing(changed)).get('SEP-2663')).toEqual({
      status,
      isCurrent,
      isDraft,
      supersededBy: [],
      updatedBy: [],
      newerInSeries: [],
      checkedAt: READ_AT,
    });
    expect((await entry('SEP-2663', changed))?.publisherNote !== undefined).toBe(
      status === 'Final',
    );
  });

  it('can lack a type and a day', async () => {
    const line = row(3415);
    const bare = line.replace('Extensions Track', '').replace('2026-10-05', '');
    expect(cells(bare)).toEqual([
      '[SEP-3415](/seps/3415-events-extension)',
      'Events Extension',
      'Final',
      '',
      '',
    ]);
    const found = await entry('SEP-3415', withIndex(replaced(INDEX, line, bare)));
    expect(found).toMatchObject({ title: 'SEP-3415: Events Extension', status: 'Final' });
    expect(found).not.toHaveProperty('group');
    expect(found).not.toHaveProperty('published');
  });

  it('keep the precision of their date', async () => {
    const line = replaced(row(3415), '2026-10-05', '2026-10');
    const changed = withIndex(replaced(INDEX, row(3415), line));
    expect((await entry('SEP-3415', changed))?.published).toBe('2026-10');
  });

  it('can have their columns in another order', async () => {
    const swap = (line: string) => line.replace(/^(\|[^|]*)(\|[^|]*)(\|[^|]*)/, '$1$3$2');
    const table = /^\| SEP {3}[\s\S]*?\n(?=\n)/m.exec(INDEX)?.[0] ?? '';
    const swapped = table.replace(/^.*$/gm, swap);
    expect(swapped).toMatch(/^\| SEP +\| Status +\| Title +\| Type/);
    expect(await entry('SEP-414', withIndex(replaced(INDEX, table, swapped)))).toMatchObject({
      title: 'SEP-414: Document OpenTelemetry Trace Context Propagation Conventions',
      status: 'Final',
      group: 'Standards Track',
    });
  });
});

describe('a list that is not whole', () => {
  const notAnEmptyList: [string, string, Record<string, FakePage>][] = [
    ['45 proposals', PROPOSALS, withIndex(replaced(INDEX, row(414), ''))],
    ['a table without rows', PROPOSALS, withIndex(replaced(INDEX, ROWS.join(''), ''))],
    ['no table', PROPOSALS, withIndex(INDEX.slice(0, INDEX.indexOf('| SEP  ')))],
    ['another heading', PROPOSALS, withIndex(replaced(INDEX, '## All SEPs', '## Everything'))],
    ['another column', PROPOSALS, withIndex(replaced(INDEX, '| Created    |', '| Opened     |'))],
    [
      'a row without a title',
      PROPOSALS,
      withIndex(replaced(INDEX, '| Tasks Extension ', '|                 ')),
    ],
    ['a row without a status', PROPOSALS, withIndex(INDEX.replace(FINAL, ''))],
    ['a row without a link', PROPOSALS, withIndex(INDEX.replace(/\[(SEP-932)\]\([^)]*\)/, '$1'))],
    [
      'a link to another site',
      PROPOSALS,
      withIndex(INDEX.replace('(/seps/932-', '(https://example.org/seps/932-')),
    ],
    ['an empty index', PROPOSALS, withIndex('')],
    ['an error page for an index', PROPOSALS, withIndex('<!DOCTYPE html><title>Error</title>')],
    ['no index', PROPOSALS, { [PROPOSALS]: { status: 404 } }],
    ['no navigation', NAVIGATION, { [NAVIGATION]: { status: 404 } }],
    ['an empty navigation', NAVIGATION, withMenu('')],
    ['a navigation that is cut off', NAVIGATION, withMenu(MENU.slice(0, 5000))],
    ['another record for a navigation', NAVIGATION, withMenu('{"message":"Not Found"}')],
    ['a navigation of 2 MB', NAVIGATION, withMenu(`${MENU}${' '.repeat(2 * 1024 * 1024)}`)],
    // The tab `Documentation` has six versions of the same names.
    [
      'no tab for the specification',
      NAVIGATION,
      withMenu(replaced(MENU, '"tab": "Specification"', '"tab": "Protocol"')),
    ],
    ['five versions', NAVIGATION, menuWith((versions) => void versions.pop())],
    [
      'no default',
      NAVIGATION,
      menuWith((versions) => {
        delete versions[0]?.default;
      }),
    ],
    [
      'two defaults',
      NAVIGATION,
      menuWith((versions) => {
        if (versions[1]) versions[1].default = true;
      }),
    ],
    [
      'a page of another version',
      NAVIGATION,
      menuWith((versions) => void versions[1]?.pages.push('specification/2025-06-18/basic/index')),
    ],
    [
      'a group without pages',
      NAVIGATION,
      menuWith((versions) => void versions[1]?.pages.push({ group: 'Utilities' })),
    ],
  ];
  it.each(notAnEmptyList)('fails: %s', async (_, url, changed) => {
    await expect(load(changed).list).rejects.toMatchObject(failure(url));
  });

  it.each([head(), NAVIGATION, PROPOSALS])('fails when %s is cut short on its way', async (url) => {
    await expect(load({ [url]: { fails: unreachable(url) } }).list).rejects.toMatchObject(
      failure(url),
    );
  });

  it('asks for no file when GitHub gives no commit', async () => {
    const { list, requests } = load({ [head()]: { ...headAnswer, status: 403 } });
    await expect(list).rejects.toMatchObject(failure(head()));
    expect(requests).toEqual([{ url: head() }]);
  });
});

it("passes the caller's own error on when the call is cancelled", async () => {
  const cancelled = new Error('The caller left.');
  const { io } = fakeHosts(site(), AbortSignal.abort(cancelled));
  await expect(mcpAdapter.loadList('mcp', undefined, io)).rejects.toBe(cancelled);
});

it('is told from the list of extensions by the ids it can have', () => {
  const [versions, extensions] = mcpAdapter.lists;
  const holds = (id: string) => [versions?.ids?.test(id), extensions?.ids?.test(id)];
  expect(['MCP', 'mcp-2025-11-25', 'MCP-draft', 'SEP-2663'].map(holds)).toEqual(
    Array(4).fill([true, false]),
  );
  expect(['MCP-TASKS', 'MCP-TASKS-2026-07-28', 'MCP-DPOP', 'MCP-AUTH'].map(holds)).toEqual(
    Array(4).fill([false, true]),
  );
  expect(['RFC9110', 'SEP-', 'MCP-'].map(holds)).toEqual(Array(3).fill([false, false]));
});

it('has no other list', async () => {
  const { io } = fakeHosts({});
  await expect(mcpAdapter.loadList('mcp-registry', undefined, io)).rejects.toThrow('mcp-registry');
});
