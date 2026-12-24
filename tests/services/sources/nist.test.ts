/**
 * @fileoverview The source for NIST as the catalog calls it: which text belongs to a publication, and how much of it is read for the addresses that are asked for. The lists, the controls, and the PDFs have tests of their own beside this one.
 * @module tests/services/sources/nist
 */

import { describe, expect, it } from 'vitest';
import type { CatalogEntry, Locator, ParsedDocument } from '../../../src/domain/model.js';
import { CONTROL_SOURCES } from '../../../src/services/sources/nist/oscal.js';
import { nistAdapter } from '../../../src/services/sources/nist.js';
import { MOST_BYTES } from '../../../src/services/sources/shared/pdf-reader.js';
import type { ListedEntry, ReadRequest } from '../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureBytes } from '../../helpers/fixtures.js';
import { CSRC, csrcPages, oscalFiles } from '../../helpers/nist-site.js';
import { smallPdf } from '../../helpers/small-pdf.js';

const { detail, loadList, read } = nistAdapter;
if (!detail || !read) throw new Error('The source for NIST has lost a method.');

const pdf = (name: string): FakePage => ({
  body: fixtureBytes(`nist/${name}.pdf`),
  contentType: 'application/pdf',
  etag: `"${name}"`,
  lastModified: 'Wed, 18 Nov 2015 17:37:12 GMT',
});

const entryOf = (
  entry: Partial<CatalogEntry> & Pick<CatalogEntry, 'id' | 'url'>,
): CatalogEntry => ({
  body: 'nist',
  aliases: [],
  title: entry.id,
  indexable: true,
  currency: {
    status: 'Final',
    supersededBy: [],
    updatedBy: [],
    newerInSeries: [],
    checkedAt: READ_AT,
  },
  ...entry,
});

async function load() {
  const { io } = fakeHosts(csrcPages());
  const lists = await loadList('nist', undefined, io);
  if (lists.state !== 'loaded') throw new Error(`The list is ${lists.state}.`);
  return { ...lists, byId: new Map(lists.entries.map((entry) => [entry.id, entry])) };
}

