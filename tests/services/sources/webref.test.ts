/**
 * @fileoverview The terms that web specifications mark as defined: which files of webref are read and in what order, and what becomes of a file's terms.
 * @module tests/services/sources/webref
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Definition } from '../../../src/domain/model.js';
import type { ListLoad } from '../../../src/services/sources/source-adapter.js';
import { webrefAdapter } from '../../../src/services/sources/webref.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureJson, fixtureText } from '../../helpers/fixtures.js';
import { replaced } from '../../helpers/nist-site.js';

const FILES = 'https://raw.githubusercontent.com/w3c/webref/main';
const ED = `${FILES}/ed/index.json`;
const TR = `${FILES}/tr/index.json`;
const FETCH = `${FILES}/ed/dfns/fetch.json`;
/** The validators that GitHub sent with these files. */
const ED_ETAG = 'W/"6eb93dae902bb276eed3c4b18aa9f2a2a2235f4db01528201feb6b4d497ecfec"';
const TR_ETAG = 'W/"56e66a940319a6e91818fac27b87bada2fbc19580e3d93dc37f5ab3a04c314c2"';
const FETCH_ETAG = 'W/"becd3f4bc505d26f5f1488cf96f34c5b2f218df1fe904faa680f5896118fda5a"';

const file = (body: string, etag?: string): FakePage => ({
  body,
  contentType: 'text/plain; charset=utf-8',
  ...(etag !== undefined && { etag }),
});
const unavailable = (url: string, message?: string) => ({
  code: -32000,
  ...(message !== undefined && { message }),
  data: { reason: 'source_unavailable', url },
});

