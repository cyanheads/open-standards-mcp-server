/**
 * @fileoverview The source for JSON Schema: the documents of each release and which of them is in force, a list that can't be trusted, and the text of a document from each of the three kinds of page, from a PDF, and from a text file, the printings that a corrected one replaced included.
 * @module tests/services/sources/json-schema
 */

import { describe, expect, it } from 'vitest';
import { currencyFor } from '../../../src/domain/currency.js';
import type { DocumentVersion, ParsedDocument } from '../../../src/domain/model.js';
import { extractStatements } from '../../../src/domain/statements.js';
import { jsonSchemaAdapter } from '../../../src/services/sources/json-schema.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureBytes, fixtureText } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { replaced } from '../../helpers/nist-site.js';
import { documentWords, pageWords } from '../../helpers/page-words.js';

const SITE = 'https://json-schema.org/';
const LIST = `${SITE}specification-links`;
const UNAVAILABLE = { code: -32000, data: { reason: 'source_unavailable' } };

const page = (name: string) => fixtureText(`jsonschema/${name}.html`);
const html = (body: string, more: Partial<FakePage> = {}): FakePage => ({
  body,
  contentType: 'text/html; charset=utf-8',
  ...more,
});
/** The site answers an address that isn't there with a page of its own. */
const missing: FakePage = { ...html(page('error-404')), status: 404 };

const list = page('links');
const load = (body: string, more: Partial<FakePage> = {}) =>
  jsonSchemaAdapter.loadList('json-schema', undefined, fakeHosts({ [LIST]: html(body, more) }).io);
const entries = catalogEntries(listedIn(await load(list)));
type Entry = ReturnType<typeof entryIn>;
const CORE = entryIn(entries, 'JSONSCHEMA-CORE-2020-12');
const VALIDATION = entryIn(entries, 'JSONSCHEMA-VALIDATION-2020-12');
const HYPER = entryIn(entries, 'JSONSCHEMA-HYPERSCHEMA-2019-09');
const CORE_7 = entryIn(entries, 'JSONSCHEMA-CORE-draft-07');
const CORE_5 = entryIn(entries, 'JSONSCHEMA-CORE-draft-05');
const CORE_4 = entryIn(entries, 'JSONSCHEMA-CORE-draft-04');
const VALIDATION_4 = entryIn(entries, 'JSONSCHEMA-VALIDATION-draft-04');
const CORE_1 = entryIn(entries, 'JSONSCHEMA-CORE-draft-01');

/** Reads an entry, or a version of it, from `answer`, which stands at the address of that text. */
function reading(entry: Entry, answer: FakePage, version?: DocumentVersion, signal?: AbortSignal) {
  const { textUrl = '' } = version ?? entry;
  const { io, requests } = fakeHosts({ [textUrl]: answer }, signal);
  return { requests, result: jsonSchemaAdapter.read?.({ entry, ...(version && { version }) }, io) };
}
async function documentOf(
  entry: Entry,
  body: string,
  version?: DocumentVersion,
): Promise<ParsedDocument> {
  const answer = await reading(entry, html(body), version).result;
  if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
  return answer.document;
}
async function versionsOf(entry: Entry, body = list): Promise<DocumentVersion[]> {
  const { io, requests } = fakeHosts({ [LIST]: html(body) });
  const versions = await jsonSchemaAdapter.versions?.(entry, io);
  expect(requests).toEqual([{ url: LIST }]);
  return versions ?? [];
}
/** A printing by its file name. */
async function printing(entry: Entry, name: string): Promise<DocumentVersion> {
  const found = (await versionsOf(entry)).find(({ version }) => version === name);
  if (found === undefined) throw new Error(`${entry.id} has no version ${name}.`);
  return found;
}

