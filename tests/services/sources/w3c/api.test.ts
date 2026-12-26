/**
 * @fileoverview W3C's API: lists that come in pages, records, and every way in which an answer can fall short of what was asked. A list that isn't whole fails, and is never a shorter list.
 * @module tests/services/sources/w3c/api
 */

import { describe, expect, it } from 'vitest';
import {
  readPublication,
  readPublications,
  readSeries,
  readSpecification,
  readSpecifications,
  readSuperseded,
  readSupersededBy,
} from '../../../../src/services/sources/w3c/api.js';
import { w3cAdapter } from '../../../../src/services/sources/w3c.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import {
  API,
  answer,
  LISTED,
  listPage,
  listUrl,
  rowsOf,
  SERIES_API,
  SERIES_LISTED,
  sent,
  seriesListUrl,
  seriesPages,
  seriesRows,
  specificationPages,
  specificationRow,
  specificationRows,
  supersededPages,
  versionUrl,
} from '../../../helpers/w3c-api.js';

const PAGE_1 = listUrl('', 1);
const PAGE_2 = listUrl('', 2);
const unavailable = (url: string, message?: string) => ({
  code: -32000,
  ...(message !== undefined && { message }),
  data: { reason: 'source_unavailable', url },
});

/** W3C's server, when it answers in place of its API. */
const ERROR_PAGE: FakePage = {
  body: '<!DOCTYPE html><html><head><title>503 Service Unavailable</title></head><body>No server is available to handle this request.</body></html>',
  contentType: 'text/html',
};

