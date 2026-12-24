/**
 * @fileoverview The text of an extension and of a proposal, each one file, with the types that some extensions have.
 * @module tests/services/sources/mcp.documents
 */

import { describe, expect, it } from 'vitest';
import type { DocumentVersion } from '../../../src/domain/model.js';
import { type FakePage, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureText } from '../../helpers/fixtures.js';
import { markdownWords, sectionWords } from '../../helpers/markdown-words.js';
import {
  EXTENSIONS,
  excerpt,
  extensionFile,
  MAIN,
  markdown,
  raw,
} from '../../helpers/mcp-repository.js';
import { documentFrom, mcpEntry, outline, readFrom } from './mcp/mcp-world.js';

const GITHUB = 'https://github.com/modelcontextprotocol/';
const EARLIER = '923c22ee00000000000000000000000000000000';
const at = (version: string): DocumentVersion => ({ version, isLatest: false, url: GITHUB });
const have = (etag: string) => ({ etag, readAt: '2026-12-23T00:00:00.000Z' });
const failure = (url: string) => ({ code: -32000, data: { reason: 'source_unavailable', url } });
const TOO_LARGE = markdown('a'.repeat(2 * 1024 * 1024 + 1));
const NOT_FOUND: FakePage = { ...markdown('404: Not Found'), status: 404 };

const TASKS = 'MCP-TASKS-2026-07-28';
const TEXT = 'specification/2026-07-28/tasks.md';
const TYPES = 'schema/2026-07-28/schema.ts';
const text = extensionFile('ext-tasks', TEXT);
const types = extensionFile('ext-tasks', TYPES);
const tasks = {
  [text]: excerpt('extensions/tasks.md'),
  [types]: excerpt('extensions/tasks-schema.txt'),
};

