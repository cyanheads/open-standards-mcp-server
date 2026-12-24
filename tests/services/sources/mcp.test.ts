/**
 * @fileoverview The text of a version of the Model Context Protocol: its pages and types as one document, a part of it, and the text at another commit. How a page is divided is in `shared/markdown-reader.test.ts`.
 * @module tests/services/sources/mcp
 */

import { describe, expect, it } from 'vitest';
import type { CatalogEntry, DocumentVersion, Locator } from '../../../src/domain/model.js';
import { mcpAdapter } from '../../../src/services/sources/mcp.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureText } from '../../helpers/fixtures.js';
import { markdownWords, sectionWords } from '../../helpers/markdown-words.js';
import {
  commits,
  excerpt,
  json,
  MAIN,
  MCP,
  markdown,
  raw,
  tree,
} from '../../helpers/mcp-repository.js';
import { documentFrom, mcpEntry, outline, readFrom } from './mcp/mcp-world.js';

const SITE = 'https://modelcontextprotocol.io/specification/';
const BLOB = `https://github.com/${MCP}/blob/`;
/** A commit that the list doesn't have. */
const EARLIER = '923c22ee00000000000000000000000000000000';
const HELD = { readAt: '2026-12-23T00:00:00.000Z' };

const failure = (url: string) => ({ code: -32000, data: { reason: 'source_unavailable', url } });
const at = (version: string, isLatest = false): DocumentVersion => ({
  version,
  isLatest,
  url: `${BLOB}${version}/docs`,
});

/** The pages of 2026-07-28 that have an excerpt. */
const pagesAt = (commit: string): Record<string, FakePage> =>
  Object.fromEntries([
    ...['index', 'changelog', 'basic/index', 'server/discover'].map((name) => [
      raw(`docs/specification/2026-07-28/${name}.mdx`, commit),
      excerpt(`specification/2026-07-28/${name}.mdx`),
    ]),
    [raw('schema/2026-07-28/schema.ts', commit), excerpt('schema/2026-07-28.txt')],
  ]);

/** 2026-07-28 with those pages alone. */
async function current(): Promise<CatalogEntry> {
  const entry = await mcpEntry('MCP-2026-07-28');
  const held = new Set(['index', 'changelog', 'basic', 'server/discover', 'schema']);
  const pages = entry.pages?.filter(({ id }) => held.has(id));
  expect(pages).toHaveLength(5);
  return { ...entry, ...(pages && { pages }) };
}

const CONVENTION =
  'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14 [RFC2119] [RFC8174] when, and only when, they appear in all capitals, as shown here.';

