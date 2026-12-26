/**
 * @fileoverview WHATWG's standards: the list of them, the text of each as it is now, at a commit, and as a Review Draft, and the commits between two texts. What becomes of the markup is tested beside `shared/profiles/bikeshed.ts`.
 * @module tests/services/sources/whatwg
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry, DocumentVersion, ParsedDocument } from '../../../src/domain/model.js';
import type { ReadRequest, ReadResult } from '../../../src/services/sources/source-adapter.js';
import { whatwgAdapter } from '../../../src/services/sources/whatwg.js';
import { type FakePage, fakeHosts, READ_AT } from '../../helpers/fake-hosts.js';
import { fixtureJson, fixtureText } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { replaced } from '../../helpers/nist-site.js';
import { contentsOf, HTML, htmlPage, htmlStandard } from '../../helpers/whatwg-site.js';

const INDEX = 'https://raw.githubusercontent.com/w3c/webref/main/ed/index.json';
const URL_STANDARD = 'https://url.spec.whatwg.org/';
const COMMITS = 'https://api.github.com/repos/whatwg/url/commits';
const NOW = 'a08ef586d5425254f5555838ab91ef80445b5843';
const SEPTEMBER = '8e14777cfa145b08a9fb735fe580ec0c366564c3';
const UNAVAILABLE = {
  code: JsonRpcErrorCode.ServiceUnavailable,
  data: { reason: 'source_unavailable' },
};

const urlPage = fixtureText('whatwg/url.html');

interface IndexFile {
  results: { organization: string; [field: string]: unknown }[];
}
const indexFile = () => fixtureJson('whatwg/index.json') as IndexFile;
const listPage = (index: unknown = indexFile()): FakePage => ({
  body: JSON.stringify(index),
  etag: 'W/"index"',
});
const load = (page: FakePage) => {
  const { io, requests } = fakeHosts({ [INDEX]: page });
  return { list: whatwgAdapter.loadList('whatwg', undefined, io), requests };
};

let entries: ReadonlyMap<string, CatalogEntry>;
beforeAll(async () => {
  entries = catalogEntries(listedIn(await load(listPage()).list));
});
const entry = (id: string) => entryIn(entries, id);

function read(
  pages: Record<string, FakePage>,
  request: Partial<ReadRequest> = {},
  id = 'whatwg-url',
) {
  const { io, requests } = fakeHosts(pages);
  const result = whatwgAdapter.read?.({ entry: entry(id), ...request }, io);
  if (result === undefined) throw new Error('The source reads nothing.');
  return { result, requests };
}

const documentOf = (result: ReadResult): ParsedDocument => {
  if (result.state !== 'read') throw new Error(`The result is ${JSON.stringify(result)}.`);
  return result.document;
};

const older = (version: string): DocumentVersion => ({ version, isLatest: false, url: '' });

describe('the list', () => {
  it('has the 27 standards of webref’s index, and nobody else’s', async () => {
    expect(new Set(indexFile().results.map(({ organization }) => organization)).size).toBe(3);
    const { list, requests } = load(listPage());
    const listed = listedIn(await list);
    expect(listed).toHaveLength(27);
    expect(requests).toEqual([{ url: INDEX }]);
    expect(listed.filter(({ id }) => /-(?:url|html|bluetooth-scanning)$/.test(id))).toEqual([
      {
        id: 'whatwg-bluetooth-scanning',
        body: 'whatwg',
        // The host's name is Web Bluetooth's.
        aliases: ['Web Bluetooth Scanning'],
        title: 'Web Bluetooth Scanning',
        series: 'whatwg-bluetooth-scanning',
        seriesDefault: true,
        published: '2026-06-03',
        status: 'Draft Community Group Report',
        url: 'https://bluetooth.spec.whatwg.org/scanning.html',
        textUrl: 'https://bluetooth.spec.whatwg.org/scanning.html',
        indexable: true,
        version: '2e451c162f6a3f2277f86104223de4630710506e',
      },
      {
        id: 'whatwg-html',
        body: 'whatwg',
        aliases: ['HTML', 'html.spec.whatwg.org'],
        title: 'HTML Standard',
        series: 'whatwg-html',
        seriesDefault: true,
        published: '2026-12-21',
        status: 'Living Standard',
        url: HTML,
        textUrl: HTML,
        indexable: true,
      },
      {
        id: 'whatwg-url',
        body: 'whatwg',
        aliases: ['URL', 'url.spec.whatwg.org'],
        title: 'URL Standard',
        series: 'whatwg-url',
        seriesDefault: true,
        published: '2026-12-08',
        status: 'Living Standard',
        url: URL_STANDARD,
        textUrl: URL_STANDARD,
        indexable: true,
        version: NOW,
      },
    ]);
  });

  it('has one draft, and nothing that isn’t in force', () => {
    const all = [...entries.values()];
    expect(all.filter(({ currency }) => currency.isCurrent !== true)).toEqual([]);
    expect(all.filter(({ currency }) => currency.isDraft !== false).map(({ id }) => id)).toEqual([
      'whatwg-bluetooth-scanning',
    ]);
  });

  it('isn’t sent again when it is the one that is stored', async () => {
    const { io, requests } = fakeHosts({ [INDEX]: listPage() });
    const first = await whatwgAdapter.loadList('whatwg', undefined, io);
    expect(first.stamp).toEqual({ etag: 'W/"index"', readAt: READ_AT });
    const second = await whatwgAdapter.loadList('whatwg', first.stamp, io);
    expect(second.state).toBe('unchanged');
    expect(requests).toEqual([{ url: INDEX }, { url: INDEX, ifNoneMatch: 'W/"index"' }]);
  });

  const withStandards = (count: number) => {
    const { results } = indexFile();
    return {
      results: results.filter(({ organization }) => organization === 'WHATWG').slice(0, count),
    };
  };

  it('is whole from 20 standards on', async () => {
    expect(listedIn(await load(listPage(withStandards(20))).list)).toHaveLength(20);
    await expect(load(listPage(withStandards(19))).list).rejects.toMatchObject(UNAVAILABLE);
  });

  const withRow = (fields: Record<string, unknown>) => {
    const index = indexFile();
    const row = index.results.find(({ shortname }) => shortname === 'url');
    return {
      ...index,
      results: index.results.map((each) => (each === row ? { ...row, ...fields } : each)),
    };
  };

  it.each<[string, unknown]>([
    ['no results', {}],
    ['a standard without a title', withRow({ title: undefined })],
    ['a date that is none', withRow({ date: '31 February 2026' })],
    ['a commit in short', withRow({ revision: NOW.slice(0, 7) })],
  ])('fails for an index with %s', async (_, index) => {
    await expect(load(listPage(index)).list).rejects.toMatchObject(UNAVAILABLE);
  });

  it('is the only one, read once a day', () => {
    expect(whatwgAdapter.lists).toEqual([{ id: 'whatwg', bodies: ['whatwg'], refreshHours: 24 }]);
  });
});

describe('a standard on one page', () => {
  it('is read as it is now, with its commit, its date, and its terms', async () => {
    const stored = { etag: 'W/"old"', readAt: READ_AT };
    const { result, requests } = read(
      { [URL_STANDARD]: htmlPage(urlPage, { etag: 'W/"new"' }) },
      { have: stored },
    );
    const { convention, legal, sections, ...document } = documentOf(await result);
    expect(requests).toEqual([{ url: URL_STANDARD, ifNoneMatch: 'W/"old"' }]);
    expect(document).toEqual({
      entryId: 'whatwg-url',
      version: NOW,
      isLatest: true,
      partial: false,
      stamp: { etag: 'W/"new"', readAt: READ_AT },
      statusText: 'Living Standard — Last Updated 8 December 2026',
      copyright: 'Copyright © WHATWG (Apple, Google, Mozilla, Microsoft).',
    });
    expect(legal?.split('\n\n')).toEqual([
      'Copyright © WHATWG (Apple, Google, Mozilla, Microsoft). This work is licensed under a Creative Commons Attribution 4.0 International License. To the extent portions of it are incorporated into source code, such portions in the source code are licensed under the BSD 3-Clause License instead.',
      'This is the Living Standard. Those interested in the patent-review version should view the Living Standard Review Draft.',
    ]);
    expect(convention).toMatchObject({
      caseRule: 'any',
      url: 'https://infra.spec.whatwg.org/#conformance',
    });
    expect(sections.at(-1)?.url).toBe(`${URL_STANDARD}#idl-index`);
  });

  it('takes the Infra Standard’s words for its keywords, which are those on its page', async () => {
    const infra = 'https://infra.spec.whatwg.org/';
    const own = documentOf(
      await read({ [infra]: htmlPage(fixtureText('whatwg/infra.html')) }, {}, 'whatwg-infra')
        .result,
    );
    const other = documentOf(await read({ [URL_STANDARD]: htmlPage(urlPage) }).result);
    const quoted = other.convention?.quote.split('\n') ?? [];
    expect(quoted).toHaveLength(4);
    const printed = own.sections
      .filter(({ id }) => id === 'conformance' || id === 'algorithm-conformance')
      .flatMap(({ blocks }) => blocks.map(({ text }) => text));
    expect(printed).toEqual(expect.arrayContaining(quoted));
    expect(own.convention).toMatchObject({ caseRule: 'any', url: `${infra}#conformance` });
  });

  it('keeps a convention of its own, as the page beside Web Bluetooth does', async () => {
    const url = 'https://bluetooth.spec.whatwg.org/scanning.html';
    const page = htmlPage(fixtureText('whatwg/scanning.html'));
    const { result } = read({ [url]: page }, {}, 'whatwg-bluetooth-scanning');
    expect(documentOf(await result)).toMatchObject({
      statusText: 'Draft Community Group Report, 3 June 2026',
      version: '2e451c162f6a3f2277f86104223de4630710506e',
      convention: { caseRule: 'any', url: `${url}#w3c-conventions` },
    });
  });

  it('isn’t parsed again when it is the one that is stored', async () => {
    const pages = {
      [URL_STANDARD]: htmlPage(urlPage, { lastModified: 'Tue, 08 Dec 2026 12:35:41 GMT' }),
    };
    const { stamp } = documentOf(await read(pages).result);
    const { result, requests } = read(pages, { have: stamp });
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([
      { url: URL_STANDARD, ifModifiedSince: 'Tue, 08 Dec 2026 12:35:41 GMT' },
    ]);
  });

  it('is a broken link when its page is gone', async () => {
    const { result } = read({ [URL_STANDARD]: { status: 404 } });
    expect(await result).toEqual({ state: 'unreadable', why: 'broken_link' });
  });

  const lastHeading = urlPage.lastIndexOf('<h2');
  it.each<[string, FakePage]>([
    ['an address that leads elsewhere', htmlPage(urlPage, { finalUrl: 'https://whatwg.org/' })],
    ['another standard', htmlPage(fixtureText('whatwg/fetch.html'))],
    ['an error page', htmlPage('<!doctype html><title>Error</title><p>Try again later.</p>')],
    ['an empty body', htmlPage('')],
    ['a page that ends in its last section', htmlPage(urlPage.slice(0, lastHeading + 200))],
    ['a page that ends before its last section', htmlPage(`${urlPage.slice(0, lastHeading)}</p>`)],
    ['a page that names no commit', htmlPage(replaced(urlPage, NOW, 'main'))],
  ])('fails for %s', async (_, page) => {
    await expect(read({ [URL_STANDARD]: page }).result).rejects.toMatchObject(UNAVAILABLE);
  });

  it('stops where the caller cancels, with the caller’s own error', async () => {
    const reason = new Error('The caller left.');
    const { io } = fakeHosts({ [URL_STANDARD]: htmlPage(urlPage) }, AbortSignal.abort(reason));
    await expect(whatwgAdapter.read?.({ entry: entry('whatwg-url') }, io)).rejects.toBe(reason);
  });
});

describe('the HTML Standard', () => {
  const readHtml = (pages: Record<string, FakePage>, request: Partial<ReadRequest> = {}) =>
    read(pages, request, 'whatwg-html');
  const contents = contentsOf(fixtureText('whatwg/html/index.html'));

  it('is read from its 61 pages as one document, in the order of its contents', async () => {
    const pages = htmlStandard();
    const { result, requests } = readHtml(pages);
    const { sections, ...document } = documentOf(await result);
    expect(document).toMatchObject({
      version: 'dfb63a41172a0a91253f9165cf6db69cd6a396ca',
      partial: false,
      isLatest: true,
      statusText: 'Living Standard — Last Updated 21 December 2026',
      copyright: 'Copyright © WHATWG (Apple, Google, Mozilla, Microsoft).',
    });
    expect(requests[0]).toEqual({ url: HTML });
    const { [`${HTML}fragment-links.json`]: _, ...text } = pages;
    expect(requests.map(({ url }) => url).sort()).toEqual(Object.keys(text).sort());
    expect(requests).toHaveLength(61);
    const front = ['front', 'table-of-contents', 'contents'];
    expect(sections.map(({ id }) => id)).toEqual([...front, ...contents.map(({ id }) => id)]);
  });

  it('puts a page that begins below the top under the section its number names, on another page', async () => {
    const { sections } = documentOf(await readHtml(htmlStandard()).result);
    const rows = sections
      .filter(({ number }) => /^4(?:$|\.10)/.test(number ?? ''))
      .map(({ id, level, number, parent, url }) => [number, id, level, parent, url]);
    const forms = `${HTML}forms.html#`;
    const control = `${HTML}form-control-infrastructure.html#`;
    expect(rows).toEqual([
      ['4', 'semantics', 1, undefined, `${HTML}semantics.html#semantics`],
      ['4.10', 'forms', 2, 'semantics', `${forms}forms`],
      ['4.10.1', 'introduction-4', 3, 'forms', `${forms}introduction-4`],
      [
        '4.10.1.1',
        "writing-a-form's-user-interface",
        4,
        'introduction-4',
        `${forms}writing-a-form's-user-interface`,
      ],
      ['4.10.2', 'categories', 3, 'forms', `${forms}categories`],
      ['4.10.3', 'the-form-element', 3, 'forms', `${forms}the-form-element`],
      ['4.10.5', 'the-input-element', 3, 'forms', `${HTML}input.html#the-input-element`],
      ['4.10.6', 'the-button-element', 3, 'forms', `${HTML}form-elements.html#the-button-element`],
      [
        '4.10.18',
        'form-control-infrastructure',
        3,
        'forms',
        `${control}form-control-infrastructure`,
      ],
      [
        '4.10.18.3',
        'association-of-controls-and-forms',
        4,
        'form-control-infrastructure',
        `${control}association-of-controls-and-forms`,
      ],
    ]);
  });

  it('is read from the one page that has the section asked for', async () => {
    const addresses = [{ kind: 'number', value: '4.10.3' }] as const;
    const { result, requests } = readHtml(htmlStandard(), { addresses });
    const { partial, sections } = documentOf(await result);
    expect(requests).toEqual([{ url: HTML }, { url: `${HTML}forms.html` }]);
    expect(partial).toBe(true);
    expect(sections.map(({ id }) => id)).toContain('the-form-element');
  });

  it('finds the page of a term by the site’s own list of ids', async () => {
    const addresses = [{ kind: 'anchor', value: 'form-owner' }] as const;
    const { result, requests } = readHtml(htmlStandard(), { addresses });
    const { sections } = documentOf(await result);
    expect(requests.map(({ url }) => url)).toEqual([
      HTML,
      `${HTML}fragment-links.json`,
      `${HTML}form-control-infrastructure.html`,
    ]);
    const defined = sections.flatMap(({ blocks }) => blocks.flatMap(({ defines = [] }) => defines));
    expect(defined).toContainEqual({ term: 'form owner', id: 'form-owner' });
  });

  it('needs no other page for an id on the first', async () => {
    const addresses = [{ kind: 'anchor', value: 'table-of-contents' }] as const;
    const { result, requests } = readHtml(htmlStandard(), { addresses });
    expect(documentOf(await result).partial).toBe(true);
    expect(requests.map(({ url }) => url)).toEqual([HTML, `${HTML}fragment-links.json`]);
  });

  it('is read whole before it is said that an id is not there', async () => {
    const addresses = [{ kind: 'anchor', value: 'no-such-id' }] as const;
    const { result, requests } = readHtml(htmlStandard(), { addresses });
    expect(documentOf(await result).partial).toBe(false);
    expect(requests).toHaveLength(62);
  });

  it('isn’t read when its first page is the one that is stored', async () => {
    const have = { etag: 'W/"6b297c9f-25edb"', readAt: READ_AT };
    const { result, requests } = readHtml(htmlStandard(), { have });
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([{ url: HTML, ifNoneMatch: 'W/"6b297c9f-25edb"' }]);
  });

  /** The first page with the contents cut to so many pages, itself among them. */
  function withPages(count: number): Record<string, FakePage> {
    const index = fixtureText('whatwg/html/index.html');
    const names = [...new Set(contents.map(({ page }) => page))].slice(count - 1);
    const cut = names.reduce(
      (html, name) => html.replaceAll(new RegExp(`href="?${name}\\.html#`, 'g'), 'data-was="'),
      index,
    );
    return { ...htmlStandard(), [HTML]: htmlPage(cut) };
  }

  it('is whole from 45 pages on', async () => {
    expect((await readHtml(withPages(45)).result).state).toBe('read');
    await expect(readHtml(withPages(44)).result).rejects.toMatchObject(UNAVAILABLE);
  });

  const forms = fixtureText('whatwg/html/forms.html');
  it.each<[string, string, FakePage]>([
    ['is of another day', 'forms.html', htmlPage(replaced(forms, '21 December', '22 December'))],
    ['was cut off', 'forms.html', htmlPage(forms.trimEnd().slice(0, -6))],
    ['lacks a section', 'forms.html', htmlPage(replaced(forms, 'id=categories>', 'id=other>'))],
    ['is missing', 'forms.html', { status: 404 }],
    ['is the list of ids in another form', 'fragment-links.json', { body: '["forms"]' }],
    ['is a list of ids with one of no page', 'fragment-links.json', { body: '{"form-owner":1}' }],
  ])('fails when a page %s', async (_, name, page) => {
    const addresses = [
      { kind: 'number', value: '4.10' },
      { kind: 'anchor', value: 'form-owner' },
    ] as const;
    const pages = { ...htmlStandard(), [`${HTML}${name}`]: page };
    await expect(readHtml(pages, { addresses }).result).rejects.toMatchObject(UNAVAILABLE);
  });
});

