/**
 * @fileoverview A specification kept as Markdown on GitHub: its releases, the files its main file links, and the text at a tag or a commit. The files are those of OCI Image 1.1.1, each page with its first paragraphs, and the main file of OCI Runtime 1.3.0.
 * @module tests/services/sources/shared/github-documents
 */

import { describe, expect, it } from 'vitest';
import type { CatalogEntry, DocumentVersion, Locator } from '../../../../src/domain/model.js';
import {
  commitStamp,
  isOfCommit,
  linkedPages,
  listStamp,
  pagesHolding,
  printedText,
  readReleases,
  readRepositoryDocument,
  releasesOf,
  repositoryVersions,
} from '../../../../src/services/sources/shared/github-documents.js';
import type { ReadRequest } from '../../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import { markdownWords, sectionWords } from '../../../helpers/markdown-words.js';
import { json, markdown } from '../../../helpers/mcp-repository.js';

const IMAGE = 'opencontainers/image-spec';
const TAG = 'v1.1.1';
/** Two commits to the main file of OCI Image. */
const LISTED = '76b8bae5ddf58550c02bf3fdae5e5a8c28b16e14';
const EARLIER = 'a6af2b480dcfc001ba975f44de53001c873cb0ef';
const raw = (path: string, ref: string) =>
  `https://raw.githubusercontent.com/${IMAGE}/${ref}/${path}`;
const blob = (path: string, ref: string) => `https://github.com/${IMAGE}/blob/${ref}/${path}`;
const failure = (url: string) => ({ code: -32000, data: { reason: 'source_unavailable', url } });
const NOT_FOUND: FakePage = { ...markdown('404: Not Found'), status: 404 };
const TOO_LARGE = markdown('a'.repeat(2 * 1024 * 1024 + 1));

/** In the order of the contents. `artifacts-guidance` is linked further down and not there. */
const PAGES = [
  'media-types',
  'descriptor',
  'image-layout',
  'manifest',
  'image-index',
  'layer',
  'config',
  'annotations',
  'conversion',
  'considerations',
  'artifacts-guidance',
];

describe('the releases of a repository', () => {
  const REPO = 'opencontainers/distribution-spec';
  const url = `https://api.github.com/repos/${REPO}/releases?per_page=100`;
  const ANSWER = fixtureText('github/releases.json');
  const releases = (page: FakePage) => releasesOf(REPO, fakeHosts({ [url]: page }).io);

  it('are those that are out and not marked as candidates, newest first', async () => {
    const { io, requests } = fakeHosts({ [url]: json(ANSWER) });
    const found = await releasesOf(REPO, io);
    expect(ANSWER).toContain('"tag_name":"v1.1.0-rc4"');
    expect(found.map(({ published, tag }) => [tag, published])).toEqual([
      ['v1.1.1', '2025-01-29'],
      ['v1.1.0', '2024-02-15'],
      // Its publisher didn't mark it, so only its tag tells.
      ['v1.0.0-rc3', '2021-04-22'],
    ]);
    expect(found[0]?.notes).toBe(
      'v1.1.1\r\n\r\nVote passed [+5 -0 A2]: https://groups.google.com/a/opencontainers.org/g/dev/c/wOQiNKY4fUQ\r\nPR: https://github.com/opencontainers/distribution-spec/pull/561\r\n\r\nFull change set: https://github.com/opencontainers/distribution-spec/compare/v1.1.0...v1.1.1\r\n',
    );
    expect(requests).toEqual([{ url }]);
  });

  it('can read a numbered page with its stamp and raw record count', async () => {
    const page2 = `${url}&page=2`;
    const { io, requests } = fakeHosts({ [url]: json(ANSWER), [page2]: json('[]') });
    const first = await readReleases(REPO, io);
    expect(first.rawCount).toBe(JSON.parse(ANSWER).length);
    expect(first.stamp.readAt).toBe(READ_AT);
    expect(first.releases).toHaveLength(3);
    const second = await readReleases(REPO, io, 2);
    expect(second.rawCount).toBe(0);
    expect(second.releases).toEqual([]);
    expect(requests).toEqual([{ url }, { url: page2 }]);
  });

  it('name those who took part without their e-mail addresses', async () => {
    const [first] = JSON.parse(ANSWER);
    const body =
      ' * Jane Doe <jane@example.org>\r\n * John <john.doe@mail.example>\r\n<b>1 @ 2</b>';
    const [found] = await releases(json(JSON.stringify([{ ...first, body }])));
    expect(found?.notes).toBe(' * Jane Doe\r\n * John\r\n<b>1 @ 2</b>');
  });

  it('can be without notes, and are none while they are being prepared', async () => {
    const [first, second, ...rest] = JSON.parse(ANSWER);
    const answer = [{ ...first, published_at: null }, { ...second, body: null }, ...rest];
    const found = await releases(json(JSON.stringify(answer)));
    expect(found.map(({ notes, tag }) => [tag, notes.length > 0])).toEqual([
      ['v1.1.0', false],
      ['v1.0.0-rc3', true],
    ]);
  });

  it.each<[string, FakePage]>([
    ['an empty body', json('')],
    ['an error page', markdown('<!DOCTYPE html>\n<title>Unicorn!</title>')],
    ['another record', json('{"message":"Not Found","status":"404"}')],
    ['a release without a tag', json(ANSWER.replace('"tag_name"', '"name_of_tag"'))],
    ['a refusal', { status: 403 }],
  ])('are not taken from %s', async (_, page) => {
    await expect(releases(page)).rejects.toMatchObject(failure(url));
  });
});