describe('a version of the protocol', () => {
  it('is its pages in the order of the site, and its types', async () => {
    const { result, requests } = readFrom(pagesAt(MAIN), { entry: await current() });
    const read = await result;
    if (read.state !== 'read') throw new Error(`The read ended as ${read.state}.`);
    const { sections, ...rest } = read.document;
    expect(rest).toEqual({
      entryId: 'MCP-2026-07-28',
      version: MAIN,
      isLatest: true,
      partial: false,
      stamp: { readAt: READ_AT, etag: `"${MAIN}"` },
      convention: { quote: CONVENTION, url: `${SITE}2026-07-28`, caseRule: 'upper' },
    });
    expect(new Set(requests.map(({ url }) => url))).toEqual(new Set(Object.keys(pagesAt(MAIN))));
    expect(requests).toHaveLength(5);
    expect(outline(sections)).toEqual([
      ['index', '', 'Specification', 1],
      ['index#overview', '1', 'Overview', 2],
      ['index#key-details', '2', 'Key Details', 2],
      ['index#base-protocol', '2.1', 'Base Protocol', 3],
      ['index#features', '2.2', 'Features', 3],
      ['index#additional-utilities', '2.3', 'Additional Utilities', 3],
      ['index#extensions', '2.4', 'Extensions', 3],
      ['index#security-and-trust-&-safety', '3', 'Security and Trust & Safety', 2],
      ['index#key-principles', '3.1', 'Key Principles', 3],
      ['index#implementation-guidelines', '3.2', 'Implementation Guidelines', 3],
      ['index#learn-more', '4', 'Learn More', 2],
      ['changelog', '', 'Key Changes', 1],
      ['changelog#major-changes', '1', 'Major changes', 2],
      ['changelog#minor-changes', '2', 'Minor changes', 2],
      ['changelog#deprecated', '3', 'Deprecated', 2],
      ['changelog#other-schema-changes', '4', 'Other schema changes', 2],
      ['changelog#governance-and-process-updates', '5', 'Governance and process updates', 2],
      ['changelog#process-changes', '6', 'Process changes', 2],
      ['changelog#full-changelog', '7', 'Full changelog', 2],
      ['basic', '', 'Overview', 1],
      ['basic#messages', '1', 'Messages', 2],
      ['basic#requests', '1.1', 'Requests', 3],
      ['basic#responses', '1.2', 'Responses', 3],
      ['basic#result-responses', '1.2.1', 'Result Responses', 4],
      ['basic#resulttype', '1.2.1.1', 'ResultType', 5],
      ['basic#json-schema-usage', '2', 'JSON Schema Usage', 2],
      ['basic#schema-dialect', '2.1', 'Schema Dialect', 3],
      ['basic#example-usage', '2.2', 'Example Usage', 3],
      ['basic#default-dialect-2020-12-', '2.2.1', 'Default dialect (2020-12):', 4],
      ['basic#$ref-resolution', '2.3', '$ref Resolution', 3],
      ['server/discover', '', 'Discovery', 1],
      ['server/discover#request', '1', 'Request', 2],
      ['server/discover#response', '2', 'Response', 2],
      ['server/discover#when-to-call', '3', 'When to Call', 2],
      ['server/discover#data-types', '4', 'Data Types', 2],
      ['server/discover#discoverresult', '4.1', 'DiscoverResult', 3],
      ['schema', '', 'Schema Reference', 1],
      ['schema#common-types', '', 'Common Types', 2],
      ['schema#jsonvalue', '', 'JSONValue', 3],
      ['schema#jsonobject', '', 'JSONObject', 3],
      ['schema#jsonarray', '', 'JSONArray', 3],
      ['schema#json-rpc', '', 'JSON-RPC', 2],
      ['schema#jsonrpcmessage', '', 'JSONRPCMessage', 3],
      ['schema#latest_protocol_version', '', 'LATEST_PROTOCOL_VERSION', 2],
      ['schema#jsonrpc_version', '', 'JSONRPC_VERSION', 2],
      ['schema#tools/call', '', 'tools/call', 2],
      ['schema#calltoolresult', '', 'CallToolResult', 3],
    ]);
  });

  it('leads to the pages of the site, and marks the changelog alone as changes', async () => {
    const { sections } = await documentFrom(pagesAt(MAIN), { entry: await current() });
    const place = (id: string) => {
      const found = sections.find((section) => section.id === id);
      return [found?.url, found?.anchor, found?.role];
    };
    const page = `${SITE}2026-07-28`;
    expect(place('index')).toEqual([page, undefined, 'body']);
    expect(place('index#overview')).toEqual([`${page}#overview`, 'overview', 'body']);
    expect(place('basic')).toEqual([`${page}/basic`, undefined, 'body']);
    expect(place('basic#default-dialect-2020-12-')).toEqual([
      `${page}/basic#default-dialect-2020-12-`,
      'default-dialect-2020-12-',
      'body',
    ]);
    // The site has no anchor on an h5, so the link is that of the section around it.
    expect(place('basic#resulttype')).toEqual([
      `${page}/basic#result-responses`,
      undefined,
      'body',
    ]);
    expect(place('schema#calltoolresult')).toEqual([
      `${page}/schema#calltoolresult`,
      'calltoolresult',
      'body',
    ]);
    expect(place('schema#jsonrpc_version')).toEqual([`${page}/schema`, undefined, 'body']);
    expect(place('changelog#deprecated')).toEqual([
      `${page}/changelog#deprecated`,
      'deprecated',
      'changes',
    ]);
    expect(
      sections.filter(({ role }) => role === 'changes').every(({ id }) => /^changelog/.test(id)),
    ).toBe(true);
    expect(sections.filter(({ role }) => role === 'changes')).toHaveLength(8);
  });

  it('has every word of its pages, in order', async () => {
    const { sections } = await documentFrom(pagesAt(MAIN), { entry: await current() });
    for (const [id, file] of [
      ['index', 'index'],
      ['changelog', 'changelog'],
      ['basic', 'basic/index'],
      ['server/discover', 'server/discover'],
    ] as const) {
      const page = sections.filter((section) => section.id.split('#')[0] === id);
      const words = markdownWords(fixtureText(`mcp/specification/2026-07-28/${file}.mdx`));
      expect(words.length).toBeGreaterThan(300);
      expect(sectionWords(page, true)).toEqual(words);
    }
  });

  it('is unchanged at the commit that is held, without a request', async () => {
    const have = { ...HELD, etag: `"${MAIN}"` };
    const { result, requests } = readFrom({}, { entry: await current(), have });
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([]);
  });

  it('is read again, without validators, when another commit is held', async () => {
    const have = { ...HELD, etag: `"${EARLIER}"` };
    const { result, requests } = readFrom(pagesAt(MAIN), { entry: await current(), have });
    expect(await result).toMatchObject({ state: 'read' });
    expect(requests.filter(({ ifNoneMatch }) => ifNoneMatch)).toEqual([]);
    expect(requests).toHaveLength(5);
  });

  it('of before the site had a page of types links them on GitHub', async () => {
    const entry = await mcpEntry('MCP-2024-11-05');
    const held = new Set(['index', 'basic/messages', 'schema']);
    const pages = entry.pages?.filter(({ id }) => held.has(id)) ?? [];
    const { convention, sections } = await documentFrom(
      {
        [raw('docs/specification/2024-11-05/index.mdx')]: excerpt(
          'specification/2024-11-05/index.mdx',
        ),
        [raw('docs/specification/2024-11-05/basic/messages.mdx')]: excerpt(
          'specification/2024-11-05/basic/messages.mdx',
        ),
        [raw('schema/2024-11-05/schema.ts')]: excerpt('schema/2024-11-05.txt'),
      },
      { entry: { ...entry, pages } },
    );
    expect(convention).toEqual({
      quote: CONVENTION,
      url: `${SITE}2024-11-05`,
      caseRule: 'upper',
    });
    const types = `${BLOB}${MAIN}/schema/2024-11-05/schema.ts`;
    const page = `${SITE}2024-11-05/basic/messages`;
    expect(
      sections
        .filter(({ id }) => !id.startsWith('index'))
        .map(({ anchor, heading, id, level, number, url }) => [
          id,
          number,
          heading,
          level,
          anchor,
          url,
        ]),
    ).toEqual([
      ['basic/messages', undefined, 'Messages', 1, undefined, page],
      ['basic/messages#requests', undefined, 'Requests', 2, 'requests', `${page}#requests`],
      ['basic/messages#responses', undefined, 'Responses', 2, 'responses', `${page}#responses`],
      [
        'basic/messages#notifications',
        undefined,
        'Notifications',
        2,
        'notifications',
        `${page}#notifications`,
      ],
      ['schema', undefined, 'Schema Reference', 1, undefined, types],
      ['schema#jsonrpcmessage', undefined, 'JSONRPCMessage', 2, undefined, types],
      ['schema#latest_protocol_version', undefined, 'LATEST_PROTOCOL_VERSION', 2, undefined, types],
      ['schema#jsonrpc_version', undefined, 'JSONRPC_VERSION', 2, undefined, types],
      ['schema#progresstoken', undefined, 'ProgressToken', 2, undefined, types],
      ['schema#cursor', undefined, 'Cursor', 2, undefined, types],
    ]);
  });
});