describe('the list', () => {
  it('has the publications of both pages and the two frameworks that are in neither', async () => {
    const { byId, entries, groups, stamp } = await load();
    expect(entries).toHaveLength(247);
    expect(byId.size).toBe(247);
    expect(stamp).toEqual({ readAt: READ_AT });
    expect(groups?.map(({ id }) => id)).toContain('SP800-57');
    expect(byId.get('CSF2.0')).toEqual({
      id: 'CSF2.0',
      body: 'nist',
      series: 'CSF',
      seriesDefault: true,
      version: '2.0',
      title: 'The NIST Cybersecurity Framework (CSF) 2.0',
      aliases: ['NIST CSF 2.0', 'CSF 2.0', 'NIST CSWP 29', 'Cybersecurity Framework 2.0'],
      status: 'Final',
      published: '2024-02-26',
      url: `${CSRC}/pubs/cswp/29/the-nist-cybersecurity-framework-csf-20/final`,
      textUrl:
        'https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/CSF/v2.0/json/NIST_CSF_v2.0_catalog.json',
      indexable: true,
    });
    expect(byId.get('AIRMF1.0')).toMatchObject({
      series: 'AIRMF',
      version: '1.0',
      status: 'Final',
    });
  });

  it('knows where the text is that is not in the PDF', async () => {
    const { byId } = await load();
    const oscal = 'https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov';
    const textUrls = (ids: string[]) => ids.map((id) => [id, byId.get(id)?.textUrl]);
    expect(textUrls(['SP800-53r5', 'SP800-171r3', 'SP800-172r3', 'SP800-218', 'AIRMF1.0'])).toEqual(
      [
        ['SP800-53r5', `${oscal}/SP800-53/rev5/json/NIST_SP-800-53_rev5_catalog.json`],
        ['SP800-171r3', `${oscal}/SP800-171/rev3/json/NIST_SP800-171_rev3_catalog.json`],
        ['SP800-172r3', `${oscal}/SP800-172/rev3/json/NIST_SP800-172_rev3_catalog.json`],
        ['SP800-218', `${oscal}/SP800-218/ver1/json/NIST_SP800-218_ver1_catalog.json`],
        ['AIRMF1.0', `${oscal}/AI100-1/ver1/json/NIST_AI-RMF_v1_catalog.json`],
      ],
    );
    expect(textUrls(['SP800-63-4', 'SP800-63A-4', 'SP800-63B-4', 'SP800-63C-4'])).toEqual([
      ['SP800-63-4', 'https://pages.nist.gov/800-63-4/sp800-63.html'],
      ['SP800-63A-4', 'https://pages.nist.gov/800-63-4/sp800-63a.html'],
      ['SP800-63B-4', 'https://pages.nist.gov/800-63-4/sp800-63b.html'],
      ['SP800-63C-4', 'https://pages.nist.gov/800-63-4/sp800-63c.html'],
    ]);
    // Only its own page says where the PDF of another one is.
    expect(byId.get('SP800-207')).not.toHaveProperty('textUrl');
  });

  it('has every publication with controls but the withdrawn one', async () => {
    const { byId } = await load();
    expect([...CONTROL_SOURCES.keys()].filter((id) => !byId.has(id))).toEqual(['SP800-53r4']);
  });

  it('asks for the glossary under its own name, and knows no third list', async () => {
    const { io, requests } = fakeHosts({
      'https://csrc.nist.gov/csrc/media/glossary/glossary-export.zip': { status: 503 },
    });
    const unavailable = { data: { reason: 'source_unavailable' } };
    await expect(loadList('nist-glossary', undefined, io)).rejects.toMatchObject(unavailable);
    expect(requests).toHaveLength(1);
    await expect(loadList('nist-other', undefined, io)).rejects.toThrow('nist-other');
    expect(requests).toHaveLength(1);
  });
});

describe('the page of a publication', () => {
  it('leaves the controls of SP 800-53 Rev. 4 where NIST keeps them as data', async () => {
    const { io } = fakeHosts(csrcPages());
    const found: ListedEntry | undefined = await detail({ id: 'SP800-53r4' }, io);
    expect(found).toMatchObject({
      status: 'Withdrawn',
      supersededBy: ['SP800-53r5'],
      textUrl:
        'https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/SP800-53/rev4/json/NIST_SP-800-53_rev4_catalog.json',
    });
  });

  it('gives the PDF of any other, and nothing for a number that NIST never gave', async () => {
    const { io } = fakeHosts({
      ...csrcPages(),
      [`${CSRC}/pubs/fips/9999/final`]: { status: 404 },
      [`${CSRC}/pubs/fips/9999/upd1/final`]: { status: 404 },
      [`${CSRC}/pubs/fips/9999/upd2/final`]: { status: 404 },
    });
    expect(await detail({ id: 'FIPS186-5' }, io)).toMatchObject({
      textUrl: 'https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.186-5.pdf',
    });
    expect(await detail({ id: 'FIPS9999' }, io)).toBeUndefined();
  });
});

