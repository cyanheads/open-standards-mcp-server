/**
 * @fileoverview NIST's two lists and the page of one publication: ids and versions from addresses, dates as precise as NIST gives them, what each stage of a draft means, and the chain of replacements. The rows are all of NIST's, and the expected values are written from its pages.
 * @module tests/services/sources/nist/list
 */

import { describe, expect, it } from 'vitest';
import { currencyOf } from '../../../../src/domain/currency.js';
import type { CatalogEntry } from '../../../../src/domain/model.js';
import { loadPublications, readPublication } from '../../../../src/services/sources/nist/list.js';
import type { DetailEntry, ListedEntry } from '../../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT } from '../../../helpers/fake-hosts.js';
import {
  CSRC,
  csrcPages,
  FIPS_LIST,
  htmlPage,
  pageText,
  replaced,
  SP_LIST,
  spList,
  spRows,
  unreplacedPage,
} from '../../../helpers/nist-site.js';
import { pageWords } from '../../../helpers/page-words.js';

const UNAVAILABLE = { code: -32000, data: { reason: 'source_unavailable' } };
const pub = (path: string) => `${CSRC}/pubs/${path}`;

async function load(changes: Record<string, FakePage> = {}) {
  const { io, requests } = fakeHosts({ ...csrcPages(), ...changes });
  const lists = await loadPublications(io);
  const byId = new Map(lists.entries.map((entry) => [entry.id, entry]));
  return { ...lists, byId, urls: requests.map(({ url }) => url), requests };
}

/** Reads a publication by its id or its entry, and says which pages it asked for. */
async function detail(
  target: string | CatalogEntry,
  changes: Record<string, FakePage> = {},
): Promise<{ found: DetailEntry | undefined; urls: string[] }> {
  const { io, requests } = fakeHosts({ ...csrcPages(), ...changes });
  const found = await readPublication(
    typeof target === 'string' ? { id: target } : { entry: target },
    io,
  );
  return { found, urls: requests.map(({ url }) => url) };
}

/** An entry as the catalog holds it. */
function stored({ newerInSeries = [], status, ...entry }: ListedEntry): CatalogEntry {
  return {
    ...entry,
    currency: {
      status,
      supersededBy: [],
      updatedBy: [],
      newerInSeries: newerInSeries.map((document) => ({ document, title: '', url: '' })),
      checkedAt: READ_AT,
    },
  };
}

