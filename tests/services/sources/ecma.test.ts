/**
 * @fileoverview ECMA-262, ECMA-402, and ECMA-426: the list of their editions, for which Ecma has no page, the text of each edition, and the drafts that TC39 keeps, ECMA-262's in 39 pages. The values are written by hand from the pages. What becomes of the markup is tested beside `shared/profiles/ecmarkup.ts` and `shared/profiles/bikeshed.ts`.
 * @module tests/services/sources/ecma
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { attributionFor } from '../../../src/domain/attribution.js';
import type {
  CatalogEntry,
  DocumentVersion,
  Locator,
  ParsedDocument,
} from '../../../src/domain/model.js';
import { documentDefinitions, extractStatements } from '../../../src/domain/statements.js';
import { ecmaAdapter } from '../../../src/services/sources/ecma.js';
import type { ReadRequest, ReadResult } from '../../../src/services/sources/source-adapter.js';
import {
  DRAFT_262,
  DRAFT_402,
  draft262,
  draft402,
  draftPage,
  editionAddress,
  editionPage,
  editionPath,
  laterEdition,
  menuOf,
  PAGES_OF_IDS,
} from '../../helpers/ecma-site.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureText } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { replaced } from '../../helpers/nist-site.js';
import { documentWords, pageWords } from '../../helpers/page-words.js';

const UNAVAILABLE = {
  code: JsonRpcErrorCode.ServiceUnavailable,
  data: { reason: 'source_unavailable' },
};
const MISSING: FakePage = { status: 404 };
const NOW_2026 = Date.parse('2026-12-28T00:00:00Z');
const NEXT_262 = editionAddress('262-18');
const NEXT_402 = editionAddress('402-14');
const EDITION_426_2024 = 'https://tc39.es/ecma426/2024/';
const PROBE_426_2025 = 'https://tc39.es/ecma426/2025/';
const PROBE_426_2026 = 'https://tc39.es/ecma426/2026/';
const PROBE_426_2027 = 'https://tc39.es/ecma426/2027/';
const PROBE_426_2028 = 'https://tc39.es/ecma426/2028/';
const DRAFT_426 = 'https://tc39.es/ecma426/';
/** A page that answers 200 and is something else. */
const ERROR_PAGE = '<html><head><title>Error</title></head><body><h1>Error</h1></body></html>';
const none = undefined;
const ANNEX_B = 'additional-ecmascript-features-for-web-browsers';

const edition426 = (
  body = fixtureText('ecma/426-2024.html'),
  more: Partial<FakePage> = {},
): FakePage =>
  draftPage(body, {
    etag: 'W/"6b2f752b-442f3"',
    lastModified: 'Sat, 26 Dec 2026 08:04:59 GMT',
    ...more,
  });

const draft426 = (
  body = fixtureText('ecma/426-draft.html'),
  more: Partial<FakePage> = {},
): FakePage =>
  draftPage(body, {
    etag: 'W/"6b2f7529-8b2d6"',
    lastModified: 'Sat, 26 Dec 2026 08:04:57 GMT',
    ...more,
  });

/** The sites on a usual day, when no standard has a new edition, with some pages changed. */
const usual = (changed: Record<string, FakePage> = {}): Record<string, FakePage> => ({
  [NEXT_262]: MISSING,
  [NEXT_402]: MISSING,
  [PROBE_426_2025]: MISSING,
  [PROBE_426_2026]: MISSING,
  ...changed,
});

function load(changed: Record<string, FakePage> = {}, signal?: AbortSignal) {
  const { io, requests } = fakeHosts(usual(changed), signal);
  return { list: ecmaAdapter.loadList('ecma', undefined, io), requests };
}

let entries: ReadonlyMap<string, CatalogEntry>;
beforeAll(async () => {
  vi.useFakeTimers({ now: NOW_2026 });
  entries = catalogEntries(listedIn(await load().list));
});
afterEach(() => {
  vi.setSystemTime(NOW_2026);
});
afterAll(() => {
  vi.useRealTimers();
});

/** The entry of an edition by standard and number: `262-17`. */
function entryOf(name: string): CatalogEntry {
  const [standard, version] = name.split('-');
  const found = [...entries.values()].find(
    (entry) => entry.series === `ECMA${standard}` && entry.version === version,
  );
  if (found === undefined) throw new Error(`The list has no ${name}.`);
  return found;
}

function read(
  entry: CatalogEntry,
  pages: Record<string, FakePage>,
  { signal, ...request }: Partial<ReadRequest> & { signal?: AbortSignal } = {},
) {
  const { io, requests } = fakeHosts(pages, signal);
  const result = ecmaAdapter.read?.({ entry, ...request }, io);
  if (result === undefined) throw new Error('The source reads nothing.');
  return { result, asked: () => requests.map(({ url }) => url), requests };
}

const editionUrlOf = (name: string) => (name === '426-1' ? EDITION_426_2024 : editionAddress(name));

/** Reads an edition from its own page, or from another. */
const readEdition = (
  name: string,
  page = name === '426-1' ? edition426() : editionPage(name),
  request: Partial<ReadRequest> = {},
) => read(entryOf(name), { [editionUrlOf(name)]: page }, request);

const documentOf = (result: ReadResult): ParsedDocument => {
  if (result.state !== 'read') throw new Error(`The result is ${JSON.stringify(result)}.`);
  return result.document;
};

const version = (name: string, isLatest: boolean): DocumentVersion => ({
  version: name,
  isLatest,
  url: '',
});

