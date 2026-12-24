/**
 * @fileoverview One W3C specification: the record that completes its entry, its dated publications, and which of them is read. What becomes of the page is tested beside `w3c/document.ts`.
 * @module tests/services/sources/w3c.documents
 */

import { describe, expect, it } from 'vitest';
import type { CatalogEntry, DocumentVersion } from '../../../src/domain/model.js';
import type { ReadRequest } from '../../../src/services/sources/source-adapter.js';
import { w3cAdapter } from '../../../src/services/sources/w3c.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureText } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { replaced } from '../../helpers/nist-site.js';
import { documentWords, pageWords } from '../../helpers/page-words.js';
import {
  API,
  answer,
  listPage,
  listUrl,
  rowsOf,
  sent,
  specificationPages,
  specificationRow,
  supersededPages,
  versionUrl,
} from '../../helpers/w3c-api.js';

const { detail, read, versions } = w3cAdapter;
if (!detail || !read || !versions) throw new Error('The source for W3C has lost a method.');

const TR = 'https://www.w3.org/TR/';
const MISSING: FakePage = { status: 404 };
const unavailable = (url: string) => ({
  code: -32000,
  data: { reason: 'source_unavailable', url },
});

/** The entries that both lists make. WHATWG's aren't among them. */
const CATALOG = await (async () => {
  const { io } = fakeHosts(supersededPages());
  const lists = [
    await w3cAdapter.loadList('w3c', undefined, io),
    await w3cAdapter.loadList('w3c-superseded', undefined, io),
  ];
  return catalogEntries(lists.flatMap(listedIn));
})();
const entryOf = (id: string): CatalogEntry => entryIn(CATALOG, id);

/** Runs `call` with these pages, and gives what it asked for too. */
async function ask<T>(
  pages: Record<string, FakePage>,
  call: (io: ReturnType<typeof fakeHosts>['io']) => Promise<T>,
) {
  const { io, requests } = fakeHosts(pages);
  const result = await call(io);
  return { result, asked: requests.map(({ url }) => url), requests };
}

describe('the latest publication of a listed specification', () => {
  it.each([
    // Its dated name begins "SPSD": a Recommendation that W3C superseded.
    [
      'html401',
      '2018-03-27',
      'versions/html401-20180327',
      'Superseded Recommendation',
      `${TR}2018/SPSD-html401-20180327/`,
    ],
    // "OBSL": an obsolete Recommendation. "DISC": a discontinued draft.
    ['P3P', '2018-08-30', 'versions/P3P-20180830', 'Retired', `${TR}2018/OBSL-P3P-20180830/`],
    [
      'content-editable',
      '2025-04-22',
      'versions/content-editable-20250422',
      'Retired',
      `${TR}2025/DISC-content-editable-20250422/`,
    ],
    [
      'WCAG20',
      '2008-12-11',
      'versions/WCAG20-20081211',
      'Recommendation',
      `${TR}2008/REC-WCAG20-20081211/`,
    ],
  ])('of %s gives its status and its dated address', async (id, date, file, status, textUrl) => {
    const entry = { ...entryOf(id), detailReadAt: '2026-12-01T00:00:00.000Z' };
    const url = versionUrl(id, date);
    const { result, asked } = await ask({ [url]: sent(file) }, (io) => detail({ entry }, io));
    const { currency: _, detailReadAt: __, ...rest } = entry;
    expect(result).toStrictEqual({ ...rest, status, textUrl });
    expect(rest).toMatchObject({ url: `${TR}${id}/`, textUrl: `${TR}${id}/` });
    expect(asked).toStrictEqual([url]);
  });

  it.each([
    ['w3c-xml', 'xml', '2008-11-26'],
    ['w3c-xexpr', 'xexpr', '2000-11-21'],
    // Its own short name begins with "w3c-".
    ['w3c-vision', 'w3c-vision', '2025-07-29'],
    // Its address is the page of its publications.
    ['png-1', 'png-1', '1996-10-01'],
    // Its address has another short name.
    ['did-1.0', 'did-1.0', '2022-07-19'],
    ['w3c-openscreenprotocol', 'openscreenprotocol', '2024-12-10'],
  ])('of %s is asked for as %s', async (id, shortname, date) => {
    const url = versionUrl(shortname, date);
    const { result, asked } = await ask({ [url]: MISSING }, (io) =>
      detail({ entry: entryOf(id) }, io),
    );
    expect(asked).toStrictEqual([url]);
    expect(result).toBeUndefined();
  });

  it('is unknown for an entry without a date', async () => {
    const { published: _, ...entry } = entryOf('WCAG20');
    const { result, asked } = await ask({}, (io) => detail({ entry }, io));
    expect(result).toBeUndefined();
    expect(asked).toStrictEqual([]);
  });

  it('fails when W3C doesn’t answer', async () => {
    const url = versionUrl('WCAG20', '2008-12-11');
    const { io } = fakeHosts({ [url]: { fails: unreachable(url) } });
    await expect(detail({ entry: entryOf('WCAG20') }, io)).rejects.toMatchObject(unavailable(url));
  });
});

