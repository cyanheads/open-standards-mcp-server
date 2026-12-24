/**
 * @fileoverview The source for CommonMark: its list of versions, the exact code of the examples, the changes it states, and what happens when a page isn't the one that was asked for. The structure of a page is in `shared/profiles/commonmark.test.ts`.
 * @module tests/services/sources/commonmark
 */

import { describe, expect, it } from 'vitest';
import type { CatalogEntry, ParsedDocument } from '../../../src/domain/model.js';
import { commonmarkAdapter } from '../../../src/services/sources/commonmark.js';
import type { ListedEntry } from '../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureJson, fixtureText } from '../../helpers/fixtures.js';
import { replaced } from '../../helpers/nist-site.js';

const SITE = 'https://spec.commonmark.org/';
const CHANGES = `${SITE}changelog.txt`;
const UNAVAILABLE = { code: -32000, data: { reason: 'source_unavailable' } };

const htmlPage = (body: string, more: Partial<FakePage> = {}): FakePage => ({
  body,
  contentType: 'text/html; charset=utf-8',
  ...more,
});
/** What the site sends for an address that it doesn't have. */
const notFound: FakePage = { ...htmlPage(fixtureText('commonmark/404.html')), status: 404 };
const listText = fixtureText('commonmark/index.html');

function load(page: FakePage = htmlPage(listText), have?: { etag: string }) {
  const { io, requests } = fakeHosts({ [SITE]: page });
  const stamp = have && { ...have, readAt: '2026-12-23T00:00:00.000Z' };
  return { list: commonmarkAdapter.loadList('commonmark', stamp, io), requests };
}

async function entriesOf(page?: FakePage): Promise<ListedEntry[]> {
  const list = await load(page).list;
  if (list.state !== 'loaded') throw new Error(`The list is ${list.state}.`);
  return list.entries;
}

/** The versions and their dates, copied from the page. */
const PRINTED = [
  ['0.31.2', '2024-01-28'],
  ['0.30', '2021-06-19'],
  ['0.29', '2019-04-06'],
  ['0.28', '2017-08-01'],
  ['0.27', '2016-11-18'],
  ['0.26', '2016-07-15'],
  ['0.25', '2016-03-24'],
  ['0.24', '2016-01-12'],
  ['0.23', '2015-12-29'],
  ['0.22', '2015-08-23'],
  ['0.21', '2015-07-14'],
  ['0.20', '2015-06-08'],
  ['0.19', '2015-04-27'],
  ['0.18', '2015-03-03'],
  ['0.17', '2015-01-24'],
  ['0.16', '2015-01-14'],
  ['0.15', '2014-12-31'],
  ['0.14', '2014-12-10'],
  ['0.13', '2014-12-10'],
  ['0.12', '2014-11-10'],
  ['0.11', '2014-11-10'],
  ['0.10', '2014-11-06'],
  ['0.9', '2014-11-04'],
  ['0.8', '2014-11-03'],
  ['0.7', '2014-10-28'],
  ['0.6', '2014-10-26'],
  ['0.5', '2014-10-25'],
];

/** The lines of the list. */
const rowsOf = (html: string) => html.match(/<li>[\s\S]*?<\/li>\n/g) ?? [];
const withRows = (change: (rows: string[]) => string[]) => {
  const rows = rowsOf(listText);
  expect(rows).toHaveLength(27);
  return replaced(listText, rows.join(''), change(rows).join(''));
};