describe('the list', () => {
  it('has every edition of all three standards and the draft of the next one', () => {
    const listed = [...entries.values()].map(({ id, published, title, version: edition }) => [
      id,
      edition,
      published,
      title,
    ]);
    const language = (year: number) => `ECMAScript® ${year} Language Specification`;
    const api = (year: number) => `ECMAScript® ${year} Internationalization API Specification`;
    expect(listed).toEqual([
      ['ECMA262-5.1', '5.1', '2011-06', 'ECMAScript® Language Specification'],
      ['ECMA262-2015', '6', '2015-06', language(2015)],
      ['ECMA262-2016', '7', '2016-06', language(2016)],
      ['ECMA262-2017', '8', '2017-06', language(2017)],
      ['ECMA262-2018', '9', '2018-06', language(2018)],
      ['ECMA262-2019', '10', '2019-06', language(2019)],
      ['ECMA262-2020', '11', '2020-06', language(2020)],
      ['ECMA262-2021', '12', '2021-06', language(2021)],
      ['ECMA262-2022', '13', '2022-06', language(2022)],
      ['ECMA262-2023', '14', '2023-06', language(2023)],
      ['ECMA262-2024', '15', '2024-06', language(2024)],
      ['ECMA262-2025', '16', '2025-06', language(2025)],
      ['ECMA262-2026', '17', '2026-06', language(2026)],
      ['ECMA262-draft', none, none, language(2027)],
      ['ECMA402-1', '1', '2012-12', 'ECMAScript Internationalization API Specification'],
      ['ECMA402-2015', '2', '2015-06', api(2015)],
      ['ECMA402-2016', '3', '2016-06', api(2016)],
      ['ECMA402-2017', '4', '2017-06', api(2017)],
      ['ECMA402-2018', '5', '2018-06', api(2018)],
      ['ECMA402-2019', '6', '2019-06', api(2019)],
      ['ECMA402-2020', '7', '2020-06', api(2020)],
      ['ECMA402-2021', '8', '2021-06', api(2021)],
      ['ECMA402-2022', '9', '2022-06', api(2022)],
      ['ECMA402-2023', '10', '2023-06', api(2023)],
      ['ECMA402-2024', '11', '2024-06', api(2024)],
      ['ECMA402-2025', '12', '2025-06', api(2025)],
      ['ECMA402-2026', '13', '2026-06', api(2026)],
      ['ECMA402-draft', none, none, api(2027)],
      ['ECMA426-2024', '1', '2024-12', 'Source map format specification'],
      ['ECMA426-draft', none, none, 'Source map format specification'],
    ]);
  });

  it('says where each is and which one is in force', async () => {
    const listed = listedIn(await load().list);
    const withoutNames = listed
      .filter(({ id }) =>
        /^ECMA(?:262-(?:5\.1|2026|draft)|402-(?:2015|draft)|426-(?:2024|draft))$/.test(id),
      )
      .map(({ aliases: _, title: _title, ...rest }) => rest);
    expect(withoutNames).toEqual([
      {
        id: 'ECMA262-5.1',
        body: 'ecma',
        series: 'ECMA262',
        version: '5.1',
        published: '2011-06',
        status: 'Ecma Standard',
        url: 'https://262.ecma-international.org/5.1/',
        textUrl: 'https://262.ecma-international.org/5.1/',
        indexable: false,
        editionInForce: 'ECMA262-2026',
        newerInSeries: ['ECMA262-2026'],
      },
      {
        id: 'ECMA262-2026',
        body: 'ecma',
        series: 'ECMA262',
        seriesDefault: true,
        version: '17',
        published: '2026-06',
        status: 'Ecma Standard',
        url: 'https://262.ecma-international.org/17.0/',
        textUrl: 'https://262.ecma-international.org/17.0/',
        indexable: true,
        newerInSeries: ['ECMA262-draft'],
      },
      {
        id: 'ECMA262-draft',
        body: 'ecma',
        series: 'ECMA262',
        status: 'Draft',
        url: 'https://tc39.es/ecma262/',
        textUrl: 'https://tc39.es/ecma262/multipage/',
        indexable: false,
      },
      {
        id: 'ECMA402-2015',
        body: 'ecma',
        series: 'ECMA402',
        version: '2',
        published: '2015-06',
        status: 'Ecma Standard',
        url: 'https://402.ecma-international.org/2.0/',
        textUrl: 'https://402.ecma-international.org/2.0/',
        indexable: false,
        editionInForce: 'ECMA402-2026',
        newerInSeries: ['ECMA402-2026'],
      },
      {
        id: 'ECMA402-draft',
        body: 'ecma',
        series: 'ECMA402',
        status: 'Draft',
        url: 'https://tc39.es/ecma402/',
        textUrl: 'https://tc39.es/ecma402/',
        indexable: false,
      },
      {
        id: 'ECMA426-2024',
        body: 'ecma',
        series: 'ECMA426',
        seriesDefault: true,
        version: '1',
        published: '2024-12',
        status: 'Ecma Standard',
        url: 'https://tc39.es/ecma426/2024/',
        textUrl: 'https://tc39.es/ecma426/2024/',
        indexable: true,
        newerInSeries: ['ECMA426-draft'],
      },
      {
        id: 'ECMA426-draft',
        body: 'ecma',
        series: 'ECMA426',
        status: 'Draft',
        url: 'https://tc39.es/ecma426/',
        textUrl: 'https://tc39.es/ecma426/',
        indexable: false,
      },
    ]);
  });

  it.each([
    // The fifth edition was replaced by 5.1, and people go on saying ES5.
    ['ECMA262-5.1', ['ECMA-262 5.1 edition', 'ECMAScript 5', 'ECMAScript 5.1', 'ES5', 'ES5.1']],
    ['ECMA262-2015', ['ECMA-262 6th edition', 'ECMAScript 2015', 'ECMAScript 6', 'ES2015', 'ES6']],
    [
      'ECMA262-2026',
      ['ECMA-262 17th edition', 'ECMAScript 17', 'ECMAScript 2026', 'ES17', 'ES2026'],
    ],
    ['ECMA262-draft', ['ECMA-262 draft']],
    ['ECMA402-1', ['ECMA-402 1st edition', 'ECMAScript 1 Internationalization API']],
    [
      'ECMA402-2015',
      [
        'ECMA-402 2nd edition',
        'ECMAScript 2 Internationalization API',
        'ECMAScript 2015 Internationalization API',
      ],
    ],
    [
      'ECMA402-2016',
      [
        'ECMA-402 3rd edition',
        'ECMAScript 2016 Internationalization API',
        'ECMAScript 3 Internationalization API',
      ],
    ],
    [
      'ECMA402-2024',
      [
        'ECMA-402 11th edition',
        'ECMAScript 11 Internationalization API',
        'ECMAScript 2024 Internationalization API',
      ],
    ],
    [
      'ECMA402-2025',
      [
        'ECMA-402 12th edition',
        'ECMAScript 12 Internationalization API',
        'ECMAScript 2025 Internationalization API',
      ],
    ],
    [
      'ECMA402-2026',
      [
        'ECMA-402 13th edition',
        'ECMAScript 13 Internationalization API',
        'ECMAScript 2026 Internationalization API',
      ],
    ],
    ['ECMA426-2024', ['ECMA-426 1st edition']],
    ['ECMA426-draft', ['ECMA-426 draft']],
  ])('knows the names that people have for %s', (id, names) => {
    expect(entryIn(entries, id).aliases.toSorted()).toEqual(names);
  });

  it('has one edition of each standard in force, and drafts that no one replaced', () => {
    const standing = [...entries.values()].map(({ currency, id }) => ({ id, ...currency }));
    const inForce = standing.filter(({ isCurrent }) => isCurrent);
    expect(inForce.map(({ id, isDraft }) => [id, isDraft])).toEqual([
      ['ECMA262-2026', false],
      ['ECMA262-draft', true],
      ['ECMA402-2026', false],
      ['ECMA402-draft', true],
      ['ECMA426-2024', false],
      ['ECMA426-draft', true],
    ]);
    const older = standing.filter(({ isCurrent }) => isCurrent === false);
    expect(older).toHaveLength(24);
    // Ecma states of none that another replaced it.
    expect(standing.flatMap(({ supersededBy }) => supersededBy)).toEqual([]);
    expect(entryIn(entries, 'ECMA262-2025').currency.newerInSeries).toEqual([
      {
        document: 'ECMA262-2026',
        title: 'ECMAScript® 2026 Language Specification',
        url: 'https://262.ecma-international.org/17.0/',
        version: '17',
        inForce: true,
      },
    ]);
    expect(entryIn(entries, 'ECMA262-2026').currency.newerInSeries).toEqual([
      {
        document: 'ECMA262-draft',
        title: 'ECMAScript® 2027 Language Specification',
        url: 'https://tc39.es/ecma262/',
        status: 'Draft',
        isDraft: true,
      },
    ]);
  });

  it('is asked of nobody but the addresses of the next editions, each time again', async () => {
    const { io, requests } = fakeHosts(usual());
    const first = await ecmaAdapter.loadList('ecma', none, io);
    expect(first.state).toBe('loaded');
    expect(requests).toHaveLength(4);
    expect(new Set(requests.map(({ url }) => url))).toEqual(
      new Set([NEXT_262, NEXT_402, PROBE_426_2025, PROBE_426_2026]),
    );
    const second = await ecmaAdapter.loadList('ecma', { etag: '"1"', readAt: READ_AT }, io);
    expect(listedIn(second)).toEqual(listedIn(first));
    expect(requests).toHaveLength(8);
    expect(requests.filter((request) => 'ifNoneMatch' in request)).toEqual([]);
  });

  it('is the only one, read once a day, at parserVersion 3', () => {
    expect(ecmaAdapter.lists).toEqual([{ id: 'ecma', bodies: ['ecma'], refreshHours: 24 }]);
    expect(ecmaAdapter.parserVersion).toBe(3);
  });
});

