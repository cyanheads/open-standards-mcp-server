/**
 * @fileoverview The source for OpenAPI, Arazzo, and Overlay: three lists that each answer for themselves, the standing of a patch beside later minor versions, the text of a release, its terms, and what happens when a page isn't the one that was asked for.
 * @module tests/services/sources/openapi
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedDocument, ParsedSection } from '../../../src/domain/model.js';
import { documentDefinitions } from '../../../src/domain/statements.js';
import { openapiAdapter } from '../../../src/services/sources/openapi.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureText } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { replaced } from '../../helpers/nist-site.js';
import { documentWords, pageWords } from '../../helpers/page-words.js';

const SITE = 'https://spec.openapis.org/';
const UNAVAILABLE = { code: -32000, data: { reason: 'source_unavailable' } };
/** The validators the host sent with its list of OpenAPI releases. */
const ETAG = 'W/"6b23bcac-106f1"';
const LAST_MODIFIED = 'Thu, 17 Dec 2026 10:42:52 GMT';

type ListName = 'openapi' | 'arazzo' | 'overlay';
const LISTS = {
  openapi: { url: `${SITE}oas/`, text: fixtureText('openapi/oas.html') },
  arazzo: { url: `${SITE}arazzo/`, text: fixtureText('openapi/arazzo.html') },
  overlay: { url: `${SITE}overlay/`, text: fixtureText('openapi/overlay.html') },
} as const satisfies Record<ListName, { url: string; text: string }>;

const htmlPage = (body: string, more: Partial<FakePage> = {}): FakePage => ({
  body,
  contentType: 'text/html; charset=utf-8',
  ...more,
});

function load(name: ListName, page: FakePage = htmlPage(LISTS[name].text)) {
  const { io, requests } = fakeHosts({ [LISTS[name].url]: page });
  return { list: openapiAdapter.loadList(name, undefined, io), requests };
}
const entriesOf = async (name: ListName, page?: FakePage) => listedIn(await load(name, page).list);

/** The links to the releases, as they stand on the page of OpenAPI. */
const RELEASE_ROWS = /<ul> <li><strong><a href="\/oas\/v3\.2\.1\.html">[\s\S]*?<\/ul>/;
const withReleases = (versions: readonly string[]) => {
  const [rows = ''] = RELEASE_ROWS.exec(LISTS.openapi.text) ?? [];
  const links = versions.map(
    (version) => `<li><a href="/oas/v${version}.html">v${version}</a></li>`,
  );
  return replaced(LISTS.openapi.text, rows, `<ul> ${links.join(' ')} </ul>`);
};
const RELEASES = [
  ...['3.2.1', '3.2.0', '3.1.2', '3.1.1', '3.1.0'],
  ...['3.0.4', '3.0.3', '3.0.2', '3.0.1', '3.0.0', '2.0'],
];