it('leads to the page of types from 2025-06-18 on', async () => {
  // The first page of another version stands in for its own, of which nothing is asserted.
  const { sections } = await documentFrom(
    {
      [raw('docs/specification/2025-06-18/index.mdx')]: excerpt(
        'specification/2024-11-05/index.mdx',
      ),
      [raw('schema/2025-06-18/schema.ts')]: excerpt('schema/2025-06-18.txt'),
    },
    {
      entry: await mcpEntry('MCP-2025-06-18'),
      addresses: [{ kind: 'anchor', value: 'schema#jsonrpcmessage' }],
    },
  );
  expect(sections.find(({ id }) => id === 'schema#jsonrpcmessage')).toMatchObject({
    anchor: 'jsonrpcmessage',
    url: `${SITE}2025-06-18/schema#jsonrpcmessage`,
  });
});

describe('some pages of a version', () => {
  const [index, changelog, basic, discover, types] = Object.keys(pagesAt(MAIN));
  const text = (value: string): Locator => ({ kind: 'text', value });

  // The entry has all 31 pages, and a request for one without an excerpt fails the test.
  it.each<[string, Locator[], (string | undefined)[], string[]]>([
    ['by its id', [text('server/discover')], [index, discover], ['index', 'server/discover']],
    ['by the last part of it', [text('Discover')], [index, discover], ['index', 'server/discover']],
    [
      'by a section on it',
      [{ kind: 'anchor', value: 'server/discover#request' }],
      [index, discover],
      ['index', 'server/discover'],
    ],
    [
      'by the name it had',
      [text('basic/utilities/ping')],
      [index, changelog],
      ['index', 'changelog'],
    ],
    ['by its folder', [text('/basic/')], [index, basic], ['index', 'basic']],
    [
      'by a type',
      [{ kind: 'anchor', value: 'schema#calltoolresult' }],
      [index, types],
      ['index', 'schema'],
    ],
    ['the first by itself', [text('index')], [index], ['index']],
    [
      'two of them, in the order of the site',
      [text('server/discover'), text('basic')],
      [index, basic, discover],
      ['index', 'basic', 'server/discover'],
    ],
  ])('are read with the first one: %s', async (_, addresses, urls, ids) => {
    const entry = await mcpEntry('MCP-2026-07-28');
    const { result, requests } = readFrom(pagesAt(MAIN), { entry, addresses });
    const read = await result;
    if (read.state !== 'read') throw new Error(`The read ended as ${read.state}.`);
    const { convention, partial, sections } = read.document;
    expect(new Set(requests.map(({ url }) => url))).toEqual(new Set(urls));
    expect(requests).toHaveLength(urls.length);
    expect(sections.filter(({ level }) => level === 1).map(({ id }) => id)).toEqual(ids);
    expect(partial).toBe(true);
    expect(convention?.quote).toBe(CONVENTION);
  });

  it.each<[string, Locator[]]>([
    ['a section that no page is named for', [{ kind: 'anchor', value: 'tool-names' }]],
    ['a number, which starts again on each page', [{ kind: 'number', value: '1.2' }]],
    ['a page that does not exist', [text('server/nowhere')]],
    ['one page, and a section of any', [text('server/discover'), text('Tool Names')]],
    ['nothing', []],
  ])('are all pages for %s', async (_, addresses) => {
    const { result, requests } = readFrom(pagesAt(MAIN), { entry: await current(), addresses });
    expect(await result).toMatchObject({ state: 'read', document: { partial: false } });
    expect(requests).toHaveLength(5);
  });
});

