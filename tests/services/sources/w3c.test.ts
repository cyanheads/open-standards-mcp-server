/**
 * @fileoverview The two lists of W3C: what a record says of its specification, what it is among the others of its series, and where each one stands. Reading a specification has tests of its own beside this one, and so has the API.
 * @module tests/services/sources/w3c
 */

import { describe, expect, it } from 'vitest';
import type { DocumentRef } from '../../../src/domain/model.js';
import type { ListedEntry, ListLoad } from '../../../src/services/sources/source-adapter.js';
import { w3cAdapter } from '../../../src/services/sources/w3c.js';
import { fakeHosts, READ_AT } from '../../helpers/fake-hosts.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import {
  listUrl,
  rowsOf,
  type SpecificationRow,
  SUPERSEDING,
  seriesListUrl,
  specificationPages,
  specificationRow,
  specificationRows,
  supersededPages,
} from '../../helpers/w3c-api.js';

const TR = 'https://www.w3.org/TR/';

const byId = (list: ListLoad) => new Map(listedIn(list).map((entry) => [entry.id, entry]));

/** The list `w3c` for these rows and others about nothing. */
const load = async (rows?: readonly SpecificationRow[]) =>
  byId(await w3cAdapter.loadList('w3c', undefined, fakeHosts(specificationPages(rows)).io));

/** The list `w3c-superseded`. */
const loadOlder = async (rows?: readonly SpecificationRow[]) =>
  byId(await w3cAdapter.loadList('w3c-superseded', undefined, fakeHosts(supersededPages(rows)).io));

/** The excerpt in W3C's order, and the other way round. */
const ORDERS = [
  ['in the order of the list', specificationRows()],
  ['in the opposite order', specificationRows().reverse()],
] as const;

function entry(entries: ReadonlyMap<string, ListedEntry>, id: string): ListedEntry {
  const found = entries.get(id);
  if (found === undefined) throw new Error(`The list has no ${id}.`);
  return found;
}

/** The entry of each series that a reference to the series means. */
const defaults = (entries: ReadonlyMap<string, ListedEntry>, series: string) =>
  [...entries.values()]
    .filter((each) => each.series === series && each.seriesDefault)
    .map(({ id }) => id);