describe('the text of a publication', () => {
  const textUrl = 'https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf';
  const sp38d = entryOf({
    id: 'SP800-38D',
    url: `${CSRC}/pubs/sp/800/38/d/final`,
    textUrl,
    published: '2007-11-28',
  });

  it('is its PDF, under its date when it has no revision', async () => {
    const { io, requests } = fakeHosts({ [textUrl]: pdf('sp800-38d') });
    const result = await read({ entry: sp38d }, io);
    if (result.state !== 'read') throw new Error(`The text is ${result.state}.`);
    const { sections, ...document } = result.document;
    expect(document).toMatchObject({
      entryId: 'SP800-38D',
      version: '2007-11-28',
      isLatest: true,
      partial: false,
      stamp: {
        etag: '"sp800-38d"',
        lastModified: 'Wed, 18 Nov 2015 17:37:12 GMT',
        readAt: READ_AT,
      },
    });
    expect(sections.length).toBeGreaterThan(1);
    expect(sections.every(({ url }) => url.startsWith(`${textUrl}#page=`))).toBe(true);
    expect(requests).toEqual([{ url: textUrl }]);
    const again = fakeHosts({ [textUrl]: pdf('sp800-38d') });
    const revised = await read({ entry: { ...sp38d, version: '1' } }, again.io);
    expect(revised).toMatchObject({ document: { version: '1' } });
  });

  it('is unchanged when the file is the stored one', async () => {
    const { io, requests } = fakeHosts({ [textUrl]: pdf('sp800-38d') });
    const { etag, lastModified } = pdf('sp800-38d');
    const have = { etag, lastModified, readAt: '2026-12-01T00:00:00.000Z' } as const;
    expect(await read({ entry: sp38d, have } as ReadRequest, io)).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([{ url: textUrl, ifNoneMatch: etag, ifModifiedSince: lastModified }]);
  });

  it('is unreadable for a publication without a file, and for one whose file is gone', async () => {
    const { io, requests } = fakeHosts({ [textUrl]: { status: 404 } });
    const { textUrl: _, ...withoutFile } = sp38d;
    expect(await read({ entry: withoutFile }, io)).toEqual({ state: 'unreadable', why: 'no_text' });
    expect(requests).toEqual([]);
    expect(await read({ entry: sp38d }, io)).toEqual({ state: 'unreadable', why: 'broken_link' });
  });

  it('is the web page of SP 800-63B-4', async () => {
    const page = 'https://pages.nist.gov/800-63-4/sp800-63b.html';
    const { io, requests } = fakeHosts({ [page]: { status: 404 } });
    const entry = entryOf({ id: 'SP800-63B-4', url: CSRC, textUrl: page, version: '4' });
    expect(await read({ entry }, io)).toEqual({ state: 'unreadable', why: 'broken_link' });
    expect(requests).toEqual([{ url: page }]);
  });
});