describe('the list of versions', () => {
  it('has every version that the page prints, with its date and its standing', async () => {
    expect(
      (await entriesOf()).map(({ indexable, published, status, version }) => [
        version,
        published,
        status,
        indexable,
      ]),
    ).toEqual(
      PRINTED.map(([version, published], i) => [
        version,
        published,
        i === 0 ? 'Latest version' : 'Version',
        i === 0,
      ]),
    );
  });

  it('names the newest as the one in force, and gives the others that one', async () => {
    const entries = await entriesOf();
    expect(entries.at(0)).toEqual({
      id: 'COMMONMARK-0.31.2',
      body: 'commonmark',
      title: 'CommonMark Spec 0.31.2',
      aliases: ['CommonMark'],
      series: 'COMMONMARK',
      seriesDefault: true,
      version: '0.31.2',
      published: '2024-01-28',
      url: `${SITE}0.31.2/`,
      textUrl: `${SITE}0.31.2/`,
      indexable: true,
      status: 'Latest version',
    });
    expect(entries.at(-1)).toEqual({
      id: 'COMMONMARK-0.5',
      body: 'commonmark',
      title: 'CommonMark Spec 0.5',
      aliases: ['CommonMark'],
      series: 'COMMONMARK',
      version: '0.5',
      published: '2014-10-25',
      url: `${SITE}0.5/`,
      textUrl: `${SITE}0.5/`,
      indexable: false,
      status: 'Version',
      editionInForce: 'COMMONMARK-0.31.2',
      newerInSeries: ['COMMONMARK-0.31.2'],
    });
  });

  it('finds the newest by its number, wherever it stands', async () => {
    const entries = await entriesOf(htmlPage(withRows((rows) => rows.toReversed())));
    expect(entries.map(({ version }) => version)).toEqual(
      PRINTED.map(([version]) => version).toReversed(),
    );
    expect(entries.filter(({ seriesDefault }) => seriesDefault).map(({ id }) => id)).toEqual([
      'COMMONMARK-0.31.2',
    ]);
  });

  it('has a version whose line is broken before its date', async () => {
    const page = htmlPage(replaced(listText, '0.30</a> (2021', '0.30</a>\n(2021'));
    expect((await entriesOf(page)).at(1)).toMatchObject({
      version: '0.30',
      published: '2021-06-19',
    });
  });

  it('is asked for once, with the validators of the copy that is kept', async () => {
    const page = htmlPage(listText, { etag: 'W/"683c9651-1eb4"' });
    const first = load(page);
    expect(await first.list).toMatchObject({
      state: 'loaded',
      stamp: { etag: 'W/"683c9651-1eb4"', readAt: READ_AT },
    });
    expect(first.requests).toEqual([{ url: SITE }]);
    const again = load(page, { etag: 'W/"683c9651-1eb4"' });
    expect(await again.list).toEqual({
      state: 'unchanged',
      stamp: { etag: 'W/"683c9651-1eb4"', readAt: READ_AT },
    });
    expect(again.requests).toEqual([{ url: SITE, ifNoneMatch: 'W/"683c9651-1eb4"' }]);
  });

  it('may have 20 versions and no fewer', async () => {
    expect(await entriesOf(htmlPage(withRows((rows) => rows.slice(0, 20))))).toHaveLength(20);
    await expect(entriesOf(htmlPage(withRows((rows) => rows.slice(0, 19))))).rejects.toMatchObject(
      UNAVAILABLE,
    );
  });

  it.each([
    ['without its newest row', withRows((rows) => rows.slice(1))],
    ['without rows', withRows(() => [])],
    ['cut off after the last row', listText.slice(0, listText.indexOf('</body>'))],
    ['empty', ''],
    ['of an error, sent as an answer', fixtureText('commonmark/404.html')],
    ['with a day that never was', replaced(listText, '2021-06-19', '2021-06-31')],
    ['with a row in another form', replaced(listText, '(2021-06-19)', 'of 2021-06-19')],
    ['that names no version as the latest', replaced(listText, 'Latest version', 'Current')],
  ])('is no list when the page is one %s', async (_, body) => {
    await expect(entriesOf(htmlPage(body))).rejects.toMatchObject(UNAVAILABLE);
  });

  it('has no other list', async () => {
    const { io, requests } = fakeHosts({});
    await expect(commonmarkAdapter.loadList('commonmark/0.31.2', undefined, io)).rejects.toThrow(
      'has no list "commonmark/0.31.2"',
    );
    expect(requests).toEqual([]);
  });
});

type Version = '0.31.2' | '0.21' | '0.14' | '0.5';
const pageUrl = (version: Version) => `${SITE}${version}/`;
const examplesUrl = (version: Version) => `${SITE}${version}/spec.json`;

/** The site with what it has for a version. Up to 0.12 there is no test file. */
const site = (version: Version): Record<string, FakePage> => ({
  [pageUrl(version)]: htmlPage(fixtureText(`commonmark/${version}.html`), { etag: 'W/"page"' }),
  [examplesUrl(version)]:
    version === '0.5' ? notFound : { body: fixtureText(`commonmark/${version}.json`) },
});

const entryOf = (version: Version): CatalogEntry => ({
  id: `COMMONMARK-${version}`,
  body: 'commonmark',
  title: `CommonMark Spec ${version}`,
  aliases: ['CommonMark'],
  version,
  url: pageUrl(version),
  textUrl: pageUrl(version),
  indexable: false,
  currency: {
    status: 'Version',
    supersededBy: [],
    updatedBy: [],
    newerInSeries: [],
    checkedAt: READ_AT,
  },
});

