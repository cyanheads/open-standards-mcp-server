/**
 * @fileoverview What is asked of GitHub and what is made of its answers. The answers are its own, for `opencontainers/image-spec` and `modelcontextprotocol/ext-auth`. How its limits are kept is in `mcp.limits.test.ts`.
 * @module tests/services/sources/shared/github
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry } from '../../../../src/domain/model.js';
import {
  blobUrl,
  commitsOf,
  fileAt,
  headCommit,
  isCommit,
  rawUrl,
  readFile,
  repositoryFiles,
  requireFile,
  versionOn,
} from '../../../../src/services/sources/shared/github.js';
import { type FakePage, fakeHosts, READ_AT } from '../../../helpers/fake-hosts.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import {
  EXTENSIONS,
  extensionTree,
  head,
  headAnswer,
  json,
  MAIN,
  MCP,
  markdown,
  raw,
} from '../../../helpers/mcp-repository.js';

const IMAGE = 'opencontainers/image-spec';
const LICENCE = { repo: MCP, ref: MAIN, path: 'LICENSE' };
const unavailable = (url: string) => ({
  code: -32000,
  data: { reason: 'source_unavailable', url },
});
const at = (url: string, page: FakePage) => fakeHosts({ [url]: page });

/** What a host can send in place of an answer, with status 200. */
const NOT_AN_ANSWER: [string, FakePage][] = [
  ['an empty body', markdown('')],
  ['an error page', markdown('<!DOCTYPE html>\n<title>Unicorn! &middot; GitHub</title>')],
  ['another record', json('{"message":"Not Found","status":"404"}')],
];

describe('the address of a file', () => {
  it.each([
    [
      { repo: MCP, ref: MAIN, path: 'docs/seps/1577--sampling-with-tools.mdx' },
      `${MCP}/${MAIN}/docs/seps/1577--sampling-with-tools.mdx`,
      `${MCP}/blob/${MAIN}/docs/seps/1577--sampling-with-tools.mdx`,
    ],
    [
      { repo: 'cloudevents/spec', ref: 'ce@v1.0.2', path: 'cloudevents/spec.md' },
      'cloudevents/spec/ce@v1.0.2/cloudevents/spec.md',
      'cloudevents/spec/blob/ce@v1.0.2/cloudevents/spec.md',
    ],
    [
      { repo: IMAGE, ref: 'main', path: 'a folder/100% é.md' },
      `${IMAGE}/main/a%20folder/100%25%20%C3%A9.md`,
      `${IMAGE}/blob/main/a%20folder/100%25%20%C3%A9.md`,
    ],
  ])('leads to %j, and back from it', (file, text, page) => {
    expect(rawUrl(file)).toBe(`https://raw.githubusercontent.com/${text}`);
    expect(blobUrl(file)).toBe(`https://github.com/${page}`);
    expect(fileAt(rawUrl(file))).toEqual(file);
  });

  it.each([
    'https://modelcontextprotocol.io/specification/2025-11-25/basic',
    'https://raw.githubusercontent.com.example.org/a/b/main/spec.md',
    'https://example.org/?https://raw.githubusercontent.com/a/b/main/spec.md',
    'https://raw.githubusercontent.com/a/b/main',
    'https://raw.githubusercontent.com/a/b/main/',
    '',
  ])('is not read from %j', (url) => {
    expect(fileAt(url)).toBeUndefined();
  });

  it.each([
    [MAIN, true],
    [MAIN.toUpperCase(), false],
    [MAIN.slice(1), false],
    [`${MAIN}0`, false],
    [MAIN.replace('f', 'g'), false],
    ['main', false],
  ])('takes %s for a commit: %s', (ref, is) => {
    expect(isCommit(ref)).toBe(is);
  });
});

describe('a file', () => {
  const url = rawUrl(LICENCE);
  const stamp = { readAt: '2026-12-23T00:00:00.000Z', etag: '"a"' };

  it('comes with its text and the validators of its host', async () => {
    const { io, requests } = at(url, { ...markdown('MIT\n'), etag: '"a"' });
    const read = { body: 'MIT\n', stamp: { readAt: READ_AT, etag: '"a"' } };
    expect(await readFile(LICENCE, io)).toMatchObject({ state: 'ok', ...read });
    expect(await requireFile(LICENCE, io)).toEqual({ text: read.body, stamp: read.stamp });
    expect(requests).toEqual([{ url }, { url }]);
  });

  it('is asked for with the stamp that is held', async () => {
    const { io, requests } = at(url, { ...markdown('MIT\n'), etag: '"a"' });
    expect(await readFile(LICENCE, io, stamp)).toEqual({
      state: 'unchanged',
      stamp: { readAt: READ_AT, etag: '"a"' },
    });
    expect(requests).toEqual([{ url, ifNoneMatch: '"a"' }]);
  });

  it('that is not there is an answer, or a failure where it has to be', async () => {
    const { io } = at(url, { ...markdown('404: Not Found'), status: 404 });
    expect(await readFile(LICENCE, io)).toEqual({ state: 'status', status: 404 });
    await expect(requireFile(LICENCE, io)).rejects.toMatchObject(unavailable(url));
  });

  it('can have 2 MB and no byte more', async () => {
    const most = 2 * 1024 * 1024;
    const { io } = at(url, markdown('a'.repeat(most)));
    expect(await readFile(LICENCE, io)).toMatchObject({ state: 'ok' });
    const { io: larger } = at(url, markdown('a'.repeat(most + 1)));
    expect(await readFile(LICENCE, larger)).toEqual({ state: 'too_large' });
  });

  it('fails with any other status', async () => {
    await expect(readFile(LICENCE, at(url, { status: 500 }).io)).rejects.toMatchObject(
      unavailable(url),
    );
  });
});