describe('the list', () => {
  it('is one, read once a day, that has every id of JSON Schema', () => {
    const [spec, ...others] = jsonSchemaAdapter.lists;
    expect(others).toEqual([]);
    expect(spec).toMatchObject({ id: 'json-schema', bodies: ['json-schema'], refreshHours: 24 });
    for (const id of [...entries.keys(), 'JSONSCHEMA-2020-12', 'JSONSCHEMA', 'jsonschema-core']) {
      expect([id, spec?.ids?.test(id)]).toEqual([id, true]);
    }
    expect(spec?.ids?.test('JSONSCHEMAS-CORE')).toBe(false);
  });

  it('has an entry for each document of a release, whose text is at its address', () => {
    const rows = [...entries.values()].map(({ currency, id, indexable, textUrl, title, url }) => [
      id,
      title,
      currency.status,
      url.replace(SITE, ''),
      textUrl === undefined ? indexable : textUrl === url && indexable,
    ]);
    const core = 'JSON Schema Core Draft';
    const validation = 'JSON Schema Validation Draft';
    const hyper = 'JSON Hyper-Schema Draft';
    const bhutton = 'draft/2020-12/draft-bhutton-json-schema';
    const handrews = 'draft/2019-09/draft-handrews-json-schema';
    const seven = 'draft-07/draft-handrews-json-schema';
    const six = 'draft-06/draft-wright-json-schema';
    const five = 'draft-05/draft-wright-json-schema';
    const row = (id: string, title: string, release: string, path: string) => [
      `JSONSCHEMA-${id}`,
      `${title} ${release}`,
      `Draft ${release}`,
      path,
      true,
    ];
    expect(rows).toEqual([
      row('CORE-2020-12', core, '2020-12', `${bhutton}-01`),
      row('VALIDATION-2020-12', validation, '2020-12', `${bhutton}-validation-01`),
      row('CORE-2019-09', core, '2019-09', `${handrews}-02`),
      row('VALIDATION-2019-09', validation, '2019-09', `${handrews}-validation-02`),
      row('HYPERSCHEMA-2019-09', hyper, '2019-09', `${handrews}-hyperschema-02`),
      row('CORE-draft-07', core, '7', `${seven}-01`),
      row('VALIDATION-draft-07', validation, '7', `${seven}-validation-01`),
      row('HYPERSCHEMA-draft-07', hyper, '7', `${seven}-hyperschema-01`),
      row('CORE-draft-06', core, '6', `${six}-01`),
      row('VALIDATION-draft-06', validation, '6', `${six}-validation-01`),
      row('HYPERSCHEMA-draft-06', hyper, '6', `${six}-hyperschema-01`),
      row('CORE-draft-05', core, '5', `${five}-00.pdf`),
      row('VALIDATION-draft-05', validation, '5', `${five}-validation-00.pdf`),
      row('HYPERSCHEMA-draft-05', hyper, '5', `${five}-hyperschema-00.pdf`),
      row('CORE-draft-04', core, '4', 'draft-04/draft-zyp-json-schema-04'),
      row('VALIDATION-draft-04', validation, '4', 'draft-04/draft-fge-json-schema-validation-00'),
      // "hyper-schema" in its file name.
      row('HYPERSCHEMA-draft-04', hyper, '4', 'draft-04/draft-luff-json-hyper-schema-00'),
      row('CORE-draft-03', core, '3', 'draft-03/draft-zyp-json-schema-03.pdf'),
      row('CORE-draft-02', core, '2', 'draft-02/draft-zyp-json-schema-02.txt'),
      row('CORE-draft-01', core, '1', 'draft-01/draft-zyp-json-schema-01'),
      row('CORE-draft-00', core, '0', 'draft-00/draft-zyp-json-schema-00.txt'),
    ]);
    // Beside them the page links schemas, another specification, and places inside these documents, one by an address that lacks its first slash.
    for (const href of [
      '../../draft/2020-12/schema',
      'https://tools.ietf.org/html/draft-bhutton-relative-json-pointer-00',
      '../../draft/2020-12/draft-bhutton-json-schema-01.html#appendix-G',
      'draft/2019-09/draft-handrews-json-schema-02.html#rfc.appendix.G',
    ]) {
      expect(list).toContain(`"${href}"`);
    }
  });

  it('gives an entry its names, its release, and the one in force', async () => {
    const [first, , , , hyper, seven, ...rest] = listedIn(await load(list));
    const address = `${SITE}draft/2020-12/draft-bhutton-json-schema-01`;
    expect(first).toEqual({
      id: 'JSONSCHEMA-CORE-2020-12',
      body: 'json-schema',
      aliases: [
        'JSON Schema Core Draft 2020-12',
        'JSON Schema Core 2020-12',
        'draft-bhutton-json-schema-01',
      ],
      title: 'JSON Schema Core Draft 2020-12',
      series: 'JSONSCHEMA-CORE',
      seriesDefault: true,
      version: '2020-12',
      status: 'Draft 2020-12',
      url: address,
      textUrl: address,
      indexable: true,
    });
    // 2020-12 has no Hyper-Schema.
    expect(hyper).toMatchObject({
      id: 'JSONSCHEMA-HYPERSCHEMA-2019-09',
      series: 'JSONSCHEMA-HYPERSCHEMA',
      seriesDefault: true,
    });
    expect(hyper).not.toHaveProperty('editionInForce');
    expect(seven).toMatchObject({
      id: 'JSONSCHEMA-CORE-draft-07',
      aliases: [
        'JSON Schema Core Draft 7',
        'JSON Schema Core draft-07',
        'draft-handrews-json-schema-01',
      ],
      version: 'draft-07',
      editionInForce: 'JSONSCHEMA-CORE-2020-12',
      newerInSeries: ['JSONSCHEMA-CORE-2020-12'],
    });
    expect(seven).not.toHaveProperty('seriesDefault');
    expect(rest.find(({ id }) => id === 'JSONSCHEMA-CORE-draft-05')).toEqual({
      id: 'JSONSCHEMA-CORE-draft-05',
      body: 'json-schema',
      aliases: [
        'JSON Schema Core Draft 5',
        'JSON Schema Core draft-05',
        'draft-wright-json-schema-00',
      ],
      title: 'JSON Schema Core Draft 5',
      series: 'JSONSCHEMA-CORE',
      version: 'draft-05',
      status: 'Draft 5',
      url: `${SITE}draft-05/draft-wright-json-schema-00.pdf`,
      textUrl: `${SITE}draft-05/draft-wright-json-schema-00.pdf`,
      indexable: true,
      editionInForce: 'JSONSCHEMA-CORE-2020-12',
      newerInSeries: ['JSONSCHEMA-CORE-2020-12'],
    });
  });

  it('has one document in force of each kind, and no drafts', () => {
    const standing = [...entries.values()].map(({ currency, id, series, seriesDefault }) => ({
      id,
      ...currency,
      inForce: currency.newerInSeries.map((newer) => [newer.document, newer.inForce]),
      isDefault: seriesDefault ?? false,
      series,
    }));
    expect(standing).toHaveLength(21);
    const current = standing.filter(({ isCurrent }) => isCurrent);
    expect(current.map(({ id }) => id)).toEqual([CORE.id, VALIDATION.id, HYPER.id]);
    for (const { isCurrent, isDefault, isDraft, inForce, series, supersededBy } of standing) {
      expect({ isDefault, isDraft, supersededBy }).toEqual({
        isDefault: isCurrent,
        isDraft: false,
        supersededBy: [],
      });
      const newest = current.find((each) => each.series === series)?.id;
      expect(inForce).toEqual(isCurrent ? [] : [[newest, true]]);
    }
  });

  it('has a name for Core and Validation of a release together', async () => {
    const answer = await load(list);
    // Hyper-Schema isn't meant by it, and before draft-04 there was one document.
    expect(answer).toHaveProperty(
      'groups',
      ['2020-12', '2019-09', 'draft-07', 'draft-06', 'draft-05', 'draft-04'].map((release) => ({
        id: `JSONSCHEMA-${release}`,
        members: [`JSONSCHEMA-CORE-${release}`, `JSONSCHEMA-VALIDATION-${release}`],
      })),
    );
  });

  it('is asked for once, and again with the validators of the first answer', async () => {
    const validators = { etag: 'W/"264a3"', lastModified: 'Mon, 21 Dec 2026 17:02:11 GMT' };
    const { io, requests } = fakeHosts({ [LIST]: html(list, validators) });
    const stamp = { ...validators, readAt: READ_AT };
    expect(await jsonSchemaAdapter.loadList('json-schema', undefined, io)).toMatchObject({
      state: 'loaded',
      stamp,
    });
    const have = { ...validators, readAt: '2026-12-23T06:00:00.000Z' };
    expect(await jsonSchemaAdapter.loadList('json-schema', have, io)).toEqual({
      state: 'unchanged',
      stamp,
    });
    expect(requests).toEqual([
      { url: LIST },
      { url: LIST, ifNoneMatch: 'W/"264a3"', ifModifiedSince: validators.lastModified },
    ]);
  });
});