describe('a page that fails', () => {
  const page = raw('docs/specification/2026-07-28/server/discover.mdx');
  const addresses: Locator[] = [{ kind: 'text', value: 'server/discover' }];

  it.each<[string, FakePage]>([
    ['is not there', { ...markdown('404: Not Found'), status: 404 }],
    ['is empty', markdown('')],
    ['is cut short on its way', { fails: unreachable(page) }],
    ['is refused', { status: 429 }],
  ])('fails the read when it %s', async (_, answer) => {
    const pages = { ...pagesAt(MAIN), [page]: answer };
    const { result } = readFrom(pages, { entry: await current(), addresses });
    await expect(result).rejects.toMatchObject({
      code: -32000,
      data: { reason: 'source_unavailable' },
    });
  });

  // Correct: the read fails as `source_unavailable`, since every page of a version has a title.
  it('fails the read when it is an error page with status 200', async () => {
    const error = '<!DOCTYPE html>\n<title>Error</title>\n<p>We had a problem. Try again.</p>\n';
    const pages = { ...pagesAt(MAIN), [page]: markdown(error) };
    const { result } = readFrom(pages, { entry: await current(), addresses });
    await expect(result).rejects.toMatchObject({ data: { reason: 'source_unavailable' } });
  });

  it('is too large with more than 2 MB', async () => {
    const pages = { ...pagesAt(MAIN), [page]: markdown('a'.repeat(2 * 1024 * 1024 + 1)) };
    const { result } = readFrom(pages, { entry: await current(), addresses });
    expect(await result).toEqual({ state: 'unreadable', why: 'too_large' });
  });

  it('is not one that the read left out', async () => {
    const pages = { ...pagesAt(MAIN), [page]: { status: 404 } };
    const only: Locator[] = [{ kind: 'text', value: 'changelog' }];
    const { result } = readFrom(pages, { entry: await current(), addresses: only });
    expect(await result).toMatchObject({ state: 'read' });
  });

  it("passes the caller's own error on when the call is cancelled", async () => {
    const cancelled = new Error('The caller left.');
    const { io } = fakeHosts(pagesAt(MAIN), AbortSignal.abort(cancelled));
    await expect(mcpAdapter.read?.({ entry: await current() }, io)).rejects.toBe(cancelled);
  });
});

