/**
 * @fileoverview What MCP itself says changed between two versions, from the changelog of each version after the older one.
 * @module tests/services/sources/mcp.changes
 */

import { describe, expect, it } from 'vitest';
import type { ParsedDocument } from '../../../src/domain/model.js';
import { mcpAdapter } from '../../../src/services/sources/mcp.js';
import { type FakePage, fakeHosts, READ_AT } from '../../helpers/fake-hosts.js';
import { fixtureText } from '../../helpers/fixtures.js';
import { excerpt, json, MAIN, markdown, NAVIGATION, raw } from '../../helpers/mcp-repository.js';
import { replaced } from '../../helpers/nist-site.js';

const SITE = 'https://modelcontextprotocol.io/specification/';
const COMPARE = 'https://github.com/modelcontextprotocol/specification/compare/';
const EARLIER = '923c22ee00000000000000000000000000000000';

const changelog = (version: string, commit = MAIN) =>
  raw(`docs/specification/${version}/changelog.mdx`, commit);
const logs = (commit = MAIN): Record<string, FakePage> => ({
  [raw('docs/docs.json', commit)]: excerpt('lists/docs.json'),
  ...Object.fromEntries(
    ['2025-03-26', '2025-06-18', '2025-11-25', '2026-07-28', 'draft'].map((version) => [
      changelog(version, commit),
      excerpt(`specification/${version}/changelog.mdx`),
    ]),
  ),
});
const document = (entryId: string, version = MAIN): ParsedDocument => ({
  entryId,
  version,
  isLatest: version === MAIN,
  sections: [],
  partial: false,
  stamp: { readAt: READ_AT },
});

function changes(older: string, newer: ParsedDocument, pages = logs(newer.version)) {
  const { io, requests } = fakeHosts(pages);
  const stated = mcpAdapter.statedChanges?.(document(older), newer, io);
  if (!stated) throw new Error('The source states no changes.');
  return { stated, requests };
}
const titles = async (older: string, newer: string) =>
  (await changes(older, document(newer)).stated).changes.map(({ title }) => title);