describe('the commit of a branch', () => {
  it('is all that GitHub sends', async () => {
    const { io, requests } = at(head(), headAnswer);
    const { etag, lastModified } = headAnswer;
    expect(await headCommit({ repo: MCP }, undefined, io)).toEqual({
      commit: MAIN,
      stamp: { readAt: READ_AT, etag, lastModified },
    });
    expect(requests).toEqual([{ url: head() }]);
  });

  it('is read of another branch, and with a line feed after it', async () => {
    const url = 'https://api.github.com/repos/opencontainers/image-spec/commits/release';
    const { io } = at(url, markdown(`${MAIN}\n`));
    expect(await headCommit({ repo: IMAGE, ref: 'release' }, undefined, io)).toMatchObject({
      commit: MAIN,
    });
  });

  it('is unchanged when the stamp is that of the same commit', async () => {
    const { io, requests } = at(head(), headAnswer);
    const have = { readAt: '2026-12-23T00:00:00.000Z', etag: `"${MAIN}"` };
    expect(await headCommit({ repo: MCP }, have, io)).toEqual({
      state: 'unchanged',
      stamp: { ...have, readAt: READ_AT },
    });
    expect(requests).toEqual([{ url: head(), ifNoneMatch: `"${MAIN}"` }]);
  });

  it.each(NOT_AN_ANSWER)('is not taken from %s', async (_, page) => {
    await expect(headCommit({ repo: MCP }, undefined, at(head(), page).io)).rejects.toMatchObject(
      unavailable(head()),
    );
  });
});

describe('the files of a repository', () => {
  const url = extensionTree('ext-auth');
  const repo = 'modelcontextprotocol/ext-auth';
  const answer = fixtureText('mcp/lists/ext-auth-tree.json');

  it('are listed without the folders, with the commit they are of', async () => {
    const { io, requests } = at(url, json(answer));
    expect(answer).toContain('{"path":"specification/stable","mode":"040000","type":"tree"');
    expect(await repositoryFiles({ repo }, io)).toEqual({
      commit: EXTENSIONS['ext-auth'],
      paths: [
        '.github/CODEOWNERS',
        '.github/workflows/markdown-format.yml',
        '.gitignore',
        'LICENSE',
        'MAINTAINERS.md',
        'README.md',
        'SECURITY.md',
        'package-lock.json',
        'package.json',
        'specification/experimental/dpop.mdx',
        'specification/experimental/workload-identity-federation.mdx',
        'specification/stable/enterprise-managed-authorization/2026-07-28/enterprise-managed-authorization.mdx',
        'specification/stable/enterprise-managed-authorization/draft/enterprise-managed-authorization.mdx',
        'specification/stable/oauth-client-credentials/2026-07-28/oauth-client-credentials.mdx',
        'specification/stable/oauth-client-credentials/draft/oauth-client-credentials.mdx',
      ],
    });
    expect(requests).toEqual([{ url }]);
  });

  it('can list files at a specific tag ref', async () => {
    const tagUrl = `https://api.github.com/repos/${repo}/git/trees/v1.64.0?recursive=1`;
    const { io, requests } = at(tagUrl, json(answer));
    const result = await repositoryFiles({ repo, ref: 'v1.64.0' }, io);
    expect(result.commit).toBe(EXTENSIONS['ext-auth']);
    expect(result.paths).toContain('README.md');
    expect(requests).toEqual([{ url: tagUrl }]);
  });

  it('are not taken from a list that GitHub cut short', async () => {
    const short = answer.replace('"truncated":false', '"truncated":true');
    expect(short).not.toBe(answer);
    await expect(repositoryFiles({ repo }, at(url, json(short)).io)).rejects.toMatchObject(
      unavailable(url),
    );
  });

  it.each(NOT_AN_ANSWER)('are not taken from %s', async (_, page) => {
    await expect(repositoryFiles({ repo }, at(url, page).io)).rejects.toMatchObject(
      unavailable(url),
    );
  });
});