describe('the list of specifications', () => {
  const load = (pages: Record<string, FakePage>) =>
    w3cAdapter.loadList('w3c', undefined, fakeHosts(pages).io);
  const rows = specificationRows();
  /** The list with one row of the first page changed. */
  const changed = (change: object) =>
    specificationPages([{ ...specificationRow('png-1'), ...change }, ...rows.slice(1)]);

  it('has the rows of every page, in order', async () => {
    const { io } = fakeHosts(specificationPages());
    const list = await readSpecifications(io);
    expect(list.readAt).toBe(READ_AT);
    expect(list.rows).toHaveLength(LISTED);
    expect(list.rows.slice(0, 41).map(({ shortname }) => shortname)).toStrictEqual(
      rows.map(({ shortname }) => shortname),
    );
    expect(list.rows[LISTED - 1]?.shortname).toBe('nothing-1684');
  });

  it.each<[string, string, FakePage]>([
    ['the first page is missing', API, { status: 404 }],
    ['the host is down', PAGE_1, { status: 503 }],
    ['the host can’t be reached', PAGE_1, { fails: unreachable(PAGE_1) }],
    ['the answer is a page about an error', PAGE_1, ERROR_PAGE],
    ['the body is empty', PAGE_1, answer('')],
    ['the body is cut off', PAGE_1, answer('{"page":1,"limit":1000,"pages":2,"total":17')],
    ['the answer is another object', PAGE_1, answer('{"error":"Not found"}')],
    ['the answer is null', PAGE_1, answer('null')],
    [
      'the page has lost its rows',
      API,
      listPage('specifications', [], { pages: 2, total: LISTED }),
    ],
    ['the rows have another name', API, listPage('specs', rows, { total: 41 })],
    [
      'the rows are no list',
      PAGE_1,
      answer('{"pages":1,"total":1,"_embedded":{"specifications":{}}}'),
    ],
    ['W3C lists nothing', 'https://api.w3.org/specifications', listPage('specifications', [])],
  ])('fails when %s', async (_, url, page) => {
    await expect(load({ ...specificationPages(), [PAGE_1]: page })).rejects.toMatchObject(
      unavailable(url),
    );
  });

  it.each<[string, string, FakePage, string?]>([
    ['is missing', PAGE_2, { status: 404 }, "A page of W3C's list is missing."],
    ['can’t be read', PAGE_2, ERROR_PAGE],
    [
      'has a row too few',
      API,
      listPage('specifications', rows, { page: 2, pages: 2, total: LISTED }),
      "W3C's list came back with 1041 of 1726 rows.",
    ],
  ])('fails when the second page %s', async (_, url, page, message) => {
    const pages = { ...specificationPages(), [PAGE_2]: page };
    await expect(load(pages)).rejects.toMatchObject(unavailable(url, message));
  });

  it.each([
    ['no short name', { shortname: undefined }],
    ['a short name with a space', { shortname: 'png 1' }],
    ['a short name that is a path', { shortname: '../png-1' }],
    ['no address', { shortlink: undefined }],
    ['an address that is none', { shortlink: 'TR/PNG' }],
    ['an empty title', { title: ' ' }],
    ['no links', { _links: undefined }],
    [
      'no date',
      {
        _links: {
          ...specificationRow('png-1')._links,
          'latest-version': { href: `${API}/png-1/versions`, title: 'Recommendation' },
        },
      },
    ],
    [
      'no status',
      {
        _links: {
          ...specificationRow('png-1')._links,
          'latest-version': { href: `${API}/png-1/versions/19961001`, title: '' },
        },
      },
    ],
    [
      'no series',
      { _links: { 'latest-version': specificationRow('png-1')._links['latest-version'] } },
    ],
  ])('fails for a row with %s', async (_, change) => {
    await expect(load(changed(change))).rejects.toMatchObject(
      unavailable(PAGE_1, "W3C's list can't be read."),
    );
  });

  it('is whole from 1,500 specifications on', async () => {
    await expect(load(specificationPages(rows, 1500))).resolves.toMatchObject({ state: 'loaded' });
    await expect(load(specificationPages(rows, 1499))).rejects.toMatchObject(unavailable(API));
  });

  it('fails when a specification stands in it twice, as when it changes between two pages', async () => {
    const [first] = rows;
    if (first === undefined) throw new Error('The excerpt is empty.');
    await expect(load(specificationPages([...rows, first]))).rejects.toMatchObject(
      unavailable(API, "W3C's list came back with 1725 specifications in 1726 rows."),
    );
    // An id is found without regard to case.
    const same = { ...first, shortname: first.shortname.toLowerCase() };
    expect(same.shortname).not.toBe(first.shortname);
    await expect(load(specificationPages([...rows, same]))).rejects.toMatchObject(unavailable(API));
  });

  it('stops where the caller cancels, with the caller’s own error', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const before = AbortSignal.abort(reason);
    const first = fakeHosts(specificationPages(), before);
    await expect(w3cAdapter.loadList('w3c', undefined, first.io)).rejects.toBe(reason);
    expect(first.requests).toHaveLength(1);

    const caller = new AbortController();
    const pages = specificationPages();
    const { [PAGE_1]: page } = pages;
    const between = Object.defineProperty({ ...pages }, PAGE_1, {
      get() {
        caller.abort(reason);
        return page;
      },
    });
    const second = fakeHosts(between, caller.signal);
    await expect(w3cAdapter.loadList('w3c', undefined, second.io)).rejects.toBe(reason);
    expect(second.requests).toStrictEqual([{ url: PAGE_1 }, { url: PAGE_2 }]);
  });
});