describe('an edition that is new', () => {
  const EIGHTEENTH = laterEdition('ECMA-262, 18<sup>th</sup> edition, July 2027');

  it('takes the place of the last one, dated as its title page says', async () => {
    const { list, requests } = load({
      [NEXT_262]: EIGHTEENTH,
      [editionAddress('262-19')]: MISSING,
    });
    const listed = listedIn(await list);
    expect(listed).toHaveLength(31);
    expect(listed.slice(12, 15)).toEqual([
      expect.objectContaining({
        id: 'ECMA262-2026',
        indexable: false,
        editionInForce: 'ECMA262-2027',
        newerInSeries: ['ECMA262-2027'],
      }),
      {
        id: 'ECMA262-2027',
        body: 'ecma',
        aliases: ['ES2027', 'ECMAScript 2027', 'ES18', 'ECMAScript 18', 'ECMA-262 18th edition'],
        title: 'ECMAScript® 2027 Language Specification',
        series: 'ECMA262',
        seriesDefault: true,
        version: '18',
        published: '2027-07',
        status: 'Ecma Standard',
        url: NEXT_262,
        textUrl: NEXT_262,
        indexable: true,
        newerInSeries: ['ECMA262-draft'],
      },
      expect.objectContaining({
        id: 'ECMA262-draft',
        title: 'ECMAScript® 2028 Language Specification',
      }),
    ]);
    expect(listed.filter(({ seriesDefault }) => seriesDefault).map(({ id }) => id)).toEqual([
      'ECMA262-2027',
      'ECMA402-2026',
      'ECMA426-2024',
    ]);
    expect(listed.filter(({ editionInForce }) => editionInForce === 'ECMA262-2027')).toHaveLength(
      13,
    );
    const of262 = requests
      .map(({ url }) => url)
      .filter((url) => url.startsWith('https://262.ecma-international.org/'));
    expect(of262).toEqual([NEXT_262, editionAddress('262-19')]);
  });

  it('is looked for until there is none', async () => {
    const { list, requests } = load({
      [NEXT_262]: EIGHTEENTH,
      [editionAddress('262-19')]: laterEdition('ECMA-262, 19th edition, June 2028'),
      [editionAddress('262-20')]: MISSING,
    });
    const listed = listedIn(await list);
    expect(listed.slice(12, 16).map(({ id }) => id)).toEqual([
      'ECMA262-2026',
      'ECMA262-2027',
      'ECMA262-2028',
      'ECMA262-draft',
    ]);
    expect(requests).toHaveLength(6);
  });

  it('of ECMA-426 is discovered past 404 years up to the current year', async () => {
    vi.setSystemTime(Date.parse('2027-12-15T00:00:00Z'));
    const secondEcmarkup = draft426(
      replaced(
        fixtureText('ecma/426-draft.html'),
        'Draft ECMA-426 / December 14, 2026',
        'ECMA-426, 2nd edition, December 2027',
      ),
    );
    const { list, requests } = load({ [PROBE_426_2027]: secondEcmarkup });
    const listed = listedIn(await list);
    expect(listed.slice(-3)).toEqual([
      expect.objectContaining({
        id: 'ECMA426-2024',
        indexable: false,
        editionInForce: 'ECMA426-2027',
        newerInSeries: ['ECMA426-2027'],
      }),
      {
        id: 'ECMA426-2027',
        body: 'ecma',
        aliases: ['ECMA-426 2nd edition'],
        title: 'Source map format specification',
        series: 'ECMA426',
        seriesDefault: true,
        version: '2',
        published: '2027-12',
        status: 'Ecma Standard',
        url: PROBE_426_2027,
        textUrl: PROBE_426_2027,
        indexable: true,
        newerInSeries: ['ECMA426-draft'],
      },
      expect.objectContaining({
        id: 'ECMA426-draft',
        title: 'Source map format specification',
      }),
    ]);
    const of426 = requests
      .map(({ url }) => url)
      .filter((url) => url.startsWith('https://tc39.es/ecma426/'));
    expect(of426).toEqual([PROBE_426_2025, PROBE_426_2026, PROBE_426_2027]);
    expect(requests).toHaveLength(5);

    // Bikeshed edition is also discovered, and probing continues past it through 2028 without dropping 2027.
    vi.setSystemTime(Date.parse('2028-06-01T00:00:00Z'));
    const secondBikeshed = edition426(
      replaced(
        replaced(
          fixtureText('ecma/426-2024.html'),
          'Stage 4: Finished, <time class="dt-updated" datetime="2024-12-11">11 December 2024</time>',
          'Stage 4: Finished, <time class="dt-updated" datetime="2027-12-10">10 December 2027</time>',
        ),
        'ECMA-426, 1<sup>st</sup> edition',
        'ECMA-426, 2<sup>nd</sup> edition',
      ),
    );
    const in2028 = load({ [PROBE_426_2027]: secondBikeshed, [PROBE_426_2028]: MISSING });
    const listed2028 = listedIn(await in2028.list);
    expect(listed2028.slice(-3).map(({ id, version }) => [id, version])).toEqual([
      ['ECMA426-2024', '1'],
      ['ECMA426-2027', '2'],
      ['ECMA426-draft', undefined],
    ]);
    expect(in2028.requests).toHaveLength(6);
  });

  const bikeshed2024 = fixtureText('ecma/426-2024.html');
  it.each<[string, FakePage]>([
    ['is still the 2024 edition', edition426()],
    ['is the draft', draft426()],
    ['leads elsewhere', edition426(bikeshed2024, { finalUrl: EDITION_426_2024 })],
    [
      'has another title',
      edition426(
        replaced(
          bikeshed2024,
          '<title>Source map format specification</title>',
          '<title>Other specification</title>',
        ),
      ),
    ],
    ['was cut off', edition426(bikeshed2024.slice(0, bikeshed2024.lastIndexOf('</main>')))],
    ['fails', { status: 503 }],
  ])('fails the list when a probed ECMA-426 year page %s', async (_, next) => {
    vi.setSystemTime(Date.parse('2027-12-15T00:00:00Z'));
    await expect(load({ [PROBE_426_2027]: next }).list).rejects.toMatchObject(UNAVAILABLE);
  });

  const page = EIGHTEENTH.body as string;
  it.each<[string, FakePage]>([
    ['is still the page of the last one', editionPage('262-17')],
    ['leads to the last one', { ...EIGHTEENTH, finalUrl: editionAddress('262-17') }],
    ['has no month', laterEdition('ECMA-262, 18th edition, Someday 2027')],
    ['has no date', laterEdition('ECMA-262, 18th edition')],
    ['was cut off', editionPage('262-18', page.slice(0, page.lastIndexOf('</body>')))],
    ['is an error page', editionPage('262-18', ERROR_PAGE)],
    ['is empty', editionPage('262-18', '')],
    ['fails', { status: 503 }],
    ['can’t be reached', { fails: unreachable(NEXT_262) }],
  ])('makes the list fail, never shorter, when its page %s', async (_, next) => {
    await expect(load({ [NEXT_262]: next }).list).rejects.toMatchObject(UNAVAILABLE);
  });

  it('isn’t looked for when the caller cancels, and the caller’s own error comes back', async () => {
    const reason = new Error('The caller left.');
    await expect(load({}, AbortSignal.abort(reason)).list).rejects.toBe(reason);
  });
});