describe('the commits to a file', () => {
  const ANSWER = fixtureText('github/commits.json');
  const SPEC = { repo: IMAGE, path: 'spec.md' };
  const COMMITS = 'https://api.github.com/repos/opencontainers/image-spec/commits?';
  /** Of the committer: the author's day is another for the first and the last. */
  const PRINTED = [
    ['76b8bae5ddf58550c02bf3fdae5e5a8c28b16e14', '2024-10-13'],
    ['e36712bcabc84f0d3977d684b17590f2d6f35fcb', '2017-05-08'],
    ['0cc871e781ad76c71123c1ae81cd86cd8c599200', '2017-04-07'],
  ];

  it('are its versions, newest first, each with the day it was committed', async () => {
    const url = `${COMMITS}path=spec.md&per_page=100`;
    const { io, requests } = at(url, json(ANSWER));
    expect(await commitsOf(SPEC, io)).toEqual(
      PRINTED.map(([sha, published], i) => ({
        version: sha,
        published,
        isLatest: i === 0,
        url: `https://github.com/opencontainers/image-spec/blob/${sha}/spec.md`,
        textUrl: `https://raw.githubusercontent.com/opencontainers/image-spec/${sha}/spec.md`,
      })),
    );
    expect(requests).toEqual([{ url }]);
  });

  it('are asked for a folder, and still lead to the file', async () => {
    const url = `${COMMITS}path=docs%2Fspecification&per_page=100`;
    const { io } = at(url, json(ANSWER));
    const file = { repo: IMAGE, path: 'docs/specification/index.mdx' };
    const [first] = await commitsOf(file, io, { folder: 'docs/specification' });
    expect(first?.url).toBe(
      'https://github.com/opencontainers/image-spec/blob/76b8bae5ddf58550c02bf3fdae5e5a8c28b16e14/docs/specification/index.mdx',
    );
  });

  it('are asked for up to the last second of a day, and that one is not called the latest', async () => {
    const url = `${COMMITS}path=spec.md&per_page=1&until=2017-05-08T23%3A59%3A59Z`;
    const { io, requests } = at(url, json(JSON.stringify([JSON.parse(ANSWER)[1]])));
    expect(await commitsOf(SPEC, io, { until: '2017-05-08' })).toMatchObject([
      { version: 'e36712bcabc84f0d3977d684b17590f2d6f35fcb', isLatest: false },
    ]);
    expect(requests).toEqual([{ url }]);
  });

  it('are none for a day before the first', async () => {
    const url = `${COMMITS}path=spec.md&per_page=1&until=2010-01-01T23%3A59%3A59Z`;
    expect(await commitsOf(SPEC, at(url, json('[]')).io, { until: '2010-01-01' })).toEqual([]);
  });

  it.each(NOT_AN_ANSWER)('are not taken from %s', async (_, page) => {
    const url = `${COMMITS}path=spec.md&per_page=100`;
    await expect(commitsOf(SPEC, at(url, page).io)).rejects.toMatchObject(unavailable(url));
  });
});

describe('the version of an entry in force on a day', () => {
  const listed = {
    id: 'X',
    url: 'https://image.test/',
    textUrl: raw('spec.md', MAIN, IMAGE),
  } as CatalogEntry;
  const last = JSON.stringify([JSON.parse(fixtureText('github/commits.json'))[0]]);
  const asked = (until: string) =>
    `https://api.github.com/repos/opencontainers/image-spec/commits?path=spec.md&per_page=1&until=${until}T23%3A59%3A59Z`;
  beforeEach(() => {
    // The last second of a day by UTC, which is how GitHub counts too.
    vi.useFakeTimers({ now: Date.parse('2026-12-24T23:59:59Z'), toFake: ['Date'] });
  });
  afterEach(() => void vi.useRealTimers());

  it('is the last commit by then once the day is over, and not called the latest', async () => {
    const { io, requests } = at(asked('2026-12-23'), json(last));
    expect(await versionOn(listed, '2026-12-23', io)).toMatchObject({
      version: '76b8bae5ddf58550c02bf3fdae5e5a8c28b16e14',
      isLatest: false,
    });
    expect(requests).toEqual([{ url: asked('2026-12-23') }]);
  });

  it.each(['2026-12-24', '2026-12-31'])('is the text of the list on %s', async (date) => {
    const { io, requests } = fakeHosts({});
    const version = { version: MAIN, isLatest: true, url: listed.url, textUrl: listed.textUrl };
    expect(await versionOn(listed, date, io)).toEqual(version);
    const dated = { ...listed, published: '2026-01-02' };
    expect(await versionOn(dated, date, io)).toEqual({ ...version, published: '2026-01-02' });
    expect(requests).toEqual([]);
  });
});

it("lets the caller's own error through when a call is cancelled", async () => {
  const cancelled = new Error('The caller left.');
  const { io } = fakeHosts({}, AbortSignal.abort(cancelled));
  const calls = [
    readFile(LICENCE, io),
    requireFile(LICENCE, io),
    headCommit({ repo: MCP }, undefined, io),
    repositoryFiles({ repo: MCP }, io),
    commitsOf(LICENCE, io),
  ];
  for (const call of await Promise.allSettled(calls)) {
    expect(call).toEqual({ status: 'rejected', reason: cancelled });
  }
});

it('reads a file at the ref it is given', async () => {
  const url = raw('LICENSE', 'main');
  const { io, requests } = at(url, markdown('MIT\n'));
  await requireFile({ ...LICENCE, ref: 'main' }, io);
  expect(requests).toEqual([{ url }]);
});