type Loaded = Extract<ListLoad, { state: 'loaded' }>;
async function load(id: string, pages: Record<string, FakePage>): Promise<Loaded> {
  const list = await webrefAdapter.loadList(id, undefined, fakeHosts(pages).io);
  if (list.state !== 'loaded') throw new Error(`The list is ${list.state}.`);
  return list;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the indexes', () => {
  interface Specification {
    dfns?: string | null;
    organization: string;
    release?: { status: string } | null;
    shortname: string;
  }
  const indexOf = (edition: 'ed' | 'tr') =>
    (fixtureJson(`webref/${edition}/index.json`) as { results: Specification[] }).results;
  const living = indexOf('ed');
  const published = indexOf('tr');
  /** Specifications about nothing, of a status that comes last. */
  const filler = (count: number): Specification[] =>
    Array.from({ length: count }, (_, i) => ({
      shortname: `nothing-${i}`,
      organization: 'W3C',
      release: { status: 'Draft Registry' },
      dfns: `dfns/nothing-${i}.json`,
    }));
  const index = (results: readonly Specification[], etag?: string) =>
    file(JSON.stringify({ type: 'crawl', title: 'Reffy crawl', results }), etag);
  /** The excerpts name 17 files that are read. */
  const READ = 17;
  const indexes = (total = 300, ed = living, tr = published) => ({
    [ED]: index(ed, ED_ETAG),
    [TR]: index([...tr, ...filler(total - READ)], TR_ETAG),
  });

  const WHATWG = ['webref/ed/fetch', 'webref/ed/infra', 'webref/ed/url'];
  const ECMA = ['webref/ed/ecmascript', 'webref/ed/ecma-402', 'webref/ed/ecma-426'];

  it('name the files for documents of the catalog, those of finished standards first', async () => {
    const { parts = [], ...list } = await load('webref', indexes());
    expect(list).toStrictEqual({ state: 'loaded', stamp: { readAt: READ_AT }, entries: [] });
    expect(parts).toHaveLength(300);
    expect(new Set(parts).size).toBe(300);
    expect(parts.slice(0, READ)).toStrictEqual([
      ...WHATWG,
      ...ECMA,
      // Recommendations.
      'webref/tr/html-aria',
      'webref/tr/json-ld11',
      // A Candidate Recommendation Snapshot, a Candidate Recommendation Draft, a Statement, a Note.
      'webref/tr/webtransport',
      'webref/tr/IFT',
      'webref/tr/privacy-principles',
      'webref/tr/test-methodology',
      // Working Drafts, the second one of W3C and OGC, and a first one.
      'webref/tr/gpc',
      'webref/tr/vocab-ssn-2023',
      'webref/tr/svg-paths',
      // A Draft Note and a Draft Registry, in the order of the index.
      'webref/tr/css-2022',
      'webref/tr/wot-binding-registry',
    ]);
  });

  it('have the same order whatever theirs is', async () => {
    const { parts = [] } = await load(
      'webref',
      indexes(300, living.toReversed(), published.toReversed()),
    );
    expect(parts.slice(0, READ)).toStrictEqual([
      ...WHATWG.toReversed(),
      ...ECMA.toReversed(),
      'webref/tr/json-ld11',
      'webref/tr/html-aria',
      'webref/tr/webtransport',
      'webref/tr/IFT',
      'webref/tr/privacy-principles',
      'webref/tr/test-methodology',
      'webref/tr/vocab-ssn-2023',
      'webref/tr/gpc',
      'webref/tr/svg-paths',
      'webref/tr/wot-binding-registry',
      'webref/tr/css-2022',
    ]);
  });

  it('leave out a document that no list has, and one that marks no terms', async () => {
    const named = (results: readonly Specification[], name: string) =>
      results.find(({ shortname }) => shortname === name);
    // Other publishers' documents, and a draft of a W3C document at its editors'.
    for (const name of ['av1-avif', 'rfc9110', 'gpc']) {
      expect(named(living, name)?.dfns).toBe(`dfns/${name}.json`);
    }
    expect(named(published, 'rdf11-n-quads')).toMatchObject({
      organization: 'W3C',
      release: { status: 'Recommendation' },
    });
    expect(named(published, 'rdf11-n-quads')).not.toHaveProperty('dfns');
    const more: Specification[] = [
      { shortname: 'null-terms', organization: 'W3C', dfns: null },
      { shortname: 'no-release', organization: 'W3C', dfns: 'dfns/no-release.json' },
      { shortname: 'null-release', organization: 'W3C', release: null, dfns: 'dfns/x.json' },
      { shortname: 'other', organization: 'W3CX', dfns: 'dfns/other.json' },
    ];
    const { parts = [] } = await load('webref', indexes(300, living, [...more, ...published]));
    expect(parts).toHaveLength(302);
    for (const part of [
      'webref/ed/av1-avif',
      'webref/ed/rfc9110',
      'webref/ed/gpc',
      'webref/tr/rdf11-n-quads',
      'webref/tr/av1-spec',
      'webref/tr/null-terms',
      'webref/tr/other',
    ]) {
      expect(parts).not.toContain(part);
    }
    // Those without a status are as useful as the least.
    expect(parts.slice(15, 19)).toStrictEqual([
      'webref/tr/no-release',
      'webref/tr/null-release',
      'webref/tr/css-2022',
      'webref/tr/wot-binding-registry',
    ]);
  });

  it('are read in full each time, since one stamp can’t hold the validators of two files', async () => {
    const { io, requests } = fakeHosts(indexes());
    const list = await webrefAdapter.loadList('webref', { readAt: READ_AT, etag: ED_ETAG }, io);
    expect(list).toMatchObject({ state: 'loaded', stamp: { readAt: READ_AT } });
    expect(requests).toStrictEqual([{ url: ED }, { url: TR }]);
  });

  it('are whole from 300 files on, with WHATWG’s and all three of Ecma’s', async () => {
    const without = (...names: string[]) =>
      living.filter(({ shortname }) => !names.includes(shortname));
    await expect(load('webref', indexes(299))).rejects.toMatchObject(
      unavailable(TR, "Webref's indexes came back with only 299 specifications."),
    );
    for (const ed of [
      without('fetch', 'infra', 'url'),
      without('ecma-402'),
      without('ecma-426'),
      without('ecmascript'),
    ]) {
      expect(ed.length).toBeLessThan(living.length);
      await expect(load('webref', indexes(400, ed))).rejects.toMatchObject(unavailable(TR));
    }
    // One of WHATWG's is enough.
    await expect(load('webref', indexes(400, without('fetch', 'url')))).resolves.toBeDefined();
  });

  it.each<[string, FakePage]>([
    ['is missing', { status: 404 }],
    ['is a page about an error', file('<html><title>Error</title></html>')],
    ['is empty', file('')],
    ['is cut off', file('{"type":"crawl","results":[{"shortname":"fetch","organi')],
    ['has no results', file('{"type":"crawl"}')],
    ['has a specification without a name', file('{"results":[{"organization":"W3C"}]}')],
  ])('fail when one %s', async (_, page) => {
    for (const url of [ED, TR]) {
      await expect(load('webref', { ...indexes(), [url]: page })).rejects.toMatchObject(
        unavailable(url),
      );
    }
  });
});

