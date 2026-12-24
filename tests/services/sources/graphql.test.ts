/**
 * @fileoverview The source for the GraphQL specification: its releases and the working draft with the one in force, a list that can't be trusted, and the text of an edition with what it says of itself. What becomes of the markup is tested with its profile, `spec-md`.
 * @module tests/services/sources/graphql
 */

import { describe, expect, it } from 'vitest';
import type { DocumentVersion, ParsedDocument, SourceStamp } from '../../../src/domain/model.js';
import { extractStatements } from '../../../src/domain/statements.js';
import { graphqlAdapter } from '../../../src/services/sources/graphql.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureText } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { replaced } from '../../helpers/nist-site.js';

const SITE = 'https://spec.graphql.org/';
const UNAVAILABLE = { code: -32000, data: { reason: 'source_unavailable' } };

const page = (name: string) => fixtureText(`graphql/${name}.html`);
const html = (body: string, more: Partial<FakePage> = {}): FakePage => ({
  body,
  contentType: 'text/html; charset=utf-8',
  ...more,
});

const list = page('index');
const load = (body: string, more: Partial<FakePage> = {}) =>
  graphqlAdapter.loadList('graphql', undefined, fakeHosts({ [SITE]: html(body, more) }).io);
const entries = catalogEntries(listedIn(await load(list)));
type Entry = ReturnType<typeof entryIn>;
const LATEST = entryIn(entries, 'GRAPHQL-2026-09');
const DRAFT = entryIn(entries, 'GRAPHQL-draft');
const IN_2018 = entryIn(entries, 'GRAPHQL-2018-06');
const FIRST = entryIn(entries, 'GRAPHQL-2015-07');

/** Reads an entry from `answer`, which stands at its address. */
function reading(
  entry: Entry,
  answer: FakePage,
  {
    signal,
    ...asked
  }: { have?: SourceStamp; signal?: AbortSignal; version?: DocumentVersion } = {},
) {
  const { io, requests } = fakeHosts({ [entry.textUrl ?? '']: answer }, signal);
  return { requests, result: graphqlAdapter.read?.({ entry, ...asked }, io) };
}
async function documentOf(entry: Entry, body: string): Promise<ParsedDocument> {
  const answer = await reading(entry, html(body)).result;
  if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
  return answer.document;
}