describe('the changes between two versions', () => {
  it('are the sections of the newer changelog, in its words', async () => {
    const { requests, stated } = changes('MCP-2024-11-05', document('MCP-2025-03-26'));
    const url = `${SITE}2025-03-26/changelog`;
    // Every item of the first list is written `1.`, and the page shows 1 to 4.
    expect(fixtureText('mcp/specification/2025-03-26/changelog.mdx').match(/^1\. /gm)).toHaveLength(
      4,
    );
    expect(await stated).toEqual({
      changes: [
        {
          title: '2025-03-26: Major changes',
          url: `${url}#major-changes`,
          text: [
            '1. Added a comprehensive authorization framework based on OAuth 2.1 (PR #133)',
            '2. Replaced the previous HTTP+SSE transport with a more flexible Streamable HTTP transport (PR #206)',
            '3. Added support for JSON-RPC batching (PR #228)',
            '4. Added comprehensive tool annotations for better describing tool behavior, like whether it is read-only or destructive (PR #185)',
          ].join('\n\n'),
        },
        {
          title: '2025-03-26: Other schema changes',
          url: `${url}#other-schema-changes`,
          text: [
            '- Added message field to ProgressNotification to provide descriptive status updates',
            '- Added support for audio data, joining the existing text and image content types',
            '- Added completions capability to explicitly indicate support for argument autocompletion suggestions',
            'See the updated schema for more details.',
          ].join('\n\n'),
        },
        {
          title: '2025-03-26: Full changelog',
          url: `${url}#full-changelog`,
          text: 'For a complete list of all changes that have been made since the last protocol revision, see GitHub.',
        },
      ],
      more: `${COMPARE}2024-11-05...2025-03-26`,
    });
    expect(requests).toEqual([{ url: NAVIGATION }, { url: changelog('2025-03-26') }]);
  });

  it('are those of every version between, oldest first', async () => {
    const { requests, stated } = changes('MCP-2025-03-26', document('MCP-2025-11-25'));
    const { changes: found, more } = await stated;
    expect(found.map(({ title }) => title)).toEqual([
      '2025-06-18: Major changes',
      '2025-06-18: Other schema changes',
      '2025-06-18: Full changelog',
      '2025-11-25: Major changes',
      '2025-11-25: Minor changes',
      '2025-11-25: Other schema changes',
      '2025-11-25: Governance and process updates',
      '2025-11-25: Full changelog',
    ]);
    expect(more).toBe(`${COMPARE}2025-06-18...2025-11-25`);
    expect(requests[0]).toEqual({ url: NAVIGATION });
    expect(new Set(requests.slice(1).map(({ url }) => url))).toEqual(
      new Set([changelog('2025-06-18'), changelog('2025-11-25')]),
    );
    expect(requests).toHaveLength(3);
  });

  it('of the draft come after those of every dated version, and have no address for more', async () => {
    const { changes: found, ...rest } = await changes('MCP-2025-11-25', document('MCP-draft'))
      .stated;
    expect(found.map(({ title }) => title)).toEqual([
      '2026-07-28: Major changes',
      '2026-07-28: Minor changes',
      '2026-07-28: Deprecated',
      '2026-07-28: Other schema changes',
      '2026-07-28: Governance and process updates',
      '2026-07-28: Process changes',
      '2026-07-28: Full changelog',
      'draft: Minor changes',
      'draft: Other schema changes',
    ]);
    expect(rest).toEqual({});
  });

  it('are none without a later version of the protocol, and nothing is asked for', async () => {
    for (const [older, newer] of [
      ['MCP-2025-11-25', 'MCP-2025-06-18'],
      ['MCP-2025-11-25', 'MCP-2025-11-25'],
      ['MCP-draft', 'MCP-2026-07-28'],
      ['MCP-TASKS-2026-07-28', 'MCP-TASKS-draft'],
      ['SEP-1686', 'SEP-2663'],
    ] as const) {
      const { requests, stated } = changes(older, document(newer), {});
      expect(await stated).toEqual({ changes: [] });
      expect(requests).toEqual([]);
    }
  });

  it('are read at the commit of the newer text, and lead there', async () => {
    const newer = document('MCP-2025-06-18', EARLIER);
    const { requests, stated } = changes('MCP-2025-03-26', newer);
    expect((await stated).changes[0]?.url).toBe(
      `https://github.com/modelcontextprotocol/modelcontextprotocol/blob/${EARLIER}/docs/specification/2025-06-18/changelog.mdx#major-changes`,
    );
    expect(requests).toEqual([
      { url: raw('docs/docs.json', EARLIER) },
      { url: changelog('2025-06-18', EARLIER) },
    ]);
  });

  it('lead to the anchors that GitHub gives at another commit', async () => {
    const text = fixtureText('mcp/specification/2025-06-18/changelog.mdx');
    const page = changelog('2025-06-18', EARLIER);
    const { stated } = changes('MCP-2025-03-26', document('MCP-2025-06-18', EARLIER), {
      ...logs(EARLIER),
      [page]: markdown(replaced(text, '## Major changes', '## Tools & resources')),
    });
    expect((await stated).changes[0]).toMatchObject({
      title: '2025-06-18: Tools & resources',
      url: expect.stringMatching(/changelog\.mdx#tools--resources$/),
    });
  });

  it('are none at a commit from before the site listed its versions', async () => {
    const { stated } = changes('MCP-2025-03-26', document('MCP-2025-06-18'), {
      [NAVIGATION]: { status: 404 },
    });
    expect(await stated).toEqual({ changes: [] });
  });

  it('skip a version that has no changelog', async () => {
    const menu = fixtureText('mcp/lists/docs.json');
    const line = '              "specification/2025-06-18/changelog",\n';
    const { stated } = changes('MCP-2025-03-26', document('MCP-2025-11-25'), {
      ...logs(),
      [NAVIGATION]: json(replaced(menu, line, '')),
    });
    expect((await stated).changes[0]?.title).toBe('2025-11-25: Major changes');
  });

  it('keep a part of a section in it, with its heading', async () => {
    const text = fixtureText('mcp/specification/draft/changelog.mdx');
    const [, schema = ''] = text.split('## Other schema changes\n\n');
    const divided = replaced(
      text,
      schema,
      '### Types\n\nOne type.\n\n#### Results\n\nTwo results.\n\n### Tools\n\n- A tool.\n',
    );
    const { stated } = changes('MCP-2026-07-28', document('MCP-draft'), {
      ...logs(),
      [changelog('draft')]: markdown(`${divided}\n## Last\n\nThe end.\n`),
    });
    expect((await stated).changes.slice(1)).toEqual([
      {
        title: 'draft: Other schema changes',
        url: `${SITE}draft/changelog#other-schema-changes`,
        text: 'Types\n\nOne type.\n\nResults\n\nTwo results.\n\nTools\n\n- A tool.',
      },
      { title: 'draft: Last', url: `${SITE}draft/changelog#last`, text: 'The end.' },
    ]);
  });

  it('fail when a changelog is not there', async () => {
    const url = changelog('2025-06-18');
    const { stated } = changes('MCP-2025-03-26', document('MCP-2025-06-18'), {
      ...logs(),
      [url]: { status: 404 },
    });
    await expect(stated).rejects.toMatchObject({
      code: -32000,
      data: { reason: 'source_unavailable', url },
    });
  });
});

it('go by the version of the protocol in any case', async () => {
  expect(await titles('mcp-2025-03-26', 'MCP-2025-06-18')).toHaveLength(3);
});