describe('a stamp', () => {
  it('of a list is the same for the same answers, and another when one of them changed', () => {
    const made = ['commit', [{ tag: 'v1.1.1' }]];
    const stamp = listStamp(made, READ_AT);
    // From `shasum -a 256` over the JSON.
    expect(stamp).toEqual({
      readAt: READ_AT,
      etag: '"c05da2e2ea88905d1e98d8fb55d29a6939b28bd87e455adb0299c7cd50921617"',
    });
    expect(listStamp(['commit', [{ tag: 'v1.1.1' }]], '2026-12-25').etag).toBe(stamp.etag);
    expect(listStamp(['commit', [{ tag: 'v1.1.2' }]], READ_AT).etag).not.toBe(stamp.etag);
    expect(listStamp([[{ tag: 'v1.1.1' }], 'commit'], READ_AT).etag).not.toBe(stamp.etag);
  });

  it('of a text is its commit, as GitHub writes it', () => {
    const stamp = commitStamp(LISTED, READ_AT);
    expect(stamp).toEqual({ readAt: READ_AT, etag: `"${LISTED}"` });
    expect(isOfCommit(stamp, LISTED)).toBe(true);
    expect(isOfCommit(stamp, EARLIER)).toBe(false);
    expect(isOfCommit({ readAt: READ_AT }, LISTED)).toBe(false);
    expect(isOfCommit(undefined, LISTED)).toBe(false);
  });
});

describe('the files that a main file links', () => {
  it('are those of its contents, and then the others', () => {
    const main = { repo: IMAGE, ref: TAG, path: 'spec.md' };
    expect(linkedPages(fixtureText('github/image-spec/spec.md'), main)).toEqual(
      PAGES.map((id) => ({ id, path: `${id}.md` })),
    );
  });

  it('are in its own folder, each once, and not the file itself', () => {
    const text = fixtureText('github/runtime-spec/spec.md');
    // The contents begin with the file itself, and a list above them links `runtime.md` first.
    expect(text).toContain('- [Introduction](spec.md)');
    const main = { repo: 'opencontainers/runtime-spec', ref: 'v1.3.0', path: 'docs/spec.md' };
    expect(linkedPages(text, main).map(({ path }) => path)).toEqual(
      [
        'principles',
        'bundle',
        'runtime',
        'runtime-linux',
        'config',
        'config-freebsd',
        'config-linux',
        'config-solaris',
        'config-windows',
        'config-vm',
        'config-zos',
        'features',
        'features-linux',
        'glossary',
      ].map((id) => `docs/${id}.md`),
    );
  });

  it('are Markdown files beside it, with or without a fragment', () => {
    const text = [
      '# Title',
      '[a](a.md) [again](./a.md#part) [b](./b.md)',
      '[up](../c.md) [below](d/e.md) [site](https://example.org/f.md) [here](#g.md) [code](h.json)',
    ].join('\n\n');
    const main = { repo: IMAGE, ref: TAG, path: 'spec.md' };
    expect(linkedPages(text, main).map(({ id }) => id)).toEqual(['a', 'b']);
  });
});