function read(version: Version, changed: Record<string, FakePage> = {}, signal?: AbortSignal) {
  const { io, requests } = fakeHosts({ ...site(version), ...changed }, signal);
  return { result: commonmarkAdapter.read?.({ entry: entryOf(version) }, io), requests };
}

async function documentIn(result: ReturnType<typeof read>['result']): Promise<ParsedDocument> {
  const answer = await result;
  if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
  return answer.document;
}
const documentOf = (version: Version) => documentIn(read(version).result);

/** Every example of a document: its number, then its code by language. */
const examplesIn = ({ sections }: ParsedDocument) =>
  sections
    .flatMap(({ blocks }) => blocks.filter(({ label }) => label === 'example'))
    .reduce<string[][]>((examples, { kind, language = '', text }) => {
      if (kind === 'code') examples.at(-1)?.push(language, text);
      else examples.push([text]);
      return examples;
    }, []);

describe('the text of a version', () => {
  it('is that of its page, with the line that states its version', async () => {
    const { result, requests } = read('0.31.2');
    const document = await documentIn(result);
    expect({ ...document, sections: document.sections.length }).toEqual({
      entryId: 'COMMONMARK-0.31.2',
      version: '0.31.2',
      isLatest: true,
      partial: false,
      sections: 15,
      stamp: { etag: 'W/"page"', readAt: READ_AT },
      statusText: 'Version 0.31.2 (2024-01-28)',
    });
    expect(requests).toEqual([{ url: pageUrl('0.31.2') }, { url: examplesUrl('0.31.2') }]);
  });

  it('is not read again while the page is the same', async () => {
    const { io, requests } = fakeHosts(site('0.31.2'));
    const have = { etag: 'W/"page"', readAt: READ_AT };
    expect(await commonmarkAdapter.read?.({ entry: entryOf('0.31.2'), have }, io)).toEqual({
      state: 'unchanged',
    });
    expect(requests).toEqual([{ url: pageUrl('0.31.2'), ifNoneMatch: 'W/"page"' }]);
  });

  it('is a broken link when the site has no such page', async () => {
    const { result, requests } = read('0.5', { [pageUrl('0.5')]: notFound });
    expect(await result).toEqual({ state: 'unreadable', why: 'broken_link' });
    expect(requests).toEqual([{ url: pageUrl('0.5') }]);
  });
});