describe('the list of specification series', () => {
  const SERIES_PAGE_1 = seriesListUrl(1);
  const SERIES_PAGE_2 = seriesListUrl(2);
  const rows = seriesRows();
  const load = (pages: Record<string, FakePage>) =>
    w3cAdapter.loadList('w3c', undefined, fakeHosts(pages).io);

  it('has the rows of every page, in order', async () => {
    const { io } = fakeHosts(seriesPages());
    const list = await readSeries(io);
    expect(list.readAt).toBe(READ_AT);
    expect(list.rows).toHaveLength(SERIES_LISTED);
    expect(list.rows.slice(0, rows.length).map(({ shortname }) => shortname)).toStrictEqual(
      rows.map(({ shortname }) => shortname),
    );
  });

  it.each<[string, string, FakePage]>([
    ['the first page is missing', SERIES_API, { status: 404 }],
    ['the host is down', SERIES_PAGE_1, { status: 503 }],
    ['the host can’t be reached', SERIES_PAGE_1, { fails: unreachable(SERIES_PAGE_1) }],
    ['the answer is a page about an error', SERIES_PAGE_1, ERROR_PAGE],
    ['the body is empty', SERIES_PAGE_1, answer('')],
    ['the second page is missing', SERIES_PAGE_2, { status: 404 }],
  ])('fails when %s', async (_, url, page) => {
    const target = url === SERIES_PAGE_2 ? SERIES_PAGE_2 : SERIES_PAGE_1;
    await expect(load({ ...specificationPages(), [target]: page })).rejects.toMatchObject(
      unavailable(url),
    );
  });

  it('fails for a malformed series row', async () => {
    const pages = {
      ...specificationPages(),
      ...seriesPages([{ shortname: 'bad series', _links: {} }, ...rows.slice(1)]),
    };
    await expect(load(pages)).rejects.toMatchObject(
      unavailable(SERIES_PAGE_1, "W3C's list can't be read."),
    );
  });

  it('is whole from 1,000 specification series on', async () => {
    await expect(
      load({ ...specificationPages(), ...seriesPages(rows, 1000) }),
    ).resolves.toMatchObject({ state: 'loaded' });
    await expect(
      load({ ...specificationPages(), ...seriesPages(rows, 999) }),
    ).rejects.toMatchObject(unavailable(SERIES_API));
  });

  it('stops where the caller cancels on page 1 without fetching page 2', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const before = AbortSignal.abort(reason);
    const first = fakeHosts(seriesPages(), before);
    await expect(readSeries(first.io)).rejects.toBe(reason);
    expect(first.requests).toStrictEqual([{ url: SERIES_PAGE_1 }]);
  });
});

describe('the list of superseded specifications', () => {
  const load = (pages: Record<string, FakePage>) =>
    w3cAdapter.loadList('w3c-superseded', undefined, fakeHosts(pages).io);

  it('is whole from 30 on', async () => {
    await expect(load(supersededPages(undefined, 30))).resolves.toMatchObject({ state: 'loaded' });
    await expect(load(supersededPages(undefined, 29))).rejects.toMatchObject(
      unavailable(API, "W3C's records name only 29 superseded specifications."),
    );
  });

  it('fails with one of its answers', async () => {
    const url = listUrl('/dom/supersedes');
    const pages = supersededPages(undefined, 100);
    await expect(load({ ...pages, [url]: ERROR_PAGE })).rejects.toMatchObject(unavailable(url));
    await expect(
      load({ ...pages, [url]: listPage('supersedes', [], { pages: 1, total: 9 }) }),
    ).rejects.toMatchObject(
      unavailable(`${API}/dom/supersedes`, "W3C's list came back with 0 of 9 rows."),
    );
  });

  it('fails with the main list', async () => {
    const pages = { ...supersededPages(), [PAGE_2]: { status: 404 } };
    await expect(load(pages)).rejects.toMatchObject(unavailable(PAGE_2));
  });
});