describe('the text of a publication with controls', () => {
  const entry = entryOf({
    id: 'SP800-53r5',
    url: `${CSRC}/pubs/sp/800/53/r5/upd1/final`,
    version: '5',
    published: '2020-12-10',
  });
  const source = CONTROL_SOURCES.get('SP800-53r5');
  if (!source) throw new Error('SP 800-53 Rev. 5 has no controls.');
  const { catalogUrl, pdfUrl } = source;
  const CONTROLS = [
    'ac',
    'ac-1',
    'ac-2',
    'ac-2.3',
    'ac-2.10',
    'ac-7',
    'ac-13',
    'pm',
    'sc',
    'sc-19',
  ];
  const control = (value: string): Locator => ({ kind: 'control', value });

  /** The controls, with another publication's PDF, a small one, for the chapters around them. */
  async function readControls(
    request: Partial<ReadRequest>,
    chapters: FakePage = pdf('sp800-38d'),
  ) {
    const { io, requests } = fakeHosts({ ...oscalFiles(), [pdfUrl]: chapters });
    const result = await read?.({ entry, ...request }, io);
    if (result?.state !== 'read') throw new Error(`The text is ${result?.state}.`);
    return { document: result.document, urls: requests.map(({ url }) => url) };
  }

  it('is the data alone when every address is one of a control', async () => {
    const { document, urls } = await readControls({
      addresses: [control('ac-2.3'), control('ac-2_smt.k')],
    });
    expect(document).toMatchObject({
      entryId: 'SP800-53r5',
      version: '5.2.0',
      isLatest: true,
      partial: true,
      stamp: { etag: 'W/"r5"', readAt: READ_AT },
    });
    expect(document.sections.map(({ id }) => id)).toEqual(CONTROLS);
    expect(document.sections.every(({ url }) => url === entry.url)).toBe(true);
    expect(urls).toHaveLength(5);
    expect(urls).not.toContain(pdfUrl);
  });

  it.each<[string, Locator[] | undefined]>([
    ['no address is asked for', undefined],
    ['the list of addresses is empty', []],
    [
      'one of the addresses is of no control',
      [control('ac-2.3'), { kind: 'number', value: '6.4' }],
    ],
  ])('has the chapters of the PDF around the data when %s', async (_, addresses) => {
    const { document, urls } = await readControls({ ...(addresses && { addresses }) });
    expect(urls.at(-1)).toBe(pdfUrl);
    expect(document).toMatchObject({ version: '5.2.0', partial: false });
    const ids = document.sections.map(({ id }) => id);
    expect(ids.slice(-CONTROLS.length)).toEqual(CONTROLS);
    const chapters = document.sections.slice(0, -CONTROLS.length);
    expect(chapters.length).toBeGreaterThan(1);
    expect(chapters.every(({ url }) => url.startsWith(`${pdfUrl}#page=`))).toBe(true);
    // The stamp is that of the data, which a later request is made with.
    expect(document.stamp).toEqual({ etag: 'W/"r5"', readAt: READ_AT });
  });

  it.each<[string, FakePage]>([
    ['can not be reached', { fails: unreachable(pdfUrl) }],
    ['does not answer', { status: 503 }],
    ['is damaged', { body: '<html>Service unavailable</html>' }],
  ])('is the data alone, as a part of it, when the PDF %s', async (_, chapters) => {
    const { document } = await readControls({}, chapters);
    expect(document.partial).toBe(true);
    expect(document).not.toHaveProperty('lacksChapters');
    expect(document.sections.map(({ id }) => id)).toEqual(CONTROLS);
  });

  it.each<[ParsedDocument['lacksChapters'], () => FakePage]>([
    ['broken_link', () => ({ status: 404 })],
    ['no_text', () => pdf('sp800-16')],
    ['too_large', () => ({ body: new Uint8Array(MOST_BYTES + 1) })],
    ['too_long', () => ({ body: smallPdf({ pages: Array.from({ length: 1001 }, () => []) }) })],
  ])('is whole without the chapters when their PDF can never be read: %s', async (why, page) => {
    const { document } = await readControls({}, page());
    expect(document).toMatchObject({ partial: false, lacksChapters: why, version: '5.2.0' });
    expect(document.sections.map(({ id }) => id)).toEqual(CONTROLS);
  });

  it('hides no other failure of the PDF', async () => {
    const mistake = new TypeError('A mistake in the program.');
    await expect(readControls({}, { fails: mistake })).rejects.toBe(mistake);
  });

  it('ends with the error of a caller who gives up while the PDF is read', async () => {
    const gone = new Error('The caller gave up.');
    const caller = new AbortController();
    const slow: FakePage = {
      get fails() {
        caller.abort(gone);
        return unreachable(pdfUrl);
      },
    };
    const { io } = fakeHosts({ ...oscalFiles(), [pdfUrl]: slow }, caller.signal);
    await expect(read({ entry }, io)).rejects.toBe(gone);
  });

  it('is unchanged with the stamp of the data, and unreadable when the data is gone', async () => {
    const stored = fakeHosts(oscalFiles());
    const have = { etag: 'W/"r5"', readAt: '2026-12-01T00:00:00.000Z' };
    expect(await read({ entry, have }, stored.io)).toEqual({ state: 'unchanged' });
    expect(stored.requests).toEqual([{ url: catalogUrl, ifNoneMatch: 'W/"r5"' }]);
    const gone = fakeHosts({ [catalogUrl]: { status: 404 } });
    expect(await read({ entry }, gone.io)).toEqual({ state: 'unreadable', why: 'broken_link' });
  });
});