describe('the lists', () => {
  it('are three, each for the ids of its own series', () => {
    expect(
      openapiAdapter.lists.map(({ bodies, id, refreshHours }) => [id, bodies, refreshHours]),
    ).toEqual([
      ['openapi', ['openapi'], 24],
      ['arazzo', ['openapi'], 24],
      ['overlay', ['openapi'], 24],
    ]);
    const listsWith = (id: string) =>
      openapiAdapter.lists.flatMap((list) => (list.ids?.test(id) ? [list.id] : []));
    expect(
      ['OPENAPI-3.1.1', 'openapi', 'ARAZZO', 'arazzo-1.1.0', 'Overlay-1.0.0', 'OPENAPIS-1'].map(
        listsWith,
      ),
    ).toEqual([['openapi'], ['openapi'], ['arazzo'], ['arazzo'], ['overlay'], []]);
  });

  it('have the releases that the pages print, and which are in force beside which', async () => {
    const later = ['OPENAPI-3.2.1', 'OPENAPI-3.1.2', 'OPENAPI-3.0.4'];
    const rows = (await entriesOf('openapi')).map(
      ({ aliases, editionInForce, id, newerInSeries, seriesDefault, title }) => [
        id,
        title,
        aliases,
        seriesDefault,
        newerInSeries,
        editionInForce,
      ],
    );
    const none = undefined;
    const row = (version: string, more: string[], newer?: string[], inForce?: string) => [
      `OPENAPI-${version}`,
      `OpenAPI Specification v${version}`,
      [`OAS ${version}`, ...more],
      version === '3.2.1' ? true : none,
      newer,
      inForce,
    ];
    expect(rows).toEqual([
      row('3.2.1', ['OpenAPI 3.2', 'OAS 3.2']),
      row('3.2.0', [], later.slice(0, 1), 'OPENAPI-3.2.1'),
      row('3.1.2', ['OpenAPI 3.1', 'OAS 3.1'], later.slice(0, 1)),
      row('3.1.1', [], later.slice(0, 2), 'OPENAPI-3.1.2'),
      row('3.1.0', [], later.slice(0, 2), 'OPENAPI-3.1.2'),
      row('3.0.4', ['OpenAPI 3.0', 'OAS 3.0'], later.slice(0, 2)),
      row('3.0.3', [], later, 'OPENAPI-3.0.4'),
      row('3.0.2', [], later, 'OPENAPI-3.0.4'),
      row('3.0.1', [], later, 'OPENAPI-3.0.4'),
      row('3.0.0', [], later, 'OPENAPI-3.0.4'),
      row('2.0', [], later),
    ]);
  });

  it('have the same for the two that stand beside OpenAPI', async () => {
    const rows = [...(await entriesOf('arazzo')), ...(await entriesOf('overlay'))].map(
      ({ aliases, editionInForce, id, newerInSeries = [], seriesDefault = false, title }) => [
        id,
        title,
        aliases.join(),
        seriesDefault,
        newerInSeries.join(),
        editionInForce ?? '',
      ],
    );
    expect(rows).toEqual([
      ['ARAZZO-1.1.0', 'Arazzo Specification v1.1.0', 'Arazzo 1.1', true, '', ''],
      ['ARAZZO-1.0.1', 'Arazzo Specification v1.0.1', 'Arazzo 1.0', false, 'ARAZZO-1.1.0', ''],
      [
        ...['ARAZZO-1.0.0', 'Arazzo Specification v1.0.0', '', false],
        ...['ARAZZO-1.1.0,ARAZZO-1.0.1', 'ARAZZO-1.0.1'],
      ],
      ['OVERLAY-1.2.0', 'Overlay Specification v1.2.0', 'Overlay 1.2', true, '', ''],
      ['OVERLAY-1.1.0', 'Overlay Specification v1.1.0', 'Overlay 1.1', false, 'OVERLAY-1.2.0', ''],
      [
        ...['OVERLAY-1.0.0', 'Overlay Specification v1.0.0', 'Overlay 1.0', false],
        ...['OVERLAY-1.2.0,OVERLAY-1.1.0', ''],
      ],
    ]);
  });

  it('give each release its address and nothing that the page does not say', async () => {
    const [first] = await entriesOf('openapi');
    expect(first).toEqual({
      id: 'OPENAPI-3.2.1',
      body: 'openapi',
      title: 'OpenAPI Specification v3.2.1',
      aliases: ['OAS 3.2.1', 'OpenAPI 3.2', 'OAS 3.2'],
      series: 'OPENAPI',
      seriesDefault: true,
      version: '3.2.1',
      status: 'Published',
      url: `${SITE}oas/v3.2.1.html`,
      textUrl: `${SITE}oas/v3.2.1.html`,
      indexable: true,
    });
  });

  it('keep the newest patch of an older minor version current', async () => {
    const entries = [...catalogEntries(await entriesOf('openapi')).values()];
    const current = entries.filter(({ currency }) => currency.isCurrent);
    expect(current.map(({ version }) => version)).toEqual(['3.2.1', '3.1.2', '3.0.4', '2.0']);
    expect(entries.filter(({ currency }) => currency.isCurrent === false)).toHaveLength(7);
    expect(entries.filter(({ currency }) => currency.isDraft !== false)).toEqual([]);
    expect(entries.flatMap(({ currency }) => currency.supersededBy)).toEqual([]);
  });

  it('go by the number of a release and not by where it stands', async () => {
    const versions = ['2.0', '3.0.4', '3.1.9', '3.1.10', '3.10.0', '3.2.1'];
    const others = ['3.0.0', '3.0.1', '3.0.2', '3.0.3', '3.2.0'];
    const entries = await entriesOf('openapi', htmlPage(withReleases([...others, ...versions])));
    expect(entries.map(({ version }) => version)).toEqual([
      ...['3.10.0', '3.2.1', '3.2.0', '3.1.10', '3.1.9'],
      ...['3.0.4', '3.0.3', '3.0.2', '3.0.1', '3.0.0', '2.0'],
    ]);
    expect(entries.find(({ version }) => version === '3.1.9')).toMatchObject({
      editionInForce: 'OPENAPI-3.1.10',
      newerInSeries: ['OPENAPI-3.10.0', 'OPENAPI-3.2.1', 'OPENAPI-3.1.10'],
    });
  });

  it('leave out the schemas and the address that moves', async () => {
    expect(LISTS.openapi.text).toContain('href="https://spec.openapis.org/oas/latest.html"');
    expect(LISTS.openapi.text).toContain('href="/oas/3.2/schema/2026-11-12.html"');
    expect((await entriesOf('openapi')).map(({ version }) => version)).toEqual(RELEASES);
  });

  it('leave out a release candidate', async () => {
    const page = withReleases(['3.3.0-rc1', ...RELEASES, '3.0.0-rc2']);
    const entries = await entriesOf('openapi', htmlPage(page));
    expect(entries.map(({ version }) => version)).toEqual(RELEASES);
    // It doesn't count as one of the releases that must be there.
    const fewer = htmlPage(withReleases(['3.3.0-rc1', ...RELEASES.slice(1)]));
    await expect(entriesOf('openapi', fewer)).rejects.toMatchObject(UNAVAILABLE);
  });

  it('leave out a release of one of the others', async () => {
    const link = '<li><a href="/overlay/v1.2.0.html">v1.2.0</a></li>';
    const first = '<ul> <li><a href="/oas/v3.2.1';
    const page = replaced(withReleases(RELEASES), first, first.replace('<li>', `${link} <li>`));
    expect(page).toContain(link);
    expect((await entriesOf('openapi', htmlPage(page))).map(({ id }) => id)).toEqual(
      RELEASES.map((version) => `OPENAPI-${version}`),
    );
  });

  it('take the name of the specification from a heading in two lines', async () => {
    const heading = 'Overlay Specification </h1>';
    const page = replaced(LISTS.overlay.text, heading, 'Overlay\n  Specification\n</h1>');
    expect((await entriesOf('overlay', htmlPage(page))).at(0)?.title).toBe(
      'Overlay Specification v1.2.0',
    );
  });

  it('are asked for one by one, and answer one by one that nothing has changed', async () => {
    const validators = { etag: ETAG, lastModified: LAST_MODIFIED };
    const { io, requests } = fakeHosts({
      [LISTS.openapi.url]: htmlPage(LISTS.openapi.text, validators),
      [LISTS.arazzo.url]: htmlPage(LISTS.arazzo.text, { etag: 'W/"new"' }),
      [LISTS.overlay.url]: { fails: unreachable(LISTS.overlay.url) },
    });
    expect(await openapiAdapter.loadList('openapi', undefined, io)).toMatchObject({
      state: 'loaded',
      stamp: { ...validators, readAt: READ_AT },
    });
    const have = { ...validators, readAt: '2026-12-23T00:00:00.000Z' };
    expect(await openapiAdapter.loadList('openapi', have, io)).toEqual({
      state: 'unchanged',
      stamp: { ...validators, readAt: READ_AT },
    });
    expect(await openapiAdapter.loadList('arazzo', { ...have, etag: 'W/"old"' }, io)).toMatchObject(
      { state: 'loaded', stamp: { etag: 'W/"new"' } },
    );
    await expect(openapiAdapter.loadList('overlay', undefined, io)).rejects.toMatchObject(
      UNAVAILABLE,
    );
    expect(requests).toEqual([
      { url: LISTS.openapi.url },
      { url: LISTS.openapi.url, ifNoneMatch: ETAG, ifModifiedSince: LAST_MODIFIED },
      { url: LISTS.arazzo.url, ifNoneMatch: 'W/"old"', ifModifiedSince: LAST_MODIFIED },
      { url: LISTS.overlay.url },
    ]);
  });

  it('may have as many releases as there were, and no fewer', async () => {
    expect(await entriesOf('openapi', htmlPage(withReleases(RELEASES)))).toHaveLength(11);
    const fewer = htmlPage(withReleases(RELEASES.slice(1)));
    await expect(entriesOf('openapi', fewer)).rejects.toMatchObject(UNAVAILABLE);
    const oneGone = replaced(LISTS.arazzo.text, '/arazzo/v1.0.0.html', '/arazzo/');
    await expect(entriesOf('arazzo', htmlPage(oneGone))).rejects.toMatchObject(UNAVAILABLE);
  });

  it.each([
    ['without its releases', withReleases([])],
    ['cut off after them', LISTS.openapi.text.slice(0, LISTS.openapi.text.indexOf('<footer>'))],
    ['empty', ''],
    ['of an error, sent as an answer', '<!DOCTYPE html>\n<title>Site not found</title>\n'],
    ['with a release named otherwise', withReleases(['next', ...RELEASES])],
    ['under another heading', replaced(LISTS.openapi.text, 'OpenAPI Specification </h1>', '</h1>')],
  ])('are no lists when the page is one %s', async (_, body) => {
    await expect(entriesOf('openapi', htmlPage(body))).rejects.toMatchObject({
      code: -32000,
      data: { reason: 'source_unavailable', url: LISTS.openapi.url },
    });
  });

  it('are no others', async () => {
    const { io, requests } = fakeHosts({});
    await expect(openapiAdapter.loadList('oas', undefined, io)).rejects.toThrow('no list "oas"');
    expect(requests).toEqual([]);
  });
});