describe('a list that is not whole', () => {
  const OBSOLETE_CORE = 'draft/2020-12/draft-bhutton-json-schema-00.html';
  /** `list` with a link in place of its address of a document. */
  const under = (heading: string, added: string) =>
    replaced(list, `<h3 id="${heading}"`, `${added}<h3 id="${heading}"`);
  const link = (path: string) => `<a href="../../${path}">draft</a>`;

  it('is taken with 26 documents and not with 25', async () => {
    // It has the text of the older Core in two places, each of them a link with "../".
    expect(list.split(`../${OBSOLETE_CORE}"`)).toHaveLength(3);
    await expect(load(replaced(list, `../${OBSOLETE_CORE}"`, '../"'))).rejects.toMatchObject({
      ...UNAVAILABLE,
      message: expect.stringContaining('came back with 25 documents'),
    });
  });

  it.each([
    [
      'a release with an unknown name',
      replaced(list, '>Draft 6</h3>', '>The sixth</h3>'),
      'a release named "The sixth"',
    ],
    [
      'a release without documents',
      under('draft-7', '<h3>Draft 2020-01</h3>'),
      'has nothing as Draft 2020-01',
    ],
    [
      'two of one kind in a release',
      under('draft-7', link('draft/2019-09/draft-handrews-json-schema-03.html')),
      'has CORE, VALIDATION, HYPERSCHEMA, CORE as Draft 2019-09',
    ],
    [
      'a document of another release under it',
      under('draft-6', link('draft-05/draft-wright-json-schema-01.html')),
      'has draft-wright-json-schema-01 under Draft 7',
    ],
    [
      'a document of a new kind',
      under('draft-7', link('draft/2019-09/draft-handrews-json-schema-output-00.html')),
      'a document of an unknown kind, "draft-handrews-json-schema-output-00"',
    ],
    [
      'a document in the table and in no release',
      replaced(
        list,
        '<h2 id="published-drafts"',
        `${link('draft/2021-06/draft-bhutton-json-schema-02.html')}<h2 id="published-drafts"`,
      ),
      'draft/2021-06/draft-bhutton-json-schema-02 under no release',
    ],
    [
      'another heading over the releases',
      replaced(list, '>Published Drafts</h2>', '>Releases</h2>'),
      'came back with 0 documents',
    ],
    ['its end cut off', list.slice(0, list.lastIndexOf('</body>')), 'was cut off'],
    ['nothing', '', ''],
    ['the page for an address that is not there', page('error-404'), 'with 0 documents'],
  ])('is an error when it has %s', async (_, body, message) => {
    await expect(load(body)).rejects.toMatchObject({
      code: -32000,
      message: expect.stringContaining(message),
      data: { reason: 'source_unavailable', url: LIST },
    });
    // The versions of a document come from the same page.
    const { io } = fakeHosts({ [LIST]: html(body) });
    await expect(jsonSchemaAdapter.versions?.(CORE, io)).rejects.toMatchObject(UNAVAILABLE);
  });

  it("passes on a host's error and the caller's own cancellation", async () => {
    await expect(load('', { fails: unreachable(LIST) })).rejects.toMatchObject(UNAVAILABLE);
    await expect(load('', { status: 503 })).rejects.toMatchObject(UNAVAILABLE);
    const reason = new Error('The caller has gone.');
    const { io } = fakeHosts({ [LIST]: html(list) }, AbortSignal.abort(reason));
    await expect(jsonSchemaAdapter.loadList('json-schema', undefined, io)).rejects.toBe(reason);
  });
});