describe('the two lists', () => {
  it('reads both, and the page of each final that has a later final', async () => {
    const { requests, urls, readAt } = await load();
    expect(new Set(urls.slice(0, 2))).toEqual(new Set([FIPS_LIST, SP_LIST]));
    expect(urls.slice(2).sort()).toEqual([
      pub('fips/140-2/upd2/final'),
      pub('sp/800/126/a/final'),
      pub('sp/800/126/r1/final'),
      pub('sp/800/126/r2/final'),
      pub('sp/800/126/r3/final'),
    ]);
    expect(requests.every((request) => Object.keys(request).join() === 'url')).toBe(true);
    expect(readAt).toBe(READ_AT);
  });

  it('takes the older time when the two lists were read apart', async () => {
    const { io } = fakeHosts(csrcPages());
    const { http } = io;
    const later = '2026-12-24T07:00:00.000Z';
    const bytes = async (request: { url: string }, scope: typeof io) => {
      const answer = await http.bytes(request, scope);
      return request.url === FIPS_LIST ? { ...answer, stamp: { readAt: later } } : answer;
    };
    const lists = await loadPublications({ ...io, http: { ...http, bytes } as typeof http });
    expect(lists.readAt).toBe(READ_AT);
  });

  it('gives one entry for each of the 245 rows, in 212 series with one default each', async () => {
    const { byId, entries } = await load();
    expect(entries).toHaveLength(245);
    expect(byId.size).toBe(245);
    expect(new Set(entries.map(({ series }) => series)).size).toBe(212);
    expect(entries.filter(({ seriesDefault }) => seriesDefault)).toHaveLength(212);
    const counts = Object.groupBy(entries, ({ status }) => status);
    expect(Object.entries(counts).map(([status, { length } = []]) => [status, length])).toEqual(
      expect.arrayContaining([
        ['Final', 208],
        ['Initial Public Draft', 22],
        ['Initial Preliminary Draft', 7],
        ['Initial Working Draft', 4],
        ['Final Public Draft', 2],
        ['2nd Public Draft', 1],
        ['2nd Preliminary Draft', 1],
      ]),
    );
    expect(Object.keys(counts)).toHaveLength(7);
    expect(entries.every(({ indexable, status }) => indexable === (status === 'Final'))).toBe(true);
    const drafted = entries.filter(
      ({ newerInSeries = [] }) =>
        newerInSeries.length > 0 && newerInSeries.every((id) => byId.get(id)?.status !== 'Final'),
    );
    expect(drafted).toHaveLength(28);
  });

  it('gives a final the id that its printed number spells, but where several share a number', async () => {
    const { entries } = await load();
    const spelled = new Map(
      spRows().map(([number = '', path = '']) => [
        `${CSRC}${path}`,
        `SP${number}`
          .replace(' Rev. ', 'r')
          .replace(' Version ', 'ver')
          .replace(' Vol. ', 'v')
          .replace(' Part ', 'pt')
          .replaceAll(' Rev. ', 'r'),
      ]),
    );
    const finals = entries.filter(({ id, status }) => status === 'Final' && id.startsWith('SP'));
    expect(finals).toHaveLength(195);
    const others = finals.filter(({ id, url }) => spelled.get(url) !== id);
    expect(others.map(({ id, url }) => [spelled.get(url), id])).toEqual([
      ['SP800-73-5', 'SP800-73pt1-5'],
      ['SP800-73-5', 'SP800-73pt2-5'],
      ['SP800-73-5', 'SP800-73pt3-5'],
      ['SP800-38A', 'SP800-38A-sup'],
    ]);
  });

  it.each<[string, Partial<ListedEntry>]>([
    [
      'SP800-53r5',
      {
        series: 'SP800-53',
        seriesDefault: true,
        version: '5',
        title: 'Security and Privacy Controls for Information Systems and Organizations',
        aliases: [
          'SP 800-53 Rev. 5',
          'NIST SP 800-53 Rev. 5',
          'SP 800-53r5',
          'SP 800-53 Revision 5',
        ],
        status: 'Final',
        published: '2020-12-10',
        url: pub('sp/800/53/r5/upd1/final'),
      },
    ],
    [
      'SP800-63B-4',
      {
        series: 'SP800-63B',
        seriesDefault: true,
        version: '4',
        title: 'Digital Identity Guidelines: Authentication and Authenticator Management',
        aliases: ['SP 800-63B-4', 'NIST SP 800-63B-4'],
        status: 'Final',
        published: '2025-07-31',
        url: pub('sp/800/63/b/4/final'),
      },
    ],
    [
      'SP800-45ver2',
      {
        series: 'SP800-45',
        seriesDefault: true,
        version: '2',
        title: 'Guidelines on Electronic Mail Security',
        aliases: ['SP 800-45 Version 2', 'NIST SP 800-45 Version 2', 'SP 800-45ver2'],
        status: 'Final',
        published: '2007-02-20',
        url: pub('sp/800/45/ver2/final'),
      },
    ],
    [
      'SP800-114r1',
      {
        series: 'SP800-114',
        seriesDefault: true,
        version: '1',
        title: "User's Guide to Telework and Bring Your Own Device (BYOD) Security",
        aliases: [
          'SP 800-114 Rev. 1',
          'NIST SP 800-114 Rev. 1',
          'SP 800-114r1',
          'SP 800-114 Revision 1',
        ],
        status: 'Final',
        published: '2016-07-29',
        url: pub('sp/800/114/r1/final'),
      },
    ],
    [
      'SP800-160v2r1',
      {
        series: 'SP800-160v2',
        seriesDefault: true,
        version: '1',
        title: 'Developing Cyber-Resilient Systems: A Systems Security Engineering Approach',
        aliases: [
          'SP 800-160 Vol. 2 Rev. 1',
          'NIST SP 800-160 Vol. 2 Rev. 1',
          'SP 800-160v2r1',
          'SP 800-160 Vol. 2 Revision 1',
        ],
        status: 'Final',
        published: '2021-12-09',
        url: pub('sp/800/160/v2/r1/final'),
      },
    ],
    [
      'SP800-38A',
      {
        series: 'SP800-38A',
        seriesDefault: true,
        title: 'Recommendation for Block Cipher Modes of Operation: Methods and Techniques',
        aliases: ['SP 800-38A', 'NIST SP 800-38A'],
        status: 'Final',
        published: '2001-12-01',
        newerInSeries: ['SP800-38Ar1-ipd'],
        url: pub('sp/800/38/a/final'),
      },
    ],
    [
      // NIST prints it under the name of the publication it adds to.
      'SP800-38A-sup',
      {
        series: 'SP800-38A-sup',
        seriesDefault: true,
        title:
          'Recommendation for Block Cipher Modes of Operation: Three Variants of Ciphertext Stealing for CBC Mode',
        aliases: ['SP 800-38A-sup', 'SP 800-38A Addendum'],
        status: 'Final',
        published: '2010-10-21',
        url: pub('sp/800/38/a/sup/final'),
      },
    ],
    [
      'SP800-73pt1-6-iwd',
      {
        series: 'SP800-73pt1',
        version: '6',
        title:
          'Interfaces for Personal Identity Verification: Part 1 – PIV Card Application Namespace, Data Model and Representation',
        aliases: ['SP 800-73-6', 'NIST SP 800-73-6', 'SP 800-73pt1-6-iwd'],
        status: 'Initial Working Draft',
        published: '2026-06-12',
        url: pub('sp/800/73/pt1/6/iwd'),
      },
    ],
    [
      'SP800-57pt1r6-ipd',
      {
        series: 'SP800-57pt1',
        version: '6',
        title: 'Recommendation for Key Management: Part 1 – General',
        aliases: [
          'SP 800-57 Rev. 6',
          'NIST SP 800-57 Rev. 6',
          'SP 800-57pt1r6-ipd',
          'SP 800-57 Revision 6',
        ],
        status: 'Initial Public Draft',
        published: '2025-12-05',
        url: pub('sp/800/57/pt1/r6/ipd'),
      },
    ],
  ])('reads the row of %s whole', async (id, expected) => {
    const { byId } = await load();
    expect(byId.get(id)).toEqual({
      id,
      body: 'nist',
      indexable: expected.status === 'Final',
      ...expected,
    });
  });

  it('reads quotation marks, character references, and hard spaces as they are shown', async () => {
    const rows = spRows().map((row) =>
      row[1] === '/pubs/sp/800/114/r1/final'
        ? [
            row[0] ?? '',
            row[1],
            'User’s Guide to &ldquo;Telework&rdquo; &amp;&nbsp;BYOD',
            'SP&nbsp;800-114 Rev.&#160;1 (Final)',
            'Final',
            '7/29/2016',
          ]
        : row,
    );
    const { byId } = await load({ [SP_LIST]: htmlPage(spList(rows)) });
    expect(byId.get('SP800-114r1')).toMatchObject({
      title: 'User’s Guide to “Telework” & BYOD',
      aliases: [
        'SP 800-114 Rev. 1',
        'NIST SP 800-114 Rev. 1',
        'SP 800-114r1',
        'SP 800-114 Revision 1',
      ],
      status: 'Final',
    });
  });

  it('completes FIPS 140-2 from its page, which alone names a replacement', async () => {
    const { byId } = await load();
    const { abstract = '', ...entry } = byId.get('FIPS140-2') ?? {};
    expect(entry).toEqual({
      id: 'FIPS140-2',
      body: 'nist',
      series: 'FIPS140',
      version: '2',
      title: 'Security Requirements for Cryptographic Modules',
      aliases: ['FIPS 140-2', 'NIST FIPS 140-2'],
      status: 'Final',
      published: '2002-12-03',
      indexable: true,
      url: pub('fips/140-2/upd2/final'),
      newerInSeries: ['FIPS140-3'],
      supersededBy: ['FIPS140-3'],
      authors: ['National Institute of Standards and Technology'],
      keywords: ['cryptographic module', 'FIPS 140-2', 'computer security', 'validation'],
      publisherNote:
        'Testing of cryptographic modules against FIPS 140-2 will end on September 22, 2021. See FIPS 140-3 Development for more details.',
      textUrl: 'https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.140-2.pdf',
    });
    expect(abstract).toMatch(/^This Federal Information Processing Standard \(140-2\) specifies /);
    expect(abstract).toMatch(/ and mitigation of other attacks\.$/);
  });

  it('puts later finals first and then drafts, each newest first, whatever the order of the rows', async () => {
    const inOrder = await load();
    const backwards = await load({ [SP_LIST]: htmlPage(spList(spRows().toReversed())) });
    for (const { byId } of [inOrder, backwards]) {
      expect(byId.get('SP800-126r1')).toMatchObject({
        newerInSeries: ['SP800-126r4', 'SP800-126r3', 'SP800-126r2'],
      });
      expect(byId.get('SP800-126r1')).not.toHaveProperty('seriesDefault');
      expect(byId.get('SP800-126r4')).toMatchObject({ seriesDefault: true });
      expect(byId.get('SP800-126r4')).not.toHaveProperty('newerInSeries');
      // A final is the default beside a newer draft, and a draft is where there is no final.
      expect(byId.get('SP800-53Ar5')).toMatchObject({ seriesDefault: true });
      expect(byId.get('SP800-38D')).toMatchObject({
        seriesDefault: true,
        newerInSeries: ['SP800-38Dr1-2prd'],
      });
      expect(byId.get('SP800-38Dr1-2prd')).not.toHaveProperty('seriesDefault');
      expect(byId.get('SP800-154-ipd')).toMatchObject({ seriesDefault: true });
    }
    expect(backwards.entries).toHaveLength(245);
    expect(backwards.entries).toEqual(expect.arrayContaining(inOrder.entries));
  });

  it('makes a group of a number that has only parts or volumes, or no other document than a draft', async () => {
    const { byId, groups } = await load();
    expect(groups).toEqual([
      { id: 'SP800-160', members: ['SP800-160v1r1', 'SP800-160v2r1'] },
      { id: 'SP800-55', members: ['SP800-55v1', 'SP800-55v2'] },
      { id: 'SP800-57', members: ['SP800-57pt1r5', 'SP800-57pt2r1', 'SP800-57pt3r1'] },
      { id: 'SP800-60', members: ['SP800-60v1r1', 'SP800-60v2r1'] },
      { id: 'SP800-73', members: ['SP800-73pt1-5', 'SP800-73pt2-5', 'SP800-73pt3-5'] },
    ]);
    expect(byId.get('SP800-60r2-iwd')?.series).toBe('SP800-60');
    // Its Rev. 2 final makes the number a document again.
    const rows = spRows().map((row) =>
      row[1] === '/pubs/sp/800/60/r2/iwd'
        ? [
            row[0] ?? '',
            '/pubs/sp/800/60/r2/final',
            row[2] ?? '',
            'SP 800-60 Rev. 2 (Final)',
            'Final',
            '1/31/2024',
          ]
        : row,
    );
    const later = await load({ [SP_LIST]: htmlPage(spList(rows)) });
    expect(later.groups.map(({ id }) => id)).toEqual([
      'SP800-160',
      'SP800-55',
      'SP800-57',
      'SP800-73',
    ]);
  });

  it.each([true, false])(
    'keeps the newest of two printings (the older one first: %s)',
    async (isFirst) => {
      // The first printing of SP 800-126 Rev. 2, from NIST's list of withdrawn publications.
      const older = [
        '800-126 Rev. 2',
        '/pubs/sp/800/126/r2/final-(1)',
        'The Technical Specification for the Security Content Automation Protocol (SCAP): SCAP Version 1.2',
        'SP 800-126 Rev. 2 (Final)',
        'Final',
        '9/01/2011',
      ];
      const others = spRows().slice(0, 231);
      const { byId, entries } = await load({
        [SP_LIST]: htmlPage(spList(isFirst ? [older, ...others] : [...others, older])),
      });
      expect(entries).toHaveLength(244);
      expect(byId.get('SP800-126r2')).toMatchObject({
        published: '2012-03-19',
        url: pub('sp/800/126/r2/final'),
      });
    },
  );
});