describe('an extension with types', () => {
  it('is its text and its types, as people read them on GitHub', async () => {
    const { result, requests } = readFrom(tasks, { entry: await mcpEntry(TASKS) });
    const read = await result;
    if (read.state !== 'read') throw new Error(`The read ended as ${read.state}.`);
    const { sections, ...rest } = read.document;
    const commit = EXTENSIONS['ext-tasks'];
    expect(rest).toEqual({
      entryId: TASKS,
      version: commit,
      isLatest: true,
      partial: false,
      stamp: { readAt: READ_AT, etag: `"${commit}"` },
      licence: { name: 'Apache-2.0', url: `${GITHUB}ext-tasks/blob/main/LICENSE` },
    });
    expect(new Set(requests.map(({ url }) => url))).toEqual(new Set([text, types]));
    expect(requests).toHaveLength(2);
    expect(outline(sections)).toEqual([
      ['front', '', 'Tasks', 1],
      ['extension-identifier', '', 'Extension Identifier', 1],
      ['capability-negotiation', '', 'Capability Negotiation', 1],
      ['schema', '', 'schema.ts', 1],
      ['schema#tasks', '', 'tasks', 2],
      ['schema#taskstatus', '', 'TaskStatus', 3],
    ]);
    const main = `${GITHUB}ext-tasks/blob/main/`;
    expect(sections.map(({ anchor, role, url }) => [url, anchor, role])).toEqual([
      // The title is a heading in the file, so GitHub gives it an anchor.
      [`${main}${TEXT}#tasks`, 'tasks', 'front'],
      [`${main}${TEXT}#extension-identifier`, 'extension-identifier', 'body'],
      [`${main}${TEXT}#capability-negotiation`, 'capability-negotiation', 'body'],
      [`${main}${TYPES}`, undefined, 'body'],
      [`${main}${TYPES}`, undefined, 'body'],
      [`${main}${TYPES}`, undefined, 'body'],
    ]);
    expect(sectionWords(sections.slice(0, 3))).toEqual(
      // The title stands in the front matter and again as the first heading.
      markdownWords(fixtureText('mcp/extensions/tasks.md'), [/^# Tasks\n/m]),
    );
  });

  it('is unchanged at the commit that is held, without a request', async () => {
    const held = have(`"${EXTENSIONS['ext-tasks']}"`);
    const { result, requests } = readFrom({}, { entry: await mcpEntry(TASKS), have: held });
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([]);
  });

  it('is read again without validators when another commit is held', async () => {
    const entry = await mcpEntry(TASKS);
    const { result, requests } = readFrom(tasks, { entry, have: have(`"${EARLIER}"`) });
    expect(await result).toMatchObject({ state: 'read' });
    expect(requests.filter(({ ifNoneMatch }) => ifNoneMatch)).toEqual([]);
  });

  it('leads to another commit when it is read there', async () => {
    const repo = 'modelcontextprotocol/ext-tasks';
    const { sections, ...rest } = await documentFrom(
      {
        [raw(TEXT, EARLIER, repo)]: excerpt('extensions/tasks.md'),
        [raw(TYPES, EARLIER, repo)]: excerpt('extensions/tasks-schema.txt'),
      },
      { entry: await mcpEntry(TASKS), version: at(EARLIER) },
    );
    expect(rest).toMatchObject({
      version: EARLIER,
      isLatest: false,
      stamp: { etag: `"${EARLIER}"` },
    });
    const blob = `${GITHUB}ext-tasks/blob/${EARLIER}/`;
    expect(sections[1]?.url).toBe(`${blob}${TEXT}#extension-identifier`);
    expect(sections.at(-1)?.url).toBe(`${blob}${TYPES}`);
  });

  it('can lack its types at an earlier commit, and not at the one of the list', async () => {
    const repo = 'modelcontextprotocol/ext-tasks';
    const { sections } = await documentFrom(
      {
        [raw(TEXT, EARLIER, repo)]: excerpt('extensions/tasks.md'),
        [raw(TYPES, EARLIER, repo)]: NOT_FOUND,
      },
      { entry: await mcpEntry(TASKS), version: at(EARLIER) },
    );
    expect(sections.map(({ id }) => id)).toEqual([
      'front',
      'extension-identifier',
      'capability-negotiation',
    ]);
    const { result } = readFrom({ ...tasks, [types]: NOT_FOUND }, { entry: await mcpEntry(TASKS) });
    await expect(result).rejects.toMatchObject(failure(types));
  });

  it.each([text, types])('is too large when %s is', async (url) => {
    const { result } = readFrom({ ...tasks, [url]: TOO_LARGE }, { entry: await mcpEntry(TASKS) });
    expect(await result).toEqual({ state: 'unreadable', why: 'too_large' });
  });
});

const CREDENTIALS = 'MCP-OAUTH-CLIENT-CREDENTIALS-2026-07-28';
const credentials = extensionFile(
  'ext-auth',
  'specification/stable/oauth-client-credentials/2026-07-28/oauth-client-credentials.mdx',
);

describe('an extension of one file', () => {
  const file = { ...excerpt('extensions/oauth-client-credentials.mdx'), etag: '"b"' };

  it('has the stamp of its host, the licence of its repository, and no counted numbers', async () => {
    const { sections, ...rest } = await documentFrom(
      { [credentials]: file },
      { entry: await mcpEntry(CREDENTIALS) },
    );
    expect(rest).toEqual({
      entryId: CREDENTIALS,
      version: EXTENSIONS['ext-auth'],
      isLatest: true,
      partial: false,
      stamp: { readAt: READ_AT, etag: '"b"' },
      licence: { name: 'MIT', url: `${GITHUB}ext-auth/blob/main/LICENSE` },
    });
    // Only the site counts headings where a page has this, and GitHub shows none.
    expect(file.body).toContain('<div id="enable-section-numbers" />');
    expect(outline(sections)).toEqual([
      ['front', '', 'OAuth Client Credentials Extension', 1],
      ['introduction', '', 'Introduction', 1],
      ['purpose-and-scope', '', 'Purpose and Scope', 2],
      ['extension-requirements', '', 'Extension Requirements', 2],
      ['standards-compliance', '', 'Standards Compliance', 2],
      ['client-credentials-flow', '', 'Client Credentials Flow', 1],
      ['overview', '', 'Overview', 2],
      ['client-authentication-methods', '', 'Client Authentication Methods', 2],
      ['server-metadata-requirements', '', 'Server Metadata Requirements', 2],
    ]);
    expect(sectionWords(sections)).toEqual(markdownWords(String(file.body)));
  });

  it('is asked for with the validators that are held', async () => {
    const entry = await mcpEntry(CREDENTIALS);
    const { result, requests } = readFrom({ [credentials]: file }, { entry, have: have('"b"') });
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([{ url: credentials, ifNoneMatch: '"b"' }]);
  });

  it('is a broken link where the list has it, and no version anywhere else', async () => {
    const entry = await mcpEntry(CREDENTIALS);
    expect(await readFrom({ [credentials]: NOT_FOUND }, { entry }).result).toEqual({
      state: 'unreadable',
      why: 'broken_link',
    });
    const earlier = credentials.replace(EXTENSIONS['ext-auth'], EARLIER);
    expect(
      await readFrom({ [earlier]: NOT_FOUND }, { entry, version: at(EARLIER) }).result,
    ).toEqual({ state: 'no_such_version' });
  });

  it.each<[string, FakePage]>([
    ['an empty body', markdown('')],
    ['an error page', markdown('<!DOCTYPE html>\n<title>Error</title>\n<p>Try again.</p>\n')],
    ['a body cut short on its way', { fails: unreachable(credentials) }],
    ['a refusal', { status: 403 }],
  ])('fails for %s', async (_, page) => {
    const { result } = readFrom({ [credentials]: page }, { entry: await mcpEntry(CREDENTIALS) });
    await expect(result).rejects.toMatchObject({ data: { reason: 'source_unavailable' } });
  });

  it('has the licence of MCP itself where its repository has no other', async () => {
    const url = extensionFile('ext-apps', 'specification/2026-01-26/apps.mdx');
    const document = await documentFrom(
      { [url]: file },
      { entry: await mcpEntry('MCP-APPS-2026-01-26') },
    );
    expect(document).not.toHaveProperty('licence');
  });
});

describe('a proposal', () => {
  const NAME = '990-enable-enterprise-idp-policy-controls-during-mcp-o';
  const url = raw(`docs/seps/${NAME}.mdx`);
  const page = `https://modelcontextprotocol.io/seps/${NAME}`;

  it('that is Final opens with the note of the publisher and its record', async () => {
    const file = excerpt(`seps/${NAME}.mdx`);
    const entry = await mcpEntry('SEP-990');
    const { result, requests } = readFrom({ [url]: file }, { entry });
    const read = await result;
    if (read.state !== 'read') throw new Error(`The read ended as ${read.state}.`);
    const { sections, ...rest } = read.document;
    expect(rest).toEqual({
      entryId: 'SEP-990',
      version: MAIN,
      isLatest: true,
      partial: false,
      stamp: { readAt: READ_AT },
    });
    expect(requests).toEqual([{ url }]);
    expect(sections.map(({ heading, id, role, url: link }) => [id, heading, role, link])).toEqual([
      [
        'front',
        'SEP-990: Enable enterprise IdP policy controls during MCP OAuth flows',
        'front',
        page,
      ],
      ['abstract', 'Abstract', 'body', `${page}#abstract`],
      [
        'how-has-this-been-tested',
        'How Has This Been Tested?',
        'body',
        `${page}#how-has-this-been-tested`,
      ],
      ['breaking-changes', 'Breaking Changes', 'body', `${page}#breaking-changes`],
      ['additional-context', 'Additional Context', 'body', `${page}#additional-context`],
    ]);
    const [note, record] = sections[0]?.blocks ?? [];
    expect(note?.kind).toBe('note');
    // The list quotes the first and the last sentence of it.
    const [first, last] = entry.publisherNote?.split(/(?<=accepted\.) /) ?? [];
    expect(note?.text.startsWith(first ?? '?')).toBe(true);
    expect(note?.text.endsWith(last ?? '?')).toBe(true);
    expect(record?.text.split('\n')).toEqual([
      'Field\tValue',
      'SEP\t990',
      'Title\tEnable enterprise IdP policy controls during MCP OAuth flows',
      'Status\tFinal',
      'Type\tStandards Track',
      'Created\t2025-06-04',
      'Author(s)\tAaron Parecki (@aaronpk)',
      'Sponsor\tNone',
      'PR\t#646',
    ]);
    expect(sectionWords(sections)).toEqual(markdownWords(String(file.body)));
  });

  it('that is still open has no such note', async () => {
    const name = '3398-release-cycle-updates';
    const file = excerpt(`seps/${name}.mdx`);
    const { sections } = await documentFrom(
      { [raw(`docs/seps/${name}.mdx`)]: file },
      { entry: await mcpEntry('SEP-3398') },
    );
    expect(sections.map(({ id }) => id)).toEqual(['front', 'abstract', 'motivation']);
    expect(sections[0]?.blocks.map(({ kind }) => kind)).toEqual(['table']);
    expect(sectionWords(sections)).toEqual(markdownWords(String(file.body)));
  });

  it('at another commit leads to GitHub', async () => {
    const { sections } = await documentFrom(
      { [raw(`docs/seps/${NAME}.mdx`, EARLIER)]: excerpt(`seps/${NAME}.mdx`) },
      { entry: await mcpEntry('SEP-990'), version: at(EARLIER) },
    );
    expect(sections[1]?.url).toBe(
      `${GITHUB}modelcontextprotocol/blob/${EARLIER}/docs/seps/${NAME}.mdx#abstract`,
    );
  });

  it('has the ids of the site there, and the anchors of GitHub', async () => {
    const page = '---\ntitle: "SEP-990"\n---\n\nText.\n\n## Q & A\n\nMore.\n';
    const { sections } = await documentFrom(
      { [raw(`docs/seps/${NAME}.mdx`, EARLIER)]: markdown(page) },
      { entry: await mcpEntry('SEP-990'), version: at(EARLIER) },
    );
    expect(sections[1]).toMatchObject({
      anchor: 'q--a',
      id: 'q-&-a',
      url: `${GITHUB}modelcontextprotocol/blob/${EARLIER}/docs/seps/${NAME}.mdx#q--a`,
    });
  });
});