describe('a specification that no list has', () => {
  it('is found by its short name, with what replaced it', async () => {
    const pages = {
      [`${API}/selectors-api`]: sent('records/selectors-api'),
      [versionUrl('selectors-api', '2020-11-03')]: sent('versions/selectors-api-20201103'),
      [listUrl('/selectors-api/superseded')]: sent('superseded/selectors-api'),
    };
    const { result, asked } = await ask(pages, (io) => detail({ id: 'selectors-api' }, io));
    expect(result).toStrictEqual({
      id: 'selectors-api',
      body: 'w3c',
      aliases: [],
      title: 'Selectors API Level 1',
      abstract:
        'Selectors, which are widely used in CSS, are patterns that match against elements in a tree structure [SELECT][CSS21]. The Selectors API specification defines methods for retrieving Element nodes from the DOM by matching against a group of selectors. It is often desirable to perform DOM operations on a specific set of elements in a document. These methods simplify the process of acquiring specific elements, especially compared with the more verbose techniques defined and used in the past.',
      series: 'selectors-api',
      version: '1',
      published: '2020-11-03',
      status: 'Superseded Recommendation',
      url: `${TR}selectors-api/`,
      textUrl: `${TR}2020/SPSD-selectors-api-20201103/`,
      indexable: false,
      supersededBy: ['w3c-dom'],
    });
    expect(asked).toStrictEqual(Object.keys(pages));
  });

  it('is found by the short name of its address, which leads to its own', async () => {
    const pages = {
      [`${API}/did-core`]: { ...sent('records/did-1.0'), finalUrl: `${API}/did-1.0` },
      [versionUrl('did-1.0', '2022-07-19')]: MISSING,
      [listUrl('/did-1.0/superseded')]: MISSING,
    };
    const { result, asked } = await ask(pages, (io) => detail({ id: 'did-core' }, io));
    // Without its publication it keeps what its record says.
    expect(result).toMatchObject({
      id: 'did-1.0',
      aliases: ['did-core'],
      status: 'Recommendation',
      textUrl: `${TR}did-core/`,
    });
    expect(result).not.toHaveProperty('supersededBy');
    expect(asked).toStrictEqual(Object.keys(pages));
  });

  it('has a short name of letters behind w3c-, or one that begins so by itself', async () => {
    const own = answer(JSON.stringify(specificationRow('w3c-vision')));
    const pages = {
      [`${API}/vision`]: MISSING,
      [`${API}/w3c-vision`]: own,
      [versionUrl('w3c-vision', '2025-07-29')]: MISSING,
      [listUrl('/w3c-vision/superseded')]: MISSING,
    };
    const vision = await ask(pages, (io) => detail({ id: 'w3c-vision' }, io));
    expect(vision.result).toMatchObject({ id: 'w3c-vision', title: 'Vision for W3C' });
    expect(vision.asked).toStrictEqual(Object.keys(pages));

    const xml = answer(JSON.stringify(specificationRow('xml')));
    const found = await ask(
      {
        [`${API}/xml`]: xml,
        [versionUrl('xml', '2008-11-26')]: MISSING,
        [listUrl('/xml/superseded')]: MISSING,
      },
      (io) => detail({ id: 'w3c-xml' }, io),
    );
    expect(found.result).toMatchObject({ id: 'w3c-xml', aliases: [] });
  });

  it.each([
    ['nosuchspec', ['nosuchspec']],
    ['w3c-nosuchspec', ['nosuchspec', 'w3c-nosuchspec']],
    ['w3c-no-such-spec', ['w3c-no-such-spec']],
    // None of these can be a short name, so W3C isn't asked.
    ['RFC 9110', []],
    ['../specification-series/css', []],
    ['WCAG22?embed=1', []],
    ['', []],
  ])('is none when W3C doesn’t have %j', async (id, names) => {
    const urls = names.map((name) => `${API}/${name}`);
    const pages = Object.fromEntries(urls.map((url) => [url, MISSING]));
    const { result, asked } = await ask(pages, (io) => detail({ id }, io));
    expect(result).toBeUndefined();
    expect(asked).toStrictEqual(urls);
  });
});