describe('the standing of a listed publication', () => {
  it.each<[string, { isCurrent: boolean; isDraft: boolean; status: string }]>([
    ['SP800-53r5', { isCurrent: true, isDraft: false, status: 'Final' }],
    ['FIPS140-2', { isCurrent: false, isDraft: false, status: 'Final' }],
    ['SP800-126r3', { isCurrent: true, isDraft: false, status: 'Final' }],
    ['SP800-154-ipd', { isCurrent: true, isDraft: true, status: 'Initial Public Draft' }],
    ['SP800-38Gr1-2pd', { isCurrent: true, isDraft: true, status: '2nd Public Draft' }],
    ['SP800-217-fpd', { isCurrent: true, isDraft: true, status: 'Final Public Draft' }],
    ['SP800-46r3-iprd', { isCurrent: true, isDraft: true, status: 'Initial Preliminary Draft' }],
    ['SP800-38Dr1-2prd', { isCurrent: true, isDraft: true, status: '2nd Preliminary Draft' }],
    ['SP800-60r2-iwd', { isCurrent: true, isDraft: true, status: 'Initial Working Draft' }],
  ])('is what the design states for %s', async (id, expected) => {
    const { byId } = await load();
    const entry = byId.get(id);
    if (!entry) throw new Error(`No entry ${id}`);
    const currency = currencyOf(entry, (other) => byId.get(other), READ_AT);
    expect(currency).toMatchObject(expected);
    expect(currency.supersededBy.map(({ document }) => document)).toEqual(
      id === 'FIPS140-2' ? ['FIPS140-3'] : [],
    );
  });
});