describe('what stands around the documents', () => {
  const at = (heading: string, added: string) =>
    replaced(list, `<h${heading}"`, `${added}<h${heading}"`);

  it.each([
    [
      'the same path at another host',
      at(
        '3 id="draft-7',
        '<a href="https://example.org/draft/2019-09/draft-handrews-json-schema-03.html">copy</a>',
      ),
    ],
    [
      'a document again, below the releases',
      replaced(
        list,
        'Latest Snapshot (work in progress)</h2>',
        'Latest Snapshot</h2><a href="/draft-00/draft-zyp-json-schema-00.txt">Draft 0</a>',
      ),
    ],
    [
      'a heading inside a release that calls nothing obsolete',
      replaced(list, '>Draft 6</h3>', '>Draft 6</h3><h4>Specifications</h4>'),
    ],
  ])('changes nothing: %s', async (_, body) => {
    expect(listedIn(await load(body))).toEqual(listedIn(await load(list)));
  });
});

describe('the versions of a document', () => {
  it('are the text in force and the printing it corrected, by its file name', async () => {
    const address = `${SITE}draft/2020-12/draft-bhutton-json-schema`;
    expect(await versionsOf({ ...CORE, published: '2022-06-16' })).toEqual([
      {
        version: '2020-12',
        isLatest: true,
        status: 'Draft 2020-12',
        published: '2022-06-16',
        url: `${address}-01`,
        textUrl: `${address}-01`,
      },
      {
        version: 'draft-bhutton-json-schema-00',
        isLatest: false,
        status: 'Obsolete',
        url: `${address}-00`,
        textUrl: `${address}-00`,
      },
    ]);
  });

  it('are those of the same kind in the same release', async () => {
    const names = async (entry: Entry) => (await versionsOf(entry)).map(({ version }) => version);
    expect(await names(VALIDATION)).toEqual(['2020-12', 'draft-bhutton-json-schema-validation-00']);
    expect(await names(entryIn(entries, 'JSONSCHEMA-HYPERSCHEMA-draft-07'))).toEqual([
      'draft-07',
      'draft-handrews-json-schema-hyperschema-00',
    ]);
    expect(await names(HYPER)).toEqual(['2019-09']);
    expect(await names(CORE_1)).toEqual(['draft-01']);
  });

  it('can be a PDF', async () => {
    const url = `${SITE}draft-07/draft-handrews-json-schema-00.pdf`;
    expect(await printing(CORE_7, 'draft-handrews-json-schema-00')).toEqual({
      version: 'draft-handrews-json-schema-00',
      isLatest: false,
      status: 'Obsolete',
      url,
      textUrl: url,
    });
  });

  it('are newest first, whatever the order of the list', async () => {
    // A third printing: the page then has -02 in force, and the two older ones as they came.
    const second = 'draft/2020-12/draft-bhutton-json-schema-01.html';
    const body = replaced(
      replaced(list, `/${second}"`, '/draft/2020-12/draft-bhutton-json-schema-02.html"'),
      '<h3 id="draft-2019-09',
      `<a href="../../${second}">draft-bhutton-json-schema-01</a><h3 id="draft-2019-09`,
    );
    expect((await versionsOf(CORE, body)).map(({ version }) => version)).toEqual([
      '2020-12',
      'draft-bhutton-json-schema-01',
      'draft-bhutton-json-schema-00',
    ]);
  });

  it('stand below the one in force', async () => {
    const [latest, older] = await versionsOf(VALIDATION);
    expect(currencyFor(VALIDATION, older, latest)).toMatchObject({
      isCurrent: false,
      status: 'Obsolete',
      newerInSeries: [{ document: VALIDATION.id, version: '2020-12', inForce: true }],
    });
  });

  // "Obsolete" is missing from the terms of JSON Schema in `domain/statuses.ts`: a printing of a published release is no draft, and the server says that it doesn't know.
  it('are no drafts either', async () => {
    const [latest, older] = await versionsOf(VALIDATION);
    expect(currencyFor(VALIDATION, older, latest)).toHaveProperty('isDraft', false);
  });
});