/** The page of a commit, matching the real Bikeshed snapshot heading and title format. */
const snapshot = (sha: string, date: string, withCommitHeading = true) =>
  htmlPage(
    replaced(
      replaced(
        replaced(
          withCommitHeading
            ? replaced(
                replaced(
                  urlPage,
                  '<title>URL Standard</title>',
                  `<title>URL Standard Commit ${sha} Snapshot</title>`,
                ),
                '<h1 class="allcaps no-ref p-name" id="title">URL</h1>',
                `<h1 class="allcaps no-ref p-name" id="title">URL <small>(<a href="https://github.com/whatwg/url/commit/${sha}">Commit ${sha}</a>)</small></h1>`,
              )
            : urlPage,
          NOW,
          sha,
        ),
        'Living Standard — Last Updated',
        'Commit Snapshot — Last Updated',
      ),
      '8 December 2026</time>',
      `${date}</time>`,
    ),
  );
const snapshotUrl = (sha: string) => `${URL_STANDARD}commit-snapshots/${sha}/`;

describe('an older text', () => {
  const september = snapshot(SEPTEMBER, '10 September 2026');

  it.each([SEPTEMBER, SEPTEMBER.toUpperCase()])('is read at its commit, %s', async (version) => {
    const { result, requests } = read(
      { [snapshotUrl(SEPTEMBER)]: september },
      { version: older(version) },
    );
    expect(documentOf(await result)).toMatchObject({
      version: SEPTEMBER,
      isLatest: false,
      partial: false,
      statusText: 'Commit Snapshot — Last Updated 10 September 2026',
    });
    expect(requests).toEqual([{ url: snapshotUrl(SEPTEMBER) }]);
  });

  it('still reads an older snapshot headed with the plain name, and refuses another standard', async () => {
    const plain = snapshot(SEPTEMBER, '10 September 2026', false);
    const { result } = read({ [snapshotUrl(SEPTEMBER)]: plain }, { version: older(SEPTEMBER) });
    expect(documentOf(await result).version).toBe(SEPTEMBER);

    const other = htmlPage(
      replaced(
        replaced(
          replaced(urlPage, NOW, SEPTEMBER),
          '<title>URL Standard</title>',
          `<title>Fetch Standard Commit ${SEPTEMBER} Snapshot</title>`,
        ),
        '<h1 class="allcaps no-ref p-name" id="title">URL</h1>',
        `<h1 class="allcaps no-ref p-name" id="title">Fetch <small>(<a href="https://github.com/whatwg/fetch/commit/${SEPTEMBER}">Commit ${SEPTEMBER}</a>)</small></h1>`,
      ),
    );
    await expect(
      read({ [snapshotUrl(SEPTEMBER)]: other }, { version: older(SEPTEMBER) }).result,
    ).rejects.toMatchObject(UNAVAILABLE);
  });

  it('is found by the first digits of its commit', async () => {
    const { result, requests } = read(
      { [`${COMMITS}/8e14777`]: { body: SEPTEMBER }, [snapshotUrl(SEPTEMBER)]: september },
      { version: older('8e14777') },
    );
    expect(documentOf(await result).version).toBe(SEPTEMBER);
    expect(requests.map(({ url }) => url)).toEqual([`${COMMITS}/8e14777`, snapshotUrl(SEPTEMBER)]);
  });

  it('isn’t asked for when GitHub answers with something else', async () => {
    const pages = { [`${COMMITS}/8e14777`]: { body: '<!doctype html>' } };
    const { result, requests } = read(pages, { version: older('8e14777') });
    await expect(result).rejects.toMatchObject(UNAVAILABLE);
    expect(requests).toHaveLength(1);
  });

  it('of a second page on a host is that page at the commit', async () => {
    const sha = '2e451c162f6a3f2277f86104223de4630710506e';
    const url = `https://bluetooth.spec.whatwg.org/commit-snapshots/${sha}/scanning.html`;
    const page = htmlPage(fixtureText('whatwg/scanning.html'));
    const { result } = read({ [url]: page }, { version: older(sha) }, 'whatwg-bluetooth-scanning');
    expect(documentOf(await result).version).toBe(sha);
  });

  const DRAFT = 'https://html.spec.whatwg.org/review-drafts/2026-07/';
  const draft = htmlPage(fixtureText('whatwg/html/review-draft-2026-07.html'));

  it('is a Review Draft by its month, on one page', async () => {
    const { result, requests } = read(
      { [DRAFT]: draft },
      { version: older('2026-07') },
      'whatwg-html',
    );
    const { sections, ...document } = documentOf(await result);
    expect(document).toMatchObject({
      version: '2026-07',
      isLatest: false,
      partial: false,
      statusText: 'Review Draft — Published 17 July 2026',
    });
    expect(sections.at(-1)?.url).toBe(`${DRAFT}#ipr`);
    expect(requests).toEqual([{ url: DRAFT }]);
  });

  it.each<[string, string, Record<string, FakePage>]>([
    ['a commit without a page', SEPTEMBER, { [snapshotUrl(SEPTEMBER)]: { status: 404 } }],
    ['digits that no commit has', '1234567', { [`${COMMITS}/1234567`]: { status: 422 } }],
    [
      'a month without a draft',
      '2026-06',
      { [`${URL_STANDARD}review-drafts/2026-06/`]: { status: 404 } },
    ],
    ['six digits', '8e1477', {}],
    ['a word', 'latest', {}],
    ['a day', '2026-07-17', {}],
  ])('isn’t there for %s', async (_, version, pages) => {
    const { result, requests } = read(pages, { version: older(version) });
    expect(await result).toEqual({ state: 'no_such_version' });
    expect(requests.map(({ url }) => url)).toEqual(Object.keys(pages));
  });

  it.each([SEPTEMBER, '8e14777', '2026-07'])(
    'is never read to fill the index: %s',
    async (name) => {
      const { io, requests } = fakeHosts({});
      const request = { entry: entry('whatwg-url'), version: older(name) };
      const result = await whatwgAdapter.read?.(request, { ...io, priority: 'fill' });
      expect(result).toEqual({ state: 'unreadable', why: 'no_text' });
      expect(requests).toEqual([]);
    },
  );

  it.each<[string, string, string, FakePage]>([
    ['another commit', SEPTEMBER, snapshotUrl(SEPTEMBER), htmlPage(urlPage)],
    ['the living text', '2026-12', `${URL_STANDARD}review-drafts/2026-12/`, htmlPage(urlPage)],
    [
      'an address that leads to the living text',
      SEPTEMBER,
      snapshotUrl(SEPTEMBER),
      { ...september, finalUrl: URL_STANDARD },
    ],
    ['another month', '2026-01', 'https://html.spec.whatwg.org/review-drafts/2026-01/', draft],
  ])('fails for %s', async (_, version, url, page) => {
    const id = url.includes('//html.') ? 'whatwg-html' : 'whatwg-url';
    const { result } = read({ [url]: page }, { version: older(version) }, id);
    await expect(result).rejects.toMatchObject(UNAVAILABLE);
  });
});