describe('the publications of a specification', () => {
  const WCAG22 = listUrl('/WCAG22/versions');

  it('are dated, and the newest comes first', async () => {
    const { result, asked } = await ask({ [WCAG22]: sent('versions/WCAG22') }, (io) =>
      versions(entryOf('WCAG22'), io),
    );
    expect(asked).toStrictEqual([WCAG22]);
    expect(result.map(({ version, status }) => [version, status])).toStrictEqual([
      ['2024-12-12', 'Recommendation'],
      ['2023-10-05', 'Recommendation'],
      ['2023-07-20', 'Proposed Recommendation'],
      ['2023-05-17', 'Candidate Recommendation Draft'],
      ['2023-01-25', 'Candidate Recommendation Draft'],
      ['2022-09-06', 'Candidate Recommendation Snapshot'],
      ['2021-05-21', 'Working Draft'],
      ['2021-05-13', 'Working Draft'],
      ['2020-08-11', 'Working Draft'],
      ['2020-02-27', 'First Public Working Draft'],
    ]);
    expect(result[0]).toStrictEqual({
      version: '2024-12-12',
      published: '2024-12-12',
      status: 'Recommendation',
      isLatest: true,
      url: `${TR}2024/REC-WCAG22-20241212/`,
      textUrl: `${TR}2024/REC-WCAG22-20241212/`,
    });
    // The earliest.
    expect(result[9]).toStrictEqual({
      version: '2020-02-27',
      published: '2020-02-27',
      status: 'First Public Working Draft',
      isLatest: false,
      url: `${TR}2020/WD-WCAG22-20200227/`,
      textUrl: `${TR}2020/WD-WCAG22-20200227/`,
    });
    expect(result.filter(({ isLatest }) => isLatest)).toHaveLength(1);

    const rows = rowsOf('versions/WCAG22', 'version-history').reverse();
    const other = await ask({ [WCAG22]: listPage('version-history', rows) }, (io) =>
      versions(entryOf('WCAG22'), io),
    );
    expect(other.result).toStrictEqual(result);
  });

  it('call a superseded Recommendation by its name', async () => {
    const rows = rowsOf('versions/html5', 'version-history');
    const { result } = await ask(
      { [listUrl('/html5/versions')]: listPage('version-history', rows) },
      (io) => versions(entryOf('html5'), io),
    );
    expect(result.map(({ version, status }) => [version, status])).toStrictEqual([
      ['2018-03-27', 'Superseded Recommendation'],
      ['2014-10-28', 'Recommendation'],
      ['2014-09-16', 'Proposed Recommendation'],
      ['2014-06-17', 'Last Call Working Draft'],
    ]);
  });

  it.each<[string, FakePage]>([
    ['doesn’t have the specification', MISSING],
    ['has no publication of it', listPage('version-history', [])],
  ])('fail when W3C %s', async (_, page) => {
    const { io } = fakeHosts({ [WCAG22]: page });
    await expect(versions(entryOf('WCAG22'), io)).rejects.toMatchObject(
      unavailable(`${TR}WCAG22/`),
    );
  });
});