describe('the list', () => {
  it('is one, read once a day, that has every id of GraphQL', async () => {
    const [spec, ...others] = graphqlAdapter.lists;
    expect(others).toEqual([]);
    expect(spec).toMatchObject({ id: 'graphql', bodies: ['graphql'], refreshHours: 24 });
    expect(entries.size).toBe(9);
    for (const id of [...entries.keys(), 'GRAPHQL', 'graphql-2026-09']) {
      expect([id, spec?.ids?.test(id)]).toEqual([id, true]);
    }
    expect(spec?.ids?.test('GRAPHQLS-1')).toBe(false);
    const { io, requests } = fakeHosts({});
    await expect(graphqlAdapter.loadList('graphiql', undefined, io)).rejects.toThrow(
      'no list "graphiql"',
    );
    expect(requests).toEqual([]);
  });

  it('has the releases, named by their month, and the draft', async () => {
    const release = (version: string, name: string, published: string) => {
      const url = `${SITE}${name.replace(' ', '')}/`;
      return [`GRAPHQL-${version}`, version, `GraphQL ${name}`, published, 'Release', url, url];
    };
    const listed = listedIn(await load(list));
    expect(
      listed.map(({ id, published, status, textUrl, title, url, version }) => [
        ...[id, version, title, published, status, url, textUrl],
      ]),
    ).toEqual([
      release('2026-09', 'September 2026', '2026-11-12'),
      release('2025-09', 'September 2025', '2025-09-03'),
      release('2021-10', 'October 2021', '2021-10-26'),
      release('2018-06', 'June 2018', '2018-06-10'),
      release('2016-10', 'October 2016', '2016-10-31'),
      release('2016-04', 'April 2016', '2016-04-07'),
      release('2015-10', 'October 2015', '2015-10-01'),
      release('2015-07', 'July 2015', '2015-07-02'),
      [
        ...['GRAPHQL-draft', undefined, 'GraphQL Working Draft', '2026-11-13', 'Working Draft'],
        ...[`${SITE}draft/`, `${SITE}draft/`],
      ],
    ]);
  });

  it('gives an entry its names, its series, and the edition in force', async () => {
    const listed = listedIn(await load(list));
    const common = { body: 'graphql', series: 'GRAPHQL', indexable: true };
    expect(listed[0]).toEqual({
      ...common,
      id: 'GRAPHQL-2026-09',
      aliases: ['GraphQL', 'September2026'],
      title: 'GraphQL September 2026',
      version: '2026-09',
      published: '2026-11-12',
      status: 'Release',
      seriesDefault: true,
      newerInSeries: ['GRAPHQL-draft'],
      url: `${SITE}September2026/`,
      textUrl: `${SITE}September2026/`,
    });
    expect(listed[3]).toEqual({
      ...common,
      id: 'GRAPHQL-2018-06',
      aliases: ['GraphQL', 'June2018'],
      title: 'GraphQL June 2018',
      version: '2018-06',
      published: '2018-06-10',
      status: 'Release',
      editionInForce: 'GRAPHQL-2026-09',
      newerInSeries: ['GRAPHQL-2026-09'],
      url: `${SITE}June2018/`,
      textUrl: `${SITE}June2018/`,
    });
    expect(listed.at(-1)).toEqual({
      ...common,
      id: 'GRAPHQL-draft',
      aliases: ['GraphQL', 'GraphQL draft'],
      title: 'GraphQL Working Draft',
      published: '2026-11-13',
      status: 'Working Draft',
      url: `${SITE}draft/`,
      textUrl: `${SITE}draft/`,
    });
  });

  it('has the newest release and the draft in force, and names the first to the older ones', () => {
    const { checkedAt: _, ...latest } = LATEST.currency;
    expect(latest).toMatchObject({ isCurrent: true, isDraft: false, supersededBy: [] });
    // The draft is later, and doesn't take its place.
    expect(latest.newerInSeries).toEqual([
      {
        document: 'GRAPHQL-draft',
        title: 'GraphQL Working Draft',
        url: `${SITE}draft/`,
        status: 'Working Draft',
        isDraft: true,
      },
    ]);
    expect(DRAFT.currency).toMatchObject({ isCurrent: true, isDraft: true, newerInSeries: [] });
    const older = [...entries.values()].filter((entry) => entry !== LATEST && entry !== DRAFT);
    expect(older).toHaveLength(7);
    for (const { currency } of older) {
      expect(currency).toMatchObject({
        isCurrent: false,
        isDraft: false,
        status: 'Release',
        supersededBy: [],
        newerInSeries: [{ document: 'GRAPHQL-2026-09', inForce: true }],
      });
      expect(currency.newerInSeries).toHaveLength(1);
    }
  });

  it('is newest first, whatever the order of the rows', async () => {
    const rows = list.match(/ *<tr>[\s\S]*?<\/tr>\n/g) ?? [];
    expect(rows).toHaveLength(9);
    const turned = replaced(list, rows.join(''), rows.toReversed().join(''));
    expect(turned.indexOf('July2015')).toBeLessThan(turned.indexOf('September2026'));
    expect(listedIn(await load(turned))).toEqual(listedIn(await load(list)));
  });

  it('takes in the next release when it has the mark', async () => {
    const [, last = ''] = list.match(/ *<tr>[\s\S]*?<\/tr>\n/g) ?? [];
    const next = [
      ['September2026', 'March2028'],
      ['September 2026', 'March 2028'],
      ['Thu, Nov 12, 2026', 'Fri, Mar 3, 2028'],
    ].reduce((row, [from = '', to = '']) => replaced(row, from, to), last);
    const body = replaced(list, last, next + replaced(last, '<em>Latest Release</em>', ''));
    const [first, second, ...rest] = listedIn(await load(body));
    expect(first).toMatchObject({
      id: 'GRAPHQL-2028-03',
      published: '2028-03-03',
      seriesDefault: true,
    });
    expect(first).not.toHaveProperty('editionInForce');
    expect(second).toMatchObject({ id: 'GRAPHQL-2026-09', editionInForce: 'GRAPHQL-2028-03' });
    expect(second).not.toHaveProperty('seriesDefault');
    expect(rest).toHaveLength(8);
  });

  it.each([
    [
      'links that are whole',
      replaced(
        replaced(list, '"./June2018"', '"https://spec.graphql.org/June2018/"'),
        '"./draft"',
        '"/draft/"',
      ),
    ],
    [
      // As the links to the release notes are.
      'a name and a date that go on in the next line',
      replaced(
        replaced(list, '>Working Draft</a>', '>Working\n          Draft</a>'),
        'Tue, Oct 26, 2021',
        'Tue, Oct 26,\n          2021',
      ),
    ],
    [
      'a mark of another kind',
      replaced(
        list,
        '<td></td>\n        <td><a href="./October2021"',
        '<td><em>Superseded</em></td>\n        <td><a href="./October2021"',
      ),
    ],
    [
      'a row of headings',
      replaced(list, '<table>\n', '<table>\n<tr><th></th><th>Edition</th><th>Date</th></tr>\n'),
    ],
  ])('is the same with %s', async (_, body) => {
    expect(listedIn(await load(body))).toEqual(listedIn(await load(list)));
  });

  it('is asked for once, and again with the validators of the first answer', async () => {
    const lastModified = 'Fri, 13 Nov 2026 18:20:41 GMT';
    const { io, requests } = fakeHosts({ [SITE]: html(list, { lastModified }) });
    const stamp = { lastModified, readAt: READ_AT };
    expect(await graphqlAdapter.loadList('graphql', undefined, io)).toMatchObject({
      state: 'loaded',
      stamp,
    });
    const have = { lastModified, readAt: '2026-12-23T06:00:00.000Z' };
    expect(await graphqlAdapter.loadList('graphql', have, io)).toEqual({
      state: 'unchanged',
      stamp,
    });
    expect(requests).toEqual([{ url: SITE }, { url: SITE, ifModifiedSince: lastModified }]);
  });
});