describe('the list of specifications', () => {
  it('is read from both pages, one after the other, and always in full', async () => {
    const { io, requests } = fakeHosts(specificationPages());
    // W3C dates each answer with the time of the request, so its validator says nothing.
    const have = { readAt: READ_AT, lastModified: 'Thu, 24 Dec 2026 04:54:15 GMT' };
    const list = await w3cAdapter.loadList('w3c', have, io);
    expect(requests).toStrictEqual([
      { url: listUrl('', 1) },
      { url: listUrl('', 2) },
      { url: seriesListUrl(1) },
      { url: seriesListUrl(2) },
    ]);
    expect(list).toStrictEqual({
      state: 'loaded',
      stamp: { readAt: READ_AT },
      entries: expect.any(Array),
      groups: expect.arrayContaining([
        { id: 'w3c-editor:drafts.csswg.org/css2', members: ['CSS22'] },
      ]),
    });
    expect(byId(list).size).toBe(1726);
  });

  it('gives a specification its short name, its date, and what W3C says it is about', async () => {
    expect(entry(await load(), 'WCAG22')).toStrictEqual({
      id: 'WCAG22',
      body: 'w3c',
      aliases: ['WCAG 2.2'],
      title: 'Web Content Accessibility Guidelines (WCAG) 2.2',
      abstract:
        'Web Content Accessibility Guidelines (WCAG) 2.2 covers a wide range of recommendations for making Web content more accessible. Following these guidelines will make content more accessible to a wider range of people with disabilities, including accommodations for blindness and low vision, deafness and hearing loss, limited movement, speech disabilities, photosensitivity, and combinations of these, and some accommodation for learning disabilities and cognitive limitations; but will not address every user need for people with these disabilities. These guidelines address accessibility of web content on desktops, laptops, tablets, and mobile devices. Following these guidelines will also often make Web content more usable to users in general.',
      series: 'wcag',
      seriesDefault: true,
      newerInSeries: ['wcag-3.0'],
      version: '2.2',
      published: '2024-12-12',
      status: 'Recommendation',
      url: `${TR}WCAG22/`,
      textUrl: `${TR}WCAG22/`,
      indexable: true,
    });
  });

  it('puts w3c- before a short name that has only letters', async () => {
    const entries = await load();
    expect(entry(entries, 'w3c-xexpr')).toStrictEqual({
      id: 'w3c-xexpr',
      body: 'w3c',
      aliases: [],
      title: 'XEXPR - A Scripting Language for XML',
      abstract:
        'In many applications of XML, there is a requirement for using XML in conjunction with a scripting language. Many times, this results in a scripting language such as JavaScript being bound within the XML content (like the <script> tag). XEXPR is a scripting language that uses XML as its primary syntax, making it easily embeddable in an XML document. In addition, XEXPR takes a functional approach, and hence maps well onto the syntax of XML.',
      series: 'xexpr',
      seriesDefault: true,
      published: '2000-11-21',
      status: 'Note',
      url: `${TR}xexpr`,
      textUrl: `${TR}xexpr`,
      indexable: false,
    });
    // This one begins with "w3c-" by itself.
    expect(entry(entries, 'w3c-vision')).toMatchObject({ title: 'Vision for W3C' });
    for (const id of ['xhtml+voice', 'did-1.0', 'SVG2', 'WD-P3P-grammar']) {
      expect(entries.has(id)).toBe(true);
    }
    for (const id of ['xexpr', 'xml', 'dom', 'w3c-w3c-vision', 'w3c-SVG2']) {
      expect(entries.has(id)).toBe(false);
    }
  });

  it('keeps the other short name of an address as an alias', async () => {
    const entries = await load();
    const aliases = (id: string) => entry(entries, id).aliases;
    expect(aliases('did-1.0')).toStrictEqual(['did-core']);
    expect(aliases('png-2')).toStrictEqual([]);
    expect(aliases('png-3')).toStrictEqual(['PNG']);
    expect(aliases('eu-conf')).toStrictEqual(['NOTE-eu-conf']);
    expect(aliases('WCAG20')).toStrictEqual(['WCAG 2.0']);
    expect(aliases('wcag-3.0')).toStrictEqual([]);
    expect(aliases('w3c-xml')).toStrictEqual([]);
  });

  it('takes a title as text and an abstract as HTML', async () => {
    const row = specificationRow('eu-conf');
    const entries = await load([
      ...specificationRows(),
      { ...row, shortname: 'as-written', title: 'Ruby &amp; the <rt> element ' },
    ]);
    // W3C writes a no-break space after "W3C".
    expect(row.title.charCodeAt(3)).toBe(0xa0);
    expect(entry(entries, 'eu-conf').title).toBe(
      'W3C Activities Related to the "Global Information Networks" Ministerial Conference Meeting in Bonn, Germany',
    );
    expect(entry(entries, 'security-disclosure').title).toBe(
      'W3C Standards Vulnerability Disclosure & Handling Process and Policy',
    );
    expect(entry(entries, 'as-written').title).toBe('Ruby & the <rt> element');
    // Nothing but tags stands between these words: "specify:</p><ul><li>a", "RDF, and</li><li>a".
    expect(entry(entries, 'WD-P3P-grammar').abstract).toBe(
      'The purpose of this document is to specify: a grammatical model for expressing P3P service practices and user preferences over data in the semantic framework of RDF, and a data design model for expressing and referencing data elements, classes, and categories.',
    );
    expect(entry(entries, 'xhtml+voice').abstract).toContain(
      'used directly within XHTML content. The XHTML+Voice profile is designed',
    );
  });

  it('leaves out an abstract or a version that W3C doesn’t give', async () => {
    const entries = await load([
      ...specificationRows(),
      { ...specificationRow('png-3'), shortname: 'none-1', 'series-version': null },
      { ...specificationRow('png-3'), shortname: 'none-2', 'series-version': ' ' },
      { ...specificationRow('CSS1'), shortname: 'none-3', description: null },
      // As for ten of its specifications.
      { ...specificationRow('CSS1'), shortname: 'none-4', description: '<p> </p>' },
    ]);
    for (const id of ['none-1', 'none-2', 'png-3']) {
      expect(entry(entries, id)).not.toHaveProperty('version');
    }
    for (const id of ['none-3', 'none-4']) {
      expect(entry(entries, id)).not.toHaveProperty('abstract');
    }
  });

  it.each([
    ['WCAG20', 'Recommendation', '2008-12-11', true],
    ['w3c-vision', 'Statement', '2025-07-29', true],
    ['SVG2', 'Candidate Recommendation Snapshot', '2026-10-06', true],
    ['css-grid-1', 'Candidate Recommendation Draft', '2025-03-26', true],
    ['wcag-3.0', 'Working Draft', '2026-09-10', true],
    ['CSS22', 'First Public Working Draft', '2016-04-12', true],
    ['eu-conf', 'Note', '1997-07-11', false],
    ['css-2022', 'Draft Note', '2022-11-22', false],
    ['eme-initdata-registry', 'Draft Registry', '2026-07-07', false],
    ['CSS1', 'Retired', '2018-09-13', false],
  ])(
    'says of %s that it is a %s of %s, and indexes finished work and drafts of it',
    async (id, status, published, indexable) => {
      expect(entry(await load(), id)).toMatchObject({ status, published, indexable });
    },
  );

  describe.each(ORDERS)('two specifications with one short address, %s', (_order, rows) => {
    it('leave it to the newer one, and the older gets the page of its publications', async () => {
      const entries = await load(rows);
      const shared = specificationRows().filter(({ shortlink }) =>
        /\/(?:PNG|uievents)\/$/.test(shortlink),
      );
      expect(shared.map(({ shortname }) => shortname)).toStrictEqual([
        'uievents',
        'png-1',
        'uievents-old',
        'png-2',
      ]);
      const history = 'https://www.w3.org/standards/history/';
      for (const [id, url] of [
        ['png-1', `${history}png-1/`],
        ['png-2', `${history}png-2/`],
        ['uievents-old', `${history}uievents-old/`],
        ['w3c-uievents', `${TR}uievents/`],
        ['png-3', `${TR}png-3/`],
      ] as const) {
        expect(entry(entries, id)).toMatchObject({ url, textUrl: url });
      }
      expect(entry(entries, 'png-3').otherUrls).toStrictEqual([`${TR}PNG/`]);
    });
  });

  it('moves undated /TR/<series>/ addresses when W3C moved them, and leaves newer or current holders alone', async () => {
    const base = specificationRow('WCAG22');
    const make = (
      shortname: string,
      series: string,
      shortlink: string,
      status: string,
      date: string,
    ): SpecificationRow => ({
      ...base,
      shortname,
      title: shortname,
      shortlink,
      'series-version': null,
      _links: {
        'latest-version': {
          href: `https://api.w3.org/specifications/${shortname}/versions/${date}`,
          title: status,
        },
        series: { href: `https://api.w3.org/specification-series/${series}` },
      },
    });
    const rows = [
      ...specificationRows(),
      // Moved to a newer Recommendation
      make('wai-aria', 'wai-aria', `${TR}wai-aria/`, 'Recommendation', '20140320'),
      make('wai-aria-1.2', 'wai-aria', `${TR}wai-aria-1.2/`, 'Recommendation', '20230606'),
      // Retired holder moved to an earlier-dated Recommendation
      make('json-ld', 'json-ld', `${TR}json-ld/`, 'Retired', '20201103'),
      make('json-ld11', 'json-ld', `${TR}json-ld11/`, 'Recommendation', '20200716'),
      // current-specification is a draft -> series default takes the address
      make('IndexedDB', 'IndexedDB', `${TR}IndexedDB/`, 'Recommendation', '20150108'),
      make('IndexedDB-2', 'IndexedDB', `${TR}IndexedDB-2/`, 'Recommendation', '20180130'),
      make('IndexedDB-3', 'IndexedDB', `${TR}IndexedDB-3/`, 'Working Draft', '20261030'),
      // API names an older entry -> holder keeps its address
      make('xml-names', 'xml-names', `${TR}xml-names/`, 'Recommendation', '20091208'),
      make('xml-names11', 'xml-names', `${TR}xml-names11/`, 'Recommendation', '20060816'),
    ];
    const entries = await load(rows);
    const history = 'https://www.w3.org/standards/history/';
    expect(entry(entries, 'wai-aria')).toMatchObject({
      url: `${history}wai-aria/`,
      textUrl: `${history}wai-aria/`,
    });
    expect(entry(entries, 'wai-aria-1.2')).toMatchObject({
      url: `${TR}wai-aria-1.2/`,
      otherUrls: [`${TR}wai-aria/`],
      aliases: ['wai-aria'],
    });
    expect(entry(entries, 'json-ld')).toMatchObject({ url: `${history}json-ld/` });
    expect(entry(entries, 'json-ld11')).toMatchObject({
      url: `${TR}json-ld11/`,
      otherUrls: [`${TR}json-ld/`],
      aliases: ['json-ld'],
    });
    expect(entry(entries, 'w3c-IndexedDB')).toMatchObject({ url: `${history}IndexedDB/` });
    expect(entry(entries, 'IndexedDB-2')).toMatchObject({
      url: `${TR}IndexedDB-2/`,
      otherUrls: [`${TR}IndexedDB/`],
      aliases: ['IndexedDB'],
    });
    expect(entry(entries, 'IndexedDB-3').otherUrls).toBeUndefined();
    expect(entry(entries, 'xml-names')).toMatchObject({ url: `${TR}xml-names/` });
    expect(entry(entries, 'xml-names11').otherUrls).toBeUndefined();
    expect(entry(entries, 'w3c-xml')).toMatchObject({ url: `${TR}xml/` });
  });

  it('knows an address in other capitals for the same', async () => {
    const entries = await load([
      ...specificationRows(),
      {
        ...specificationRow('png-1'),
        shortname: 'png-0',
        shortlink: `${TR}png-3`.replace('png-3', 'PNG-3/'),
      },
    ]);
    expect(entry(entries, 'png-0').url).toBe('https://www.w3.org/standards/history/png-0/');
    expect(entry(entries, 'png-3').url).toBe(`${TR}png-3/`);
  });
});