describe('a list that can not be trusted', () => {
  const changed = (from: string, to: string) => htmlPage(replaced(pageText('fips'), from, to));
  const fips = pageText('fips');
  const row = (number: number) =>
    new RegExp(` *<tr id="result-${number}">[\\s\\S]*?</tr>\\r\\n`).exec(fips)?.[0] ?? '';
  /** The FIPS list with only its first rows, which says how many it has. */
  const shortened = (rows: number) => {
    let page = replaced(fips, 'data-total-records="13"', `data-total-records="${rows}"`);
    for (let number = rows + 1; number <= 13; number++) page = replaced(page, row(number), '');
    return htmlPage(page);
  };

  it.each<[string, Record<string, FakePage>]>([
    ['has lost a row', { [FIPS_LIST]: changed(row(13), '') }],
    ['has lost all its rows', { [SP_LIST]: htmlPage(spList([])) }],
    ['states no number of rows', { [FIPS_LIST]: changed('data-total-records="13"', '') }],
    ['has 9 FIPS', { [FIPS_LIST]: shortened(9) }],
    [
      'has 199 publications of SP 800',
      { [SP_LIST]: htmlPage(spList(spRows().slice(0, 199), 199)) },
    ],
    ['is an error page', { [SP_LIST]: htmlPage(pageText('error-404')) }],
    ['is empty', { [FIPS_LIST]: htmlPage('') }],
    ['was cut off below its rows', { [FIPS_LIST]: changed('</html>', '') }],
    ['was cut off in a row', { [SP_LIST]: htmlPage(spList().slice(0, 200_000)) }],
    ['has a row without a date', { [FIPS_LIST]: changed('12/03/2002', 'soon') }],
    ['has a date that does not exist', { [FIPS_LIST]: changed('12/03/2002', '13/03/2002') }],
    [
      'has a row without a title',
      { [FIPS_LIST]: changed('Digital Signature Standard (DSS)', ' ') },
    ],
    [
      'leads to another page than a publication',
      { [FIPS_LIST]: changed('/pubs/fips/205/final', '/projects/fips-205') },
    ],
    ['has a row without a status', { [FIPS_LIST]: changed('id="pub-status-4"', 'id="other-4"') }],
    ['does not answer', { [SP_LIST]: { status: 503 } }],
    ['names a publication without a page', { [pub('fips/140-2/upd2/final')]: { status: 404 } }],
    [
      'names a page that is an error page',
      { [pub('fips/140-2/upd2/final')]: htmlPage(pageText('error-404')) },
    ],
    [
      'names a page that is of another publication',
      { [pub('fips/140-2/upd2/final')]: htmlPage(pageText('fips186-5')) },
    ],
  ])('fails when it %s', async (_, changes) => {
    await expect(load(changes)).rejects.toMatchObject(UNAVAILABLE);
  });

  it('takes 10 FIPS and 200 of SP 800, the fewest that are believed', async () => {
    // Without the 11th to 13th, no FIPS has a later one.
    const fewFips = await load({ [FIPS_LIST]: shortened(10) });
    expect(fewFips.entries).toHaveLength(242);
    const fewSp = await load({ [SP_LIST]: htmlPage(spList(spRows().slice(0, 200), 200)) });
    expect(fewSp.entries).toHaveLength(213);
  });

  it('ends with the error of the caller who gave up', async () => {
    const gone = new Error('The caller gave up.');
    const { io, requests } = fakeHosts(csrcPages(), AbortSignal.abort(gone));
    await expect(loadPublications(io)).rejects.toBe(gone);
    expect(requests).toHaveLength(2);
  });
});