/** A Recommendation that was superseded, and one that was made obsolete, each by a page that still says "W3C Recommendation". */
const PROGRESS = {
  html: fixtureText('w3c/lists/pages/progress-events.html'),
  record: versionUrl('progress-events', '2020-06-02'),
  url: `${TR}2020/SPSD-progress-events-20200602/`,
};
const P3P = {
  html: fixtureText('w3c/lists/pages/P3P.html'),
  record: versionUrl('P3P', '2018-08-30'),
  url: `${TR}2018/OBSL-P3P-20180830/`,
};
const htmlPage = (body: string): FakePage => ({
  body,
  contentType: 'text/html; charset=utf-8',
  lastModified: 'Tue, 02 Jun 2020 10:51:28 GMT',
});
const PAGES = {
  [PROGRESS.record]: sent('versions/progress-events-20200602'),
  [PROGRESS.url]: htmlPage(PROGRESS.html),
  [P3P.record]: sent('versions/P3P-20180830'),
  [P3P.url]: htmlPage(P3P.html),
};

const document = async (request: ReadRequest, pages: Record<string, FakePage> = PAGES) => {
  const { result, asked } = await ask(pages, (io) => read(request, io));
  if (result.state !== 'read') throw new Error(`The document is ${JSON.stringify(result)}.`);
  return { ...result.document, asked };
};