interface CommitRow {
  sha: string;
}
const commitRows = () => fixtureJson('whatwg/url-commits.json') as CommitRow[];

describe('the version on a day', () => {
  const address = (date: string) => `${COMMITS}?until=${date}T23%3A59%3A59Z&per_page=1`;
  const versionAt = (date: string, body: unknown) => {
    const { io, requests } = fakeHosts({ [address(date)]: { body: JSON.stringify(body) } });
    return { found: whatwgAdapter.versionAt?.(entry('whatwg-url'), date, io), requests };
  };

  it('is the last commit of it, dated by when it was committed', async () => {
    // Written on 2 July.
    const july = commitRows().filter(({ sha }) => sha.startsWith('9dc3827'));
    expect(july).toHaveLength(1);
    const { found, requests } = versionAt('2026-08-01', july);
    const url = snapshotUrl(july[0]?.sha ?? '');
    expect(await found).toEqual({
      version: july[0]?.sha,
      published: '2026-07-06',
      isLatest: false,
      url,
      textUrl: url,
    });
    expect(requests).toEqual([{ url: address('2026-08-01') }]);
  });

  it('is the latest one when the list has the same commit', async () => {
    const { found } = versionAt('2026-12-20', commitRows().slice(0, 1));
    expect(await found).toMatchObject({ version: NOW, isLatest: true, published: '2026-12-08' });
  });

  it.each([
    ['whatwg-url', '2026-12-21', NOW],
    ['whatwg-url', '2027-01-15', NOW],
    // The list has no commit of it.
    ['whatwg-html', '2026-12-21', '2026-12-21'],
  ])('is the text of %s as it is now for a day that isn’t over: %s', async (id, date, version) => {
    vi.useFakeTimers({ now: Date.parse('2026-12-21T18:00:00Z'), toFake: ['Date'] });
    try {
      const { io, requests } = fakeHosts({});
      const { published, textUrl, url } = entry(id);
      expect(await whatwgAdapter.versionAt?.(entry(id), date, io)).toEqual({
        version,
        isLatest: true,
        published,
        url,
        textUrl,
      });
      expect(requests).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is none before the first commit', async () => {
    expect(await versionAt('2001-01-01', []).found).toBeUndefined();
  });

  it('fails for an answer that isn’t a list of commits', async () => {
    const { found } = versionAt('2026-08-01', { message: 'Not Found' });
    await expect(found).rejects.toMatchObject(UNAVAILABLE);
  });
});

describe('the changes between two texts', () => {
  let living: ParsedDocument;
  let september: ParsedDocument;
  beforeAll(async () => {
    living = documentOf(await read({ [URL_STANDARD]: htmlPage(urlPage) }).result);
    const pages = { [snapshotUrl(SEPTEMBER)]: snapshot(SEPTEMBER, '10 September 2026') };
    september = documentOf(await read(pages, { version: older(SEPTEMBER) }).result);
  });
  const changes = (from: ParsedDocument, to: ParsedDocument, query: string, rows: unknown) => {
    const { io, requests } = fakeHosts({ [`${COMMITS}?${query}`]: { body: JSON.stringify(rows) } });
    return { stated: whatwgAdapter.statedChanges?.(from, to, io), requests };
  };
  const SINCE = 'since=2026-09-09T00%3A00%3A00.000Z&per_page=100';

  it('are the commits after the older one, newest first, in their authors’ words', async () => {
    const { stated, requests } = changes(september, living, `${SINCE}&sha=${NOW}`, commitRows());
    const found = await stated;
    expect(requests).toHaveLength(1);
    expect(found?.more).toBeUndefined();
    expect(found?.changes.map(({ title }) => title)).toEqual([
      'Editorial: put parameter names before their types',
      'Add exclude scheme to the URL serializer',
      'Editorial: clarify when IPv4 out-of-range parts cause failure',
      'Editorial: fix the file-invalid-Windows-drive-letter example',
      'Meta: update repository files',
      'Make the search setter keep searchParams in sync with the query',
      "Editorial: use Infra's equality for hosts, URLs, and URL paths",
    ]);
    expect(found?.changes[6]).toEqual({
      title: "Editorial: use Infra's equality for hosts, URLs, and URL paths",
      text: 'Follows https://github.com/whatwg/infra/pull/710',
      url: 'https://github.com/whatwg/url/commit/dcd3d6b938b5ca672c06e54716ee0e76a0199f7a',
    });
  });

  it('up to a Review Draft are those up to its day', async () => {
    const draft = {
      ...living,
      version: '2026-08',
      statusText: 'Review Draft — Published 18 August 2026',
    };
    const query = `${SINCE}&until=2026-08-18T23%3A59%3A59Z`;
    const { stated } = changes(september, draft, query, []);
    expect(await stated).toEqual({ changes: [] });
  });

  /** So many commits, none of them the older text. */
  const many = (count: number) => Array.from({ length: count }, (_, i) => commitRows()[i % 7]);

  it('name the whole list and report the cut when there are 100, and not when there are 99', async () => {
    const query = `${SINCE}&sha=${NOW}`;
    const full = await changes(september, living, query, many(100)).stated;
    expect(full?.changes).toHaveLength(100);
    expect(full?.more).toBe(`https://github.com/whatwg/url/compare/${SEPTEMBER}...${NOW}`);
    expect(full?.limited).toEqual({ count: 100, oldest: '2026-11-19' });
    const short = await changes(september, living, query, many(99)).stated;
    expect(short?.changes).toHaveLength(99);
    expect(short?.more).toBeUndefined();
    expect(short?.limited).toBeUndefined();
    const draft = { ...september, version: '2026-09' };
    const draftFull = await changes(draft, living, query, many(100)).stated;
    expect(draftFull?.more).toBe('https://github.com/whatwg/url/commits/main/?since=2026-09-09');
    expect(draftFull?.limited).toEqual({ count: 100, oldest: '2026-11-19' });
  });

  it('are none for a text without a date', async () => {
    const { stated, requests } = changes(
      { ...september, statusText: 'Living Standard' },
      living,
      '',
      [],
    );
    expect(await stated).toEqual({ changes: [] });
    expect(requests).toEqual([]);
  });
});