describe('the page of a listed publication', () => {
  it('adds what the list lacks, and keeps the exact day of the list', async () => {
    const { byId } = await load();
    const listed = byId.get('SP800-38D');
    if (!listed) throw new Error('SP 800-38D is not listed.');
    expect(listed).toMatchObject({ published: '2007-11-28', newerInSeries: ['SP800-38Dr1-2prd'] });
    const { found, urls } = await detail(stored(listed));
    expect(urls).toEqual([pub('sp/800/38/d/final')]);
    // Its page has "November 2007".
    expect(found).toMatchObject({
      ...listed,
      authors: ['Morris Dworkin'],
      textUrl: 'https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf',
    });
    expect(found).not.toHaveProperty('currency');
    expect(found).not.toHaveProperty('supersededBy');
    expect(found).not.toHaveProperty('withdrawnOn');
  });

  it('loses no word of an abstract, a keyword, or a name', async () => {
    const { found } = await detail('SP800-53r5');
    const page = pageText('sp800-53r5-upd1');
    const wordsOf = (pattern: RegExp) => pageWords(pattern.exec(page)?.[1] ?? '');
    const abstract = wordsOf(/id="pub-detail-abstract-info">([\s\S]*?)<\/div>/);
    expect(abstract.length).toBeGreaterThan(150);
    expect(pageWords(found?.abstract ?? '')).toEqual(abstract);
    const keywords = wordsOf(/id='pub-keywords-container'[^>]*>([\s\S]*?)<\/div>/);
    expect(found?.keywords).toHaveLength(21);
    expect(pageWords(found?.keywords?.join('; ') ?? '')).toEqual(keywords);
  });

  it('reads the abstract without the words of its switch where a page has only the long form', async () => {
    const page = replaced(pageText('sp800-38d'), 'id="pub-detail-abstract-info"', '');
    expect(page).toContain('>Hide full abstract</a>');
    const { found } = await detail('SP800-38D', { [pub('sp/800/38/d/final')]: htmlPage(page) });
    expect(found?.abstract).toMatch(
      /^This Recommendation specifies the Galois\/Counter Mode \(GCM\), /,
    );
    expect(found?.abstract).not.toContain('full abstract');
  });

  it('takes the PDF and not the spreadsheet of errata with the same id', async () => {
    const swapped = pageText('fips186-5').replace(
      /(<a href="https:\/\/nvlpubs[\s\S]*?<\/a><br \/>)([\s\S]*?)(<a href="[^"]*\.xlsx" id="pub-local-download-link">.*?<\/a><br \/>)/,
      '$3$2$1',
    );
    expect(swapped.indexOf('.xlsx" id="pub-local')).toBeLessThan(
      swapped.indexOf('.pdf" id="pub-local'),
    );
    for (const page of [pageText('fips186-5'), swapped]) {
      const { found } = await detail('FIPS186-5', { [pub('fips/186-5/final')]: htmlPage(page) });
      expect(found?.textUrl).toBe('https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.186-5.pdf');
    }
  });

  it('has neither an address nor an abstract for a call for comments without a file', async () => {
    const { byId } = await load();
    const listed = byId.get('SP800-38Dr1-2prd');
    if (!listed) throw new Error('The draft is not listed.');
    const { found } = await detail(stored(listed));
    expect(pageText('sp800-38dr1-2prd')).toContain('id="pub-detail-abstract-info"><p>N/A</p>');
    expect(found).toMatchObject({ status: '2nd Preliminary Draft', published: '2026-06-01' });
    expect(found).not.toHaveProperty('textUrl');
    expect(found).not.toHaveProperty('abstract');
    expect(found).not.toHaveProperty('keywords');
  });

  // Its `p` ends the paragraph in which the element of the note stands, and with it that element.
  it('passes on a planning note that is set as a paragraph', async () => {
    const { found } = await detail('FIPS186-5');
    expect(found?.publisherNote).toBe(
      'Issues identified in this document will be corrected in a future update/revision of this publication. For details, see the errata (potential updates) spreadsheet listed under "Documentation."',
    );
  });

  it('passes on a planning note of several paragraphs and lists, and nothing of what follows it', async () => {
    const { found } = await detail('SP800-53r5');
    const page = pageText('sp800-53r5-upd1');
    const note = /id='pub-planning-note'>([\s\S]*?)<h4>Author/.exec(page)?.[1] ?? '';
    const lines = found?.publisherNote?.split('\n') ?? [];
    expect(lines.slice(0, 2)).toEqual([
      'On August 27, 2025, NIST issued a minor release of SP 800-53 (Release 5.2.0) that includes:',
      'New Control/Control Enhancements: SA-15(13), SA-24, SI-02(07)',
    ]);
    expect(pageWords(lines.join('\n'))).toEqual(pageWords(note));
    expect(found?.authors).toEqual(['Joint Task Force']);
  });

  it('asks for no page of a publication that is on another site', async () => {
    const entry = {
      id: 'AIRMF1.0',
      body: 'nist',
      title: 'Artificial Intelligence Risk Management Framework (AI RMF 1.0)',
      aliases: ['AI RMF 1.0'],
      status: 'Final',
      url: 'https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf',
      indexable: true,
    } satisfies ListedEntry;
    expect(await detail(stored(entry))).toEqual({ found: entry, urls: [] });
  });
});

describe('a publication that is in neither list', () => {
  it('follows the updates of SP 800-53 Rev. 4 to the last one, and that to Rev. 5 as it is now', async () => {
    const { found, urls } = await detail('SP800-53r4');
    expect(urls).toEqual([
      pub('sp/800/53/r4/final'),
      pub('sp/800/53/r4/upd1/final'),
      pub('sp/800/53/r4/upd2/final'),
      pub('sp/800/53/r4/upd3/final'),
      pub('sp/800/53/r5/final'),
      pub('sp/800/53/r5/upd1/final'),
    ]);
    const { abstract, also, ...entry } = found ?? {};
    expect(abstract).toMatch(
      /^This publication provides a catalog of security and privacy controls /,
    );
    expect(entry).toEqual({
      id: 'SP800-53r4',
      body: 'nist',
      series: 'SP800-53',
      version: '4',
      title: 'Security and Privacy Controls for Federal Information Systems and Organizations',
      aliases: ['SP 800-53 Rev. 4', 'NIST SP 800-53 Rev. 4', 'SP 800-53r4', 'SP 800-53 Revision 4'],
      indexable: false,
      status: 'Withdrawn',
      withdrawnOn: '2021-09-23',
      published: '2015-01-22',
      supersededBy: ['SP800-53r5'],
      url: pub('sp/800/53/r4/upd3/final'),
      textUrl: 'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-53r4.pdf',
      authors: ['Joint Task Force Transformation Initiative'],
      keywords: [
        'FISMA',
        'Privacy Act',
        'Risk Management Framework',
        'security controls',
        'security requirements',
        'computer security',
        'assurance',
        'FIPS Publication 200',
        'FIPS Publication 199',
      ],
      publisherNote:
        'This publication was officially withdrawn on September 23, 2021, one year after the publication of Revision 5 (September 23, 2020).',
    });
    expect(also).toEqual([
      expect.objectContaining({
        id: 'SP800-53r5',
        status: 'Final',
        url: pub('sp/800/53/r5/upd1/final'),
      }),
    ]);
  });

  it('finds SP 800-16, of which every revision is withdrawn, and what replaced it', async () => {
    const { found, urls } = await detail('SP800-16', {
      [pub('sp/800/50/r1/final')]: unreplacedPage('SP 800-50 Rev. 1'),
    });
    expect(urls).toEqual([pub('sp/800/16/final'), pub('sp/800/50/r1/final')]);
    expect(found).toMatchObject({
      id: 'SP800-16',
      series: 'SP800-16',
      status: 'Withdrawn',
      withdrawnOn: '2024-09-12',
      published: '1998-04',
      supersededBy: ['SP800-50r1'],
      authors: ['Dorothea deZafra', 'Sadie Pitcher', 'John Tressler', 'John Ippolito'],
    });
    expect(found).not.toHaveProperty('version');
  });

  it('reads withdrawn publications with no successor in one request', async () => {
    const pages = {
      [pub('sp/800/14/final')]: htmlPage(pageText('sp800-14')),
      [pub('fips/46-3/final')]: htmlPage(pageText('fips46-3')),
    };
    const sp14 = await detail('SP800-14', pages);
    expect(sp14.urls).toEqual([pub('sp/800/14/final')]);
    expect(sp14.found).toMatchObject({
      id: 'SP800-14',
      series: 'SP800-14',
      status: 'Withdrawn',
      withdrawnOn: '2018-03-16',
      published: '1996-09',
      indexable: false,
    });
    expect(sp14.found).not.toHaveProperty('supersededBy');
    expect(sp14.found).not.toHaveProperty('also');

    const fips46 = await detail('FIPS46-3', pages);
    expect(fips46.urls).toEqual([pub('fips/46-3/final')]);
    expect(fips46.found).toMatchObject({
      id: 'FIPS46-3',
      series: 'FIPS46',
      version: '3',
      status: 'Withdrawn',
      withdrawnOn: '2005-05-19',
      published: '1999-10-25',
      indexable: false,
    });
    expect(fips46.found).not.toHaveProperty('supersededBy');
    expect(fips46.found).not.toHaveProperty('also');
  });

  it('retains every unlisted edition along an all-withdrawn chain at zero extra requests', async () => {
    const pages = {
      [pub('sp/800/67/final')]: htmlPage(pageText('sp800-67')),
      [pub('sp/800/67/r1/final')]: htmlPage(pageText('sp800-67r1')),
      [pub('sp/800/67/r2/final')]: htmlPage(pageText('sp800-67r2')),
      [pub('sp/800/64/final')]: htmlPage(pageText('sp800-64')),
      [pub('sp/800/64/r1/final')]: htmlPage(pageText('sp800-64r1')),
      [pub('sp/800/64/r2/final')]: htmlPage(pageText('sp800-64r2')),
    };

    const sp67 = await detail('SP800-67', pages);
    expect(sp67.urls).toEqual([
      pub('sp/800/67/final'),
      pub('sp/800/67/r1/final'),
      pub('sp/800/67/r2/final'),
    ]);
    expect(sp67.found).toMatchObject({
      id: 'SP800-67',
      series: 'SP800-67',
      status: 'Withdrawn',
      published: '2004-05',
      withdrawnOn: '2012-01-01',
      supersededBy: ['SP800-67r2'],
      also: [
        expect.objectContaining({
          id: 'SP800-67r1',
          series: 'SP800-67',
          version: '1',
          status: 'Withdrawn',
          published: '2012-01',
          withdrawnOn: '2017-11-17',
          url: pub('sp/800/67/r1/final'),
          supersededBy: ['SP800-67r2'],
          indexable: false,
        }),
        expect.objectContaining({
          id: 'SP800-67r2',
          series: 'SP800-67',
          version: '2',
          status: 'Withdrawn',
          published: '2017-11',
          withdrawnOn: '2024-01-01',
          url: pub('sp/800/67/r2/final'),
          indexable: false,
        }),
      ],
    });
    expect(sp67.found?.also?.find(({ id }) => id === 'SP800-67r2')).not.toHaveProperty(
      'supersededBy',
    );

    const sp64 = await detail('SP800-64', pages);
    expect(sp64.urls).toEqual([
      pub('sp/800/64/final'),
      pub('sp/800/64/r1/final'),
      pub('sp/800/64/r2/final'),
    ]);
    expect(sp64.found).toMatchObject({
      id: 'SP800-64',
      supersededBy: ['SP800-64r2'],
      also: [
        expect.objectContaining({
          id: 'SP800-64r1',
          version: '1',
          status: 'Withdrawn',
          published: '2004-06',
          withdrawnOn: '2008-10-16',
          supersededBy: ['SP800-64r2'],
        }),
        expect.objectContaining({
          id: 'SP800-64r2',
          version: '2',
          status: 'Withdrawn',
          published: '2008-10',
          withdrawnOn: '2019-05-31',
          url: pub('sp/800/64/r2/final'),
        }),
      ],
    });
    expect(sp64.found?.also?.find(({ id }) => id === 'SP800-64r2')).not.toHaveProperty(
      'supersededBy',
    );
  });

  it('retains intermediate same-series editions superseded cross-series', async () => {
    const { found, urls } = await detail('SP800-21', {
      [pub('sp/800/21/final')]: htmlPage(pageText('sp800-21')),
      [pub('sp/800/21/e2/final')]: htmlPage(pageText('sp800-21-e2')),
      [pub('sp/800/175/a/final')]: unreplacedPage('SP 800-175A'),
      [pub('sp/800/175/b/final')]: htmlPage(
        replaced(
          replaced(pageText('fips186-4'), 'FIPS 186-4\r\n', 'NIST SP 800-175B\r\n'),
          'href="/pubs/fips/186-5/final"',
          'href="/pubs/sp/800/175/b/r1/final"',
        ),
      ),
      [pub('sp/800/175/b/r1/final')]: unreplacedPage('SP 800-175B Rev. 1'),
    });
    expect(urls).toEqual([
      pub('sp/800/21/final'),
      pub('sp/800/21/e2/final'),
      pub('sp/800/175/a/final'),
      pub('sp/800/175/b/final'),
      pub('sp/800/175/b/r1/final'),
    ]);
    expect(found).toMatchObject({
      id: 'SP800-21',
      supersededBy: ['SP800-175A', 'SP800-175Br1'],
    });
    const byId = new Map((found?.also ?? []).map((entry) => [entry.id, entry]));
    expect([...byId.keys()].toSorted()).toEqual([
      'SP800-175A',
      'SP800-175B',
      'SP800-175Br1',
      'SP800-21-e2',
    ]);
    expect(byId.get('SP800-21-e2')).toMatchObject({
      id: 'SP800-21-e2',
      series: 'SP800-21',
      status: 'Withdrawn',
      published: '2005-12',
      withdrawnOn: '2016-08-22',
      url: pub('sp/800/21/e2/final'),
      supersededBy: ['SP800-175A', 'SP800-175Br1'],
    });
    expect(byId.get('SP800-175B')).toMatchObject({ supersededBy: ['SP800-175Br1'] });
    expect(byId.get('SP800-175A')).not.toHaveProperty('supersededBy');
    expect(byId.get('SP800-175Br1')).not.toHaveProperty('supersededBy');
  });

  it('computes per-node reachable ends across branching and diamond chains without bleed', async () => {
    const branchChanges = {
      [pub('sp/800/63/a/final')]: { status: 404 },
      [pub('sp/800/63/3/final')]: unreplacedPage('SP 800-63-3'),
      [pub('sp/800/63/c/final')]: unreplacedPage('SP 800-63C'),
      [pub('sp/800/63/b/final')]: htmlPage(
        replaced(
          replaced(pageText('fips186-4'), 'FIPS 186-4\r\n', 'NIST SP 800-63B\r\n'),
          'href="/pubs/fips/186-5/final"',
          'href="/pubs/sp/800/63/b/4/final"',
        ),
      ),
      [pub('sp/800/63/b/4/final')]: unreplacedPage('SP 800-63B-4'),
    };
    const multi = await detail('SP800-63-2', branchChanges);
    const multiAlso = new Map((multi.found?.also ?? []).map((e) => [e.id, e]));
    expect([...multiAlso.keys()].toSorted()).toEqual([
      'SP800-63-3',
      'SP800-63B',
      'SP800-63B-4',
      'SP800-63C',
    ]);
    expect(multiAlso.get('SP800-63B')?.supersededBy).toEqual(['SP800-63B-4']);
    expect(multiAlso.get('SP800-63-3')).not.toHaveProperty('supersededBy');
    expect(multiAlso.get('SP800-63B-4')).not.toHaveProperty('supersededBy');
    expect(multiAlso.get('SP800-63C')).not.toHaveProperty('supersededBy');

    // Diamond: both 63B and 63C lead into 63B-3, which leads to 63B-4; 63-3 stays isolated.
    const diamond = await detail('SP800-63-2', {
      [pub('sp/800/63/a/final')]: { status: 404 },
      [pub('sp/800/63/3/final')]: unreplacedPage('SP 800-63-3'),
      [pub('sp/800/63/b/final')]: htmlPage(
        replaced(
          replaced(pageText('fips186-4'), 'FIPS 186-4\r\n', 'NIST SP 800-63B\r\n'),
          'href="/pubs/fips/186-5/final"',
          'href="/pubs/sp/800/63/b/3/final"',
        ),
      ),
      [pub('sp/800/63/c/final')]: htmlPage(
        replaced(
          replaced(pageText('fips186-4'), 'FIPS 186-4\r\n', 'NIST SP 800-63C\r\n'),
          'href="/pubs/fips/186-5/final"',
          'href="/pubs/sp/800/63/b/3/final"',
        ),
      ),
      [pub('sp/800/63/b/3/final')]: htmlPage(
        replaced(
          replaced(pageText('fips186-4'), 'FIPS 186-4\r\n', 'NIST SP 800-63B-3\r\n'),
          'href="/pubs/fips/186-5/final"',
          'href="/pubs/sp/800/63/b/4/final"',
        ),
      ),
      [pub('sp/800/63/b/4/final')]: unreplacedPage('SP 800-63B-4'),
    });
    expect(diamond.urls.filter((u) => u === pub('sp/800/63/b/3/final'))).toHaveLength(1);
    const diamondAlso = new Map((diamond.found?.also ?? []).map((e) => [e.id, e]));
    expect(diamondAlso.get('SP800-63B')?.supersededBy).toEqual(['SP800-63B-4']);
    expect(diamondAlso.get('SP800-63C')?.supersededBy).toEqual(['SP800-63B-4']);
    expect(diamondAlso.get('SP800-63B-3')?.supersededBy).toEqual(['SP800-63B-4']);
    expect(diamondAlso.get('SP800-63-3')).not.toHaveProperty('supersededBy');
  });

  it('keeps only the newest printing of an auxiliary publication, and omits one whose update is 404', async () => {
    const complete53 = await detail('SP800-53r4');
    const also = complete53.found?.also ?? [];
    expect(also).toHaveLength(1);
    expect(also[0]).toMatchObject({
      id: 'SP800-53r5',
      status: 'Final',
      published: '2020-12-10',
      url: pub('sp/800/53/r5/upd1/final'),
    });
    expect(also[0]).not.toHaveProperty('supersededBy');

    const missingUpd = await detail('SP800-53r4', {
      [pub('sp/800/53/r5/upd1/final')]: { status: 404 },
    });
    expect(missingUpd.found).toMatchObject({
      id: 'SP800-53r4',
      supersededBy: ['SP800-53r5'],
    });
    expect(missingUpd.found).not.toHaveProperty('also');
  });

  it('emits the partner in a mutual-replacement cycle with its own supersededBy', async () => {
    const back = replaced(
      pageText('fips186-4'),
      'href="/pubs/fips/186-5/final"',
      'href="/pubs/fips/186-3/final"',
    );
    const { found, urls } = await detail('FIPS186-3', {
      [pub('fips/186-4/final')]: htmlPage(back),
    });
    expect(urls).toEqual([pub('fips/186-3/final'), pub('fips/186-4/final')]);
    expect(found).toMatchObject({
      id: 'FIPS186-3',
      supersededBy: ['FIPS186-4'],
      also: [
        expect.objectContaining({
          id: 'FIPS186-4',
          supersededBy: ['FIPS186-3'],
        }),
      ],
    });
  });

  it('ends a chain of two at the publication that nothing replaced', async () => {
    const { found, urls } = await detail('fips186-3');
    expect(urls).toEqual([
      pub('fips/186-3/final'),
      pub('fips/186-4/final'),
      pub('fips/186-5/final'),
    ]);
    expect(found).toMatchObject({
      id: 'FIPS186-3',
      status: 'Withdrawn',
      withdrawnOn: '2013-07-19',
      published: '2009-06',
      supersededBy: ['FIPS186-5'],
      textUrl: `${CSRC}/files/pubs/fips/186-3/final/docs/fips_186-3.pdf`,
    });
  });

  it('names all four that took the place of one, each at the end of its chain', async () => {
    const { found, urls } = await detail('SP800-63-2', {
      // What stands at three of the four is made up, and only their names count.
      [pub('sp/800/63/a/final')]: { status: 404 },
      [pub('sp/800/63/3/final')]: unreplacedPage('SP 800-63-3'),
      [pub('sp/800/63/c/final')]: unreplacedPage('SP 800-63C'),
      [pub('sp/800/63/b/final')]: htmlPage(
        replaced(
          replaced(pageText('fips186-4'), 'FIPS 186-4\r\n', 'NIST SP 800-63B\r\n'),
          'href="/pubs/fips/186-5/final"',
          'href="/pubs/sp/800/63/b/4/final"',
        ),
      ),
      [pub('sp/800/63/b/4/final')]: unreplacedPage('SP 800-63B-4'),
    });
    expect(urls).toHaveLength(6);
    expect(urls.at(-1)).toBe(pub('sp/800/63/b/4/final'));
    expect(found?.supersededBy?.toSorted()).toEqual([
      'SP800-63-3',
      'SP800-63A',
      'SP800-63B-4',
      'SP800-63C',
    ]);
  });

  it('reads a draft at its own address, with the final that made it obsolete', async () => {
    const { found, urls } = await detail('FIPS186-5-ipd');
    expect(urls).toEqual([pub('fips/186-5/ipd'), pub('fips/186-5/final')]);
    expect(found).toMatchObject({
      id: 'FIPS186-5-ipd',
      series: 'FIPS186',
      version: '5',
      status: 'Initial Public Draft',
      published: '2019-10',
      supersededBy: ['FIPS186-5'],
      indexable: false,
    });
    expect(found?.aliases).toEqual(['FIPS 186-5', 'NIST FIPS 186-5', 'FIPS 186-5-ipd']);
  });

  it('tries the first two updates when the first printing has no page', async () => {
    const at = (suffix: string) => pub(`sp/800/38/d/${suffix}final`);
    const none: FakePage = { status: 404 };
    const third = await detail('SP800-38D', {
      [at('')]: none,
      [at('upd1/')]: none,
      [at('upd2/')]: htmlPage(pageText('sp800-38d')),
    });
    expect(third.urls).toEqual([at(''), at('upd1/'), at('upd2/')]);
    expect(third.found).toMatchObject({ id: 'SP800-38D', url: at('upd2/'), published: '2007-11' });
    const second = await detail('SP800-38D', {
      [at('')]: none,
      [at('upd1/')]: htmlPage(pageText('sp800-38d')),
    });
    expect(second.urls).toEqual([at(''), at('upd1/')]);
    const nowhere = await detail('SP800-38D', {
      [at('')]: none,
      [at('upd1/')]: none,
      [at('upd2/')]: none,
    });
    expect(nowhere).toEqual({ found: undefined, urls: [at(''), at('upd1/'), at('upd2/')] });
  });

  it.each([
    ['SP800-63B-4', 'sp/800/63/b/4/final'],
    ['SP800-45ver2', 'sp/800/45/ver2/final'],
    ['SP800-57pt1r5', 'sp/800/57/pt1/r5/final'],
    ['SP800-160v2r1', 'sp/800/160/v2/r1/final'],
    ['SP800-73pt1-5', 'sp/800/73/pt1/5/final'],
    ['SP800-21-e2', 'sp/800/21/e2/final'],
    ['SP800-38A-sup', 'sp/800/38/a/sup/final'],
    ['SP800-38Dr1-2prd', 'sp/800/38/d/r1/2prd'],
    ['FIPS197', 'fips/197/final'],
    ['FIPS201-3', 'fips/201-3/final'],
  ])('asks first for the page of %s', async (id, path) => {
    const pages = new Proxy<Record<string, FakePage>>({}, { get: () => ({ status: 404 }) });
    const { io, requests } = fakeHosts(pages);
    expect(await readPublication({ id }, io)).toBeUndefined();
    expect(requests[0]?.url).toBe(pub(path));
    // A draft has one address, and a final has those of its updates as well.
    expect(requests).toHaveLength(path.endsWith('final') ? 3 : 1);
  });

  it.each(['CSF2.0', 'SP800', 'FIPS', 'SP800-53r5/../x', ''])(
    'asks for no page of "%s"',
    async (id) => {
      expect(await detail(id)).toEqual({ found: undefined, urls: [] });
    },
  );
});

describe('what a page says of its publication', () => {
  const SP38D = pub('sp/800/38/d/final');
  const FIPS186_3 = pub('fips/186-3/final');
  const FIPS186_4 = pub('fips/186-4/final');

  it.each([
    ['February 3, 2023', '2023-02-03'],
    ['July 2013', '2013-07'],
    ['June 2017 (includes updates as of 03-02-2020)', '2020-03-02'],
    ['September 2020 (includes updates as of Dec. 10, 2020)', '2020-12-10'],
    ['April 2013 (Updated 1/22/2015)', '2015-01-22'],
    ['May 25, 2001 (Change Notice 2, 12/3/2002)', '2002-12-03'],
    ['1977', '1977'],
  ])('is published, as "%s" has it, on %s', async (printed, published) => {
    const page = replaced(pageText('sp800-38d'), 'November 2007', printed);
    const { found } = await detail('SP800-38D', { [SP38D]: htmlPage(page) });
    expect(found?.published).toBe(published);
  });

  // A run of white space, hard spaces included, is one space, and here each piece of it stays one.
  it('makes one space of a space and a hard space', async () => {
    const page = replaced(pageText('sp800-38d'), 'Morris Dworkin', 'Morris &nbsp; Dworkin');
    const { found } = await detail('SP800-38D', { [pub('sp/800/38/d/final')]: htmlPage(page) });
    expect(found?.authors).toEqual(['Morris Dworkin']);
  });

  it('has the words of a standing that nobody knows, and not that it is in force', async () => {
    const page = replaced(
      pageText('fips186-3'),
      '<div class="alert alert-danger" role="alert" id="pub-withdrawn-message">',
      '<div class="alert alert-danger" role="alert" id="pub-suspended-message">Suspended on May 1, 2026.</div><div>',
    )
      .replace(/id="pub-superseded-[a-z\d-]+"/g, '')
      .replace(/id='pub-withdrawn-date'/, '')
      .replaceAll('id="pub-superseded-container"', '');
    const { found } = await detail('FIPS186-3', { [FIPS186_3]: htmlPage(page) });
    expect(found).toMatchObject({ status: 'Suspended on May 1, 2026.' });
    expect(found).not.toHaveProperty('supersededBy');
    if (!found) throw new Error('FIPS 186-3 was not found.');
    expect(currencyOf(found, () => undefined, READ_AT)).not.toHaveProperty('isCurrent');
  });

  it('names the other of two that replace each other, and reads each once', async () => {
    const back = replaced(
      pageText('fips186-4'),
      'href="/pubs/fips/186-5/final"',
      'href="/pubs/fips/186-3/final"',
    );
    const { found, urls } = await detail('FIPS186-3', { [FIPS186_4]: htmlPage(back) });
    expect(urls).toEqual([FIPS186_3, FIPS186_4]);
    expect(found?.supersededBy).toEqual(['FIPS186-4']);
  });

  it('keeps the title and address of a replacement that is no FIPS and no SP', async () => {
    const page = replaced(
      pageText('fips186-3'),
      'href="/pubs/fips/186-4/final"',
      'href="/projects/digital-signatures"',
    );
    const { found, urls } = await detail('FIPS186-3', { [FIPS186_3]: htmlPage(page) });
    expect(urls).toEqual([FIPS186_3]);
    expect(found?.supersededBy).toEqual([
      { title: 'FIPS 186-4', url: `${CSRC}/projects/digital-signatures` },
    ]);
  });

  it.each<[string, string, Record<string, FakePage>]>([
    ['is an error page', 'FIPS186-3', { [FIPS186_3]: htmlPage(pageText('error-404')) }],
    ['is empty', 'FIPS186-3', { [FIPS186_3]: htmlPage('') }],
    [
      'was cut off',
      'FIPS186-3',
      { [FIPS186_3]: htmlPage(replaced(pageText('fips186-3'), '</html>', '')) },
    ],
    ['is of another number', 'FIPS186-3', { [FIPS186_3]: htmlPage(pageText('sp800-38d')) }],
    ['is of another revision', 'FIPS186-3', { [FIPS186_3]: htmlPage(pageText('fips186-5')) }],
    [
      'leads to another publication',
      'FIPS186-3',
      { [FIPS186_3]: { ...htmlPage(pageText('fips186-3')), finalUrl: FIPS186_4 } },
    ],
    ['does not answer', 'FIPS186-3', { [FIPS186_3]: { status: 500 } }],
    [
      'leads to an update that is gone',
      'SP800-53r4',
      { [pub('sp/800/53/r4/upd3/final')]: { status: 404 } },
    ],
  ])('is not taken from a page that %s', async (_, id, changes) => {
    await expect(detail(id, changes)).rejects.toMatchObject(UNAVAILABLE);
  });

  it('ends with the error of the caller who gave up', async () => {
    const gone = new Error('The caller gave up.');
    const { io } = fakeHosts(csrcPages(), AbortSignal.abort(gone));
    await expect(readPublication({ id: 'FIPS186-3' }, io)).rejects.toBe(gone);
  });
});