describe('the code of the examples', () => {
  it('has the spaces at the ends of lines, the blank lines, and an arrow for each tab', async () => {
    expect(examplesIn(await documentOf('0.31.2'))).toEqual([
      ['Example 1', 'markdown', '→foo→baz→→bim', 'html', '<pre><code>foo→baz→→bim\n</code></pre>'],
      [
        'Example 2',
        'markdown',
        '  →foo→baz→→bim',
        'html',
        '<pre><code>foo→baz→→bim\n</code></pre>',
      ],
      ['Example 3', 'markdown', '    a→a\n    ὐ→a', 'html', '<pre><code>a→a\nὐ→a\n</code></pre>'],
      ['Example 54', 'markdown', '- - - -    ', 'html', '<hr />'],
      // The page has no blank line at the end of these two.
      ['Example 113', 'markdown', 'Foo\n    bar\n', 'html', '<p>Foo\nbar</p>'],
      [
        'Example 117',
        'markdown',
        '\n    \n    foo\n    \n',
        'html',
        '<pre><code>foo\n</code></pre>',
      ],
      // Its HTML is empty.
      ['Example 207', 'markdown', '[foo]: /url'],
    ]);
  });

  it.each(['0.31.2', '0.21', '0.14'] as const)(
    'is that of the test file, once each arrow is a tab again: %s',
    async (version) => {
      const file = fixtureJson(`commonmark/${version}.json`) as Record<string, unknown>[];
      expect(file.length).toBeGreaterThan(1);
      const asInput = (text?: string) => `${text?.replaceAll('→', '\t')}\n`;
      expect(
        examplesIn(await documentOf(version)).map(([number, , markdown, , html]) => ({
          number,
          markdown: asInput(markdown),
          html: html === undefined ? '' : asInput(html),
        })),
      ).toEqual(
        file.map(({ example, html, markdown }) => ({
          number: `Example ${example}`,
          markdown,
          html,
        })),
      );
    },
  );

  it('is that of the page for a version without a test file', async () => {
    const { result, requests } = read('0.5');
    const document = await documentIn(result);
    expect(requests).toEqual([{ url: pageUrl('0.5') }]);
    expect(examplesIn(document)).toEqual([
      [
        'Example 1',
        'markdown',
        '→foo→baz→→bim',
        'html',
        '<pre><code>foo baz     bim\n</code></pre>',
      ],
      [
        'Example 2',
        'markdown',
        '    a→a\n    ὐ→a',
        'html',
        '<pre><code>a   a\nὐ   a\n</code></pre>',
      ],
    ]);
  });

  it.each(['0.31.2', '0.21', '0.14'] as const)(
    'fails for %s when its test file is gone, since the page lacks spaces that count',
    async (version) => {
      const { result } = read(version, { [examplesUrl(version)]: notFound });
      await expect(result).rejects.toMatchObject(UNAVAILABLE);
    },
  );

  it('is looked for from 0.13 on, the first version with a test file', async () => {
    /** The page of 0.14 under the number of an older version. */
    const readAs = (version: string) => {
      const url = `${SITE}${version}/`;
      const body = replaced(
        fixtureText('commonmark/0.14.html'),
        'Version 0.14',
        `Version ${version}`,
      );
      const { io, requests } = fakeHosts({
        [url]: htmlPage(body),
        [`${url}spec.json`]: notFound,
      });
      const entry = { ...entryOf('0.14'), id: `COMMONMARK-${version}`, version, url, textUrl: url };
      return { result: commonmarkAdapter.read?.({ entry }, io), requests };
    };
    const last = readAs('0.12');
    expect(examplesIn(await documentIn(last.result)).length).toBeGreaterThan(1);
    expect(last.requests).toEqual([{ url: `${SITE}0.12/` }]);
    const first = readAs('0.13');
    await expect(first.result).rejects.toMatchObject(UNAVAILABLE);
    expect(first.requests.at(-1)).toEqual({ url: `${SITE}0.13/spec.json` });
  });

  it('names its language outside the examples too, and keeps the indentation', async () => {
    const tree = (await documentOf('0.31.2')).sections
      .find(({ id }) => id === 'overview')
      ?.blocks.at(-1);
    expect(tree).toEqual({
      kind: 'code',
      language: 'tree',
      text: `-> document
  -> block_quote
       paragraph
         "Lorem ipsum dolor\\nsit amet."
    -> list (type=bullet tight=true bullet_char=-)
         list_item
           paragraph
             "Qui *quodsi iracundia*"
      -> list_item
        -> paragraph
             "aliquando id"`,
    });
    const samples = (await documentOf('0.31.2')).sections
      .find(({ id }) => id === '1.1')
      ?.blocks.filter(({ kind }) => kind === 'code');
    expect(samples).toHaveLength(2);
    expect(samples?.[1]?.text.split('\n').slice(0, 6)).toEqual([
      '1.  List item one.',
      '',
      '    List item one continued with a second paragraph followed by an',
      '    Indented block.',
      '',
      '        $ ls *.sh',
    ]);
  });
});