describe('a list that is not whole', () => {
  const rows = list.match(/ *<tr>[\s\S]*?<\/tr>\n/g) ?? [];
  const without = (row: string | undefined) => replaced(list, row ?? '-', '');

  it('is taken with eight releases and not with seven', async () => {
    expect(rows).toHaveLength(9);
    await expect(load(without(rows.at(-1)))).rejects.toMatchObject({
      ...UNAVAILABLE,
      message: expect.stringContaining('came back with 7 releases'),
    });
  });

  it.each([
    [
      'no release marked as the latest',
      replaced(list, '<em>Latest Release</em>', ''),
      "doesn't mark one latest release and one draft",
    ],
    [
      'two of them',
      replaced(
        list,
        '<td></td>\n        <td><a href="./June2018"',
        '<td><em>Latest Release</em></td>\n        <td><a href="./June2018"',
      ),
      "doesn't mark one latest release and one draft",
    ],
    ['no draft', without(rows[0]), "doesn't mark one latest release and one draft"],
    [
      'two drafts',
      replaced(list, rows[0] ?? '-', `${rows[0]}${rows[0]}`),
      "doesn't mark one latest release and one draft",
    ],
    [
      'a date in words',
      replaced(list, 'Tue, Oct 26, 2021', 'Last autumn'),
      "a row that can't be read:  | October 2021 | Last autumn | Release Notes",
    ],
    ['a day that does not exist', replaced(list, 'Jun 10, 2018', 'Jun 31, 2018'), 'June 2018'],
    ['a row without a date', replaced(list, '<td>Thu, Jul 2, 2015</td>', ''), 'July 2015'],
    [
      'a release with a name of another kind',
      replaced(list, '"./October2016"', '"./v4"'),
      "a row that can't be read:  | October 2016 |",
    ],
    [
      'a release in a folder',
      replaced(list, '"./October2016"', '"./releases/October2016"'),
      "a row that can't be read:  | October 2016 |",
    ],
    [
      'a release without a link',
      replaced(list, '<a href="./April2016" keep-hash>April 2016</a>', 'April 2016'),
      "a row that can't be read:  | April 2016 |",
    ],
    ['its end cut off', list.slice(0, list.lastIndexOf('</body>')), 'came back with 8 releases'],
    ['nothing', '', 'came back with 0 releases'],
    ['the page for an address that is not there', page('error-404'), 'with 0 releases'],
  ])('is an error when it has %s', async (_, body, message) => {
    await expect(load(body)).rejects.toMatchObject({
      code: -32000,
      message: expect.stringContaining(message),
      data: { reason: 'source_unavailable', url: SITE },
    });
  });

  it("passes on a host's error and the caller's own cancellation", async () => {
    await expect(load('', { fails: unreachable(SITE) })).rejects.toMatchObject(UNAVAILABLE);
    await expect(load('', { status: 503 })).rejects.toMatchObject(UNAVAILABLE);
    const reason = new Error('The caller has gone.');
    const { io } = fakeHosts({ [SITE]: html(list) }, AbortSignal.abort(reason));
    await expect(graphqlAdapter.loadList('graphql', undefined, io)).rejects.toBe(reason);
  });
});