describe('an edition', () => {
  /** Ecma has printed the edition in eight ways, and the excerpts have each. */
  const TITLE_PAGES: [name: string, printed: string][] = [
    ['262-5.1', 'ECMA-262, 5.1 Edition / June 2011'],
    ['262-6', 'ECMA-262, 6th Edition / June 2015'],
    // The ordinal is in raised letters of Unicode.
    ['262-7', 'ECMA-262, 7ᵗʰ Edition / June 2016'],
    // In brackets, in the title.
    ['262-8', 'ECMA-262, 8th edition, June 2017'],
    // Below a heading without words.
    ['262-9', 'ECMA-262, 9th edition, June 2018'],
    ['262-10', 'ECMA-262, 10th edition, June 2019'],
    // On the first line of the title.
    ['262-11', 'ECMA-262, 11th edition, June 2020'],
    ['262-12', 'ECMA-262, 12th edition, June 2021'],
    ['262-13', 'ECMA-262, 13th edition, June 2022'],
    ['262-14', 'ECMA-262, 14th edition, June 2023'],
    ['262-15', 'ECMA-262, 15th edition, June 2024'],
    ['262-16', 'ECMA-262, 16th edition, June 2025'],
    ['262-17', 'ECMA-262, 17th edition, June 2026'],
    ['402-1', 'ECMA-402, 1st Edition / December 2012'],
    // The standard and the edition are smaller headings, below the title.
    ['402-2', 'ECMA-402, 2nd Edition / June 2015'],
    ['402-3', 'ECMA-402, 3rd Edition / June 2016'],
    ['402-4', 'ECMA-402, 4th Edition, June 2017'],
    ['402-5', 'ECMA-402, 5th edition, June 2018'],
    ['402-6', 'ECMA-402, 6th edition, June 2019'],
    ['402-7', 'ECMA-402, 7th Edition / June 2020'],
    ['402-8', 'ECMA-402, 8th edition, June 2021'],
    ['402-9', 'ECMA-402, 9th edition, June 2022'],
    ['402-10', 'ECMA-402, 10th edition, June 2023'],
    ['402-11', 'ECMA-402, 11th edition, June 2024'],
    ['402-12', 'ECMA-402, 12th edition, June 2025'],
    ['402-13', 'ECMA-402, 13th edition, June 2026'],
    ['426-1', 'ECMA-426, 1st edition, Stage 4: Finished, 11 December 2024'],
  ];

  it('of every kind is known by its title page', () => {
    const editions = [...entries.values()].filter((entry) => entry.version !== undefined);
    expect(TITLE_PAGES.map(([name]) => entryOf(name).id)).toEqual(editions.map(({ id }) => id));
  });

  it.each(TITLE_PAGES)('says on its title page which one it is: %s', async (name, printed) => {
    const { asked, result } = readEdition(name);
    const { isLatest, partial, statusText, version: edition } = documentOf(await result);
    expect({ edition, isLatest, partial, statusText }).toEqual({
      edition: name.split('-')[1],
      isLatest: true,
      partial: false,
      statusText: printed,
    });
    expect(asked()).toEqual([editionUrlOf(name)]);
  });

  it('is whole without the end of its markup, which seven editions leave out', async () => {
    for (const name of ['262-7', '262-8', '402-2', '402-3', '402-4', '402-9']) {
      const page = fixtureText(editionPath(name));
      expect(page).not.toMatch(/<\/html>/i);
      expect(documentOf(await readEdition(name).result).sections.length).toBeGreaterThan(0);
    }
    expect(fixtureText(editionPath('402-5'))).toMatch(/<\/body><title>[^<]*<\/title>\s*$/);
  });

  it('comes with its notice and without a convention for its keywords', async () => {
    const { legal = '', sections, ...rest } = documentOf(await readEdition('262-17').result);
    expect(rest).toEqual({
      entryId: 'ECMA262-2026',
      version: '17',
      isLatest: true,
      partial: false,
      copyright: '© 2026 Ecma International',
      statusText: 'ECMA-262, 17th edition, June 2026',
      stamp: {
        etag: '"7f64e8-655767ad65edc-gzip"',
        lastModified: 'Tue, 30 Jun 2026 11:00:15 GMT',
        readAt: READ_AT,
      },
    });
    expect(legal.split('\n\n').map((line) => line.split(' ').slice(0, 4).join(' '))).toEqual([
      'Ecma International',
      'Web: https://ecma-international.org/',
      'Copyright Notice',
      'ALTERNATIVE COPYRIGHT NOTICE AND',
      '© 2026 Ecma International',
      'Permission under Ecma’s copyright',
      'Software License',
      'All Software contained in',
      'Redistribution and use in',
      '1. Redistributions of source',
      '2. Redistributions in binary',
      '3. Neither the name',
    ]);
    expect(sections.find(({ number }) => number === '7.1.2')).toMatchObject({
      id: 'sec-toboolean',
      heading: 'ToBoolean ( argument )',
      url: 'https://262.ecma-international.org/17.0/#sec-toboolean',
    });
  });

  // Ecma asks that the notice be shown whole.
  it('comes with its notice when that is on the title page, and marks non-alternative licences', async () => {
    const doc2015 = documentOf(await readEdition('262-6').result);
    expect(doc2015.copyright).toBe('© 2015 Ecma International');
    expect(doc2015.legal?.split('\n\n').slice(0, 3)).toEqual([
      'COPYRIGHT NOTICE',
      '© 2015 Ecma International',
      expect.stringMatching(/^This document may be copied, published and distributed to others/),
    ]);
    expect(doc2015.licence).toEqual({
      name: 'Ecma copyright notice and disclaimer',
      url: 'https://262.ecma-international.org/6.0/',
    });
    expect(attributionFor(entryOf('262-6'), doc2015)).toMatchObject({
      licence: 'Ecma copyright notice and disclaimer',
      licenceUrl: 'https://262.ecma-international.org/6.0/',
    });
    expect(documentOf(await readEdition('262-7').result).licence).toEqual({
      name: 'Ecma copyright notice and disclaimer',
      url: 'https://262.ecma-international.org/7.0/#sec-copyright-and-software-license',
    });
    expect(documentOf(await readEdition('402-13').result).licence).toEqual({
      name: 'Ecma copyright notice and disclaimer',
      url: 'https://402.ecma-international.org/13.0/#sec-copyright-and-software-license',
    });
    // Editions using Ecma's Alternative Copyright Notice fall back to BODIES.ecma.
    expect(documentOf(await readEdition('262-17').result).licence).toBeUndefined();
  });

  it('reads Bikeshed ECMA-426 1st edition with sections, steps, definitions, statements, and licence', async () => {
    const doc = documentOf(await readEdition('426-1').result);
    const { legal = '', sections, ...rest } = doc;
    expect(rest).toEqual({
      entryId: 'ECMA426-2024',
      version: '1',
      isLatest: true,
      partial: false,
      copyright: '© 2024 Ecma International',
      licence: {
        name: 'Ecma copyright notice and disclaimer',
        url: 'https://tc39.es/ecma426/2024/#license',
      },
      statusText: 'ECMA-426, 1st edition, Stage 4: Finished, 11 December 2024',
      stamp: {
        etag: 'W/"6b2f752b-442f3"',
        lastModified: 'Sat, 26 Dec 2026 08:04:59 GMT',
        readAt: READ_AT,
      },
    });
    expect(legal).toContain('This document may be copied, published and distributed to others');
    const body = sections.filter(({ role }) => role === 'body');
    expect(body.map(({ number, heading }) => [number, heading])).toEqual([
      [undefined, 'Introduction'],
      ['1', 'Scope'],
      ['2', 'Conformance'],
      ['4', 'Terms and definitions'],
      ['5', 'Source map format'],
      ['5.1', 'Mappings structure'],
    ]);
    const mappings = sections.find(({ id }) => id === 'mappings-structure');
    const steps = mappings?.blocks.filter(({ algorithm }) => algorithm) ?? [];
    expect(steps.length).toBeGreaterThan(20);
    // Nested algorithm steps past the first level (depth 4 inside decode source map mappings).
    expect(steps.some(({ depth }) => (depth ?? 0) >= 4)).toBe(true);
    const defs = documentDefinitions(doc).map(({ term }) => term);
    expect(defs).toEqual(expect.arrayContaining(['Generated Code', 'Base64 VLQ', 'Column']));
    expect(extractStatements(doc).statements.length).toBeGreaterThan(0);
    expect(attributionFor(entryOf('426-1'), doc)).toMatchObject({
      licence: 'Ecma copyright notice and disclaimer',
      licenceUrl: 'https://tc39.es/ecma426/2024/#license',
    });

    // Conditional request returns unchanged.
    const cached = readEdition('426-1', edition426(), { have: doc.stamp });
    expect(await cached.result).toEqual({ state: 'unchanged' });
  });

  const whole426 = fixtureText('ecma/426-2024.html');
  it.each<[string, FakePage]>([
    [
      'was cut off before its last TOC section',
      edition426(whole426.slice(0, whole426.indexOf('id="license①"'))),
    ],
    [
      'was cut off inside its last section before </main>',
      edition426(whole426.slice(0, whole426.lastIndexOf('</main>'))),
    ],
    ['was cut off mid-script', edition426(whole426.slice(0, whole426.lastIndexOf('</script>')))],
    [
      'has another <title>',
      edition426(
        replaced(
          whole426,
          '<title>Source map format specification</title>',
          '<title>Wrong</title>',
        ),
      ),
    ],
    [
      'has another <h1>',
      edition426(
        replaced(
          whole426,
          'id="title">Source map format specification</h1>',
          'id="title">Wrong</h1>',
        ),
      ),
    ],
    [
      'has no stage date',
      edition426(
        replaced(
          whole426,
          'Stage 4: Finished, <time class="dt-updated" datetime="2024-12-11">11 December 2024</time>',
          'Draft',
        ),
      ),
    ],
    [
      'names another edition',
      edition426(
        replaced(whole426, 'ECMA-426, 1<sup>st</sup> edition', 'ECMA-426, 2<sup>nd</sup> edition'),
      ),
    ],
    [
      'names another standard',
      edition426(
        replaced(whole426, 'ECMA-426, 1<sup>st</sup> edition', 'ECMA-262, 1<sup>st</sup> edition'),
      ),
    ],
    ['is the draft', draft426()],
  ])('fails ECMA-426 1st edition when its Bikeshed page %s', async (_, page) => {
    await expect(readEdition('426-1', page).result).rejects.toMatchObject(UNAVAILABLE);
  });

  it('isn’t parsed again when it is the one that is stored', async () => {
    const { stamp } = documentOf(await readEdition('262-17').result);
    const { requests, result } = readEdition('262-17', editionPage('262-17'), { have: stamp });
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([
      {
        url: editionAddress('262-17'),
        ifNoneMatch: '"7f64e8-655767ad65edc-gzip"',
        ifModifiedSince: 'Tue, 30 Jun 2026 11:00:15 GMT',
      },
    ]);
  });

  it('is a broken link when its page is gone', async () => {
    const { result } = readEdition('262-17', MISSING);
    expect(await result).toEqual({ state: 'unreadable', why: 'broken_link' });
  });

  const whole = fixtureText(editionPath('262-17'));
  it.each<[string, string, FakePage]>([
    ['is the page of another edition', '262-17', editionPage('262-16')],
    // Each standard had a thirteenth.
    ['is the page of the other standard', '262-13', editionPage('402-13')],
    ['is the page of the draft', '402-13', draft402()],
    ['leads elsewhere', '262-17', { ...editionPage('262-17'), finalUrl: editionAddress('262-16') }],
    [
      'was cut off',
      '262-17',
      editionPage('262-17', whole.slice(0, whole.indexOf('<emu-annex id="sec-colophon"'))),
    ],
    [
      'omits </body> even when ending with </main><script></script>',
      '262-17',
      editionPage(
        '262-17',
        `${whole.slice(0, whole.lastIndexOf('</body>'))}</main><script></script>`,
      ),
    ],
    ['is an error page', '262-17', editionPage('262-17', ERROR_PAGE)],
    ['is empty', '262-17', editionPage('262-17', '')],
    ['fails', '262-17', { status: 500 }],
  ])('fails when its page %s', async (_, name, page) => {
    await expect(readEdition(name, page).result).rejects.toMatchObject(UNAVAILABLE);
  });

  it('is read from an address that differs only in its case and its final slash', async () => {
    const page = { ...editionPage('262-17'), finalUrl: 'https://262.ECMA-international.org/17.0' };
    expect(documentOf(await readEdition('262-17', page).result).version).toBe('17');
  });

  it('has one text', async () => {
    const latest = readEdition('262-16', editionPage('262-16'), { version: version('16', true) });
    expect(documentOf(await latest.result).version).toBe('16');
    const { asked, result } = readEdition('262-17', editionPage('262-17'), {
      version: version('16', false),
    });
    expect(await result).toEqual({ state: 'no_such_version' });
    expect(asked()).toEqual([]);
  });

  it('is of one of the three standards', async () => {
    const other = { ...entryOf('262-17'), id: 'ECMA404-2', series: 'ECMA404' };
    await expect(read(other, {}).result).rejects.toThrow('ECMA404-2');
  });

  it('stops where the caller cancels, with the caller’s own error', async () => {
    const reason = new Error('The caller left.');
    const pages = { [editionAddress('262-17')]: editionPage('262-17') };
    const { result } = read(entryOf('262-17'), pages, { signal: AbortSignal.abort(reason) });
    await expect(result).rejects.toBe(reason);
  });
});