describe.each(ORDERS)('a series, %s', (_order, rows) => {
  it.each([
    // 2.1 was published again after 2.2, and 3.0 is a draft.
    ['wcag', 'WCAG22'],
    // 2.2 is a draft, and the snapshots count in years.
    ['css', 'CSS2'],
    ['SVG', 'SVG11'],
    // None is a Recommendation, and Level 3 is an earlier kind of draft.
    ['css-grid', 'css-grid-2'],
    // Neither has a version, so the newest is meant.
    ['png', 'png-3'],
    ['uievents', 'w3c-uievents'],
    // Its only member is retired.
    ['P3P-grammar', 'WD-P3P-grammar'],
  ])('%s means %s', async (series, id) => {
    expect(defaults(await load(rows), series)).toStrictEqual([id]);
  });

  it('means a draft rather than a retired specification', async () => {
    const draft = structuredClone(specificationRow('SVG11'));
    draft._links['latest-version'].title = 'Working Draft';
    const own = rows.filter(({ shortname }) => !/^SVG(?:11|2)$/.test(shortname));
    const entries = await load([draft, ...own]);
    expect(entry(entries, 'SVG12')).toMatchObject({ version: '1.2', status: 'Retired' });
    expect(defaults(entries, 'SVG')).toStrictEqual(['SVG11']);
  });

  it('means the one that has a version, when the others have none', async () => {
    const entries = await load(
      rows.map((row) => (row.shortname === 'png-1' ? { ...row, 'series-version': '1' } : row)),
    );
    expect(defaults(entries, 'png')).toStrictEqual(['png-1']);
  });

  it('has one member that is meant, unless it is WHATWG’s', async () => {
    const entries = await load(rows);
    const members = Map.groupBy(entries.values(), ({ series = '' }) => series);
    const without = [...members.keys()].filter((series) => defaults(entries, series).length !== 1);
    expect(without.sort()).toStrictEqual(['whatwg-dom', 'whatwg-html']);
  });

  it('gives an entry the later versions that W3C has not retired', async () => {
    const entries = await load(rows);
    const newer = (id: string) => entry(entries, id).newerInSeries?.toSorted();
    expect(newer('WCAG20')).toStrictEqual(['WCAG21', 'WCAG22', 'wcag-3.0']);
    expect(newer('WCAG21')).toStrictEqual(['WCAG22', 'wcag-3.0']);
    expect(newer('wcag-3.0')).toBeUndefined();
    // SVG 1.2 was given up.
    expect(newer('SVG11')).toStrictEqual(['SVG2']);
    expect(newer('SVG12')).toStrictEqual(['SVG2']);
    // A level is not a year.
    expect(newer('CSS1')).toStrictEqual(['CSS2', 'CSS22']);
    expect(newer('CSS2')).toStrictEqual(['CSS22']);
    expect(newer('CSS22')).toBeUndefined();
    expect(newer('css-2022')).toStrictEqual(['css-2026']);
    expect(newer('css-2026')).toBeUndefined();
  });
});