describe('the text of a specification', () => {
  it('is that of its dated address, which the list doesn’t have', async () => {
    const entry = entryOf('progress-events');
    expect(entry.textUrl).toBe(`${TR}progress-events/`);
    const { asked, sections, ...rest } = await document({ entry });
    // The short address can lead to another version, or to WHATWG. It is never asked for.
    expect(asked).toStrictEqual([PROGRESS.record, PROGRESS.url]);
    expect(rest).toStrictEqual({
      entryId: 'progress-events',
      version: '2020-06-02',
      isLatest: true,
      partial: false,
      // It names one keyword, in lowercase.
      convention: {
        quote:
          'The key word "must" in this document is to be interpreted as described in RFC 2119. [RFC2119]',
        url: `${PROGRESS.url}#conformance`,
        caseRule: 'any',
      },
      statusText: 'W3C Recommendation 11 February 2014 superseded 2 June 2020',
      copyright: 'Copyright © 2014 W3C® (MIT, ERCIM, Keio, Beihang), All Rights Reserved.',
      legal:
        'Copyright © 2014 W3C® (MIT, ERCIM, Keio, Beihang), All Rights Reserved. W3C liability, trademark and document use rules apply.',
      stamp: { readAt: READ_AT, lastModified: 'Tue, 02 Jun 2020 10:51:28 GMT' },
    });
    expect(
      sections.map(({ id, number, heading, level, role, informative }) => [
        id,
        number,
        heading,
        level,
        role,
        informative,
      ]),
    ).toStrictEqual([
      ['front', undefined, 'Progress Events', 1, 'front', false],
      ['specabstract', undefined, 'Abstract', 1, 'body', false],
      ['sotd', undefined, 'Status of this Document', 1, 'boilerplate', false],
      ['toc', undefined, 'Table of Contents', 1, 'toc', false],
      ['introduction', '1', 'Introduction', 1, 'body', true],
      ['conformance', '2', 'Conformance', 1, 'body', false],
      ['terminology', '3', 'Terminology', 1, 'body', false],
      ['references', undefined, 'References', 1, 'references', false],
      ['acknowledgments', undefined, 'Acknowledgments', 1, 'acknowledgements', false],
    ]);
    expect(sections[4]?.url).toBe(`${PROGRESS.url}#introduction`);
    // The first heading is the title.
    expect(documentWords(sections)).toStrictEqual(
      pageWords(PROGRESS.html, [/<h1[^>]*>[\s\S]*?<\/h1>/g]),
    );
  });

  it('keeps every word of an obsolete Recommendation, and its nesting', async () => {
    const { asked, convention, sections, statusText } = await document({ entry: entryOf('P3P') });
    expect(asked).toStrictEqual([P3P.record, P3P.url]);
    expect(statusText).toBe('W3C Recommendation 16 April 2002 obsoleted 30 August 2018');
    expect(convention).toMatchObject({ url: `${P3P.url}#About`, caseRule: 'upper' });
    expect(
      sections.map(({ id, number, heading, level, parent }) => [
        id,
        number,
        heading,
        level,
        parent,
      ]),
    ).toStrictEqual([
      [
        'front',
        undefined,
        'The Platform for Privacy Preferences 1.0 (P3P1.0) Specification',
        1,
        undefined,
      ],
      ['abstract', undefined, 'Abstract', 1, undefined],
      ['status', undefined, 'Status of This Document', 1, undefined],
      ['toc', undefined, 'Table of Contents', 1, undefined],
      ['Introduction', '1', 'Introduction', 1, undefined],
      ['P3P1.0', '1.1', 'The P3P1.0 Specification', 2, 'Introduction'],
      ['About', '1.2', 'About this Specification', 2, 'Introduction'],
      ['Terminology', '1.3', 'Terminology', 2, 'Introduction'],
    ]);
    expect(documentWords(sections)).toStrictEqual(
      pageWords(P3P.html, [/<h1 id="main">[\s\S]*?<\/h1>/g]),
    );
  });

  // W3C's document licence covers a specification whose notice links the licence for software beside it ("document use and software licensing rules apply").
  it('is under the document licence when the notice links both', async () => {
    const { legal, ...rest } = await document({ entry: entryOf('P3P') });
    expect(legal).toMatch(/document use and software licensing rules apply\.$/);
    expect(rest).not.toHaveProperty('licence');
  });

  it('is asked for at once when the dated address is known', async () => {
    const entry = { ...entryOf('progress-events'), textUrl: PROGRESS.url };
    expect((await document({ entry })).asked).toStrictEqual([PROGRESS.url]);

    // That of a version, too.
    const version: DocumentVersion = {
      version: '2020-06-02',
      published: '2020-06-02',
      status: 'Superseded Recommendation',
      isLatest: false,
      url: PROGRESS.url,
      textUrl: PROGRESS.url,
    };
    const older = await document({ entry: entryOf('progress-events'), version });
    expect(older).toMatchObject({
      asked: [PROGRESS.url],
      version: '2020-06-02',
      isLatest: false,
    });
  });

  it('of an older version is not the latest one’s', async () => {
    const textUrl = `${TR}2021/REC-progress-events-20210101/`;
    const entry = { ...entryOf('progress-events'), published: '2021-01-01', textUrl };
    const version = { version: '2020-06-02', isLatest: false, url: '' };
    expect(await document({ entry, version })).toMatchObject({
      asked: [PROGRESS.record, PROGRESS.url],
      version: '2020-06-02',
      isLatest: false,
    });
  });

  it('has the status of its publication where the page prints none', async () => {
    const line = /<h2 class="no-num no-toc" id="w3c-doctype">[\s\S]*?<\/h2>/;
    const bare = PROGRESS.html.replace(line, '');
    expect(bare).not.toBe(PROGRESS.html);
    const pages = { ...PAGES, [PROGRESS.url]: htmlPage(bare) };
    const entry = entryOf('progress-events');
    expect(entry.currency.status).toBe('Retired');
    expect((await document({ entry }, pages)).statusText).toBe(
      'Superseded Recommendation, 2020-06-02',
    );
    // With the dated address known, it is the one of the entry or the version.
    const known = { ...entry, textUrl: PROGRESS.url };
    expect((await document({ entry: known }, pages)).statusText).toBe('Retired, 2020-06-02');
    const version = {
      version: '2020-06-02',
      isLatest: true,
      status: 'Recommendation',
      url: PROGRESS.url,
      textUrl: PROGRESS.url,
    };
    expect((await document({ entry, version }, pages)).statusText).toBe(
      'Recommendation, 2020-06-02',
    );
  });

  it('is unchanged when the stored copy still stands', async () => {
    const entry = { ...entryOf('progress-events'), textUrl: PROGRESS.url };
    const have = { readAt: READ_AT, lastModified: 'Tue, 02 Jun 2020 10:51:28 GMT' };
    const { result, requests } = await ask(PAGES, (io) => read({ entry, have }, io));
    expect(result).toStrictEqual({ state: 'unchanged' });
    expect(requests).toStrictEqual([
      { url: PROGRESS.url, ifModifiedSince: 'Tue, 02 Jun 2020 10:51:28 GMT' },
    ]);
  });
});