describe('the text of a document', () => {
  it('comes with what its page says of itself', async () => {
    const validators = { etag: '"5c0e"', lastModified: 'Fri, 17 Jun 2022 08:11:36 GMT' };
    const { requests, result } = reading(CORE, html(page('core-2020-12'), validators));
    const answer = await result;
    if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
    const { legal, sections, ...rest } = answer.document;
    expect(rest).toEqual({
      entryId: 'JSONSCHEMA-CORE-2020-12',
      version: '2020-12',
      isLatest: true,
      partial: false,
      stamp: { ...validators, readAt: READ_AT },
      statusText: 'Draft 2020-12, 2022-06-16',
      copyright:
        'Copyright (c) 2022 IETF Trust and the persons identified as the document authors. All rights reserved.',
      convention: {
        quote:
          'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in RFC 2119 [RFC2119].',
        url: `${CORE.textUrl}#section-2`,
        caseRule: 'upper',
      },
    });
    expect(sections).toHaveLength(18);
    // The section on copyright, whole.
    expect(legal?.split('\n\n').map((text) => text.split(' ', 5).join(' '))).toEqual([
      'Copyright (c) 2022 IETF Trust',
      'This document is subject to',
    ]);
    expect(legal).toMatch(/as described in the Revised BSD License\.$/);
    expect(requests).toEqual([{ url: `${SITE}draft/2020-12/draft-bhutton-json-schema-01` }]);
  });

  it('is read from each kind of page, with the date as precise as it is printed', async () => {
    const said = async (entry: Entry, name: string) => {
      const { convention, copyright, statusText, version } = await documentOf(entry, page(name));
      return [version, statusText, copyright?.slice(0, 29), convention?.url.split('#')[1]];
    };
    const trust = (year: number) => `Copyright (c) ${year} IETF Trust`;
    expect([
      await said(VALIDATION, 'validation-2020-12'),
      await said(HYPER, 'hyperschema-2019-09'),
      await said(CORE_7, 'core-draft-07'),
      // Its title page has the year alone, and a day in August on which it expires.
      await said(CORE_4, 'core-draft-04'),
      await said(CORE_1, 'core-draft-01'),
    ]).toEqual([
      ['2020-12', 'Draft 2020-12, 2022-06-16', trust(2022), 'section-2'],
      ['2019-09', 'Draft 2019-09, 2019-09-17', trust(2019), 'rfc.section.2'],
      ['draft-07', 'Draft 7, 2018-03-19', trust(2018), 'rfc.section.2'],
      ['draft-04', 'Draft 4, 2013', trust(2013), 'rfc.section.2'],
      ['draft-01', 'Draft 1, 2009-12-05', trust(2009), 'rfc.section.2'],
    ]);
  });

  it('is that of an older printing under its own name', async () => {
    const name = 'draft-bhutton-json-schema-validation-00';
    const version = await printing(VALIDATION, name);
    const { requests, result } = reading(VALIDATION, html(page('validation-2020-12-00')), version);
    expect(await result).toMatchObject({
      state: 'read',
      document: {
        entryId: VALIDATION.id,
        version: name,
        isLatest: false,
        statusText: 'Obsolete, 2020-01-28',
        copyright:
          'Copyright (c) 2020 IETF Trust and the persons identified as the document authors. All rights reserved.',
      },
    });
    expect(requests).toEqual([{ url: `${SITE}draft/2020-12/${name}` }]);
  });

  it('is the latest when it is asked for by the name of the release', async () => {
    const version = await printing(CORE, '2020-12');
    const document = await documentOf(CORE, page('core-2020-12'), version);
    expect(document).toMatchObject({ version: '2020-12', isLatest: true });
  });

  it('has every word of its page, in order', async () => {
    for (const [entry, name, least] of [
      [CORE, 'core-2020-12', 900],
      [VALIDATION, 'validation-2020-12', 400],
    ] as const) {
      const body = page(name);
      const words = documentWords((await documentOf(entry, body)).sections);
      expect(words).toEqual(
        pageWords(body, [
          // The running header, the marks after paragraphs, the title, and the word "Appendix".
          /<table class="ears">[\s\S]*?<\/table>/g,
          /<a [^>]*class="pilcrow">¶<\/a>/g,
          /<h1[\s\S]*?<\/h1>/g,
          /(?<=class="section-number selfRef">)Appendix/g,
        ]),
      );
      expect(words.length).toBeGreaterThan(least);
    }
  });

  it('has the comments of its editors in 2020-12, which the older pages keep in a tooltip', async () => {
    const { sections } = await documentOf(CORE, page('core-2020-12'));
    const root = sections.find(({ id }) => id === '4.3.5')?.blocks[1];
    expect(root).toEqual({
      kind: 'paragraph',
      text: 'The root schema is the schema that comprises the entire JSON document in question. The root schema is always a schema resource, where the URI is determined as described in section 9.1.1. Note that documents that embed schemas in another format will not have a root schema resource in this sense. Exactly how such usages fit with the JSON Schema document and resource concepts will be clarified in a future draft.',
      anchor: 'section-4.3.5-2',
      ids: ['section-4.3.5-2'],
    });
  });

  it('counts its keywords in capitals only', async () => {
    const document = await documentOf(CORE_1, page('core-draft-01'));
    const { statements } = extractStatements(document);
    // Beside them § 4 says "should specify", "may have", and "should be valid".
    expect(
      statements
        .filter(({ sectionId }) => sectionId === '4')
        .map(({ keywords, text }) => [...keywords, text.split(' ', 4).join(' ')]),
    ).toEqual([
      ['SHOULD', 'A MIME type parameter'],
      ['MAY', 'Instances MAY specify multiple'],
      ['MAY', 'When collections contain heterogeneous'],
    ]);
  });

  it('is asked for with the validators of the stored copy', async () => {
    const have = { etag: '"5c0e"', readAt: '2026-12-01T00:00:00.000Z' };
    const url = CORE.textUrl ?? '';
    const { io, requests } = fakeHosts({ [url]: html(page('core-2020-12'), { etag: '"5c0e"' }) });
    expect(await jsonSchemaAdapter.read?.({ entry: CORE, have }, io)).toEqual({
      state: 'unchanged',
    });
    expect(requests).toEqual([{ url, ifNoneMatch: '"5c0e"' }]);
  });

  it('is a broken link when the page is not there', async () => {
    expect(await reading(CORE, missing).result).toEqual({
      state: 'unreadable',
      why: 'broken_link',
    });
  });
});