/** Records of December 2026 with what a series is told by. */
const record = (
  shortname: string,
  series: string,
  title: string,
  {
    date,
    status = 'Recommendation',
    version = null,
  }: { date: string; status?: string; version?: string | null },
): SpecificationRow => ({
  ...specificationRow('png-3'),
  shortname,
  shortlink: `${TR}${shortname}/`,
  title,
  'series-version': version,
  _links: {
    'latest-version': {
      href: `https://api.w3.org/specifications/${shortname}/versions/${date}`,
      title: status,
    },
    series: { href: `https://api.w3.org/specification-series/${series}` },
  },
});

describe('a series whose versions W3C does not all give', () => {
  const rowsIn = async (...rows: SpecificationRow[]) => {
    const entries = [...(await load(rows)).values()].slice(0, rows.length);
    return entries.map(({ id, newerInSeries = [], seriesDefault = false, version }) => [
      id,
      version,
      seriesDefault,
      newerInSeries,
    ]);
  };
  const none = undefined;

  it('goes by the dates: PNG', async () => {
    const entries = await load();
    expect(entry(entries, 'png-1').newerInSeries).toStrictEqual(['png-3', 'png-2']);
    expect(entry(entries, 'png-2').newerInSeries).toStrictEqual(['png-3']);
    expect(entry(entries, 'png-3')).not.toHaveProperty('newerInSeries');
  });

  it('goes by the levels in the short names before the dates', async () => {
    const draft = 'Working Draft';
    const name = 'CSS Anchor Positioning Module Level';
    expect(
      await rowsIn(
        // The first level was published after the second.
        record('css-anchor-position-1', 'anchor', `${name} 1`, { date: '20260327', status: draft }),
        record('css-anchor-position-2', 'anchor', `${name} 2`, {
          ...{ date: '20251021', status: draft, version: '2' },
        }),
        record('pointerevents3', 'pointer', 'Pointer Events', { date: '20260630', version: '3' }),
        record('pointerevents4', 'pointer', 'Pointer Events', { date: '20251217', status: draft }),
        // `10` is no level.
        record('activitypub10', 'activity', 'ActivityPub', { date: '20180123' }),
        record('activitypub11', 'activity', 'ActivityPub', {
          ...{ date: '20261218', status: draft, version: '1.1' },
        }),
      ),
    ).toStrictEqual([
      ['css-anchor-position-1', none, false, ['css-anchor-position-2']],
      ['css-anchor-position-2', '2', true, []],
      ['pointerevents3', '3', true, ['pointerevents4']],
      ['pointerevents4', none, false, []],
      ['activitypub10', none, true, ['activitypub11']],
      ['activitypub11', '1.1', false, []],
    ]);
  });

  it('has parts, whose numbers W3C gives as versions: SOAP', async () => {
    const date = '20070427';
    expect(
      await rowsIn(
        record('soap12-part0', 'SOAP', 'SOAP Version 1.2 Part 0: Primer (Second Edition)', {
          ...{ date, version: '0' },
        }),
        record('soap12-part2', 'SOAP', 'SOAP Version 1.2 Part 2: Adjuncts (Second Edition)', {
          ...{ date, version: '2' },
        }),
        record('soap12-part1', 'SOAP', 'SOAP Version 1.2 Part 1: Messaging Framework', {
          ...{ date, version: '1' },
        }),
        record('SOAP', 'SOAP', 'Simple Object Access Protocol (SOAP) 1.1', {
          ...{ date: '20000508', status: 'Note', version: '1.1' },
        }),
      ),
    ).toStrictEqual([
      ['soap12-part0', '1.2', false, []],
      ['soap12-part2', '1.2', false, []],
      ['soap12-part1', '1.2', true, []],
      ['w3c-SOAP', '1.1', false, ['soap12-part0', 'soap12-part2', 'soap12-part1']],
    ]);
  });

  it('compares a part with the same part of a later version: XML Schema', async () => {
    const old = '20041028';
    const date = '20120405';
    const name = 'W3C XML Schema Definition Language (XSD) 1.1 Part';
    expect(
      await rowsIn(
        record('xmlschema-1', 'xmlschema', 'XML Schema Part 1: Structures Second Edition', {
          ...{ date: old, version: '1' },
        }),
        record('xmlschema-2', 'xmlschema', 'XML Schema Part 2: Datatypes Second Edition', {
          ...{ date: old, version: '2' },
        }),
        record('xmlschema11-2', 'xmlschema', `${name} 2: Datatypes`, { date, version: '2' }),
        record('xmlschema11-1', 'xmlschema', `${name} 1: Structures`, { date, version: '1' }),
        record(
          'xml11schema10',
          'xmlschema',
          'Processing XML 1.1 documents with XML Schema 1.0 processors',
          { date: '20050511', status: 'Note' },
        ),
      ),
    ).toStrictEqual([
      ['xmlschema-1', none, false, ['xmlschema11-1']],
      ['xmlschema-2', none, false, ['xmlschema11-2']],
      ['xmlschema11-2', '1.1', false, []],
      ['xmlschema11-1', '1.1', true, []],
      ['xml11schema10', none, false, []],
    ]);
  });

  it('keeps a version that is not the number of the part', async () => {
    const title = 'Web Services Description Language (WSDL) Version 2.0 Part 1: Core Language';
    expect(
      await rowsIn(record('wsdl20', 'wsdl', title, { date: '20070626', version: '2.0' })),
    ).toStrictEqual([['wsdl20', '2.0', true, []]]);
  });
});