describe('the text of an edition', () => {
  it('comes with what its page says of itself', async () => {
    const lastModified = 'Thu, 12 Nov 2026 21:02:55 GMT';
    const { requests, result } = reading(LATEST, html(page('september-2026'), { lastModified }));
    const answer = await result;
    if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
    const { legal, sections, ...rest } = answer.document;
    // No `licence`: it is that of the body.
    expect(rest).toEqual({
      entryId: 'GRAPHQL-2026-09',
      version: '2026-09',
      isLatest: true,
      partial: false,
      stamp: { lastModified, readAt: READ_AT },
      statusText: 'Release, 2026-11-12',
      copyright:
        'Copyright © 2015-2018, Facebook, Inc. Copyright © 2019-present, GraphQL contributors',
      convention: {
        quote:
          'The key words “MUST”, “MUST NOT”, “REQUIRED”, “SHALL”, “SHALL NOT”, “SHOULD”, “SHOULD NOT”, “RECOMMENDED”, “MAY”, and “OPTIONAL” in the normative portions of this document are to be interpreted as described in IETF RFC 2119. These key words may appear in lowercase and still retain their meaning unless explicitly declared as non-normative.',
        url: `${SITE}September2026/#sec-Appendix-Conformance`,
        caseRule: 'any',
      },
    });
    expect(sections).toHaveLength(26);
    expect(sections[3]).toMatchObject({ number: '1', url: `${SITE}September2026/#sec-Overview` });
    // The appendix on copyright, with its two sections.
    expect(legal?.split('\n\n').map((text) => text.split(' ', 5).join(' '))).toEqual([
      'The GraphQL Specification Project is',
      'Copyright © 2015-2018, Facebook, Inc.',
      'Copyright © 2019-present, GraphQL contributors',
      'The licenses for the GraphQL',
      'Deliverable\tLicense\nSpecifications\tOpen Web Foundation Agreement 1.0',
    ]);
    expect(requests).toEqual([{ url: `${SITE}September2026/` }]);
  });

  it('is named by its date when it is the draft', async () => {
    const { version, isLatest, statusText } = await documentOf(DRAFT, page('draft'));
    expect({ version, isLatest, statusText }).toEqual({
      version: '2026-11-13',
      isLatest: true,
      statusText: 'Working Draft, 2026-11-13',
    });
  });

  it('has a licence of its own before 2018, whose text is on the title page', async () => {
    const first = await documentOf(FIRST, page('july-2015'));
    expect(first).toMatchObject({
      version: '2015-07',
      statusText: 'Release, 2015-07-02',
      licence: { name: 'BSD 3-Clause', url: `${SITE}July2015/` },
      copyright: 'Copyright (c) 2015, Facebook, Inc. All rights reserved.',
    });
    expect(first.legal?.split('\n\n').map((text) => text.split(' ', 4).join(' '))).toEqual([
      'Copyright (c) 2015, Facebook,',
      'Redistribution and use in',
      'Redistributions of source code',
      'Redistributions in binary form',
      'Neither the name Facebook',
      'THIS SOFTWARE IS PROVIDED',
    ]);
    // It says nothing of its keywords.
    expect(first).not.toHaveProperty('convention');
    const later = await documentOf(IN_2018, page('june-2018'));
    expect(later.legal).toContain('Open Web Foundation Final Specification Agreement (OWFa 1.0)');
    expect(later).not.toHaveProperty('licence');
    expect(later.convention).toMatchObject({ url: `${SITE}June2018/`, caseRule: 'any' });
  });

  it('counts its keywords in lowercase', async () => {
    const { statements } = extractStatements(await documentOf(LATEST, page('september-2026')));
    expect(
      statements
        .filter(({ sectionId }) => sectionId === 'sec-Int.Input-Coercion')
        .map(({ basis, strength, text }) => [basis, strength, text]),
    ).toEqual([
      [
        'keyword',
        'must',
        'All other input values, including strings with numeric content, must raise a request error indicating an incorrect type.',
      ],
      [
        'keyword',
        'should',
        'If the integer input value represents a value less than -2^31 or greater than or equal to 2^31, a request error should be raised.',
      ],
      // The note after them, "should either use String", is no requirement.
    ]);
  });

  it('is the latest when it is asked for by its name, and has no older one', async () => {
    const version: DocumentVersion = { version: '2026-11-13', isLatest: true, url: DRAFT.url };
    expect(await reading(DRAFT, html(page('draft')), { version }).result).toMatchObject({
      state: 'read',
      document: { version: '2026-11-13' },
    });
    const older = { ...version, version: '2026-10-02', isLatest: false };
    const { requests, result } = reading(DRAFT, html(page('draft')), { version: older });
    expect(await result).toEqual({ state: 'no_such_version' });
    expect(requests).toEqual([]);
  });

  it('is asked for with the validators of the stored copy', async () => {
    const lastModified = 'Fri, 13 Nov 2026 18:20:41 GMT';
    const have = { lastModified, readAt: '2026-12-01T00:00:00.000Z' };
    const same = reading(DRAFT, html(page('draft'), { lastModified }), { have });
    expect(await same.result).toEqual({ state: 'unchanged' });
    expect(same.requests).toEqual([{ url: `${SITE}draft/`, ifModifiedSince: lastModified }]);
    const newer = html(page('draft'), { lastModified: 'Tue, 15 Dec 2026 09:00:00 GMT' });
    expect(await reading(DRAFT, newer, { have }).result).toMatchObject({ state: 'read' });
  });

  it('is a broken link when the page is not there', async () => {
    expect(await reading(IN_2018, { ...html(page('error-404')), status: 404 }).result).toEqual({
      state: 'unreadable',
      why: 'broken_link',
    });
  });
});