describe('what an older and a newer specification say of each other', () => {
  it('is read from the two lists of a specification', async () => {
    const { io, requests } = fakeHosts({
      [listUrl('/dom/supersedes')]: sent('supersedes/dom'),
      [listUrl('/selectors-api/superseded')]: sent('superseded/selectors-api'),
    });
    const older = await readSuperseded('dom', io);
    expect(older.map(({ shortname }) => shortname)).toStrictEqual([
      'DOM-Level-2-Core',
      'DOM-Level-2-Events',
      'DOM-Level-2-HTML',
      'DOM-Level-2-Style',
      'DOM-Level-2-Traversal-Range',
      'DOM-Level-2-Views',
      'ElementTraversal',
      'selectors-api',
      'dom40',
    ]);
    const newer = await readSupersededBy('selectors-api', io);
    expect(newer.map(({ shortname }) => shortname)).toStrictEqual(['dom']);
    expect(requests).toHaveLength(2);
  });

  it('is an error when the list that a record names is missing', async () => {
    const { io } = fakeHosts({ [listUrl('/WCAG20/supersedes')]: { status: 404 } });
    await expect(readSuperseded('WCAG20', io)).rejects.toMatchObject({
      code: -32000,
      data: { reason: 'source_unavailable', url: `${API}/WCAG20/supersedes` },
    });
  });

  it('is nothing for a list without rows, and for a name W3C doesn’t have', async () => {
    const { io } = fakeHosts({
      [listUrl('/WCAG20/superseded')]: sent('superseded/WCAG20'),
      [listUrl('/WCAG20/supersedes')]: listPage('supersedes', []),
      [listUrl('/nothing/superseded')]: { status: 404 },
    });
    await expect(readSupersededBy('WCAG20', io)).resolves.toStrictEqual([]);
    await expect(readSuperseded('WCAG20', io)).resolves.toStrictEqual([]);
    await expect(readSupersededBy('nothing', io)).resolves.toStrictEqual([]);
  });
});

describe('a record', () => {
  const RECORD = `${API}/selectors-api`;

  it('is read by its short name', async () => {
    const { io, requests } = fakeHosts({ [RECORD]: sent('records/selectors-api') });
    await expect(readSpecification('selectors-api', io)).resolves.toMatchObject({
      shortname: 'selectors-api',
      title: 'Selectors API Level 1',
      'series-version': '1',
      shortlink: 'https://www.w3.org/TR/selectors-api/',
    });
    expect(requests).toStrictEqual([{ url: RECORD }]);
  });

  it('writes a short name so that it stays one part of the address', async () => {
    const plus = `${API}/xhtml%2Bvoice`;
    const { io, requests } = fakeHosts({
      [plus]: { status: 404 },
      [`${plus}/versions/20011221`]: { status: 404 },
      [listUrl('/xhtml%2Bvoice/versions')]: { status: 404 },
    });
    await readSpecification('xhtml+voice', io);
    await readPublication('xhtml+voice', '2001-12-21', io);
    await readPublications('xhtml+voice', io);
    expect(requests).toHaveLength(3);
  });

  it('is absent for a name or a day that W3C doesn’t have', async () => {
    const { io } = fakeHosts({
      [`${API}/nothing`]: { status: 404 },
      [versionUrl('WCAG20', '2008-12-12')]: { status: 404 },
      [listUrl('/nothing/versions')]: { status: 404 },
    });
    await expect(readSpecification('nothing', io)).resolves.toBeUndefined();
    await expect(readPublication('WCAG20', '2008-12-12', io)).resolves.toBeUndefined();
    await expect(readPublications('nothing', io)).resolves.toBeUndefined();
  });

  it.each<[string, FakePage]>([
    ['the host is down', { status: 500 }],
    ['the answer is a page about an error', ERROR_PAGE],
    ['the body is empty', answer('')],
    ['it is the record of something else', sent('records/selectors-api')],
    ['it is a list', sent('versions/WCAG22')],
  ])('of a publication fails when %s', async (_, page) => {
    const url = versionUrl('WCAG20', '2008-12-11');
    const { io } = fakeHosts({ [url]: page });
    await expect(readPublication('WCAG20', '2008-12-11', io)).rejects.toMatchObject(
      unavailable(url),
    );
  });

  it.each([
    ['its day is no date', { date: '2008-12-32' }],
    ['it has no address', { uri: undefined }],
    ['it has no status', { status: '' }],
  ])('of a publication fails when %s', async (_, change) => {
    const url = versionUrl('WCAG20', '2008-12-11');
    const [row] = rowsOf<object>('versions/WCAG22', 'version-history');
    const { io } = fakeHosts({ [url]: answer(JSON.stringify({ ...row, ...change })) });
    await expect(readPublication('WCAG20', '2008-12-11', io)).rejects.toMatchObject(
      unavailable(url, "W3C's record can't be read."),
    );
  });
});