describe('the terms of a specification', () => {
  const SPEC = 'https://fetch.spec.whatwg.org/';
  const ofFetch = (
    anchor: string,
    heading: [id: string, title: string],
    term: string,
    definedFor?: string,
  ): Definition => ({
    term,
    basis: 'marked',
    entryId: 'whatwg-fetch',
    url: `${SPEC}#${anchor.replace('?', '%3F')}`,
    anchor,
    ...(definedFor !== undefined && { definedFor }),
    heading: heading[1],
    sectionId: heading[0],
  });
  const fetchFile = file(fixtureText('webref/ed/dfns/fetch.json'), FETCH_ETAG);

  it('are each at its place, with what it belongs to', async () => {
    const list = await load('webref/ed/fetch', { [FETCH]: fetchFile });
    const headers: [string, string] = ['headers-class', 'Headers class'];
    const groups: [string, string] = ['fetch-groups', 'Fetch groups'];
    const request: [string, string] = ['request-class', 'Request class'];
    const split: [string, string] = ['terminology-headers', 'Headers'];
    const blocked = 'should-response-to-request-be-blocked-due-to-mime-type?';
    expect(list).toStrictEqual({
      state: 'loaded',
      stamp: { readAt: READ_AT, etag: FETCH_ETAG },
      entries: [],
      definitions: [
        // Webref calls it private: other specifications don't link to it.
        ofFetch('abnf', ['infrastructure', 'Infrastructure'], 'ABNF'),
        ofFetch(
          'concept-header-list-get-decode-split',
          split,
          'get, decode, and split',
          'header list',
        ),
        ofFetch(
          'concept-header-list-get-decode-split',
          split,
          'getting, decoding, and splitting',
          'header list',
        ),
        // One word, defined five times.
        ofFetch('concept-request', ['requests', 'Requests'], 'request'),
        ofFetch('concept-fetch-record-request', groups, 'request', 'fetch record'),
        ofFetch('deferred-fetch-record-request', groups, 'request', 'deferred fetch record'),
        ofFetch(
          blocked,
          [blocked, 'Should response to request be blocked due to its MIME type?'],
          'should response to request be blocked due to mime type',
        ),
        ofFetch(
          'dom-headers-headers-init-init',
          headers,
          'init',
          'Headers/Headers(init), Headers/constructor(init), Headers/Headers(), Headers/constructor()',
        ),
        // The name of a key that every object has.
        ofFetch('dom-headers', headers, 'Headers(init)', 'Headers'),
        ofFetch('dom-headers', headers, 'constructor(init)', 'Headers'),
        ofFetch('dom-headers', headers, 'Headers()', 'Headers'),
        ofFetch('dom-headers', headers, 'constructor()', 'Headers'),
        ofFetch('request', request, 'Request'),
        ofFetch('concept-request-request', request, 'request', 'Request'),
      ],
    });
  });

  it('have one name for the forms that are looked up alike', async () => {
    const { definitions = [] } = await load('webref/tr/WCAG22', {
      [`${FILES}/tr/dfns/WCAG22.json`]: file(fixtureText('webref/tr/dfns/WCAG22.json')),
    });
    const glossary = {
      basis: 'marked',
      entryId: 'WCAG22',
      heading: 'Glossary',
      sectionId: 'glossary',
    };
    const at = (anchor: string) => ({ anchor, url: `https://www.w3.org/TR/WCAG22/#${anchor}` });
    // Webref has "abbreviation" and "accessibility supported" too.
    expect(definitions).toStrictEqual([
      { ...glossary, ...at('dfn-abbreviations'), term: 'abbreviations' },
      { ...glossary, ...at('dfn-accessibility-supported'), term: 'accessibility-supported' },
      { ...glossary, ...at('dfn-accessibility-supported'), term: 'accessibility support' },
      { ...glossary, ...at('dfn-ascii-art'), term: 'ASCII art' },
    ]);
  });

  it('have the shorter names that only their own specification uses', async () => {
    // The captured file is that of the editors' draft. The published one differs in the address.
    const drafts = 'https://drafts.csswg.org/css-grid-2/';
    const body = replaced(
      fixtureText('webref/ed/dfns/css-grid-2.json'),
      drafts,
      'https://www.w3.org/TR/css-grid-2/',
    );
    const { definitions = [] } = await load('webref/tr/css-grid-2', {
      [`${FILES}/tr/dfns/css-grid-2.json`]: file(body),
    });
    expect(
      definitions.map(({ anchor, definedFor, term }) => [anchor, term, definedFor]),
    ).toStrictEqual([
      ['grid-column', 'grid column', undefined],
      ['grid-column', 'column', undefined],
      ['grid-line', 'grid line', undefined],
      ['grid-line', 'grid row line', undefined],
      ['grid-line', 'grid column line', undefined],
      ['valdef-grid-template-rows-none', 'none', 'grid-template-rows, grid-template-columns'],
      ['valdef-flex-fr', 'fr', '<flex>'],
      ['valdef-flex-fr', 'fr unit', '<flex>'],
      ['valdef-grid-template-areas-none', 'none', 'grid-template-areas'],
      ['grid-position', 'grid position', undefined],
      ['grid-position', 'position', undefined],
      ['grid-position', 'row position', undefined],
      ['grid-position', 'column position', undefined],
      ['grid-item-placement-algorithm', 'grid item placement algorithm', undefined],
      ['grid-item-placement-algorithm', 'auto-placement algorithm', undefined],
    ]);
  });

  it('can stand before the first heading, or under one without an address', async () => {
    const term = {
      id: 'a',
      href: `${SPEC}#a`,
      linkingText: ['  a\n  term ', ' '],
      localLinkingText: ['A term'],
      for: ['', ' '],
    };
    const dfns = [
      term,
      { ...term, heading: null },
      { ...term, heading: { title: 'Terms' } },
      { ...term, heading: { id: null, title: 'Terms' }, for: ['', 'b'] },
    ];
    const list = await load('webref/ed/fetch', { [FETCH]: file(JSON.stringify({ dfns })) });
    const made = {
      term: 'a term',
      basis: 'marked',
      entryId: 'whatwg-fetch',
      url: `${SPEC}#a`,
      anchor: 'a',
    };
    expect(list.definitions).toStrictEqual([
      made,
      made,
      { ...made, heading: 'Terms' },
      { ...made, heading: 'Terms', definedFor: 'b' },
    ]);
  });

  it.each([
    ['webref/ed/fetch', 'whatwg-fetch'],
    ['webref/ed/ecmascript', 'ECMA262-draft'],
    ['webref/ed/ecma-402', 'ECMA402-draft'],
    ['webref/ed/ecma-426', 'ECMA426-draft'],
    ['webref/tr/json-ld11', 'json-ld11'],
    // The id of a short name that has only letters.
    ['webref/tr/webtransport', 'w3c-webtransport'],
    // Not WHATWG's, whose file has the same name in the other reading.
    ['webref/tr/fetch', 'w3c-fetch'],
  ])('of %s belong to %s', async (part, entryId) => {
    const url = `${FILES}/${part.replace(/^webref\/(ed|tr)\//, '$1/dfns/')}.json`;
    const { definitions = [] } = await load(part, { [url]: fetchFile });
    expect(definitions).toHaveLength(14);
    expect(new Set(definitions.map((each) => each.entryId))).toStrictEqual(new Set([entryId]));
  });

  it('are not sent again when they are the ones that are stored', async () => {
    const { io, requests } = fakeHosts({ [FETCH]: fetchFile });
    const have = { readAt: '2026-12-23T06:00:00.000Z', etag: FETCH_ETAG };
    await expect(webrefAdapter.loadList('webref/ed/fetch', have, io)).resolves.toStrictEqual({
      state: 'unchanged',
      stamp: { readAt: READ_AT, etag: FETCH_ETAG },
    });
    const old = await webrefAdapter.loadList('webref/ed/fetch', { ...have, etag: '"old"' }, io);
    expect(old).toMatchObject({ state: 'loaded', stamp: { etag: FETCH_ETAG } });
    expect(requests).toStrictEqual([
      { url: FETCH, ifNoneMatch: FETCH_ETAG },
      { url: FETCH, ifNoneMatch: '"old"' },
    ]);
  });

  it('are none when webref has dropped the file since its index was read', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T07:30:00Z') });
    const { io } = fakeHosts({ [FETCH]: { status: 404 } });
    const have = { readAt: READ_AT, etag: FETCH_ETAG };
    await expect(webrefAdapter.loadList('webref/ed/fetch', have, io)).resolves.toStrictEqual({
      state: 'loaded',
      stamp: { readAt: '2026-12-24T07:30:00.000Z' },
      entries: [],
      definitions: [],
    });
  });

  it('are read although another file fails', async () => {
    const infra = `${FILES}/ed/dfns/infra.json`;
    const wcag = `${FILES}/tr/dfns/WCAG22.json`;
    const { io, requests } = fakeHosts({
      [FETCH]: fetchFile,
      [infra]: { fails: unreachable(infra) },
      [wcag]: file(fixtureText('webref/tr/dfns/WCAG22.json')),
    });
    const [first, second, third] = await Promise.allSettled(
      ['webref/ed/fetch', 'webref/ed/infra', 'webref/tr/WCAG22'].map((part) =>
        webrefAdapter.loadList(part, undefined, io),
      ),
    );
    expect(first).toMatchObject({ status: 'fulfilled', value: { state: 'loaded' } });
    expect(second).toMatchObject({ status: 'rejected', reason: unavailable(infra) });
    expect(third).toMatchObject({ status: 'fulfilled', value: { state: 'loaded' } });
    expect(new Set(requests.map(({ url }) => url))).toStrictEqual(new Set([FETCH, infra, wcag]));
  });

  const [row] = (fixtureJson('webref/ed/dfns/fetch.json') as { dfns: object[] }).dfns;
  it.each<[string, FakePage]>([
    ['the host is down', { status: 500 }],
    ['it is a page about an error', file('404: Not Found')],
    ['it is empty', file('')],
    ['it is another file', file(fixtureText('webref/ed/index.json'))],
    ['a term has no address', file(JSON.stringify({ dfns: [{ ...row, href: undefined }] }))],
    ['a term has no id', file(JSON.stringify({ dfns: [{ ...row, id: '' }] }))],
    ['a term has no names', file(JSON.stringify({ dfns: [{ ...row, linkingText: undefined }] }))],
  ])('fail when %s', async (_, page) => {
    await expect(load('webref/ed/fetch', { [FETCH]: page })).rejects.toMatchObject(
      unavailable(FETCH),
    );
  });

  it('stop where the caller cancels, with the caller’s own error', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const { io } = fakeHosts({ [FETCH]: fetchFile }, AbortSignal.abort(reason));
    await expect(webrefAdapter.loadList('webref/ed/fetch', undefined, io)).rejects.toBe(reason);
    await expect(webrefAdapter.loadList('webref', undefined, io)).rejects.toBe(reason);
  });

  it.each(['webref/', 'webref/ed', 'webref/ed/', 'webref/xx/fetch', 'webref/ed/a/b', 'w3c'])(
    'are not in a list named %j',
    async (id) => {
      const { io, requests } = fakeHosts({});
      await expect(webrefAdapter.loadList(id, undefined, io)).rejects.toThrow(
        new Error(`The webref source has no list "${id}".`),
      );
      expect(requests).toStrictEqual([]);
    },
  );
});

it('needs the entries that its terms belong to', () => {
  expect(webrefAdapter.lists).toHaveLength(1);
  expect(webrefAdapter.lists[0]?.needs?.toSorted()).toStrictEqual(['ecma', 'w3c', 'whatwg']);
});