const text = (value: string): Locator => ({ kind: 'text', value });

describe('the pages that hold an address', () => {
  const pages = ['manifest', 'extensions/_oci', 'server/index', 'client/index'].map((id) => ({
    id,
    path: `${id}.md`,
  }));
  it.each<[string, Locator[] | undefined, string[] | undefined]>([
    ['no address', undefined, undefined],
    ['an empty list', [], undefined],
    ['a page', [text('manifest')], ['manifest']],
    ['a page in other letters, with slashes', [text('/Manifest/')], ['manifest']],
    ['a section of a page', [{ kind: 'anchor', value: 'manifest#image-manifest' }], ['manifest']],
    ['the last part of a page', [text('_oci')], ['extensions/_oci']],
    ['a last part that two pages have', [text('index')], ['server/index', 'client/index']],
    ['two pages', [text('_oci'), text('manifest')], ['extensions/_oci', 'manifest']],
    ['a section alone', [{ kind: 'anchor', value: 'image-manifest' }], undefined],
    ['a page, and a section alone', [text('manifest'), text('image-manifest')], undefined],
    ['a fragment without a page', [{ kind: 'anchor', value: '#image-manifest' }], undefined],
  ])('for %s', (_, addresses, held) => {
    expect(pagesHolding(addresses, pages)).toEqual(held && new Set(held));
  });
});

/** OCI Image 1.1.1, or its text on `main` when `ref` is a commit. */
function entry(ref = TAG): CatalogEntry {
  const isRelease = ref === TAG;
  return {
    id: isRelease ? 'OCI-IMAGE-1.1.1' : 'OCI-IMAGE-draft',
    body: 'oci',
    title: 'OCI Image Format Specification',
    aliases: [],
    url: blob('spec.md', isRelease ? TAG : 'main'),
    textUrl: raw('spec.md', ref),
    indexable: isRelease,
    ...(isRelease && { version: '1.1.1', published: '2025-03-03' }),
    currency: {
      status: isRelease ? 'Latest release' : 'Draft',
      supersededBy: [],
      updatedBy: [],
      newerInSeries: [],
      checkedAt: READ_AT,
    },
  };
}
const at = (version: string, isLatest = false): DocumentVersion => ({
  version,
  isLatest,
  url: blob('spec.md', version),
});
const have = (etag: string) => ({ etag, readAt: '2026-12-23T00:00:00.000Z' });
const files = (ref: string): Record<string, FakePage> =>
  Object.fromEntries(
    ['spec', ...PAGES].map((id) => [
      raw(`${id}.md`, ref),
      markdown(fixtureText(`github/image-spec/${id}.md`)),
    ]),
  );
function read(pages: Record<string, FakePage>, request: ReadRequest, finder = linkedPages) {
  const { io, requests } = fakeHosts(pages);
  return { result: readRepositoryDocument(request, io, finder), requests };
}
async function documentOf(pages: Record<string, FakePage>, request: ReadRequest) {
  const result = await read(pages, request).result;
  if (result.state !== 'read') throw new Error(`The read ended as ${JSON.stringify(result)}.`);
  return result.document;
}