/** The navigation with only these pages of 2026-07-28. */
function menuWith(pages: string[]): FakePage {
  const menu = JSON.parse(fixtureText('mcp/lists/docs.json'));
  const tab = menu.navigation.tabs.find((each: { tab: string }) => each.tab === 'Specification');
  tab.versions[0].pages = pages.map((page) => `specification/2026-07-28/${page}`);
  return json(JSON.stringify(menu));
}

describe('the text at another commit', () => {
  const menu = raw('docs/docs.json', EARLIER);
  const blob = `${BLOB}${EARLIER}/docs/specification/2026-07-28/`;

  it('has the pages that commit lists, and leads to GitHub at that commit', async () => {
    const pages = { ...pagesAt(EARLIER), [menu]: menuWith(['index', 'server/discover']) };
    const { result, requests } = readFrom(pages, {
      entry: await mcpEntry('MCP-2026-07-28'),
      version: at(EARLIER),
    });
    const read = await result;
    if (read.state !== 'read') throw new Error(`The read ended as ${read.state}.`);
    const { sections, ...rest } = read.document;
    expect(rest).toMatchObject({
      entryId: 'MCP-2026-07-28',
      version: EARLIER,
      isLatest: false,
      partial: false,
      stamp: { readAt: READ_AT, etag: `"${EARLIER}"` },
      convention: { quote: CONVENTION, url: `${blob}index.mdx` },
    });
    expect(requests[0]).toEqual({ url: menu });
    expect(new Set(requests.slice(1).map(({ url }) => url))).toEqual(
      new Set([
        raw('docs/specification/2026-07-28/index.mdx', EARLIER),
        raw('docs/specification/2026-07-28/server/discover.mdx', EARLIER),
        raw('schema/2026-07-28/schema.ts', EARLIER),
      ]),
    );
    expect(requests).toHaveLength(4);
    const urls = new Map(sections.map(({ id, url }) => [id, url]));
    expect(urls.get('server/discover')).toBe(`${blob}server/discover.mdx`);
    expect(urls.get('server/discover#request')).toBe(`${blob}server/discover.mdx#request`);
    // GitHub shows a file of types as code, without an anchor for a type.
    expect(sections.find(({ id }) => id === 'schema#calltoolresult')).toMatchObject({
      url: `${BLOB}${EARLIER}/schema/2026-07-28/schema.ts`,
    });
    expect(sections.find(({ id }) => id === 'schema#calltoolresult')).not.toHaveProperty('anchor');
  });

  it('leads to the anchors that GitHub gives', async () => {
    const pages = { ...pagesAt(EARLIER), [menu]: menuWith(['index']) };
    const { sections } = await documentFrom(pages, {
      entry: await current(),
      version: at(EARLIER),
    });
    const section = sections.find(({ id }) => id === 'index#security-and-trust-&-safety');
    expect(section?.heading).toBe('Security and Trust & Safety');
    expect(section?.url).toBe(`${blob}index.mdx#security-and-trust--safety`);
  });

  it('is taken by a commit in capitals, and not by a part of one, a day, or a tag', async () => {
    const entry = await current();
    const pages = { ...pagesAt(EARLIER), [menu]: menuWith(['index']) };
    const { result } = readFrom(pages, { entry, version: at(EARLIER.toUpperCase()) });
    expect(await result).toMatchObject({ state: 'read', document: { version: EARLIER } });
    for (const name of [EARLIER.slice(0, 8), '2026-05-30', '2026-07-28-RC', 'main']) {
      const { result: none, requests } = readFrom({}, { entry, version: at(name) });
      expect(await none).toEqual({ state: 'no_such_version' });
      expect(requests).toEqual([]);
    }
  });

  it('is that of the site when it is the commit of the list', async () => {
    const version = at(MAIN, true);
    const document = await documentFrom(pagesAt(MAIN), { entry: await current(), version });
    expect(document).toMatchObject({ version: MAIN, isLatest: true });
    expect(document.sections[0]?.url).toBe(`${SITE}2026-07-28`);
  });

  it('is unchanged at the commit that is held, without a request', async () => {
    const have = { ...HELD, etag: `"${EARLIER}"` };
    const { result, requests } = readFrom(
      {},
      { entry: await current(), have, version: at(EARLIER) },
    );
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([]);
  });

  it('has the pages of its own version, and not those of the default', async () => {
    const folder = 'docs/specification/2024-11-05/';
    const pages = {
      [menu]: excerpt('lists/docs.json'),
      [raw(`${folder}index.mdx`, EARLIER)]: excerpt('specification/2024-11-05/index.mdx'),
      [raw(`${folder}basic/messages.mdx`, EARLIER)]: excerpt(
        'specification/2024-11-05/basic/messages.mdx',
      ),
    };
    const { result, requests } = readFrom(pages, {
      entry: await mcpEntry('MCP-2024-11-05'),
      version: at(EARLIER),
      addresses: [{ kind: 'text', value: 'messages' }],
    });
    expect(await result).toMatchObject({ state: 'read', document: { partial: true } });
    expect(requests).toHaveLength(3);
  });

  it('fails when the navigation of that commit is too large, and does not go by the folder', async () => {
    const { result, requests } = readFrom(
      { [menu]: json(`{}${' '.repeat(2 * 1024 * 1024)}`) },
      { entry: await current(), version: at(EARLIER) },
    );
    await expect(result).rejects.toMatchObject(failure(menu));
    expect(requests).toEqual([{ url: menu }]);
  });

  it('is none when that commit does not list the version', async () => {
    const earlier = JSON.parse(fixtureText('mcp/lists/docs.json'));
    earlier.navigation.tabs[1].versions.shift();
    const { result } = readFrom(
      { [menu]: json(JSON.stringify(earlier)) },
      { entry: await current(), version: at(EARLIER) },
    );
    expect(await result).toEqual({ state: 'no_such_version' });
  });

  it('fails when that commit lists a page that is not there', async () => {
    const page = raw('docs/specification/2026-07-28/server/tools.mdx', EARLIER);
    const { result } = readFrom(
      { ...pagesAt(EARLIER), [menu]: menuWith(['index', 'server/tools']), [page]: { status: 404 } },
      { entry: await current(), version: at(EARLIER) },
    );
    await expect(result).rejects.toMatchObject(failure(page));
  });
});