describe('a retired specification that W3C says is carried on by WHATWG', () => {
  it('names the standard that carries it on, and keeps the status W3C gives', async () => {
    const retired = { date: '20200602', status: 'Retired' };
    const entries = await load([
      record('cors', 'cors', 'Cross-Origin Resource Sharing', retired),
      record('webstorage', 'webstorage', 'Web Storage (Second Edition)', retired),
      record('CDR', 'CDR', 'Compound Document by Reference Framework 1.0', retired),
    ]);
    expect(entry(entries, 'w3c-cors')).toMatchObject({
      status: 'Retired',
      supersededBy: ['whatwg-fetch'],
    });
    expect(entry(entries, 'w3c-webstorage').supersededBy).toStrictEqual(['whatwg-html']);
    expect(entry(entries, 'w3c-CDR')).not.toHaveProperty('supersededBy');
  });
});

describe('W3C’s copies of WHATWG’s standards', () => {
  it.each([
    // Its page still calls it a Recommendation, and its address leads to WHATWG.
    ['w3c-html', 'whatwg-html', 'Recommendation'],
    ['html401', 'whatwg-html', 'Retired'],
    ['html5', 'whatwg-html', 'Retired'],
    ['w3c-dom', 'whatwg-dom', 'Recommendation'],
    ['REC-DOM-Level-1', 'whatwg-dom', 'Working Draft'],
  ])(
    '%s belongs to the series %s, whose standard is the one in force',
    async (id, whatwg, status) => {
      const found = entry(await load(), id);
      expect(found).toMatchObject({
        series: whatwg,
        editionInForce: whatwg,
        newerInSeries: [whatwg],
        status,
        indexable: false,
      });
      expect(found).not.toHaveProperty('seriesDefault');
    },
  );
});