describe('a document of several files', () => {
  it('is its main file and then the others, at the tag of the release', async () => {
    const { requests, result } = read(files(TAG), { entry: entry() });
    const whole = await result;
    if (whole.state !== 'read') throw new Error(`The read ended as ${whole.state}.`);
    const { sections, ...rest } = whole.document;
    expect(rest).toEqual({
      entryId: 'OCI-IMAGE-1.1.1',
      version: '1.1.1',
      isLatest: true,
      partial: false,
      stamp: { readAt: READ_AT, etag: `"${TAG}"` },
      convention: {
        quote:
          'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" are to be interpreted as described in RFC 2119 (Bradner, S., "Key words for use in RFCs to Indicate Requirement Levels", BCP 14, RFC 2119, March 1997).',
        url: `${blob('spec.md', TAG)}#notational-conventions`,
        caseRule: 'upper',
      },
    });
    expect(requests[0]).toEqual({ url: raw('spec.md', TAG) });
    expect(new Set(requests.map(({ url }) => url))).toEqual(new Set(Object.keys(files(TAG))));
    expect(requests).toHaveLength(12);
    expect(sections.map(({ id }) => id)).toEqual([
      'front',
      'image-format-specification',
      'table-of-contents',
      'notational-conventions',
      'overview',
      'understanding-the-specification',
      ...PAGES.slice(0, 10),
      'considerations#extensibility',
      'artifacts-guidance',
    ]);
    const urls = new Map(sections.map(({ id, url }) => [id, url]));
    expect(urls.get('overview')).toBe(`${blob('spec.md', TAG)}#overview`);
    expect(urls.get('considerations#extensibility')).toBe(
      `${blob('considerations.md', TAG)}#extensibility`,
    );
  });

  it('has every word of its files, in order', async () => {
    const { sections } = await documentOf(files(TAG), { entry: entry() });
    const expected = ['spec', ...PAGES].flatMap((id) =>
      markdownWords(fixtureText(`github/image-spec/${id}.md`)),
    );
    expect(expected.length).toBeGreaterThan(900);
    expect(sectionWords(sections)).toEqual(expected);
  });

  it('is the main file and the page that is asked for', async () => {
    const addresses = [text('manifest#image-manifest')];
    const { requests, result } = read(files(TAG), { entry: entry(), addresses });
    const part = await result;
    if (part.state !== 'read') throw new Error(`The read ended as ${part.state}.`);
    expect(part.document.partial).toBe(true);
    expect(part.document.convention).toBeDefined();
    expect(part.document.sections.at(-1)?.id).toBe('manifest');
    expect(requests).toEqual([{ url: raw('spec.md', TAG) }, { url: raw('manifest.md', TAG) }]);
  });

  it('is whole for an address that any file can have', async () => {
    const addresses = [text('Notational Conventions')];
    const { requests, result } = read(files(TAG), { entry: entry(), addresses });
    expect(await result).toMatchObject({ state: 'read', document: { partial: false } });
    expect(requests).toHaveLength(12);
  });

  it('keeps ids apart that two files have', async () => {
    const pages = {
      ...files(TAG),
      [raw('config.md', TAG)]: markdown('# Config\n\n## A\n\n## A\n'),
    };
    const { sections } = await documentOf(pages, { entry: entry(), addresses: [text('config')] });
    const ids = sections.map(({ id }) => id);
    expect(ids.slice(-3)).toEqual(['config', 'config#a', 'config#a-1']);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('fails when a file that it links is not there', async () => {
    const url = raw('layer.md', TAG);
    const { result } = read({ ...files(TAG), [url]: NOT_FOUND }, { entry: entry() });
    await expect(result).rejects.toMatchObject(failure(url));
  });

  it('can lack a file that nothing links, and no other', async () => {
    const extensions = 'extensions/README.md';
    const finder: typeof linkedPages = (main, file) => [
      ...linkedPages(main, file),
      { id: 'extensions', path: extensions, isOptional: true },
    ];
    const lacking = { ...files(TAG), [raw(extensions, TAG)]: NOT_FOUND };
    const { result } = read(lacking, { entry: entry() }, finder);
    expect(await result).toMatchObject({ state: 'read', document: { partial: false } });
    const holding = { ...files(TAG), [raw(extensions, TAG)]: markdown('# Extensions\n\nText.\n') };
    const whole = await read(holding, { entry: entry() }, finder).result;
    if (whole.state !== 'read') throw new Error(`The read ended as ${whole.state}.`);
    expect(whole.document.sections.at(-1)).toMatchObject({
      id: 'extensions',
      heading: 'Extensions',
      url: `${blob(extensions, TAG)}#extensions`,
    });
  });

  it('fails when its main file links no other', async () => {
    const url = raw('spec.md', TAG);
    const alone = markdown('# Open Container Initiative\n\nThis file has moved.\n');
    const { requests, result } = read({ [url]: alone }, { entry: entry() });
    await expect(result).rejects.toMatchObject(failure(url));
    expect(requests).toEqual([{ url }]);
  });

  it.each(['spec.md', 'layer.md'])('is too large when %s is', async (path) => {
    const { result } = read({ ...files(TAG), [raw(path, TAG)]: TOO_LARGE }, { entry: entry() });
    expect(await result).toEqual({ state: 'unreadable', why: 'too_large' });
  });

  it.each<[string, FakePage]>([
    ['empty', markdown('')],
    ['cut short on its way', { fails: unreachable(raw('layer.md', TAG)) }],
  ])('fails when a file is %s', async (_, page) => {
    const pages = { ...files(TAG), [raw('layer.md', TAG)]: page };
    await expect(read(pages, { entry: entry() }).result).rejects.toMatchObject({
      code: -32000,
      data: { reason: 'source_unavailable' },
    });
  });

  it("passes the caller's own error on when the call is cancelled", async () => {
    const cancelled = new Error('The caller left.');
    const { io } = fakeHosts(files(TAG), AbortSignal.abort(cancelled));
    await expect(readRepositoryDocument({ entry: entry() }, io, linkedPages)).rejects.toBe(
      cancelled,
    );
  });
});

describe('the version of a release', () => {
  it('is fixed, so a text that is held stands without a request', async () => {
    const { requests, result } = read({}, { entry: entry(), have: have('"anything"') });
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([]);
  });

  it('is only its own', async () => {
    const document = await documentOf(files(TAG), { entry: entry(), version: at('1.1.1', true) });
    expect(document.version).toBe('1.1.1');
    for (const name of ['1.1.0', TAG, LISTED]) {
      const { requests, result } = read({}, { entry: entry(), version: at(name) });
      expect(await result).toEqual({ state: 'no_such_version' });
      expect(requests).toEqual([]);
    }
  });

  it('is a broken link when its main file is not there', async () => {
    const { result } = read({ [raw('spec.md', TAG)]: NOT_FOUND }, { entry: entry() });
    expect(await result).toEqual({ state: 'unreadable', why: 'broken_link' });
  });
});

describe('the version of a draft', () => {
  it('is the commit it was read at, and its links lead to main', async () => {
    const { sections, ...rest } = await documentOf(files(LISTED), { entry: entry(LISTED) });
    expect(rest).toMatchObject({
      entryId: 'OCI-IMAGE-draft',
      version: LISTED,
      isLatest: true,
      stamp: { etag: `"${LISTED}"` },
    });
    expect(sections.find(({ id }) => id === 'overview')?.url).toBe(
      `${blob('spec.md', 'main')}#overview`,
    );
  });

  it('can be another commit, which its links then lead to', async () => {
    const version = at(EARLIER.toUpperCase());
    const { sections, ...rest } = await documentOf(files(EARLIER), {
      entry: entry(LISTED),
      version,
    });
    expect(rest).toMatchObject({
      version: EARLIER,
      isLatest: false,
      stamp: { etag: `"${EARLIER}"` },
    });
    expect(sections.at(-1)?.url).toMatch(blob('artifacts-guidance.md', EARLIER));
  });

  it('stands without a request when the held text is of the same commit', async () => {
    const held = { entry: entry(LISTED), have: have(`"${LISTED}"`) };
    const { requests, result } = read({}, held);
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([]);
    expect(await read(files(EARLIER), { ...held, version: at(EARLIER) }).result).toMatchObject({
      state: 'read',
    });
  });

  it('is none for a file that a commit lacks, a part of a commit, a day, or a tag', async () => {
    const missing = { [raw('spec.md', EARLIER)]: NOT_FOUND };
    const request = { entry: entry(LISTED), version: at(EARLIER) };
    expect(await read(missing, request).result).toEqual({ state: 'no_such_version' });
    for (const name of [EARLIER.slice(0, 7), '2023-08-01', TAG]) {
      const { requests, result } = read({}, { entry: entry(LISTED), version: at(name) });
      expect(await result).toEqual({ state: 'no_such_version' });
      expect(requests).toEqual([]);
    }
  });
});

describe('a document of one file', () => {
  const url = raw('annotations.md', LISTED);
  const file = { ...markdown(fixtureText('github/image-spec/annotations.md')), etag: '"c"' };
  const single = { ...entry(LISTED), textUrl: url };

  it('has the stamp of its host, and is asked for with it', async () => {
    const { io, requests } = fakeHosts({ [url]: file });
    const first = await readRepositoryDocument({ entry: single }, io);
    expect(first).toMatchObject({
      state: 'read',
      document: { partial: false, stamp: { readAt: READ_AT, etag: '"c"' }, version: LISTED },
    });
    const again = await readRepositoryDocument({ entry: single, have: have('"c"') }, io);
    expect(again).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([{ url }, { url, ifNoneMatch: '"c"' }]);
  });

  it('is not a list of links, and reads none of them', async () => {
    const { io, requests } = fakeHosts({ [url]: file });
    const result = await readRepositoryDocument(
      { entry: single, addresses: [text('manifest')] },
      io,
    );
    expect(result).toMatchObject({ state: 'read', document: { partial: false } });
    expect(requests).toEqual([{ url }]);
  });

  it('has no text without an address for it', async () => {
    const { textUrl: _, ...bare } = single;
    const { io } = fakeHosts({});
    const none = { state: 'unreadable', why: 'no_text' };
    expect(await readRepositoryDocument({ entry: bare }, io)).toEqual(none);
    const elsewhere = { ...bare, textUrl: 'https://opencontainers.org/spec.md' };
    expect(await readRepositoryDocument({ entry: elsewhere }, io)).toEqual(none);
  });
});

describe('the versions of an entry', () => {
  const commits = (query: string) => `https://api.github.com/repos/${IMAGE}/commits?${query}`;
  const ANSWER = json(fixtureText('github/commits.json'));

  it('are the release itself, from its day on', async () => {
    const { io, requests } = fakeHosts({});
    const itself = {
      version: '1.1.1',
      published: '2025-03-03',
      isLatest: true,
      url: blob('spec.md', TAG),
      textUrl: raw('spec.md', TAG),
    };
    const versions = (until?: string) =>
      repositoryVersions(entry(), io, { hasPages: true, ...(until && { until }) });
    expect(await versions()).toEqual([itself]);
    expect(await versions('2025-03-03')).toEqual([itself]);
    expect(await versions('2025-03-02')).toEqual([]);
    const { published: _, ...undated } = entry();
    expect(await repositoryVersions(undated, io, { hasPages: true, until: '2026-01-01' })).toEqual(
      [],
    );
    expect(requests).toEqual([]);
  });

  it.each([
    ['one file', 'docs/spec.md', false, 'path=docs%2Fspec.md&per_page=100'],
    ['the folder of several files', 'docs/spec.md', true, 'path=docs&per_page=100'],
    ['the whole repository', 'spec.md', true, 'path=&per_page=100'],
  ])('are the commits of a draft: to %s', async (_, path, hasPages, query) => {
    const { io, requests } = fakeHosts({ [commits(query)]: ANSWER });
    const draft = { ...entry(LISTED), textUrl: raw(path, LISTED) };
    const found = await repositoryVersions(draft, io, { hasPages });
    expect(found).toHaveLength(3);
    expect(found[0]).toEqual({
      version: LISTED,
      published: '2024-10-13',
      isLatest: true,
      url: blob(path, LISTED),
      textUrl: raw(path, LISTED),
    });
    expect(requests).toEqual([{ url: commits(query) }]);
  });

  it('are the last commit of a day', async () => {
    const url = commits('path=spec.md&per_page=1&until=2024-10-13T23%3A59%3A59Z');
    const { io, requests } = fakeHosts({ [url]: ANSWER });
    await repositoryVersions(entry(LISTED), io, { hasPages: false, until: '2024-10-13' });
    expect(requests).toEqual([{ url }]);
  });

  it('can not be told for a draft without a file', async () => {
    const { textUrl: _, ...bare } = entry(LISTED);
    const { io } = fakeHosts({});
    await expect(repositoryVersions(bare, io, { hasPages: false })).rejects.toThrow(
      'OCI-IMAGE-draft',
    );
  });
});

it('prints blocks with the marks of their lists', () => {
  expect(
    printedText([
      { kind: 'paragraph', text: 'Changes:' },
      { kind: 'list_item', text: 'One', depth: 1, marker: '1.' },
      { kind: 'list_item', text: 'Two', depth: 1 },
      { kind: 'code', text: 'three' },
    ]),
  ).toBe('Changes:\n\n1. One\n\n- Two\n\nthree');
  expect(printedText([])).toBe('');
});