const PAGES = {
  'OPENAPI-3.2.1': 'oas-3.2.1',
  'OPENAPI-3.0.3': 'oas-3.0.3',
  'OPENAPI-2.0': 'oas-2.0',
  'ARAZZO-1.0.0': 'arazzo-1.0.0',
  'OVERLAY-1.2.0': 'overlay-1.2.0',
} as const;
type Release = keyof typeof PAGES;
const pageText = (id: Release) => fixtureText(`openapi/${PAGES[id]}.html`);

/** The entry that the list made. */
async function entryOf(id: Release) {
  const name = id.split('-', 1)[0]?.toLowerCase() as ListName;
  return entryIn(catalogEntries(await entriesOf(name)), id);
}

/** Reads a release from its own page, or from `page` in its place. */
async function read(id: Release, page: FakePage = htmlPage(pageText(id)), signal?: AbortSignal) {
  const entry = await entryOf(id);
  const { io, requests } = fakeHosts({ [entry.url]: page }, signal);
  return { result: openapiAdapter.read?.({ entry }, io), requests, url: entry.url };
}
async function documentOf(id: Release, body = pageText(id)): Promise<ParsedDocument> {
  const answer = await (await read(id, htmlPage(body))).result;
  if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
  return answer.document;
}
function sectionIn({ sections }: ParsedDocument, id: string): ParsedSection {
  const found = sections.find((section) => section.id === id);
  if (found === undefined) throw new Error(`There is no section ${id}.`);
  return found;
}
const blocksOf = async (release: Release, id: string): Promise<Block[]> =>
  sectionIn(await documentOf(release), id).blocks;