describe('the list of superseded specifications', () => {
  it('asks each record that names some, in the order of the list, for all of them', async () => {
    const { io, requests } = fakeHosts(supersededPages());
    const list = await w3cAdapter.loadList('w3c-superseded', undefined, io);
    expect(requests).toStrictEqual(
      [
        listUrl('', 1),
        listUrl('', 2),
        seriesListUrl(1),
        seriesListUrl(2),
        ...SUPERSEDING.map((name) => listUrl(`/${name}/supersedes`)),
        listUrl('/replacing-0/supersedes'),
      ].map((url) => ({ url })),
    );
    expect(list).toStrictEqual({
      state: 'loaded',
      stamp: { readAt: READ_AT },
      entries: expect.any(Array),
    });
    const ids = [...byId(list).keys()].filter((id) => !id.startsWith('replaced-'));
    expect(ids).toStrictEqual([
      'xmldsig-p3p-profile',
      'w3c-SVG',
      'smil20',
      'WD-font',
      'web-forms-2',
      'w3c-Window',
      'css3-grid',
      'DOM-Level-2-Core',
      'DOM-Level-2-Events',
      'DOM-Level-2-HTML',
      'DOM-Level-2-Style',
      'DOM-Level-2-Traversal-Range',
      'DOM-Level-2-Views',
      'w3c-ElementTraversal',
      'selectors-api',
      'dom40',
      'vocab-dcat-2',
      'w3c-openscreenprotocol',
    ]);
  });

  it('names the specification that replaced each, by its id', async () => {
    const older = await loadOlder();
    expect(entry(older, 'w3c-SVG')).toStrictEqual({
      id: 'w3c-SVG',
      body: 'w3c',
      aliases: [],
      title: 'Scalable Vector Graphics (SVG) 1.0 Specification',
      abstract:
        'This specification defines the features and syntax for Scalable Vector Graphics (SVG), a language for describing two-dimensional vector and mixed vector/raster graphics in XML.',
      series: 'SVG',
      version: '1.0',
      published: '2001-09-04',
      status: 'Recommendation',
      url: 'https://www.w3.org/standards/history/SVG/',
      textUrl: 'https://www.w3.org/standards/history/SVG/',
      indexable: true,
      supersededBy: ['SVG11'],
      newerInSeries: ['SVG11', 'SVG2'],
    });
    expect(entry(older, 'selectors-api').supersededBy).toStrictEqual(['w3c-dom']);
    expect(entry(older, 'xmldsig-p3p-profile').supersededBy).toStrictEqual(['P3P']);
    // Two specifications name it.
    expect(entry(older, 'w3c-openscreenprotocol').supersededBy).toStrictEqual([
      'openscreen-application',
      'openscreen-network',
    ]);
    // W3C's DOM 4 has both a successor at W3C and WHATWG's standard before it.
    expect(entry(older, 'dom40')).toMatchObject({
      series: 'whatwg-dom',
      supersededBy: ['w3c-dom'],
      editionInForce: 'whatwg-dom',
      newerInSeries: ['whatwg-dom'],
    });
  });

  it('leaves a series the default it has in the main list', async () => {
    const older = await loadOlder();
    // Level 3 of 2007 has the highest version of its series, and SVG 1.0 is a Recommendation.
    for (const id of ['css3-grid', 'w3c-SVG', 'vocab-dcat-2', 'DOM-Level-2-Events', 'dom40']) {
      expect(entry(older, id)).not.toHaveProperty('seriesDefault');
    }
    for (const id of ['WD-font', 'w3c-openscreenprotocol', 'DOM-Level-2-Style', 'selectors-api']) {
      expect(entry(older, id).seriesDefault).toBe(true);
    }
    expect(entry(older, 'css3-grid')).not.toHaveProperty('newerInSeries');
    expect(entry(older, 'vocab-dcat-2').newerInSeries).toStrictEqual(['vocab-dcat-3']);
  });

  it('gives one that shares the short address of a listed one the page of its publications', async () => {
    const url = 'https://www.w3.org/standards/history/smil20/';
    expect(specificationRow('SMIL2').shortlink).toBe(`${TR}SMIL2/`);
    expect(entry(await loadOlder(), 'smil20')).toMatchObject({ url, textUrl: url });
  });

  it('has nothing that the main list has', async () => {
    const replaced = rowsOf<SpecificationRow>('supersedes/css-grid-1', 'supersedes');
    expect(replaced.map(({ shortname }) => shortname)).toStrictEqual(['css3-grid']);
    const { io } = fakeHosts(supersededPages([...specificationRows(), ...replaced], 31));
    const older = byId(await w3cAdapter.loadList('w3c-superseded', undefined, io));
    expect(older.has('css3-grid')).toBe(false);
    expect(older.size).toBe(30);
  });
});