/** GitHub's list of files, in its order: by path. */
const filesAt = (commit: string, paths: string[]): FakePage => {
  const [file] = JSON.parse(fixtureText('mcp/lists/ext-auth-tree.json')).tree.filter(
    ({ type }: { type: string }) => type === 'blob',
  );
  return json(
    JSON.stringify({
      sha: commit,
      url: `https://api.github.com/repos/${MCP}/git/trees/${commit}`,
      tree: paths.toSorted().map((path) => ({ ...file, path })),
      truncated: false,
    }),
  );
};

describe('the text at a commit from before the site listed its versions', () => {
  const menu = raw('docs/docs.json', EARLIER);
  const files = tree(MCP, EARLIER);
  const folder = 'docs/specification/2024-11-05/';
  const textAt = (path: string, name: string) => ({
    [raw(folder + path, EARLIER)]: excerpt(`specification/2024-11-05/${name}`),
  });
  const types = {
    [raw('schema/2024-11-05/schema.ts', EARLIER)]: excerpt('schema/2024-11-05.txt'),
  };
  /** The first weeks named the page of a folder `_index.md`. */
  const PATHS = [
    'README.md',
    'docs/specification/2025-03-26/_index.md',
    `${folder}_index.md`,
    `${folder}basic/messages.md`,
    `${folder}server/_index.md`,
    `${folder}server/resource-picker.png`,
    `${folder}a_new.md`,
    // Made from the file of types, which is read in its place.
    `${folder}schema.mdx`,
    'schema/2024-11-05/schema.json',
    'schema/2024-11-05/schema.ts',
    'schema/2025-03-26/schema.ts',
  ];
  const pages = {
    ...textAt('_index.md', 'index.mdx'),
    ...textAt('basic/messages.md', 'basic/messages.mdx'),
    ...textAt('server/_index.md', 'basic/messages.mdx'),
    ...textAt('a_new.md', 'basic/messages.mdx'),
    ...types,
  };

  it.each<[string, FakePage]>([
    ['no navigation', { status: 404 }],
    ['a navigation without versions', json('{"navigation":{"tabs":[{"tab":"Specification"}]}}')],
    ['a navigation without tabs', json('{"navigation":{"pages":["introduction"]}}')],
  ])('has the files of the folder: %s', async (_, navigation) => {
    const { result, requests } = readFrom(
      { [menu]: navigation, [files]: filesAt(EARLIER, PATHS), ...pages },
      { entry: await mcpEntry('MCP-2024-11-05'), version: at(EARLIER) },
    );
    const read = await result;
    if (read.state !== 'read') throw new Error(`The read ended as ${read.state}.`);
    expect(requests.slice(0, 2)).toEqual([{ url: menu }, { url: files }]);
    expect(new Set(requests.slice(2).map(({ url }) => url))).toEqual(new Set(Object.keys(pages)));
    expect(requests).toHaveLength(7);
    const { convention, partial, sections } = read.document;
    // In the order the site has now, and a page it no longer has comes last.
    expect(sections.filter(({ level }) => level === 1).map(({ id, url }) => [id, url])).toEqual([
      ['index', `${BLOB}${EARLIER}/${folder}_index.md`],
      ['basic/messages', `${BLOB}${EARLIER}/${folder}basic/messages.md`],
      ['server', `${BLOB}${EARLIER}/${folder}server/_index.md`],
      ['schema', `${BLOB}${EARLIER}/schema/2024-11-05/schema.ts`],
      ['a_new', `${BLOB}${EARLIER}/${folder}a_new.md`],
    ]);
    expect(partial).toBe(false);
    expect(convention?.quote).toBe(CONVENTION);
  });

  it('is none when the folder has no first page', async () => {
    const { result } = readFrom(
      {
        [menu]: { status: 404 },
        [files]: filesAt(
          EARLIER,
          PATHS.filter((path) => path !== `${folder}_index.md`),
        ),
      },
      { entry: await mcpEntry('MCP-2024-11-05'), version: at(EARLIER) },
    );
    expect(await result).toEqual({ state: 'no_such_version' });
  });

  it.each([404, 422])('is none at a commit that GitHub does not know: %i', async (status) => {
    const { result, requests } = readFrom(
      { [menu]: { status: 404 }, [files]: { status } },
      { entry: await mcpEntry('MCP-2024-11-05'), version: at(EARLIER) },
    );
    expect(await result).toEqual({ state: 'no_such_version' });
    expect(requests).toEqual([{ url: menu }, { url: files }]);
  });

  it('fails when its list of files can not be read', async () => {
    const { result } = readFrom(
      { [menu]: { status: 404 }, [files]: { status: 403 } },
      { entry: await mcpEntry('MCP-2024-11-05'), version: at(EARLIER) },
    );
    await expect(result).rejects.toMatchObject(failure(files));
  });
});