describe('the text of a release', () => {
  it('comes with what its page says of itself', async () => {
    const page = htmlPage(pageText('OPENAPI-3.0.3'), { etag: 'W/"3-0-3"' });
    const { requests, result, url } = await read('OPENAPI-3.0.3', page);
    const answer = await result;
    if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
    expect({ ...answer.document, sections: answer.document.sections.length }).toEqual({
      entryId: 'OPENAPI-3.0.3',
      version: '3.0.3',
      isLatest: true,
      partial: false,
      sections: 24,
      stamp: { etag: 'W/"3-0-3"', readAt: READ_AT },
      statusText: 'Published, 2020-02-20',
      copyright: 'Copyright © 2020 the Linux Foundation',
      legal: 'Copyright © 2020 the Linux Foundation',
      convention: {
        quote:
          'The key words “MUST”, “MUST NOT”, “REQUIRED”, “SHALL”, “SHALL NOT”, “SHOULD”, “SHOULD NOT”, “RECOMMENDED”, “NOT RECOMMENDED”, “MAY”, and “OPTIONAL” in this document are to be interpreted as described in BCP 14 [RFC2119] [RFC8174] when, and only when, they appear in all capitals, as shown here.',
        url: `${url}#conformance`,
        caseRule: 'upper',
      },
    });
    expect(requests).toEqual([{ url }]);
  });

  it('has the sections of its page, each at the address that the page gives it', async () => {
    const { sections } = await documentOf('OPENAPI-3.0.3');
    const none = undefined;
    expect(
      sections.map(({ heading, id, level, number, parent, role }) => [
        id,
        number,
        heading,
        level,
        parent,
        role,
      ]),
    ).toEqual([
      ['front', none, 'OpenAPI Specification v3.0.3', 1, none, 'front'],
      ['abstract', none, 'What is the OpenAPI Specification?', 1, none, 'body'],
      ['sotd', none, 'Status of This Document', 1, none, 'boilerplate'],
      ['toc', none, 'Table of Contents', 1, none, 'toc'],
      ['openapi-specification', '1', 'OpenAPI Specification', 1, none, 'body'],
      ['conformance', '1.1', 'Version 3.0.3', 2, 'openapi-specification', 'body'],
      ['introduction', '2', 'Introduction', 1, none, 'body'],
      ['definitions', '3', 'Definitions', 1, none, 'body'],
      ['openapi-document', '3.1', 'OpenAPI Document', 2, 'definitions', 'body'],
      ['path-templating', '3.2', 'Path Templating', 2, 'definitions', 'body'],
      ['media-types', '3.3', 'Media Types', 2, 'definitions', 'body'],
      ['http-status-codes', '3.4', 'HTTP Status Codes', 2, 'definitions', 'body'],
      ['specification', '4', 'Specification', 1, none, 'body'],
      ['versions', '4.1', 'Versions', 2, 'specification', 'body'],
      ['data-types', '4.4', 'Data Types', 2, 'specification', 'body'],
      ['schema', '4.7', 'Schema', 2, 'specification', 'body'],
      ['info-object', '4.7.2', 'Info Object', 3, 'schema', 'body'],
      ['fixed-fields-0', '4.7.2.1', 'Fixed Fields', 4, 'info-object', 'body'],
      // Its heading begins like the one of a list of references.
      ['reference-object', '4.7.23', 'Reference Object', 3, 'schema', 'body'],
      ['fixed-fields-18', '4.7.23.1', 'Fixed Fields', 4, 'reference-object', 'body'],
      [
        ...['reference-object-example', '4.7.23.2', 'Reference Object Example', 4],
        ...['reference-object', 'body'],
      ],
      ['appendix-a-revision-history', 'A', 'Appendix A: Revision History', 1, none, 'changes'],
      ['references', 'B', 'References', 1, none, 'references'],
      ['normative-references', 'B.1', 'Normative references', 2, 'references', 'references'],
    ]);
    const url = `${SITE}oas/v3.0.3.html`;
    expect(sections.map((section) => [section.anchor, section.url])).toEqual(
      sections.map(({ id }, i) => (i === 0 ? [none, url] : [id, `${url}#${id}`])),
    );
    expect(sections.filter(({ informative }) => informative)).toEqual([]);
  });

  it('keeps the cells of a table apart, with the keywords and addresses of its rows', async () => {
    expect(await blocksOf('OPENAPI-3.0.3', 'fixed-fields-0')).toEqual([
      {
        kind: 'table',
        headerRows: 1,
        text: [
          'Field Name\tType\tDescription',
          'title\tstring\tREQUIRED. The title of the API.',
          'description\tstring\tA short description of the API. [CommonMark] syntax MAY be used for rich text representation.',
          'termsOfService\tstring\tA URL to the Terms of Service for the API. MUST be in the format of a URL.',
          'contact\tContact Object\tThe contact information for the exposed API.',
          'license\tLicense Object\tThe license information for the exposed API.',
          'version\tstring\tREQUIRED. The version of the OpenAPI document (which is distinct from the OpenAPI Specification version or the API implementation version).',
        ].join('\n'),
        anchor: 'infoTitle',
        ids: [
          ...['infoTitle', 'infoDescription', 'infoTermsOfService'],
          ...['infoContact', 'infoLicense', 'infoVersion'],
        ],
        keywords: ['REQUIRED', 'MAY', 'MUST', 'REQUIRED'],
      },
      {
        kind: 'paragraph',
        text: 'This object MAY be extended with Specification Extensions.',
        keywords: ['MAY'],
      },
    ]);
  });

  it('keeps empty cells', async () => {
    const [, second, , table] = await blocksOf('OPENAPI-3.0.3', 'data-types');
    expect(second).toMatchObject({ ids: ['dataTypeFormat'], keywords: ['MAY', 'MAY'] });
    expect(table).toEqual({
      kind: 'table',
      headerRows: 1,
      text: [
        'type\tformat\tComments',
        'integer\tint32\tsigned 32 bits',
        'integer\tint64\tsigned 64 bits (a.k.a long)',
        'number\tfloat\t',
        'number\tdouble\t',
        'string\t\t',
        'string\tbyte\tbase64 encoded characters',
        'string\tbinary\tany sequence of octets',
        'boolean\t\t',
        'string\tdate\tAs defined by full-date - [RFC3339] Section 5.6',
        'string\tdate-time\tAs defined by date-time - [RFC3339] Section 5.6',
        'string\tpassword\tA hint to UIs to obscure input.',
      ].join('\n'),
    });
  });

  it('keeps the lines and the indentation of code, with 8 spaces for a tab', async () => {
    expect(pageText('OPENAPI-3.0.3')).toContain('\n\t<span class="hljs-attr">"$ref"</span>');
    expect(await blocksOf('OPENAPI-3.0.3', 'reference-object-example')).toEqual([
      { kind: 'code', text: '{\n        "$ref": "#/components/schemas/Pet"\n}' },
      { kind: 'code', text: "$ref: '#/components/schemas/Pet'" },
    ]);
    const [, , types] = await blocksOf('OPENAPI-3.0.3', 'media-types');
    expect(types?.text.split('\n').slice(0, 2)).toEqual([
      '  text/plain; charset=utf-8',
      '  application/json',
    ]);
  });

  it('has the items of a list inside an item one deeper', async () => {
    const blocks = await blocksOf('OPENAPI-2.0', 'parameter-object');
    expect(
      blocks.map(({ depth, kind, text }) => [kind, depth, text.split(' ', 2).join(' ')]),
    ).toEqual([
      ['paragraph', undefined, 'Describes a'],
      ['paragraph', undefined, 'A unique'],
      ['paragraph', undefined, 'There are'],
      ['list_item', 1, 'Path -'],
      ['list_item', 1, 'Query -'],
      ['list_item', 1, 'Header -'],
      ['list_item', 1, 'Body -'],
      ['list_item', 1, 'Form -'],
      ['list_item', 2, 'application/x-www-form-urlencoded -'],
      ['list_item', 2, 'multipart/form-data -'],
    ]);
    expect(blocks[4]?.text).toBe(
      'Query - Parameters that are appended to the URL. For example, in /items?id=###, the query parameter is id.',
    );
    expect(blocks[8]?.text).toContain('For example, foo=1&bar=swagger - both foo and bar');
  });

  it('has a list inside a cell on the line of its row', async () => {
    const [, , table] = await blocksOf('OPENAPI-2.0', 'fixed-fields-6');
    expect(table?.text.split('\n')).toEqual([
      'Field Name\tType\tDescription',
      'collectionFormat\tstring\tDetermines the format of the array if type array is used. Possible values are: csv - comma separated values foo,bar. ssv - space separated values foo bar. tsv - tab separated values foo\\tbar. pipes - pipe separated values foo|bar. multi - corresponds to multiple parameter instances instead of multiple values for a single instance foo=bar&foo=baz. This is valid only for parameters in “query” or “formData”. Default value is csv.',
    ]);
  });

  it.each([
    ['OPENAPI-3.2.1', '4.12.2.2', 'Fixed Fields for use with schema', '2026-09-10'],
    ['OPENAPI-2.0', '6.4.9.1', 'Fixed Fields', '2014-09-08'],
    ['ARAZZO-1.0.0', '3.1', 'Arazzo Description', '2024-05-29'],
    ['OVERLAY-1.2.0', '3.1', 'Overlay', '2026-09-22'],
  ] as const)('is read from every one of them: %s', async (id, number, heading, date) => {
    const document = await documentOf(id);
    expect(document.statusText).toBe(`Published, ${date}`);
    expect(document.sections.find((section) => section.number === number)?.heading).toBe(heading);
    expect(document.sections.filter(({ informative }) => informative)).toEqual([]);
    expect(document.convention).toMatchObject({
      caseRule: 'upper',
      url: `${(await entryOf(id)).url}#${id === 'ARAZZO-1.0.0' ? 'version-1-0-0' : 'conformance'}`,
    });
  });

  it.each(Object.keys(PAGES) as Release[])(
    'has every word of its page, in order: %s',
    async (id) => {
      const page = pageText(id);
      const leftOut = [
        // The title is the heading of the front.
        /<h1[\s\S]*?<\/h1>/g,
        // Panels that open over a term.
        ...(page.includes('class="dfn-panel"')
          ? [/<div class="dfn-panel"[\s\S]*?<\/ul>\s*<\/div>/g]
          : []),
      ];
      const words = documentWords((await documentOf(id)).sections);
      expect(words).toEqual(pageWords(page, leftOut));
      expect(words.length).toBeGreaterThan(400);
    },
  );
});