describe('a draft', () => {
  const draft = (standard: 262 | 402 | 426) => entryIn(entries, `ECMA${standard}-draft`);

  it('of ECMA-402 is read from one page, with its day as its version', async () => {
    const { requests, result } = read(draft(402), { [DRAFT_402]: draft402() });
    const { legal, sections, ...rest } = documentOf(await result);
    expect(rest).toEqual({
      entryId: 'ECMA402-draft',
      version: '2026-12-23',
      isLatest: true,
      partial: false,
      copyright: '© 2026 Ecma International',
      licence: {
        name: 'Ecma copyright notice and disclaimer',
        url: 'https://tc39.es/ecma402/#sec-copyright-and-software-license',
      },
      statusText: 'Draft ECMA-402 / December 23, 2026',
      stamp: { etag: 'W/"6b2be39f-115bdc"', readAt: READ_AT },
    });
    expect(legal).toMatch(/^Ecma International\n\n/);
    expect(sections.map(({ number }) => number)).toContain('1');
    expect(requests).toEqual([{ url: DRAFT_402 }]);
  });

  it('of ECMA-426 is read with ecmarkup and keeps BODIES.ecma for its Alternative Copyright Notice', async () => {
    const { requests, result } = read(draft(426), { [DRAFT_426]: draft426() });
    const doc = documentOf(await result);
    const { legal = '', sections, ...rest } = doc;
    expect(rest).toEqual({
      entryId: 'ECMA426-draft',
      version: '2026-12-14',
      isLatest: true,
      partial: false,
      copyright: '© 2026 Ecma International',
      statusText: 'Draft ECMA-426 / December 14, 2026',
      stamp: {
        etag: 'W/"6b2f7529-8b2d6"',
        lastModified: 'Sat, 26 Dec 2026 08:04:57 GMT',
        readAt: READ_AT,
      },
    });
    expect(legal).toContain('ALTERNATIVE COPYRIGHT NOTICE AND COPYRIGHT LICENSE');
    expect(doc.licence).toBeUndefined();
    expect(attributionFor(draft(426), doc)).toMatchObject({
      licence: 'Ecma copyright notice and licence',
      licenceUrl: 'https://tc39.es/ecma426/#sec-copyright-and-software-license',
    });
    const decodeMappings = sections.find(({ id }) => id === 'sec-DecodeMappings');
    const decodeIndex = sections.find(({ id }) => id === 'sec-DecodeIndexSourceMap');
    expect(decodeMappings).toMatchObject({
      number: '9.2.2',
      heading: 'DecodeMappings ( rawMappings, names, sources )',
    });
    expect(decodeMappings?.blocks.filter(({ algorithm }) => algorithm).length).toBe(8);
    expect(decodeIndex).toMatchObject({
      number: '10.1',
      heading: 'DecodeIndexSourceMap ( json, baseURL )',
    });
    expect(decodeIndex?.blocks.filter(({ algorithm }) => algorithm).length).toBe(48);
    expect(requests).toEqual([{ url: DRAFT_426 }]);

    // Draft is always read in full without conditional validators.
    const second = read(draft(426), { [DRAFT_426]: draft426() }, { have: doc.stamp });
    expect(documentOf(await second.result).version).toBe('2026-12-14');
    expect(second.requests).toEqual([{ url: DRAFT_426 }]);
  });

  it.each([
    [262, draft262(), 39],
    [402, { [DRAFT_402]: draft402() }, 1],
  ] as const)(
    'of ECMA-%i is read in full each time, since two servers have it with other validators',
    async (standard, pages, count) => {
      const { stamp } = documentOf(await read(draft(standard), pages).result);
      expect(stamp.etag).toMatch(/^W\/"6b2b/);
      const { requests, result } = read(draft(standard), pages, { have: stamp });
      expect(documentOf(await result).version).toBe('2026-12-23');
      expect(requests).toHaveLength(count);
      expect(requests.filter((request) => 'ifNoneMatch' in request)).toEqual([]);
    },
  );

  it('has no older text', async () => {
    const { asked, result } = read(draft(262), draft262(), {
      version: version('2026-11-30', false),
    });
    expect(await result).toEqual({ state: 'no_such_version' });
    expect(asked()).toEqual([]);
  });

  it('is a broken link when its page is gone', async () => {
    const { result } = read(draft(262), { [DRAFT_262]: MISSING });
    expect(await result).toEqual({ state: 'unreadable', why: 'broken_link' });
  });

  const DATE = 'Draft ECMA-262 / December 23, 2026';
  const index = fixtureText('ecma/262-draft/index.html');
  it.each<[string, FakePage]>([
    ['is that of the other draft', draft402()],
    ['is that of an edition', editionPage('262-17')],
    ['has no day', draftPage(replaced(index, DATE, 'Draft ECMA-262 / Yesterday 23, 2026'))],
    ['has no date', draftPage(replaced(index, DATE, 'Draft ECMA-262'))],
    ['leads elsewhere', draftPage(index, { finalUrl: 'https://tc39.es/ecma262/' })],
    ['was cut off', draftPage(index.slice(0, index.lastIndexOf('</body>')))],
    ['is an error page', draftPage(ERROR_PAGE)],
    ['is empty', draftPage('')],
    ['fails', { status: 502 }],
  ])('fails when its first page %s', async (_, first) => {
    const { asked, result } = read(draft(262), { ...draft262(), [DRAFT_262]: first });
    await expect(result).rejects.toMatchObject(UNAVAILABLE);
    expect(asked()).toEqual([DRAFT_262]);
  });

  it.each<[string, FakePage, string]>([
    ['its line', draft402(), 'Draft ECMA-402 / December 23, 2026'],
    [
      'the heading on top',
      draftPage(replaced(index, DATE, 'Soon').replace(/<title>[^<]*/, '<title>TC39')),
      'ECMAScript® 2027 Language Specification',
    ],
    [
      'the title of the page',
      draftPage(ERROR_PAGE.replace('<title>Error', '<title>TC39').replaceAll('h1>', 'h2>')),
      'TC39',
    ],
    ['nothing', draftPage('<body><h2>Moved</h2><p>Gone.</p></body>'), ''],
  ])('names a page that is another one by %s', async (_, first, name) => {
    const { result } = read(draft(262), { [DRAFT_262]: first });
    await expect(result).rejects.toThrow(`The page of ECMA262-draft is another one, "${name}".`);
  });

  // This one has no menu whose pages could be missed.
  it.each<[string, FakePage]>([
    ['is that of the other draft', draftPage(index)],
    ['is that of an edition', editionPage('402-13')],
  ])('of ECMA-402 fails when its page %s', async (_, page) => {
    const { result } = read(draft(402), { [DRAFT_402]: page });
    await expect(result).rejects.toMatchObject(UNAVAILABLE);
  });

  const draft426Html = fixtureText('ecma/426-draft.html');
  it.each<[string, FakePage]>([
    ['is the Bikeshed 2024 edition', edition426()],
    ['is ECMA-402 draft', draft402()],
    [
      'was cut off before </body>',
      draft426(`${draft426Html.slice(0, draft426Html.lastIndexOf('</body>'))}<script></script>`),
    ],
  ])('of ECMA-426 fails when its page %s', async (_, page) => {
    const { result } = read(draft(426), { [DRAFT_426]: page });
    await expect(result).rejects.toMatchObject(UNAVAILABLE);
  });

  describe('in 39 pages', () => {
    const menu = menuOf(index);
    const others = [...new Set(menu.map(({ page }) => page))].slice(1);
    const address = (page: string) => `${DRAFT_262}${page}.html`;
    const addressed = (...addresses: Locator[]) => ({ addresses });
    const number = (value: string): Locator => ({ kind: 'number', value });
    const anchor = (value: string): Locator => ({ kind: 'anchor', value });

    it('is read as one document, in the order of its menu', async () => {
      expect(others).toHaveLength(38);
      const { asked, result } = read(draft(262), draft262());
      const { partial, sections, statusText, version: day } = documentOf(await result);
      expect({ day, partial, statusText }).toEqual({
        day: '2026-12-23',
        partial: false,
        statusText: DATE,
      });
      // The three sections before the introduction are on the title page, and the menu leaves them out.
      expect(sections.slice(0, 3).map(({ id, role }) => [id, role])).toEqual([
        ['front', 'front'],
        ['about-this-specification', 'boilerplate'],
        ['contributing-to-this-specification', 'boilerplate'],
      ]);
      expect(sections.slice(3).map((section) => [section.id, section.number])).toEqual(
        menu.map((line) => [line.id, line.number]),
      );
      expect(sections).toHaveLength(52);
      expect(asked()[0]).toBe(DRAFT_262);
      expect(asked()).toHaveLength(39);
      for (let i = 0; i < others.length; i += 4) {
        const together = others.slice(i, i + 4);
        expect(new Set(asked().slice(1 + i, 1 + i + 4))).toEqual(new Set(together.map(address)));
      }
    });

    /** What the document doesn't have of its pages: the title, the menus, the box that says which keys do what, and the words around the letter of an annex. */
    const LEFT_OUT = [
      /<title>[\s\S]*?<\/title>/g,
      /<h1 class=title>[\s\S]*?<\/h1>/g,
      /<div id=menu>[\s\S]*?<\/ol><\/div><\/div>/g,
      /<div id=shortcuts-help>[\s\S]*?<\/fieldset>/g,
      /Annex(?= [A-Z] <span class=annex-kind>)/g,
      /\((?:informative|normative)\)(?=<\/span><\/span>)/g,
    ];

    it('has every word of its pages, in their order', async () => {
      const pages = draft262();
      const html = ['', ...others.map((page) => `${page}.html`)]
        .map((page) => String(pages[`${DRAFT_262}${page}`]?.body))
        .join('\n')
        // These elements stand in a word, as in `<emu-xref>integer</emu-xref>s`.
        .replace(/<\/?emu-(?:const|not-ref|val|xref)\b[^>]*>/g, '');
      const shown = pageWords(html, LEFT_OUT);
      expect(shown.length).toBeGreaterThan(1000);
      const { sections } = documentOf(await read(draft(262), pages).result);
      expect(documentWords(sections)).toEqual(shown);
    });

    it('links each section to its own page, and has the notice from the last one', async () => {
      const document = documentOf(await read(draft(262), draft262()).result);
      const of = (id: string) => document.sections.find((section) => section.id === id);
      expect(of('sec-intro')?.url).toBe(`${DRAFT_262}#sec-intro`);
      expect(of('sec-flattenintoarray')).toMatchObject({
        url: `${address('indexed-collections')}#sec-flattenintoarray`,
        number: '23.1.3.13.1',
        level: 5,
        parent: 'sec-array.prototype.flat',
      });
      expect(document.copyright).toBe('© 2026 Ecma International');
      expect(document.legal).toContain('By obtaining and/or copying this work, you (the licensee)');
      expect(document.licence).toBeUndefined();
    });

    it.each<[string, Locator, string]>([
      ['its number', number('23.1.3.13'), 'indexed-collections'],
      // Ten other chapters have a number that begins with it.
      ['a number of one digit', number('2'), 'conformance'],
      ['its number in an annex', number('B.1.1'), ANNEX_B],
      ['the letter of the annex', number('B'), ANNEX_B],
      ['its anchor', anchor('sec-number.max_safe_integer'), 'numbers-and-dates'],
      [
        'its heading',
        { kind: 'text', value: 'array.prototype.flat ( [ depth ] )' },
        'indexed-collections',
      ],
    ])('is read from the one page that has a section, by %s', async (_, wanted, page) => {
      const { asked, result } = read(draft(262), draft262(), addressed(wanted));
      const { partial, sections } = documentOf(await result);
      expect(partial).toBe(true);
      expect(asked()).toEqual([DRAFT_262, address(page)]);
      const onPages = menu.filter((line) => line.page === 'index' || line.page === page);
      expect(sections.slice(3).map(({ id }) => id)).toEqual(onPages.map(({ id }) => id));
    });

    it('is found by a heading that its menu shortens', async () => {
      const line = '</span> Array.prototype.flat ( [ <var>depth</var> ] )</a>';
      const pages = draft262(replaced(index, line, '</span> SS: flat</a>'));
      const heading: Locator = { kind: 'text', value: 'Array.prototype.flat ( [ depth ] )' };
      const { asked, result } = read(draft(262), pages, addressed(heading));
      expect(documentOf(await result).partial).toBe(true);
      expect(asked()).toEqual([DRAFT_262, address('indexed-collections')]);
    });

    it('is read from the first page alone for a section on it', async () => {
      const { asked, result } = read(draft(262), draft262(), addressed(anchor('sec-intro')));
      const doc = documentOf(await result);
      expect(doc.partial).toBe(true);
      // Partial read omits the copyright page, so it must not falsely override BODIES.ecma.
      expect(doc.licence).toBeUndefined();
      expect(asked()).toEqual([DRAFT_262]);
    });

    it('is read from the pages of all that is asked for, in the order of the menu', async () => {
      const { asked, result } = read(
        draft(262),
        draft262(),
        addressed(number('B.1'), number('21.1'), number('21')),
      );
      const { sections } = documentOf(await result);
      expect(new Set(asked())).toEqual(
        new Set([DRAFT_262, address('numbers-and-dates'), address(ANNEX_B)]),
      );
      expect(asked()).toHaveLength(3);
      const numbered = sections.flatMap((section) => section.number ?? []);
      expect(numbered).toEqual(['21', '21.1', '21.1.2', '21.1.2.6', 'B', 'B.1', 'B.1.1']);
    });

    it('is whole when what is asked for is on every page', async () => {
      const all = addressed(...menu.map(({ id }) => anchor(id)));
      const { asked, result } = read(draft(262), draft262(), all);
      expect(documentOf(await result).partial).toBe(false);
      expect(asked()).toHaveLength(39);
      expect(asked()).not.toContain(PAGES_OF_IDS);
    });

    it('has the page of a term from the script with which its pages send on old links', async () => {
      expect(menu.map(({ id }) => id)).not.toContain('early-error');
      const { asked, result } = read(draft(262), draft262(), addressed(anchor('early-error')));
      const { partial, sections } = documentOf(await result);
      expect(partial).toBe(true);
      expect(asked()).toEqual([
        DRAFT_262,
        PAGES_OF_IDS,
        address('error-handling-and-language-extensions'),
      ]);
      const holding = sections.flatMap(({ blocks, id }) =>
        blocks
          .filter(({ ids }) => ids?.includes('early-error'))
          .map(({ defines }) => [id, defines]),
      );
      expect(holding).toEqual([
        [
          'sec-error-handling-and-language-extensions',
          [{ term: 'early error', id: 'early-error' }],
        ],
      ]);
    });

    it('asks for that script once, whatever is asked for', async () => {
      const { asked, result } = read(
        draft(262),
        draft262(),
        addressed(anchor('early-error'), anchor('built-in-object')),
      );
      await result;
      expect(asked()).toHaveLength(4);
      expect(asked().filter((url) => url === PAGES_OF_IDS)).toHaveLength(1);
    });

    it('knows an id of its first page from the script', async () => {
      const { asked, result } = read(draft(262), draft262(), addressed(anchor('metadata-block')));
      expect(documentOf(await result).partial).toBe(true);
      expect(asked()).toEqual([DRAFT_262, PAGES_OF_IDS]);
    });

    // A production stands in its own chapter and again in Annex A, 506 of them under one id.
    it('sends the id of a production to the chapter that defines it', async () => {
      const { asked, result } = read(draft(262), draft262(), addressed(anchor('prod-j40wR5UN')));
      await result;
      expect(asked().at(-1)).toBe(address('ecmascript-language-lexical-grammar'));
    });

    const script = fixtureText('ecma/262-draft/multipage.js');
    const isBare = replaced(script, 'JSON.parse(', '(');
    it.each<[string, string, string]>([
      ['has no such id', script, 'sec-nowhere'],
      ['has the ids in another form', isBare, 'early-error'],
      ['ends before they do', script.slice(0, 2000), 'early-error'],
      ['has them broken off', replaced(script, '"scope":["', '"scope":[""'), 'early-error'],
      [
        'has something else beside a page',
        replaced(script, '["sec-error-handling-and-language-extensions","early-error"]', '17'),
        'early-error',
      ],
      ['is another file', '<!doctype html><title>404</title>', 'early-error'],
    ])('is read whole when the script %s', async (_, body, id) => {
      const pages = { ...draft262(), [PAGES_OF_IDS]: { body } };
      const { asked, result } = read(draft(262), pages, addressed(anchor(id)));
      expect(documentOf(await result).partial).toBe(false);
      expect(asked().slice(0, 2)).toEqual([DRAFT_262, PAGES_OF_IDS]);
      expect(new Set(asked().slice(2))).toEqual(new Set(others.map(address)));
      expect(asked()).toHaveLength(40);
    });

    it('is read whole when the script is gone', async () => {
      const pages = { ...draft262(), [PAGES_OF_IDS]: MISSING };
      const { asked, result } = read(draft(262), pages, addressed(anchor('early-error')));
      expect(documentOf(await result).partial).toBe(false);
      expect(asked()).toHaveLength(40);
    });

    it('is read whole before it is said that a number isn’t there', async () => {
      const { asked, result } = read(
        draft(262),
        draft262(),
        addressed(number('23.1'), number('99.9')),
      );
      expect(documentOf(await result).partial).toBe(false);
      expect(asked()).toHaveLength(39);
      expect(asked()).not.toContain(PAGES_OF_IDS);
    });

    /** The first page with a menu that names this many pages, itself included: the lines of the others lead to the introduction. */
    function withPages(count: number): string {
      const dropped = others.slice(count - 1);
      return dropped.reduce(
        (page, name) => page.replaceAll(`<a href=${name}.html#`, '<a href=./#sec-intro title='),
        index,
      );
    }

    it('is taken for whole from 30 pages on', async () => {
      const pages = (count: number) => draft262(withPages(count));
      expect(new Set(menuOf(withPages(30)).map(({ page }) => page)).size).toBe(30);
      const enough = read(draft(262), pages(30));
      expect(documentOf(await enough.result).partial).toBe(false);
      expect(enough.asked()).toHaveLength(30);
      const few = read(draft(262), pages(29));
      await expect(few.result).rejects.toMatchObject(UNAVAILABLE);
      expect(few.asked()).toEqual([DRAFT_262]);
    });

    const flat = fixtureText('ecma/262-draft/indexed-collections.html');
    it.each<[string, FakePage]>([
      ['was cut off after its last heading', draftPage(flat.slice(0, flat.lastIndexOf('</li>')))],
      [
        'lacks a section that the menu places on it',
        draftPage(replaced(flat, 'id=sec-flattenintoarray', 'id=sec-flatten')),
      ],
      ['is that of another chapter', draftPage(fixtureText(`ecma/262-draft/${ANNEX_B}.html`))],
      ['leads elsewhere', draftPage(flat, { finalUrl: address('structured-data') })],
      ['is an error page', draftPage(ERROR_PAGE)],
      ['is empty', draftPage('')],
      ['is gone', MISSING],
    ])('fails when one of its pages %s', async (_, page) => {
      const pages = { ...draft262(), [address('indexed-collections')]: page };
      await expect(read(draft(262), pages).result).rejects.toMatchObject(UNAVAILABLE);
      const one = read(draft(262), pages, addressed(number('23.1.3.13')));
      await expect(one.result).rejects.toMatchObject(UNAVAILABLE);
    });

    it('is not read further when the caller cancels between two pages', async () => {
      const controller = new AbortController();
      const reason = new Error('The caller left.');
      const pages = draft262();
      const last = address('overview');
      const page = pages[last];
      // It is the fourth, and comes. The caller leaves before the next four are asked for.
      Object.defineProperty(pages, last, {
        get() {
          controller.abort(reason);
          return page;
        },
      });
      const { asked, result } = read(draft(262), pages, { signal: controller.signal });
      await expect(result).rejects.toSatisfy(
        (error: Error) => error === reason || error.cause === reason,
      );
      expect(asked()).toHaveLength(5);
    });
  });
});