/** Two entries of WHATWG's list, which W3C's needs. */
const WHATWG = [
  ['whatwg-html', 'HTML', 'https://html.spec.whatwg.org/multipage/'],
  ['whatwg-dom', 'DOM', 'https://dom.spec.whatwg.org/'],
].map(
  ([id = '', title = '', url = '']): ListedEntry => ({
    id,
    body: 'whatwg',
    aliases: [],
    title,
    series: id,
    seriesDefault: true,
    status: 'Living Standard',
    url,
    indexable: true,
  }),
);

describe('the standing of a specification', () => {
  const catalog = async () =>
    catalogEntries([...WHATWG, ...(await load()).values(), ...(await loadOlder()).values()]);
  const inForce = (document: string, title: string, url: string): DocumentRef => ({
    document,
    title,
    url,
    inForce: true,
  });
  const HTML = inForce('whatwg-html', 'HTML', 'https://html.spec.whatwg.org/multipage/');
  const DOM = inForce('whatwg-dom', 'DOM', 'https://dom.spec.whatwg.org/');
  const WCAG3: DocumentRef = {
    document: 'wcag-3.0',
    title: 'W3C Accessibility Guidelines (WCAG) 3.0',
    url: `${TR}wcag-3.0/`,
    version: '3.0',
    status: 'Working Draft',
    isDraft: true,
  };
  const SMIL21: DocumentRef = {
    document: 'SMIL2',
    title: 'Synchronized Multimedia Integration Language (SMIL 2.1)',
    url: `${TR}SMIL2/`,
    version: '2.1',
  };

  it.each<[string, string, boolean, boolean, DocumentRef[], DocumentRef[]]>([
    [
      // W3C keeps it beside the newer ones, and replaces it with none of them.
      'WCAG20',
      'Recommendation',
      true,
      false,
      [],
      [
        {
          document: 'WCAG22',
          title: 'Web Content Accessibility Guidelines (WCAG) 2.2',
          url: `${TR}WCAG22/`,
          version: '2.2',
        },
        {
          document: 'WCAG21',
          title: 'Web Content Accessibility Guidelines (WCAG) 2.1',
          url: `${TR}WCAG21/`,
          version: '2.1',
        },
        WCAG3,
      ],
    ],
    // The draft of a later level.
    ['WCAG22', 'Recommendation', true, false, [], [WCAG3]],
    ['wcag-3.0', 'Working Draft', true, true, [], []],
    // W3C's status for it is still "Recommendation".
    ['smil20', 'Recommendation', false, false, [SMIL21], [SMIL21]],
    // A Recommendation that W3C made obsolete without naming another.
    ['P3P', 'Retired', false, false, [], []],
    // A draft that W3C discontinued.
    ['content-editable', 'Retired', false, false, [], []],
    ['w3c-html', 'Recommendation', false, false, [], [HTML]],
    ['html401', 'Retired', false, false, [], [HTML]],
    ['REC-DOM-Level-1', 'Working Draft', false, true, [], [DOM]],
    [
      // It was replaced by W3C's own copy of DOM, which isn't in force either.
      'selectors-api',
      'Retired',
      false,
      false,
      [
        {
          document: 'w3c-dom',
          title: 'DOM',
          url: `${TR}dom/`,
          status: 'Recommendation',
          isCurrent: false,
        },
      ],
      [],
    ],
  ])('%s, which is a %s', async (id, status, isCurrent, isDraft, supersededBy, newerInSeries) => {
    expect(entryIn(await catalog(), id).currency).toStrictEqual({
      isCurrent,
      isDraft,
      status,
      supersededBy,
      updatedBy: [],
      newerInSeries,
      checkedAt: READ_AT,
    });
  });

  it('is false for every superseded one, whatever its status says', async () => {
    const older = [...(await loadOlder()).values()];
    expect(older).toHaveLength(30);
    expect(new Set(older.map(({ status }) => status))).toStrictEqual(
      new Set(['Recommendation', 'Working Draft', 'Note', 'Retired']),
    );
    const entries = await catalog();
    const current = older.filter(({ id }) => entryIn(entries, id).currency.isCurrent !== false);
    expect(current).toStrictEqual([]);
  });

  it('needs the entries it points to: WHATWG’s first, then the main list', () => {
    expect(w3cAdapter.lists.map(({ id, needs }) => [id, needs])).toStrictEqual([
      ['w3c', ['whatwg']],
      ['w3c-superseded', ['w3c']],
    ]);
  });
});