describe('the keywords and the terms', () => {
  const tagged = async (id: Release, section: string) =>
    (await blocksOf(id, section)).map(({ keywords }) => keywords);

  it('are the ones that the page marks, in capitals', async () => {
    expect(await tagged('OPENAPI-3.0.3', 'versions')).toEqual([
      undefined,
      ['SHALL', 'SHOULD', 'SHOULD NOT'],
      ['SHALL', 'MUST'],
      ['SHALL', 'MUST'],
      // "contains a required openapi field"
      undefined,
    ]);
    expect(await tagged('OPENAPI-3.2.1', 'undefined-and-implementation-defined-behavior')).toEqual([
      undefined,
      ['MAY', 'NOT RECOMMENDED'],
      ['RECOMMENDED'],
    ]);
  });

  it('are marked in code as well', async () => {
    expect(await tagged('ARAZZO-1.0.0', 'arazzo-description')).toEqual([['MUST', 'MUST']]);
  });

  it('leave out a word in lowercase that an older version uses', async () => {
    const [, types, ...others] = [undefined, ...(await blocksOf('OPENAPI-2.0', 'mime-types'))];
    expect(types).toMatchObject({
      text: 'Mime type definitions are spread across several resources. The mime type definitions should be in compliance with [RFC6838].',
    });
    expect(types).not.toHaveProperty('keywords');
    expect(others).toHaveLength(2);
    // "Required." is in bold and in no list of keywords. The MUST after it is marked.
    expect(await tagged('OPENAPI-2.0', 'fixed-fields-6')).toEqual([['MUST'], undefined, undefined]);
  });

  it('take the first paragraph under a heading that defines a term', async () => {
    const terms = (await documentOf('OPENAPI-3.0.3')).sections
      .filter(({ role }) => role === 'body')
      .map(({ blocks, id }) => [id, ...blocks.map(({ kind }) => kind)])
      .filter((row) => row.includes('definition'));
    expect(terms).toEqual([
      ['openapi-document', 'definition'],
      ['path-templating', 'definition', 'paragraph'],
      ['media-types', 'definition', 'paragraph', 'code'],
      ['http-status-codes', 'definition'],
    ]);
    expect(await blocksOf('OPENAPI-3.0.3', 'path-templating')).toEqual([
      {
        kind: 'definition',
        terms: ['Path Templating'],
        text: 'Path templating refers to the usage of template expressions, delimited by curly braces ({}), to mark a section of a URL path as replaceable using path parameters.',
      },
      {
        kind: 'paragraph',
        text: 'Each template expression in the path MUST correspond to a path parameter that is included in the Path Item itself and/or in each of the Path Item’s Operations.',
        keywords: ['MUST'],
      },
    ]);
  });

  it('take no other heading and no other block', async () => {
    const changes = [
      [
        '<dfn id="dfn-openapi-document" tabindex="0" aria-haspopup="dialog" data-dfn-type="dfn">OpenAPI Document</dfn>',
        'OpenAPI Document',
      ],
      ['</bdi>Info Object<', '</bdi><dfn id="dfn-info">Info Object</dfn><'],
      ['<p>Media type definitions are', '<pre>a/b</pre><p>Media type definitions are'],
    ] as const;
    const page = changes.reduce(
      (html, [from, to]) => replaced(html, from, to),
      pageText('OPENAPI-3.0.3'),
    );
    const document = await documentOf('OPENAPI-3.0.3', page);
    expect(sectionIn(document, 'info-object').ids).toContain('dfn-info');
    expect(
      ['openapi-document', 'path-templating', 'media-types', 'info-object'].map(
        (id) => sectionIn(document, id).blocks[0]?.kind,
      ),
    ).toEqual(['paragraph', 'definition', 'code', 'paragraph']);
  });

  it('are under the "Definitions" at the top, whatever stands before it', async () => {
    const end = '</section></section><section id="introduction">';
    const nested =
      '<section id="terms"><h3><bdi class="secno">1.2 </bdi>Definitions</h3></section>';
    const page = replaced(pageText('OPENAPI-3.0.3'), end, end.replace('</section>', `$&${nested}`));
    const document = await documentOf('OPENAPI-3.0.3', page);
    expect(sectionIn(document, 'terms')).toMatchObject({
      heading: 'Definitions',
      parent: 'openapi-specification',
    });
    expect(sectionIn(document, 'openapi-document').blocks[0]?.kind).toBe('definition');
  });

  it.each([
    ['OPENAPI-3.0.3', ['OpenAPI Document', 'Path Templating', 'Media Types', 'HTTP Status Codes']],
    ['OPENAPI-2.0', ['Path Templating', 'Mime Types']],
    ['ARAZZO-1.0.0', ['Arazzo Description']],
    ['OVERLAY-1.2.0', ['Overlay']],
    ['OPENAPI-3.2.1', []],
  ] as const)('are found among the definitions of %s', async (id, terms) => {
    expect(documentDefinitions(await documentOf(id)).map(({ term }) => term)).toEqual(terms);
  });
});