describe('a text that can’t be read', () => {
  const entry = entryOf('progress-events');

  it.each([
    ['a day without a publication', '2014-02-12'],
    ['a day before the first', '2008-01-01'],
  ])('is none for %s', async (_, date) => {
    const url = versionUrl('progress-events', date);
    const version = { version: date, isLatest: false, url: '' };
    const { result, asked } = await ask({ [url]: MISSING }, (io) => read({ entry, version }, io));
    expect(result).toStrictEqual({ state: 'no_such_version' });
    expect(asked).toStrictEqual([url]);
  });

  it.each(['1.0', '2020', '2020-06', '20200602', '2020-06-02T00:00:00Z', 'latest', ''])(
    'is none for a version that isn’t a day, such as %j',
    async (version) => {
      const request = { entry, version: { version, isLatest: true, url: '' } };
      const { result, asked } = await ask({}, (io) => read(request, io));
      expect(result).toStrictEqual({ state: 'no_such_version' });
      expect(asked).toStrictEqual([]);
    },
  );

  it('is none for an entry without a date', async () => {
    const { published: _, ...undated } = entry;
    const { result, asked } = await ask({}, (io) => read({ entry: undated }, io));
    expect(result).toStrictEqual({ state: 'no_such_version' });
    expect(asked).toStrictEqual([]);
  });

  it('is a broken link when the latest publication has gone, and no version when an older one has', async () => {
    const pages = { ...PAGES, [PROGRESS.url]: MISSING };
    const latest = await ask(pages, (io) => read({ entry }, io));
    expect(latest.result).toStrictEqual({ state: 'unreadable', why: 'broken_link' });
    const version = { version: '2020-06-02', isLatest: false, url: '' };
    const older = await ask(pages, (io) => read({ entry, version }, io));
    expect(older.result).toStrictEqual({ state: 'no_such_version' });
  });

  it.each<[string, FakePage]>([
    ['the host is down', { status: 503 }],
    ['the body is cut short on its way', { fails: unreachable(PROGRESS.url) }],
    ['the page is empty', htmlPage('')],
    [
      'the page is another publication',
      htmlPage(
        replaced(PROGRESS.html, 'SPSD-progress-events-20200602', 'REC-progress-events-20140211'),
      ),
    ],
    [
      'the address leads to WHATWG',
      { ...htmlPage(PROGRESS.html), finalUrl: 'https://xhr.spec.whatwg.org/' },
    ],
    [
      'the page ends inside a section',
      htmlPage(PROGRESS.html.slice(0, PROGRESS.html.indexOf('is to be interpreted'))),
    ],
  ])('fails when %s', async (_, page) => {
    const { io } = fakeHosts({ ...PAGES, [PROGRESS.url]: page });
    await expect(read({ entry }, io)).rejects.toMatchObject(unavailable(PROGRESS.url));
  });

  it('fails when W3C’s record can’t be read', async () => {
    const { io } = fakeHosts({ ...PAGES, [PROGRESS.record]: { status: 500 } });
    await expect(read({ entry }, io)).rejects.toMatchObject(unavailable(PROGRESS.record));
  });

  it('stops where the caller cancels, with the caller’s own error', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const caller = new AbortController();
    const pages = Object.defineProperty({ ...PAGES }, PROGRESS.record, {
      get() {
        caller.abort(reason);
        return PAGES[PROGRESS.record];
      },
    });
    const { io, requests } = fakeHosts(pages, caller.signal);
    await expect(read({ entry }, io)).rejects.toBe(reason);
    expect(requests).toHaveLength(2);
  });
});

it('no list has another name', async () => {
  const { io, requests } = fakeHosts(specificationPages());
  await expect(w3cAdapter.loadList('w3c/old', undefined, io)).rejects.toThrow(
    new Error('The W3C source has no list "w3c/old".'),
  );
  expect(requests).toStrictEqual([]);
});