describe('a PDF or a text file', () => {
  const CORE_3 = entryIn(entries, 'JSONSCHEMA-CORE-draft-03');
  const CORE_0 = entryIn(entries, 'JSONSCHEMA-CORE-draft-00');
  const file = (name: string, more: Partial<FakePage> = {}): FakePage => ({
    body: fixtureBytes(`jsonschema/${name}`),
    contentType: name.endsWith('.pdf') ? 'application/pdf' : 'text/plain; charset=utf-8',
    ...more,
  });
  const ABOUT = 'JSON (JavaScript Object Notation) Schema defines the media type';
  const FILES = [
    [CORE_5, 'core-draft-05.pdf', 'Draft 5', '2016-10-13', 'JSON Schema defines the media type'],
    [CORE_3, 'core-draft-03.pdf', 'Draft 3', '2010-11-22', ABOUT],
    [CORE_0, 'core-draft-00.txt', 'Draft 0', '2009-12-05', ABOUT],
  ] as const;

  async function sectionsOf(entry: Entry, name: string) {
    const answer = await reading(entry, file(name)).result;
    if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
    return answer.document.sections;
  }
  const said = (sections: readonly ParsedDocument['sections'][number][], id: string) =>
    sections.find((section) => section.id === id)?.blocks.map(({ text }) => text);

  it.each(FILES)('is read as %o from %s', async (entry, name, release, date, abstract) => {
    const { requests, result } = reading(entry, file(name, { etag: '"1"' }));
    expect(await result).toMatchObject({
      state: 'read',
      document: {
        entryId: entry.id,
        isLatest: true,
        statusText: `${release}, ${date}`,
        stamp: { etag: '"1"', readAt: READ_AT },
        copyright: expect.stringContaining(`Copyright (c) ${date.slice(0, 4)} IETF Trust`),
      },
    });
    expect(requests).toEqual([{ url: entry.textUrl }]);
    const { io } = fakeHosts({ [entry.textUrl ?? '']: file(name) });
    const detail = await jsonSchemaAdapter.detail?.({ entry }, io);
    expect(detail).toMatchObject({
      title:
        entry === CORE_5
          ? 'JSON Schema: A Media Type for Describing JSON Documents'
          : 'A JSON Media Type for Describing the Structure and Meaning of JSON Documents',
      published: date,
      status: release,
      abstract: expect.stringMatching(
        new RegExp(`^${abstract.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
      ),
    });
    expect(detail?.abstract).not.toContain('Status of This Memo');
  });

  it('has the sections that it numbers, with their terms and without the feet of its pages', async () => {
    const sections = await sectionsOf(CORE_5, 'core-draft-05.pdf');
    expect(sections.filter(({ parent }) => parent === '4').map(({ id }) => id)).toEqual([
      ...['4.1', '4.2', '4.3', '4.4'],
    ]);
    expect(sections.find(({ id }) => id === '4.2')?.blocks[0]).toMatchObject({
      kind: 'definition',
      terms: ['instance'],
      text: expect.stringContaining('called an "instance"'),
    });
    // "Wright Expires April 16, 2017 [Page 4]" stands between these two.
    expect(said(sections, '4.2')?.slice(6, 8)).toEqual([
      'number An arbitrary-precision, base-10 decimal number value, from the JSON "number" production',
      'string A string of Unicode code points, from the JSON "string" production',
    ]);
  });

  it('has neither the links to the contents nor the repeated headings of draft-03', async () => {
    const sections = await sectionsOf(CORE_3, 'core-draft-03.pdf');
    const outline = sections.map(({ heading, id, parent }) => [id, heading, parent]);
    expect(outline.slice(0, 7)).toEqual([
      ['front', 'Front matter', undefined],
      ['abstract', 'Abstract', undefined],
      ['status-of-this-memo', 'Status of This Memo', undefined],
      ['copyright-notice', 'Copyright Notice', undefined],
      ['table-of-contents', 'Table of Contents', undefined],
      ['3.1', 'Terminology', undefined],
      ['3.2', 'Design Considerations', undefined],
    ]);
    expect(said(sections, 'front')?.at(-1)).toBe(
      'A JSON Media Type for Describing the Structure and Meaning of JSON Documents\ndraft-zyp-json-schema-03',
    );
    expect(said(sections, '3.1')).toEqual([
      'For this specification, schema will be used to denote a JSON Schema definition, and an instance refers to a JSON value that the schema will be describing and validating.',
    ]);
    // The title page has one in the line of its first column.
    const texts = sections.slice(1).flatMap(({ blocks }) => blocks.map(({ text }) => text));
    expect(texts.filter((text) => /\bTOC$/.test(text))).toEqual([]);
  });

  it('keeps the lines of its examples in a text file', async () => {
    const sections = await sectionsOf(CORE_0, 'core-draft-00.txt');
    const [example] = sections.flatMap(({ blocks, id }) =>
      id === '3' ? blocks.filter(({ kind }) => kind === 'code') : [],
    );
    expect(example?.text).toMatch(/^\{\n {2}"name":"Product",\n {2}"properties":\{\n/);
  });

  it.each([
    ['of another release', CORE_5, file('core-draft-03.pdf'), 'is not that document'],
    [
      'another text file',
      CORE_0,
      file('core-draft-00.txt', { body: 'Hello.' }),
      'is not that document',
    ],
    ['a page of the website', CORE_0, html(page('error-404')), 'is not that document'],
    ['a page in place of a PDF', CORE_5, html(page('error-404')), 'could not be read as a PDF'],
  ])('is an error when it is %s', async (_, entry, answer, message) => {
    await expect(reading(entry, answer).result).rejects.toMatchObject({
      ...UNAVAILABLE,
      message: expect.stringContaining(message),
    });
  });

  it('is unchanged, or a broken link, as its host says', async () => {
    const have = { etag: '"1"', readAt: READ_AT };
    for (const [entry, name] of FILES) {
      const url = entry.textUrl ?? '';
      const { io } = fakeHosts({ [url]: file(name, { etag: '"1"' }) });
      expect(await jsonSchemaAdapter.read?.({ entry, have }, io)).toEqual({ state: 'unchanged' });
      const gone = { state: 'unreadable', why: 'broken_link' };
      expect(await reading(entry, missing).result).toEqual(gone);
    }
  });
});

describe('an answer that is not the text', () => {
  /** What stands in place of Validation 2020-12, and what is wrong with it. */
  const wrong: [what: string, answer: FakePage, message: string][] = [
    // It names Validation in its references.
    ['the Core of the same release', html(page('core-2020-12')), 'without that name on it'],
    // It has the name of the corrected one nowhere, and its own on the title page.
    ['the printing before it', html(page('validation-2020-12-00')), 'without that name on it'],
    ['a page of the website', html(page('error-404')), 'is not a specification'],
    ['empty', html(''), 'is not a specification'],
    ['cut off', html(page('validation-2020-12').slice(0, -20)), 'was cut off'],
    [
      'at another address',
      html(page('validation-2020-12'), { finalUrl: `${SITE}specification` }),
      `leads to ${SITE}specification`,
    ],
    [
      'a page without a title',
      html(page('validation-2020-12').replace(/<title>.*<\/title>/, '<title> </title>')),
      'is ""',
    ],
    ['an error of the host', { status: 503 }, 'answered 503'],
    ['none', { fails: unreachable(SITE) }, 'did not answer'],
  ];

  it.each(wrong)('is an error when it is %s', async (_, answer, message) => {
    const failure = { ...UNAVAILABLE, message: expect.stringContaining(message) };
    await expect(reading(VALIDATION, answer).result).rejects.toMatchObject(failure);
    const { io } = fakeHosts({ [VALIDATION.textUrl ?? '']: answer });
    const detail = jsonSchemaAdapter.detail?.({ entry: VALIDATION }, io);
    await expect(detail).rejects.toMatchObject(failure);
  });

  it('is told by the title page, since a document names others further on', async () => {
    const name = 'draft-bhutton-json-schema-validation-01';
    const core = page('core-2020-12');
    expect(core.slice(core.indexOf('id="section-15.2"'))).toContain(name);
    expect(core).toContain('id="appendix-G-2.3">draft-bhutton-json-schema-00<');
    // The list of changes has the name of the printing before.
    const version = await printing(CORE, 'draft-bhutton-json-schema-00');
    await expect(reading(CORE, html(core), version).result).rejects.toMatchObject(UNAVAILABLE);
  });

  it('takes the same address in another spelling', async () => {
    const answer = html(page('core-2020-12'), {
      finalUrl: `https://www.json-schema.org/draft/2020-12/draft-bhutton-json-schema-01.html`,
    });
    expect(await reading(CORE, answer).result).toMatchObject({ state: 'read' });
  });

  it("passes on the caller's own cancellation", async () => {
    const reason = new Error('The caller has gone.');
    const answer = html(page('core-2020-12'));
    const { result } = reading(CORE, answer, undefined, AbortSignal.abort(reason));
    await expect(result).rejects.toBe(reason);
  });
});

describe('the details of an entry', () => {
  const detailOf = (entry: Entry, answer: FakePage) => {
    const { io } = fakeHosts({ [entry.textUrl ?? '']: answer });
    return jsonSchemaAdapter.detail?.({ entry }, io);
  };

  it('are the title that the list leaves out, the date, and the abstract', async () => {
    const { currency, ...listed } = CORE;
    expect(await detailOf(CORE, html(page('core-2020-12')))).toEqual({
      ...listed,
      status: currency.status,
      title: 'JSON Schema: A Media Type for Describing JSON Documents',
      published: '2022-06-16',
      abstract:
        'JSON Schema defines the media type "application/schema+json", a JSON-based format for describing the structure of JSON data. JSON Schema asserts what a JSON document must look like, ways to extract information from it, and how to interact with it. The "application/schema-instance+json" media type provides additional feature-rich integration with "application/schema+json" beyond what can be offered for "application/json" documents.',
    });
  });

  it('are read from the older kinds of page too', async () => {
    const [hyper, four, one] = await Promise.all([
      detailOf(HYPER, html(page('hyperschema-2019-09'))),
      detailOf(CORE_4, html(page('core-draft-04'))),
      detailOf(CORE_1, html(page('core-draft-01'))),
    ]);
    expect(hyper).toMatchObject({
      title: 'JSON Hyper-Schema: A Vocabulary for Hypermedia Annotation of JSON',
      published: '2019-09-17',
    });
    expect(four).toMatchObject({
      title: 'JSON Schema: core definitions and terminology',
      published: '2013',
    });
    // The heading on its title page goes on with the file name.
    expect(one).toMatchObject({
      title: 'A JSON Media Type for Describing the Structure and Meaning of JSON Documents',
      published: '2009-12-05',
      abstract:
        'JSON (JavaScript Object Notation) Schema defines the media type application/schema+json, a JSON based format for defining the structure of JSON data. JSON Schema provides a contract for what JSON data is required for a given application and how to interact with it. JSON Schema is intended to define validation, documentation, hyperlink navigation, and interaction control of JSON data.',
    });
  });

  it('keep the standing that the list gave', async () => {
    expect(await detailOf(CORE_7, html(page('core-draft-07')))).toMatchObject({
      id: 'JSONSCHEMA-CORE-draft-07',
      status: 'Draft 7',
      published: '2018-03-19',
    });
  });

  it('are none for a page that is not there, or an id that is not on the list', async () => {
    expect(await detailOf(CORE, missing)).toBeUndefined();
    const { io, requests } = fakeHosts({});
    const id = 'JSONSCHEMA-CORE-draft-08';
    expect(await jsonSchemaAdapter.detail?.({ id }, io)).toBeUndefined();
    expect(requests).toEqual([]);
  });
});

describe('the terms that a document defines', () => {
  /** The first block of each section, for those that are under another. */
  const firstBlocks = async (entry: Entry, name: string) =>
    (await documentOf(entry, page(name))).sections
      .filter(({ id }) => /^[345]\./.test(id))
      .map(({ blocks: [first], heading, id }) => [id, heading, first?.kind, first?.terms]);

  it('are the headings under "Definitions", unless one names several', async () => {
    expect(await firstBlocks(CORE, 'core-2020-12')).toEqual([
      ['4.1', 'JSON Document', 'definition', ['JSON Document']],
      ['4.2', 'Instance', 'definition', ['Instance']],
      ['4.2.1', 'Instance Data Model', 'definition', ['Instance Data Model']],
      ['4.3', 'JSON Schema Documents', 'definition', ['JSON Schema Documents']],
      ['4.3.4', 'Meta-Schemas', 'definition', ['Meta-Schemas']],
      ['4.3.5', 'Root Schema and Subschemas and Resources', 'paragraph', undefined],
    ]);
    expect(await firstBlocks(CORE_7, 'core-draft-07')).toEqual([
      ['4.1', 'JSON Document', 'definition', ['JSON Document']],
      ['4.2', 'Instance', 'definition', ['Instance']],
      ['4.2.1', 'Instance Data Model', 'definition', ['Instance Data Model']],
      ['4.3', 'JSON Schema Documents', 'definition', ['JSON Schema Documents']],
      ['4.3.2', 'JSON Schema Vocabularies', 'definition', ['JSON Schema Vocabularies']],
      ['4.3.3', 'Root Schema and Subschemas', 'paragraph', undefined],
    ]);
  });

  it('are those under "Core terminology" in draft-04', async () => {
    expect(await firstBlocks(CORE_4, 'core-draft-04')).toEqual([
      ['3.1', 'Property, item', 'paragraph', undefined],
      ['3.2', 'JSON Schema, keywords', 'paragraph', undefined],
      ['3.3', 'Empty schema', 'definition', ['Empty schema']],
      ['3.4', 'Root schema, subschema', 'paragraph', undefined],
      [...['3.5', 'JSON Schema primitive types', 'definition'], ['JSON Schema primitive types']],
      ['3.6', 'JSON value equality', 'definition', ['JSON value equality']],
      ['3.7', 'Instance', 'definition', ['Instance']],
    ]);
  });

  it('have the first paragraph alone as their definition, with its words as they are', async () => {
    const { sections } = await documentOf(CORE, page('core-2020-12'));
    const blocks = sections.find(({ id }) => id === '4.3.4')?.blocks ?? [];
    expect(blocks.map(({ kind }) => kind)).toEqual(['definition', 'paragraph']);
    expect(blocks[0]).toEqual({
      kind: 'definition',
      terms: ['Meta-Schemas'],
      text: 'A schema that itself describes a schema is called a meta-schema. Meta-schemas are used to validate JSON Schemas and specify which vocabularies they are using.',
      anchor: 'section-4.3.4-1',
      ids: ['section-4.3.4-1'],
    });
    // Neither a heading elsewhere nor the introduction has one.
    const elsewhere = sections.filter(({ id }) => !id.startsWith('4.') && /^[A-Z\d]$/.test(id));
    expect(elsewhere.map(({ blocks: [first], id }) => [id, first?.kind])).toEqual([
      ['1', 'paragraph'],
      ['2', 'paragraph'],
      ['4', undefined],
      ['G', 'paragraph'],
      ['H', 'paragraph'],
    ]);
  });

  // Validation draft-04 has a keyword `definitions` in § 5.5.7, and "Valid values" and "Conditions for successful validation" under it are no terms.
  it('are not what stands under a keyword named "definitions"', async () => {
    expect(await firstBlocks(VALIDATION_4, 'validation-draft-04')).toEqual([
      ['5.5', 'Validation keywords for any instance type', undefined, undefined],
      ['5.5.6', 'not', undefined, undefined],
      ['5.5.6.1', 'Valid values', 'paragraph', undefined],
      ['5.5.6.2', 'Conditions for successful validation', 'paragraph', undefined],
      ['5.5.7', 'definitions', undefined, undefined],
      ['5.5.7.1', 'Valid values', 'paragraph', undefined],
      ['5.5.7.2', 'Conditions for successful validation', 'paragraph', undefined],
    ]);
  });
});