/** The page of another release, or none at all, sent for 3.0.3. */
const NOT_THE_PAGE: [string, FakePage][] = [
  ['an empty body', htmlPage('')],
  ['an error page', htmlPage('<!DOCTYPE html>\n<html><title>Site not found</title></html>\n')],
  ['the page of another version', htmlPage(pageText('OPENAPI-3.2.1'))],
  ['the page of another specification', htmlPage(pageText('OVERLAY-1.2.0'))],
  [
    'a patch whose number goes on',
    htmlPage(replaced(pageText('OPENAPI-3.0.3'), 'Specification v3.0.3', 'Specification v3.0.31')),
  ],
  [
    'a specification whose name goes on',
    htmlPage(
      replaced(pageText('OPENAPI-3.0.3'), 'OpenAPI Specification v', 'OpenAPIs Specification v'),
    ),
  ],
  [
    'a page that is cut off',
    htmlPage(
      pageText('OPENAPI-3.0.3').slice(0, pageText('OPENAPI-3.0.3').indexOf('<h4 id="x4-7-23')),
    ),
  ],
  [
    'the newest release, to which the address leads',
    htmlPage(pageText('OPENAPI-3.0.3'), { finalUrl: `${SITE}oas/latest.html` }),
  ],
];

describe('a page that is not what was asked for', () => {
  it('can be a whole page of another release', async () => {
    expect((await documentOf('OPENAPI-3.2.1')).version).toBe('3.2.1');
  });

  it.each(NOT_THE_PAGE)('is a failure and no text: %s', async (_, page) => {
    const { result, url } = await read('OPENAPI-3.0.3', page);
    await expect(result).rejects.toMatchObject({
      code: -32000,
      data: { reason: 'source_unavailable', url },
    });
  });

  it.each(NOT_THE_PAGE)('gives no date either: %s', async (_, page) => {
    const entry = await entryOf('OPENAPI-3.0.3');
    const { io } = fakeHosts({ [entry.url]: page });
    await expect(openapiAdapter.detail?.({ entry }, io)).rejects.toMatchObject(UNAVAILABLE);
  });

  it('is a broken link when the site has none', async () => {
    const { requests, result, url } = await read('OPENAPI-3.0.3', { ...htmlPage(''), status: 404 });
    expect(await result).toEqual({ state: 'unreadable', why: 'broken_link' });
    expect(requests).toEqual([{ url }]);
  });

  it('is a failure of the site when that answers with another status, or not at all', async () => {
    const { result } = await read('OPENAPI-3.0.3', { status: 503 });
    await expect(result).rejects.toMatchObject(UNAVAILABLE);
    const { result: none, url } = await read('OPENAPI-3.0.3', { fails: unreachable(SITE) });
    await expect(none).rejects.toMatchObject({ data: { reason: 'source_unavailable', url: SITE } });
    expect(url).toBe(`${SITE}oas/v3.0.3.html`);
  });

  it('is not waited for once the caller has gone', async () => {
    const gone = new Error('The caller has gone.');
    const { result } = await read('OPENAPI-3.0.3', undefined, AbortSignal.abort(gone));
    await expect(result).rejects.toBe(gone);
    const { io } = fakeHosts({}, AbortSignal.abort(gone));
    await expect(openapiAdapter.loadList('openapi', undefined, io)).rejects.toBe(gone);
  });
});