describe('an answer that is not the text', () => {
  it('is an old release, which calls itself a working draft too, for the draft', async () => {
    await expect(reading(DRAFT, html(page('july-2015'))).result).rejects.toMatchObject({
      code: -32000,
      message: expect.stringContaining('"Working Draft – July 2015"'),
      data: { reason: 'source_unavailable', url: `${SITE}draft/` },
    });
  });

  it.each<[what: string, answer: FakePage, message: string]>([
    ['another release', html(page('june-2018')), 'is "GraphQL", "June 2018 Edition"'],
    ['the draft', html(page('draft')), 'is "GraphQL", "Current Working Draft"'],
    // It has the name of the release in a sentence, and not on its title page.
    [
      'a page that only mentions it',
      html(
        replaced(
          page('draft'),
          'Previous editions',
          'The September 2026 Edition and previous ones',
        ),
      ),
      'is "GraphQL", "Current Working Draft"',
    ],
    ['the list', html(list), 'is not a specification'],
    ['the page for an address that is not there', html(page('error-404')), 'not a specification'],
    ['nothing', html(''), 'is not a specification'],
    ['half of the text', html(page('september-2026').slice(0, 15_000)), 'was cut off'],
    [
      'the page at another address',
      html(page('september-2026'), { finalUrl: `${SITE}draft/` }),
      `leads to ${SITE}draft/`,
    ],
  ])('is an error when it is %s', async (_, answer, message) => {
    await expect(reading(LATEST, answer).result).rejects.toMatchObject({
      code: -32000,
      message: expect.stringContaining(message),
      data: { reason: 'source_unavailable', url: `${SITE}September2026/` },
    });
  });

  it('is not the address without its last slash, which is the same one', async () => {
    const answer = html(page('september-2026'), { finalUrl: `${SITE}September2026` });
    expect(await reading(LATEST, answer).result).toMatchObject({ state: 'read' });
  });

  it("passes on a host's error and the caller's own cancellation", async () => {
    const url = LATEST.textUrl ?? '';
    const failed = reading(LATEST, { fails: unreachable(url) });
    await expect(failed.result).rejects.toMatchObject(UNAVAILABLE);
    await expect(reading(LATEST, { status: 500 }).result).rejects.toMatchObject(UNAVAILABLE);
    const reason = new Error('The caller has gone.');
    const signal = AbortSignal.abort(reason);
    const answer = html(page('september-2026'));
    await expect(reading(LATEST, answer, { signal }).result).rejects.toBe(reason);
  });
});