describe('a text that is another one', () => {
  const textOf = (version: Version) => fixtureText(`commonmark/${version}.html`);
  const current = textOf('0.31.2');

  it.each<[string, FakePage]>([
    ['the page of another version', htmlPage(textOf('0.21'))],
    ['a page behind a redirect', htmlPage(current, { finalUrl: `${SITE}0.31/` })],
    ['a page that was cut off', htmlPage(current.slice(0, current.indexOf('</body>')))],
    ['an empty page', htmlPage('')],
    ['an error, sent as an answer', htmlPage(fixtureText('commonmark/404.html'))],
    ['a page of another title', htmlPage(replaced(current, '>CommonMark Spec</h1>', '>Spec</h1>'))],
    ['a page without its version', htmlPage(replaced(current, 'Version 0.31.2 (', 'Draft ('))],
    ['no answer', { fails: unreachable(pageUrl('0.31.2')) }],
    ['another status', { ...notFound, status: 500 }],
  ])('fails for %s, and the examples are not asked for', async (_, page) => {
    const { result, requests } = read('0.31.2', { [pageUrl('0.31.2')]: page });
    await expect(result).rejects.toMatchObject(UNAVAILABLE);
    expect(requests).toEqual([{ url: pageUrl('0.31.2') }]);
  });

  it('is the same page at the same address in another spelling', async () => {
    const page = htmlPage(current, { finalUrl: `${SITE}0.31.2/#tabs` });
    const { result } = read('0.31.2', { [pageUrl('0.31.2')]: page });
    await expect(result).resolves.toMatchObject({ state: 'read' });
  });

  const examples = fixtureText('commonmark/0.31.2.json');
  const without113 = examples.replace(/ {2}\{[^{}]*"example": 113,[^{}]*\},\n/, '');
  it.each<[string, FakePage]>([
    ['of another version', { body: fixtureText('commonmark/0.14.json') }],
    ['without one of the examples', { body: without113 }],
    ['with another text', { body: replaced(examples, '- - - -', '* * * *') }],
    ['without the numbers', { body: replaced(examples, '"example"', '"number"') }],
    ['that is no JSON', { body: fixtureText('commonmark/404.html') }],
    ['that the site can’t send now', { ...notFound, status: 503 }],
  ])('fails for a test file %s', async (_, file) => {
    const { result } = read('0.31.2', { [examplesUrl('0.31.2')]: file });
    await expect(result).rejects.toMatchObject(UNAVAILABLE);
  });

  it('passes the caller’s cancellation on, between two requests too', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const before = new AbortController();
    before.abort(reason);
    await expect(read('0.31.2', {}, before.signal).result).rejects.toBe(reason);

    const between = new AbortController();
    const page = htmlPage(current);
    const { requests, result } = read(
      '0.31.2',
      {
        [pageUrl('0.31.2')]: {
          ...page,
          get body() {
            between.abort(reason);
            return page.body;
          },
        } as FakePage,
      },
      between.signal,
    );
    await expect(result).rejects.toBe(reason);
    expect(requests).toEqual([{ url: pageUrl('0.31.2') }, { url: examplesUrl('0.31.2') }]);
  });
});

describe('the changes that CommonMark states', () => {
  const at = (version: string) =>
    ({
      entryId: `COMMONMARK-${version}`,
      version,
      isLatest: true,
      sections: [],
      partial: false,
      stamp: { readAt: READ_AT },
    }) satisfies ParsedDocument;
  const stated = (older: string, newer: string, page?: FakePage) => {
    const { io, requests } = fakeHosts({
      [CHANGES]: page ?? { body: fixtureText('commonmark/changelog.txt') },
    });
    return { result: commonmarkAdapter.statedChanges?.(at(older), at(newer), io), requests };
  };

  it('are those after the older version, up to the newer one, oldest first and as written', async () => {
    const { requests, result } = stated('0.29', '0.31.2');
    expect(await result).toEqual({
      changes: [
        {
          title: '0.30',
          url: CHANGES,
          text: `  * Add note clarifying that not every feature of HTML examples is normative
    (#672).
  * Various typo fixes (#632, Scott Abbey; #623, Anthony Fok; #601, #617, #659,
    Titus Wormer).`,
        },
        {
          title: '0.31',
          url: CHANGES,
          text: `  * Relicense npm package under CC-BY-SA (Yukai Chou).
  * Fix typo (#683, nadashin).`,
        },
        {
          title: '0.31.1',
          url: CHANGES,
          text: '  * Fix packaging bug (spec version not updated in spec.txt).',
        },
        {
          title: '0.31.2',
          url: CHANGES,
          text: '  * Fix packaging bug (date not updated in spec.txt).',
        },
      ],
    });
    expect(requests).toEqual([{ url: CHANGES }]);
  });

  it.each([
    // The list has nothing before 0.13, and 0.5 is a lower number than 0.13.
    ['0.5', '0.21', ['0.13', '0.21']],
    ['0.21', '0.29', ['0.21.1', '0.29']],
    ['0.5', '0.12', []],
    ['0.31.2', '0.31.2', []],
  ])('are for %s to %s those of %j', async (older, newer, titles) => {
    const { changes = [] } = { ...(await stated(older, newer).result) };
    expect(changes.map(({ title }) => title)).toEqual(titles);
  });

  it.each<[string, FakePage]>([
    ['an error, sent as an answer', { body: fixtureText('commonmark/404.html') }],
    ['an empty file', { body: '' }],
    ['no file', notFound],
  ])('can’t be had from %s', async (_, page) => {
    await expect(stated('0.29', '0.31.2', page).result).rejects.toMatchObject(UNAVAILABLE);
  });
});