describe('a release that is kept', () => {
  it('is asked for with the validators of its page, and stands while that is the same', async () => {
    const entry = await entryOf('OPENAPI-3.0.3');
    const { io, requests } = fakeHosts({
      [entry.url]: htmlPage(pageText('OPENAPI-3.0.3'), { etag: 'W/"new"' }),
    });
    const have = (etag: string) => ({ etag, readAt: '2026-12-23T00:00:00.000Z' });
    expect(await openapiAdapter.read?.({ entry, have: have('W/"new"') }, io)).toEqual({
      state: 'unchanged',
    });
    expect(await openapiAdapter.read?.({ entry, have: have('W/"old"') }, io)).toMatchObject({
      state: 'read',
      document: { stamp: { etag: 'W/"new"' } },
    });
    expect(requests).toEqual([
      { url: entry.url, ifNoneMatch: 'W/"new"' },
      { url: entry.url, ifNoneMatch: 'W/"old"' },
    ]);
  });
});

describe('the date of a release', () => {
  const detailOf = async (id: Release, body = pageText(id)) => {
    const entry = await entryOf(id);
    const { io, requests } = fakeHosts({ [entry.url]: htmlPage(body) });
    return { detail: await openapiAdapter.detail?.({ entry }, io), requests, entry };
  };

  it('is on its own page, and completes the entry that the list made', async () => {
    const { detail, entry, requests } = await detailOf('OPENAPI-3.0.3');
    const listed = (await entriesOf('openapi')).find(({ id }) => id === 'OPENAPI-3.0.3');
    const { editionInForce: _, newerInSeries: __, ...rest } = listed ?? {};
    expect(detail).toMatchObject({ ...rest, published: '2020-02-20', status: 'Published' });
    expect(detail).not.toHaveProperty('currency');
    expect(requests).toEqual([{ url: entry.url }]);
  });

  it('is written with a zero before the day in the older ones', async () => {
    expect(pageText('OPENAPI-2.0')).toContain('08 September 2014');
    expect((await detailOf('OPENAPI-2.0')).detail?.published).toBe('2014-09-08');
  });

  it('is asked for once, since a release never changes', async () => {
    const { detail, entry } = await detailOf('OPENAPI-3.0.3');
    const { io, requests } = fakeHosts({});
    const dated = { ...entry, published: detail?.published ?? '' };
    expect(await openapiAdapter.detail?.({ entry: dated }, io)).toEqual(detail);
    expect(requests).toEqual([]);
  });

  it('is not one of those in the text, the history, or the references', async () => {
    const text = '<p>A simple object to allow';
    const page = replaced(pageText('OPENAPI-3.0.3'), text, `<p>16 September 2012</p>${text}`);
    expect(page).toContain('(IETF). 16 September 2012. Internet-Draft');
    const { detail } = await detailOf('OPENAPI-3.0.3', replaced(page, '20 February 2020', ''));
    expect(detail).toMatchObject({ id: 'OPENAPI-3.0.3', status: 'Published' });
    expect(detail).not.toHaveProperty('published');
    const { statusText } = await documentOf(
      'OPENAPI-3.0.3',
      replaced(page, '20 February 2020', ''),
    );
    expect(statusText).toBe('Published');
  });

  it('is not looked for on a page that is not there, or for an id that no list has', async () => {
    const entry = await entryOf('OPENAPI-3.0.3');
    const { io, requests } = fakeHosts({ [entry.url]: { status: 404 } });
    expect(await openapiAdapter.detail?.({ entry }, io)).toBeUndefined();
    expect(await openapiAdapter.detail?.({ id: 'OPENAPI-3.0.9' }, io)).toBeUndefined();
    expect(requests).toEqual([{ url: entry.url }]);
  });
});