describe('the versions of an entry', () => {
  const ANSWER = fixtureText('github/commits.json');
  const FOLDER = 'docs/specification/2025-06-18';

  it('are the commits to the folder of a protocol version', async () => {
    const url = commits(FOLDER, 'per_page=100');
    const { io, requests } = fakeHosts({ [url]: json(ANSWER) });
    const found = await mcpAdapter.versions?.(await mcpEntry('MCP-2025-06-18'), io);
    // The commits are those of another repository, whose answer was at hand.
    expect(found?.map(({ isLatest, published }) => [published, isLatest])).toEqual([
      ['2024-10-13', true],
      ['2017-05-08', false],
      ['2017-04-07', false],
    ]);
    const sha = '76b8bae5ddf58550c02bf3fdae5e5a8c28b16e14';
    expect(found?.[0]).toMatchObject({
      url: `${BLOB}${sha}/${FOLDER}/index.mdx`,
      textUrl: raw(`${FOLDER}/index.mdx`, sha),
    });
    expect(requests).toEqual([{ url }]);
  });

  it.each([
    ['MCP-TASKS-2026-07-28', 'modelcontextprotocol/ext-tasks', 'specification/2026-07-28/tasks.md'],
    ['SEP-1686', MCP, 'docs/seps/1686-tasks.mdx'],
  ])('are the commits to the file of %s', async (id, repo, path) => {
    const url = commits(path, 'per_page=100', repo);
    const { io, requests } = fakeHosts({ [url]: json(ANSWER) });
    expect(await mcpAdapter.versions?.(await mcpEntry(id), io)).toHaveLength(3);
    expect(requests).toEqual([{ url }]);
  });

  it('are the last commit of a day, or none before the first', async () => {
    const entry = await mcpEntry('MCP-2025-06-18');
    const url = commits(FOLDER, 'per_page=1&until=2025-06-18T23%3A59%3A59Z');
    const [, second] = JSON.parse(ANSWER);
    const { io, requests } = fakeHosts({ [url]: json(JSON.stringify([second])) });
    expect(await mcpAdapter.versionAt?.(entry, '2025-06-18', io)).toEqual({
      version: 'e36712bcabc84f0d3977d684b17590f2d6f35fcb',
      published: '2017-05-08',
      isLatest: false,
      url: `${BLOB}e36712bcabc84f0d3977d684b17590f2d6f35fcb/${FOLDER}/index.mdx`,
      textUrl: raw(`${FOLDER}/index.mdx`, 'e36712bcabc84f0d3977d684b17590f2d6f35fcb'),
    });
    expect(requests).toEqual([{ url }]);
    const { io: before } = fakeHosts({
      [commits(FOLDER, 'per_page=1&until=2024-01-01T23%3A59%3A59Z')]: json('[]'),
    });
    expect(await mcpAdapter.versionAt?.(entry, '2024-01-01', before)).toBeUndefined();
  });

  it('are the text of the list today, with its links to the site', async () => {
    const entry = await current();
    const { io, requests } = fakeHosts({});
    // The end of a year that has begun is ahead of the clock.
    const version = await mcpAdapter.versionAt?.(entry, '9999-12-31', io);
    if (!version) throw new Error('No version was in force.');
    expect(version).toMatchObject({ version: MAIN, isLatest: true, published: '2026-07-28' });
    expect(requests).toEqual([]);
    const read = await documentFrom(pagesAt(MAIN), { entry, version });
    expect(read).toEqual(await documentFrom(pagesAt(MAIN), { entry }));
    expect(read.sections[0]?.url).toBe(`${SITE}2026-07-28`);
  });
});

it('has no text for an entry without an address for it', async () => {
  const { textUrl: _, ...entry } = await current();
  expect(await readFrom({}, { entry }).result).toEqual({ state: 'unreadable', why: 'no_text' });
});
