/**
 * @fileoverview The source for Internet-Drafts: real rows of the IETF's list and real records of the Datatracker against values written by hand from them, and reading a revision from the archive, as HTML or as text.
 * @module tests/services/sources/ietf-draft
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { CatalogEntry, DocumentVersion } from '../../../src/domain/model.js';
import { ietfDraftAdapter } from '../../../src/services/sources/ietf-draft.js';
import type {
  ListedEntry,
  ListLoad,
  ReadRequest,
} from '../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureJson, fixtureText } from '../../helpers/fixtures.js';
import { documentWords, firstWords, pageWords, wordsAt } from '../../helpers/page-words.js';

const LIST_URL = 'https://www.ietf.org/id/all_id2.txt';
const LEAST = 40_000;

/** The excerpt has nothing between the angle brackets where the file has an address. */
const withAddresses = (text: string) => text.replaceAll('<>', '<somebody@example.org>');
const EXCERPT = withAddresses(fixtureText('ietf/all_id2.txt'));
const END = '# end\n';
const REAL_ROWS = EXCERPT.split('\n').filter((line) => line !== '' && !line.startsWith('#'));

/** Drafts about nothing, up to the number at which a list counts as whole. */
const filler = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => `draft-zz-${i}-00\t-1\tExpired\t\t\t\t2001-01-01\t\t\t\t\t\t\tNothing\t\t\t\n`,
  ).join('');
const FILLER = filler(LEAST - REAL_ROWS.length);

/** A list of 40,000 drafts with these rows first. */
const listOf = (rows: readonly string[]) =>
  `# Index of all Internet-Drafts\n${rows.join('\n')}\n${filler(LEAST - rows.length)}${END}`;

const load = (page: FakePage) =>
  ietfDraftAdapter.loadList('ietf-draft', undefined, fakeHosts({ [LIST_URL]: page }).io);

async function entriesOf(page: FakePage): Promise<ListedEntry[]> {
  const result: ListLoad = await load(page);
  if (result.state !== 'loaded') throw new Error('The list was not loaded.');
  return result.entries;
}

/** The row of a real draft with some of its columns changed. */
function row(name: string, changes: Record<number, string> = {}): string {
  const found = REAL_ROWS.find((line) => line.startsWith(`${name}\t`));
  if (found === undefined) throw new Error(`The excerpt has no ${name}.`);
  return found
    .split('\t')
    .map((column, i) => changes[i] ?? column)
    .join('\t');
}
const KEY_ROW = 'draft-ietf-httpapi-idempotency-key-header-09';

const refused = (url: string, message?: string) => ({
  code: JsonRpcErrorCode.ServiceUnavailable,
  data: { reason: 'source_unavailable', url },
  ...(message !== undefined && { message }),
});

const KEY = 'draft-ietf-httpapi-idempotency-key-header';
const DOC = 'https://datatracker.ietf.org/doc';
const ARCHIVE = 'https://www.ietf.org/archive/id';

describe('the list of drafts', () => {
  const listed = entriesOf({ body: EXCERPT.replace(END, `${FILLER}${END}`) });

  it('has the latest revision of each, with its authors’ names and its files', async () => {
    expect((await listed).find(({ id }) => id === KEY)).toStrictEqual({
      id: KEY,
      body: 'ietf',
      aliases: [`${KEY}-09`],
      title: 'The Idempotency-Key HTTP Header Field',
      version: '09',
      status: 'Active',
      adopted: true,
      authors: ['Jayadeba Jena', 'Sanjay Dalal', 'Dmitrii Tishkin'],
      group: 'httpapi',
      published: '2026-11-21',
      expiresOn: '2027-05-25',
      url: `${DOC}/${KEY}/`,
      textUrl: `${ARCHIVE}/${KEY}-09.html`,
      indexable: false,
    });
  });

  it('has these states, dates, groups, and successors', async () => {
    const none = undefined;
    const rows = (await listed)
      .slice(0, REAL_ROWS.length - 1)
      .map(({ adopted, group, id, published, status, supersededBy, version }) => [
        id,
        version,
        status,
        published,
        adopted,
        group,
        supersededBy,
      ]);
    expect(rows).toEqual([
      // Its name ends in a hyphen.
      [
        'draft--remi-despres--ipv6-rapid-deployment-',
        '00',
        'Replaced',
        '2008-02-12',
        false,
        none,
        ['draft-despres-v6ops-6rd-ipv6-rapid-deployment'],
      ],
      ['draft-3gpp-collaboration', '01', 'RFC', '2001-04-12', false, none, ['RFC3113']],
      ['draft-accilent-at-sign', '00', 'Active', '2010-07-30', false, none, none],
      ['draft-adligo-hybi-asbp', '02', 'Expired', '2016-10-07', false, none, none],
      ['draft-allan-mpls-loadbal', '06', 'Withdrawn by Submitter', '2005-01-18', false, none, none],
      [
        'draft-barrett-dnsop-domain-set',
        '01',
        'Replaced',
        '2026-11-26',
        false,
        none,
        ['draft-barrett-domain-set'],
      ],
      // What replaced it is a page of the Datatracker and no draft.
      [
        'draft-boucadair-ip-version-5-8-9-historic',
        '00',
        'Replaced',
        '2016-03-16',
        false,
        none,
        [
          {
            title: 'status-change-ip-versions-5-8-9-to-historic',
            url: `${DOC}/status-change-ip-versions-5-8-9-to-historic/`,
          },
        ],
      ],
      // Here the list has draft-burgess-promise-iot-arch-01, which has no state.
      [
        'draft-crocker-dnsop-dnssec-algorithm-lifecycle',
        '04',
        'Active',
        '2026-07-23',
        false,
        none,
        none,
      ],
      [
        'draft-declercq-l3vpn-ce-based-as',
        '00',
        'Withdrawn by IETF',
        '2004-01-27',
        false,
        'l3vpn',
        none,
      ],
      ['draft-durand-gse+', '00', 'Expired', '1997-02-26', false, none, none],
      [
        'draft-edwards-telnet-xon-xoff-state-control',
        '00',
        'Active',
        '2010-03-23',
        false,
        none,
        none,
      ],
      ['draft-iab-rfc3113bis', '00', 'Active', '2026-11-02', true, 'iab', none],
      ['draft-idempotency-header', '01', 'Replaced', '2020-11-24', false, 'httpapi', [KEY]],
      ['draft-ietf-acme-dns-account-label', '06', 'Active', '2026-12-03', true, 'acme', none],
      ['draft-ietf-appleip-MacIP', '02', 'Expired', '1992-11-12', true, 'appleip', none],
      ['draft-ietf-asdf-sdftype-link', '02', 'Active', '2026-06-23', true, 'asdf', none],
      // One of the 19 without a date.
      ['draft-ietf-disi-execdir', '02', 'RFC', none, true, 'disi', ['RFC1308']],
      ['draft-ietf-dnsop-dry-run-dnssec', '01', 'Active', '2026-06-21', true, 'dnsop', none],
      [KEY, '09', 'Active', '2026-11-21', true, 'httpapi', none],
      ['draft-ietf-httpbis-semantics', '19', 'RFC', '2021-09-12', true, 'httpbis', ['RFC9110']],
      ['draft-ietf-idr-elc', '01', 'Active', '2026-06-22', true, 'idr', none],
      ['draft-irtf-cfrg-aead-limits', '13', 'Active', '2026-09-03', true, 'cfrg', none],
      ['draft-mw-oauth-tls-session-bound-tokens', '07', 'Expired', '2026-06-21', false, none, none],
      ['draft-vicente-lamps-pqchc', '02', 'Active', '2026-06-26', false, none, none],
    ]);
    expect(EXCERPT).toContain('\ndraft-burgess-promise-iot-arch-01\t');
    expect(await listed).toHaveLength(LEAST - 1);
  });

  it('gives an expiry date to an active draft that nobody works on, until that day is over', async () => {
    const dated = (await listed)
      .filter(({ expiresOn }) => expiresOn !== undefined)
      .map(({ expiresOn, id }) => [id, expiresOn]);
    expect(READ_AT.slice(0, 10)).toBe('2026-12-24');
    // Not among them: draft-ietf-acme-dns-account-label, new and in the RFC Editor's queue, draft-barrett-dnsop-domain-set, new and replaced, and draft-ietf-dnsop-dry-run-dnssec, whose day was yesterday.
    expect(dated).toEqual([
      ['draft-crocker-dnsop-dnssec-algorithm-lifecycle', '2027-01-24'],
      ['draft-iab-rfc3113bis', '2027-05-06'],
      ['draft-ietf-asdf-sdftype-link', '2026-12-25'],
      [KEY, '2027-05-25'],
      ['draft-ietf-idr-elc', '2026-12-24'],
      ['draft-irtf-cfrg-aead-limits', '2027-03-07'],
      ['draft-vicente-lamps-pqchc', '2026-12-28'],
    ]);
  });

  it('points to the text file of a draft that has no HTML, and to HTML when it doesn’t say', async () => {
    const files = (await listed)
      .slice(0, REAL_ROWS.length - 1)
      .map(({ textUrl }) => textUrl?.replace(`${ARCHIVE}/`, ''));
    expect(files.filter((file) => file?.endsWith('.txt'))).toEqual([
      'draft-accilent-at-sign-00.txt',
      'draft-edwards-telnet-xon-xoff-state-control-00.txt',
    ]);
    expect(files).toEqual(
      expect.arrayContaining([
        'draft-vicente-lamps-pqchc-02.html',
        'draft--remi-despres--ipv6-rapid-deployment--00.html',
        'draft-durand-gse+-00.html',
        'draft-ietf-appleip-MacIP-02.html',
      ]),
    );
  });

  it('has the names of authors without their addresses, and none for a draft that names nobody', async () => {
    const entries = await listed;
    const authors = (id: string) => entries.find((each) => each.id === id)?.authors;
    expect(authors('draft--remi-despres--ipv6-rapid-deployment-')).toEqual(['Rémi Després']);
    expect(authors('draft-adligo-hybi-asbp')).toEqual(['Scott Morgan', 'Adligo Inc']);
    expect(authors('draft-ietf-idr-elc')).toEqual([
      'Bin Wen',
      'Kevin Wang',
      'John Scudder',
      'SATYA R MOHANTY',
      'Serge Krier',
      'Kireeti Kompella',
      'Bruno Decraene',
    ]);
    expect(entries.find(({ id }) => id === 'draft-ietf-disi-execdir')).not.toHaveProperty(
      'authors',
    );
    expect(EXCERPT).toContain('Bin Wen <somebody@example.org>');
    expect(JSON.stringify(entries)).not.toContain('somebody@');
  });

  it('drops an address from a title and from a name, and keeps an "@" that is none', async () => {
    const entries = await entriesOf({
      body: listOf([
        row(KEY_ROW, {
          13: 'Persistent Systems  Email: somebody@example.org',
          14: 'somebody@example.org, Jane Doe <jane@example.org, John Roe <john@example.org>',
        }),
        row('draft-accilent-at-sign-00'),
      ]),
    });
    expect(entries.slice(0, 2).map(({ authors, title }) => [title, authors])).toEqual([
      ['Persistent Systems Email:', ['Jane Doe', 'John Roe']],
      ['Clarification of Proper Use of "@" (at sign) in URI-style Components', ['Robert Simpson']],
    ]);
  });

  it('has an author once who gives two addresses', async () => {
    const [entry] = await entriesOf({
      body: listOf([
        row(KEY_ROW, {
          14: 'Jane Doe <jane@example.org>, John Roe <john@example.org>, Jane Doe <doe@example.org>',
        }),
      ]),
    });
    expect(entry?.authors).toEqual(['Jane Doe', 'John Roe']);
  });

  it('may gain columns and empty lines, end its lines another way, and have a date that is none', async () => {
    const body = listOf([`${row(KEY_ROW, { 6: '2026-13-41' })}\tnew\tcolumns`]);
    const [entry] = await entriesOf({
      body: body.replace(END, `\n${END}`).replaceAll('\n', '\r\n'),
    });
    expect(entry).toMatchObject({ id: KEY, version: '09', authors: expect.any(Array) });
    expect(entry).not.toHaveProperty('published');
    expect(entry).not.toHaveProperty('expiresOn');
  });

  it('is asked for with the validator of the copy at hand', async () => {
    const lastModified = 'Thu, 24 Dec 2026 04:08:18 GMT';
    const { io, requests } = fakeHosts({ [LIST_URL]: { body: 'x', lastModified } });
    const have = { lastModified, readAt: '2026-12-24T05:00:00.000Z' };
    expect(await ietfDraftAdapter.loadList('ietf-draft', have, io)).toEqual({
      state: 'unchanged',
      stamp: { lastModified, readAt: READ_AT },
    });
    expect(requests).toEqual([{ url: LIST_URL, ifModifiedSince: lastModified }]);
  });

  it('comes with the validator of the copy that was read', async () => {
    const lastModified = 'Thu, 24 Dec 2026 04:08:18 GMT';
    expect(await load({ body: listOf([]), lastModified })).toMatchObject({
      state: 'loaded',
      stamp: { lastModified, readAt: READ_AT },
    });
  });

  it.each<[string, FakePage, string?]>([
    [
      '39,999 rows',
      { body: `${filler(LEAST - 1)}${END}` },
      'The list of Internet-Drafts came back with only 39999 rows.',
    ],
    [
      'no rows',
      { body: `# all_id2.txt\n${END}` },
      'The list of Internet-Drafts came back with only 0 rows.',
    ],
    ['an empty body', {}, 'The list of Internet-Drafts was cut off.'],
    ['an error page', { body: fixtureText('ietf/archive-404.html') }],
    [
      'an end within a row',
      { body: `${filler(LEAST)}${row(KEY_ROW).slice(0, 60)}` },
      'The list of Internet-Drafts was cut off.',
    ],
    [
      'an end between two rows',
      { body: `${filler(LEAST)}${row(KEY_ROW)}\n` },
      'The list of Internet-Drafts was cut off.',
    ],
    [
      'a row with 16 columns',
      { body: listOf([row(KEY_ROW).split('\t').slice(0, 16).join('\t')]) },
      'The list of Internet-Drafts has a row without all of its columns.',
    ],
    [
      'a row for something else',
      { body: listOf([row(KEY_ROW, { 0: 'rfc9110' })]) },
      'The list of Internet-Drafts has a row for "rfc9110".',
    ],
    [
      'a row without a revision',
      { body: listOf([row(KEY_ROW, { 0: KEY })]) },
      `The list of Internet-Drafts has a row for "${KEY}".`,
    ],
    ['no page', { status: 404 }],
    ['no answer', { fails: unreachable(LIST_URL) }],
  ])('is refused when it has %s', async (_, page, message) => {
    await expect(load(page)).rejects.toMatchObject(refused(LIST_URL, message));
  });

  it('is nothing to a caller who has left, and there is no other list', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const { io } = fakeHosts({ [LIST_URL]: {} }, AbortSignal.abort(reason));
    await expect(ietfDraftAdapter.loadList('ietf-draft', undefined, io)).rejects.toBe(reason);
    const other = fakeHosts({});
    await expect(ietfDraftAdapter.loadList('ietf-rfc', undefined, other.io)).rejects.toThrow(
      new Error('The Internet-Draft source has no list "ietf-rfc".'),
    );
    expect(other.requests).toEqual([]);
  });

  it('can hold every id that starts like a draft’s, and no other', () => {
    const [list] = ietfDraftAdapter.lists;
    for (const id of [KEY, 'draft-durand-gse+', 'DRAFT-ietf-appleip-MacIP']) {
      expect(list?.ids?.test(id)).toBe(true);
    }
    expect(list?.ids?.test('RFC9110')).toBe(false);
  });
});

/** The entry of a draft as the catalog has it. */
const draft = (id: string, version: string, more: Partial<CatalogEntry> = {}): CatalogEntry => ({
  id,
  body: 'ietf',
  aliases: [`${id}-${version}`],
  title: 'The title in the catalog',
  version,
  url: `${DOC}/${id}/`,
  textUrl: `${ARCHIVE}/${id}-${version}.html`,
  indexable: false,
  currency: {
    status: 'Active',
    supersededBy: [],
    updatedBy: [],
    newerInSeries: [],
    checkedAt: READ_AT,
  },
  ...more,
});

type Datatracker = Record<string, unknown> & {
  authors: Record<string, unknown>[];
  rev_history: Record<string, unknown>[];
};
/** A real record, with the addresses that the excerpt leaves out. */
const recordOf = (name: string): Datatracker =>
  JSON.parse(
    withAddresses(JSON.stringify(fixtureJson(`ietf/${name}.json`))).replaceAll(
      '"email":""',
      '"email":"somebody@example.org"',
    ),
  );
const recordUrl = (name: string) => `${DOC}/${name}/doc.json`;

const { detail, read: readDraft, versions } = ietfDraftAdapter;
if (!detail || !readDraft || !versions) throw new Error('The source lacks a method.');

/** What the Datatracker says of a draft, by its record with some of its fields changed. */
const described = (
  target: { entry: CatalogEntry } | { id: string },
  record: Datatracker,
  changes: Record<string, unknown> = {},
) => {
  const id = 'entry' in target ? target.entry.id : target.id;
  const page = { body: JSON.stringify({ ...record, ...changes }) };
  return detail(target, fakeHosts({ [recordUrl(id)]: page }).io);
};

describe('the record of a draft', () => {
  const active = recordOf(KEY);

  it('completes an entry of the list', async () => {
    const { io, requests } = fakeHosts({ [recordUrl(KEY)]: { body: JSON.stringify(active) } });
    expect(
      await detail({ entry: draft(KEY, '09', { published: '2026-11-20' }) }, io),
    ).toStrictEqual({
      id: KEY,
      body: 'ietf',
      aliases: [`${KEY}-09`],
      title: 'The Idempotency-Key HTTP Header Field',
      abstract:
        'The HTTP Idempotency-Key request header field can be used to make non-idempotent HTTP methods such as POST or PATCH fault-tolerant.',
      version: '09',
      status: 'Active',
      adopted: true,
      authors: ['Jayadeba Jena', 'Sanjay Dalal', 'Dmitrii Tishkin'],
      group: 'httpapi',
      // The list's own date for this revision. The record counts days in UTC.
      published: '2026-11-20',
      expiresOn: '2027-05-25',
      url: `${DOC}/${KEY}/`,
      textUrl: `${ARCHIVE}/${KEY}-09.html`,
      indexable: false,
    });
    expect(requests).toEqual([{ url: recordUrl(KEY) }]);
  });

  it('is newer than the list when it has a later revision', async () => {
    const older = draft(KEY, '08', {
      published: '2026-10-22',
      textUrl: `${ARCHIVE}/${KEY}-08.txt`,
    });
    expect(await described({ entry: older }, active)).toMatchObject({
      version: '09',
      aliases: [`${KEY}-09`],
      published: '2026-11-21',
      textUrl: `${ARCHIVE}/${KEY}-09.html`,
    });
    const textOnly = draft(KEY, '09', { textUrl: `${ARCHIVE}/${KEY}-09.txt` });
    expect(await described({ entry: textOnly }, active)).toMatchObject({
      published: '2026-11-21',
      textUrl: `${ARCHIVE}/${KEY}-09.txt`,
    });
  });

  it('finds a draft that the list lacks, by its name in any case', async () => {
    const id = 'DRAFT-IDEMPOTENCY-HEADER';
    const record = recordOf('draft-idempotency-header');
    const found = await described({ id }, record);
    expect(found).toStrictEqual({
      id: 'draft-idempotency-header',
      body: 'ietf',
      aliases: ['draft-idempotency-header-01'],
      title: 'The Idempotency HTTP Header Field',
      abstract:
        'The "HTTP" Idempotency request header field can be used to carry idempotency key in order to make non-idempotent "HTTP" methods such as "POST" or "PATCH" fault-tolerant.',
      version: '01',
      status: 'Replaced',
      adopted: false,
      authors: ['Jayadeba Jena', 'Sanjay Dalal'],
      group: 'httpapi',
      // Of its own last revision, and not of the draft that replaced it.
      published: '2020-11-24',
      url: `${DOC}/draft-idempotency-header/`,
      textUrl: `${ARCHIVE}/draft-idempotency-header-01.html`,
      indexable: false,
    });
  });

  it('names the RFC that a draft became', async () => {
    const id = 'draft-ietf-httpbis-semantics';
    expect(await described({ id }, recordOf(id))).toMatchObject({
      version: '19',
      status: 'RFC',
      published: '2021-09-12',
      supersededBy: ['RFC9110'],
    });
  });

  it('has the state of a draft that was withdrawn', async () => {
    const id = 'draft-allan-mpls-loadbal';
    const found = await described({ entry: draft(id, '06') }, recordOf(id));
    expect(found).toMatchObject({
      status: 'Withdrawn by Submitter',
      published: '2005-01-18',
      group: 'gen',
    });
    expect(found).not.toHaveProperty('supersededBy');
    expect(found).not.toHaveProperty('expiresOn');
  });

  it('gives the exact expiry date, while it runs', async () => {
    const expiry = async (changes: Record<string, unknown>) =>
      (await described({ id: KEY }, active, changes))?.expiresOn;
    expect(await expiry({ expires: '2027-06-01 10:57:55' })).toBe('2027-06-01');
    expect(await expiry({ expires: '2026-12-24 01:00:00' })).toBe('2026-12-24');
    expect(await expiry({ expires: '2026-12-23 23:59:59' })).toBeUndefined();
    expect(await expiry({ expires: null })).toBeUndefined();
    expect(await expiry({ iesg_state: null })).toBe('2027-05-25');
    expect(await expiry({ iesg_state: 'I-D Exists::Revised I-D Needed' })).toBe('2027-05-25');
    expect(await expiry({ iesg_state: 'RFC Ed Queue' })).toBeUndefined();
    expect(await expiry({ state: 'Expired' })).toBeUndefined();
  });

  it('has no field for what it lacks', async () => {
    const found = await described({ id: KEY }, active, {
      abstract: null,
      authors: [],
      expires: null,
      group: { name: 'Individual Submissions', acronym: 'none' },
      rev_history: [],
    });
    expect(found).toStrictEqual({
      id: KEY,
      body: 'ietf',
      aliases: [`${KEY}-09`],
      title: 'The Idempotency-Key HTTP Header Field',
      version: '09',
      status: 'Active',
      adopted: true,
      url: `${DOC}/${KEY}/`,
      textUrl: `${ARCHIVE}/${KEY}-09.html`,
      indexable: false,
    });
  });

  it('without a state leaves the one in the catalog, and says nothing of a draft that isn’t there', async () => {
    const stateless = { state: null };
    const known = await described({ entry: draft(KEY, '09') }, active, stateless);
    expect(known?.status).toBe('Active');
    expect(await described({ id: KEY }, active, stateless)).toBeUndefined();
  });

  it('gives nobody’s address', async () => {
    for (const id of [KEY, 'draft-ietf-httpbis-semantics', 'draft-allan-mpls-loadbal']) {
      const record = recordOf(id);
      expect(JSON.stringify(record)).toContain('somebody@example.org');
      const title = 'A title, somebody@example.org';
      const found = await described({ id }, record, { title });
      expect(found?.title).toBe('A title,');
      expect(JSON.stringify(found)).not.toContain('@');
    }
  });

  it('isn’t there for a name that nobody used', async () => {
    const { io, requests } = fakeHosts({ [recordUrl('draft-nobody-nothing')]: { status: 404 } });
    expect(await detail({ id: 'draft-nobody-nothing' }, io)).toBeUndefined();
    expect(requests).toEqual([{ url: recordUrl('draft-nobody-nothing') }]);
  });

  it.each(['RFC9110', 'draft-', 'draft-x/../../y', 'draft-x?y', 'draft-x y', 'my-draft-x', ''])(
    'is not asked for by %j, which can’t be a draft’s name',
    async (id) => {
      const { io, requests } = fakeHosts({});
      expect(await detail({ id }, io)).toBeUndefined();
      expect(requests).toEqual([]);
    },
  );

  it.each<[string, FakePage, string?]>([
    [
      'is another draft’s',
      { body: JSON.stringify(recordOf('draft-idempotency-header')) },
      `The Datatracker answered with draft-idempotency-header for ${KEY}.`,
    ],
    [
      'has another form',
      { body: '{"name":"draft"}' },
      `The Datatracker's record of ${KEY} can't be read.`,
    ],
    [
      'has no title',
      { body: JSON.stringify({ ...active, title: ' ' }) },
      `The Datatracker's record of ${KEY} can't be read.`,
    ],
    [
      'has a revision that is none',
      { body: JSON.stringify({ ...active, rev: '9' }) },
      `The Datatracker's record of ${KEY} can't be read.`,
    ],
    ['is an error page', { body: '<html></html>' }],
    ['is an empty body', {}],
    ['fails', { status: 500 }],
  ])('is refused when it %s', async (_, page, message) => {
    const { io } = fakeHosts({ [recordUrl(KEY)]: page });
    await expect(detail({ id: KEY }, io)).rejects.toMatchObject(refused(recordUrl(KEY), message));
    await expect(versions(draft(KEY, '09'), io)).rejects.toMatchObject(
      refused(recordUrl(KEY), message),
    );
  });
});

describe('the revisions of a draft', () => {
  const revisionsOf = (id: string, record: Datatracker) =>
    versions(draft(id, '00'), fakeHosts({ [recordUrl(id)]: { body: JSON.stringify(record) } }).io);
  const EXPECTED: DocumentVersion[] = [
    ['09', '2026-11-21'],
    ['08', '2026-10-22'],
    ['07', '2025-10-15'],
    ['06', '2025-02-26'],
    ['05', '2024-05-28'],
    ['04', '2023-11-16'],
    ['03', '2023-07-05'],
    ['02', '2022-11-09'],
    ['01', '2022-05-09'],
    ['00', '2021-07-01'],
  ].map(([version = '', published = ''], i) => ({
    version,
    published,
    url: `${DOC}/${KEY}/${version}/`,
    isLatest: i === 0,
    ...(i === 0 && { status: 'Active' }),
  }));

  it('are its own, newest first, without those of the draft it began as', async () => {
    const record = recordOf(KEY);
    expect(record.rev_history.slice(0, 2).map(({ name, rev }) => [name, rev])).toEqual([
      ['draft-idempotency-header', '00'],
      ['draft-idempotency-header', '01'],
    ]);
    expect(await revisionsOf(KEY, record)).toStrictEqual(EXPECTED);
  });

  it('are the same whatever the order of the record, and each is there once', async () => {
    const record = recordOf(KEY);
    const history = record.rev_history.toReversed();
    const twice = { ...record, rev_history: [...history, ...history.slice(0, 3)] };
    expect(await revisionsOf(KEY, twice)).toStrictEqual(EXPECTED);
  });

  it('are not those of the draft that replaced it, nor the RFC it became', async () => {
    const replaced = 'draft-idempotency-header';
    expect(
      (await revisionsOf(replaced, recordOf(replaced))).map(({ published, status, version }) => [
        version,
        published,
        status,
      ]),
    ).toEqual([
      ['01', '2020-11-24', 'Replaced'],
      ['00', '2020-11-18', undefined],
    ]);
    const semantics = 'draft-ietf-httpbis-semantics';
    const found = await revisionsOf(semantics, recordOf(semantics));
    expect(found.map(({ version }) => version)).toEqual(['19', '10', '09', '00']);
  });

  it('can’t be told when the Datatracker has no such draft', async () => {
    const { io } = fakeHosts({ [recordUrl(KEY)]: { status: 404 } });
    await expect(versions(draft(KEY, '09'), io)).rejects.toMatchObject(
      refused(`${DOC}/${KEY}/`, `The Datatracker has no record of ${KEY}.`),
    );
  });
});

/** Reads a draft from an archive with these files, named by their extension, for each revision. */
const read = (
  entry: CatalogEntry,
  files: Record<string, FakePage>,
  more: Partial<ReadRequest> = {},
) => {
  const pages = Object.fromEntries(
    Object.entries(files).map(([file, page]) => [`${ARCHIVE}/${entry.id}-${file}`, page]),
  );
  const { io, requests } = fakeHosts(pages);
  return { result: readDraft({ entry, ...more }, io), requests };
};
const revision = (version: string): Pick<ReadRequest, 'version'> => ({
  version: { version, isLatest: false, url: `${DOC}/${KEY}/${version}/` },
});

describe('a draft in HTML', () => {
  const html = fixtureText(`ietf/${KEY}-07.html`);
  const page: FakePage = { body: html, etag: '"5d"', contentType: 'text/html' };
  const URL = `${ARCHIVE}/${KEY}-07.html`;

  it('is one revision, whole', async () => {
    const { result, requests } = read(draft(KEY, '09'), { '07.html': page }, revision('07'));
    const found = await result;
    if (found.state !== 'read') throw new Error('Not read.');
    const { sections, ...rest } = found.document;
    expect(rest).toStrictEqual({
      entryId: KEY,
      version: '07',
      isLatest: false,
      partial: false,
      stamp: { etag: '"5d"', readAt: READ_AT },
    });
    expect(sections.map(({ heading, id, role, url }) => [id, heading, role, url])).toEqual([
      ['front', 'The Idempotency-Key HTTP Header Field', 'front', URL],
      ['abstract', 'Abstract', 'body', `${URL}#section-abstract`],
      ['about-this-document', 'About This Document', 'body', `${URL}#section-note.1`],
      ['2', 'The Idempotency-Key HTTP Request Header Field', 'body', `${URL}#section-2`],
      ['2.6', 'Idempotency Enforcement', 'body', `${URL}#section-2.6`],
      ['2.7', 'Error Handling', 'body', `${URL}#section-2.7`],
      ['A', 'Changes from Draft-06', 'changes', `${URL}#appendix-A`],
      ['B', 'Acknowledgments', 'acknowledgements', `${URL}#appendix-B`],
      ['C', "Authors' Addresses", 'boilerplate', `${URL}#appendix-C`],
    ]);
    // The word is not part of the number.
    const appendix = /(?<=class="section-number selfRef">)Appendix /g;
    for (const { anchor, heading, number = '' } of sections.slice(1)) {
      const words = firstWords(`${number} ${heading}`, 12);
      expect(wordsAt(html.replace(appendix, ''), anchor ?? '', words.length)).toEqual(words);
    }
    const words = pageWords(html, [
      /<table class="ears">[\s\S]*?<\/table>/g,
      /<h1 id="title">.*?<\/h1>/g,
      appendix,
    ]);
    expect(words.length).toBeGreaterThan(400);
    expect(documentWords(sections)).toEqual(words);
    expect(requests).toEqual([{ url: URL }]);
  });

  it('is the latest when nobody names a revision, or names that one', async () => {
    for (const more of [{}, revision('07')]) {
      const { result } = read(draft(KEY, '07'), { '07.html': page }, more);
      expect(await result).toMatchObject({
        state: 'read',
        document: { version: '07', isLatest: true },
      });
    }
  });

  it('is read in the charset that the host names', async () => {
    const [before, after] = html.split('Abstract</a></h2>');
    const encoder = new TextEncoder();
    // An "ł" in ISO 8859-2, and a "³" in the charset taken when nobody names one.
    const body = Uint8Array.from([
      ...encoder.encode(`${before}Pawe`),
      0xb3,
      ...encoder.encode(`</a></h2>${after}`),
    ]);
    const served = { body, contentType: 'text/html; charset=ISO-8859-2' };
    const found = await read(draft(KEY, '07'), { '07.html': served }).result;
    if (found.state !== 'read') throw new Error('Not read.');
    expect(found.document.sections[1]?.heading).toBe('Paweł');
  });

  it('is asked for with the validator of the copy at hand', async () => {
    const have = { etag: '"5d"', readAt: '2026-11-01T00:00:00.000Z' };
    const { result, requests } = read(draft(KEY, '07'), { '07.html': page }, { have });
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([{ url: URL, ifNoneMatch: '"5d"' }]);
  });

  const other = draft(KEY, '08');
  it.each<[string, CatalogEntry, FakePage, string?]>([
    ['another revision', other, page, `The page for ${KEY}-08 holds ${KEY}-07.`],
    [
      'a page cut off in a section',
      draft(KEY, '07'),
      { body: html.slice(0, -2500) },
      `The page of ${KEY}-07 was cut off.`,
    ],
    [
      'a page cut off in its last tags',
      draft(KEY, '07'),
      { body: html.trimEnd().slice(0, -20) },
      `The page of ${KEY}-07 was cut off.`,
    ],
    [
      'an RFC',
      draft(KEY, '07'),
      { body: fixtureText('ietf/rfc10107.html') },
      `The page for ${KEY}-07 is not that draft.`,
    ],
    [
      'an error page with status 200',
      draft(KEY, '07'),
      { body: fixtureText('ietf/archive-404.html') },
      `The page for ${KEY}-07 was not made by the IETF's tool.`,
    ],
    [
      'an empty body',
      draft(KEY, '07'),
      {},
      `The page for ${KEY}-07 was not made by the IETF's tool.`,
    ],
    ['a host that fails', draft(KEY, '07'), { status: 503 }],
  ])('is refused when the archive has %s', async (_, entry, served, message) => {
    const { result, requests } = read(entry, { [`${entry.version}.html`]: served });
    const url = `${ARCHIVE}/${KEY}-${entry.version}.html`;
    await expect(result).rejects.toMatchObject(refused(url, message));
    // A failure is no reason to try the text file.
    expect(requests).toHaveLength(1);
  });
});

describe('a draft in plain text', () => {
  const TLS = 'draft-ietf-tls-rfc4346-bis';
  const text = fixtureText('ietf/draft-2005.txt');
  const page: FakePage = { body: text, lastModified: 'Tue, 28 Feb 2006 20:00:00 GMT' };
  const missing: FakePage = { status: 404, body: fixtureText('ietf/archive-404.html') };
  const addresses = (requests: readonly { url: string }[]) =>
    requests.map(({ url }) => url.replace(`${ARCHIVE}/`, ''));

  it('is read when the archive has no HTML of it', async () => {
    const entry = draft(TLS, '10', { title: 'The Transport Layer Security Protocol' });
    const files = { '00.html': missing, '00.txt': page };
    const { result, requests } = read(entry, files, revision('00'));
    const found = await result;
    if (found.state !== 'read') throw new Error('Not read.');
    const { sections, ...rest } = found.document;
    const URL = `${ARCHIVE}/${TLS}-00.txt`;
    expect(rest).toMatchObject({
      entryId: TLS,
      version: '00',
      isLatest: false,
      partial: false,
      stamp: { lastModified: 'Tue, 28 Feb 2006 20:00:00 GMT', readAt: READ_AT },
      convention: { caseRule: 'upper', url: URL },
      copyright: 'Copyright (C) The Internet Society (2006).',
    });
    // The page prints its title in two lines and marks neither, so that the catalog's stands for it. A text file has no fragments.
    expect(sections.map(({ heading, number, url }) => [number, heading, url]).slice(0, 5)).toEqual([
      [undefined, 'The Transport Layer Security Protocol', URL],
      [undefined, 'Table of Contents', URL],
      ['1.1', 'Differences from TLS 1.1', URL],
      ['1.1', 'Requirements Terminology', URL],
      ['2', 'Goals', URL],
    ]);
    expect(addresses(requests)).toEqual([`${TLS}-00.html`, `${TLS}-00.txt`]);
  });

  it('is asked for alone when the list says that the latest revision has no HTML', async () => {
    const entry = draft(TLS, '00', { textUrl: `${ARCHIVE}/${TLS}-00.txt` });
    const latest = read(entry, { '00.txt': page });
    expect(await latest.result).toMatchObject({ state: 'read', document: { isLatest: true } });
    expect(addresses(latest.requests)).toEqual([`${TLS}-00.txt`]);
    // The list says nothing of the files of another revision.
    const newer = draft(TLS, '01', { textUrl: `${ARCHIVE}/${TLS}-01.txt` });
    const older = read(newer, { '00.html': missing, '00.txt': page }, revision('00'));
    expect(await older.result).toMatchObject({ state: 'read', document: { version: '00' } });
    expect(addresses(older.requests)).toEqual([`${TLS}-00.html`, `${TLS}-00.txt`]);
  });

  it('is asked for with the validator of the copy at hand, at both addresses', async () => {
    const have = { lastModified: 'Tue, 28 Feb 2006 20:00:00 GMT', readAt: READ_AT };
    const { result, requests } = read(
      draft(TLS, '00'),
      { '00.html': missing, '00.txt': page },
      { have },
    );
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual(
      ['html', 'txt'].map((extension) => ({
        url: `${ARCHIVE}/${TLS}-00.${extension}`,
        ifModifiedSince: 'Tue, 28 Feb 2006 20:00:00 GMT',
      })),
    );
  });

  it('that is in the archive in neither form is no such version, or a broken link for the latest', async () => {
    const files = { '07.html': missing, '07.txt': missing };
    const named = read(draft(KEY, '09'), files, revision('07'));
    expect(await named.result).toEqual({ state: 'no_such_version' });
    expect(addresses(named.requests)).toEqual([`${KEY}-07.html`, `${KEY}-07.txt`]);
    // The latest is known to exist, whether or not the caller names it.
    for (const more of [{}, revision('07')]) {
      const latest = read(draft(KEY, '07'), files, more);
      expect(await latest.result).toEqual({ state: 'unreadable', why: 'broken_link' });
    }
  });

  it.each(['7', '007', 'latest', '', '2026-11-21', '../07'])(
    'has no revision %j, and the archive isn’t asked',
    async (version) => {
      const { result, requests } = read(draft(KEY, '09'), {}, revision(version));
      expect(await result).toEqual({ state: 'no_such_version' });
      expect(requests).toEqual([]);
    },
  );

  const textOnly = (id: string, version: string) =>
    draft(id, version, { textUrl: `${ARCHIVE}/${id}-${version}.txt` });

  it('may call itself a draft and not say which', async () => {
    const macIp = fixtureText('ietf/draft-ietf-appleip-MacIP-02.txt');
    expect(macIp).not.toMatch(/draft-ietf/i);
    const entry = textOnly('draft-ietf-appleip-MacIP', '02');
    // A name with a year at its end is no revision of anything.
    for (const body of [
      macIp,
      macIp.replace('Abstract\n', 'Abstract\n\n   See draft-notes-1992.\n'),
    ]) {
      const { result } = read(entry, { '02.txt': { body } });
      expect(await result).toMatchObject({ state: 'read', document: { version: '02' } });
    }
  });

  it('may name another draft before itself', async () => {
    const body = `Replaces: draft-dierks-tls-00\n${text}`;
    const { result } = read(textOnly(TLS, '00'), { '00.txt': { body } });
    expect(await result).toMatchObject({ state: 'read', document: { version: '00' } });
  });

  it('may write its name in another case', async () => {
    const entry = textOnly('Draft-IETF-TLS-rfc4346-bis', '00');
    expect(await read(entry, { '00.txt': page }).result).toMatchObject({ state: 'read' });
  });

  const macIpText = fixtureText('ietf/draft-ietf-appleip-MacIP-02.txt');
  it.each<[string, FakePage, string?]>([
    ['another draft', page, `The page for ${KEY}-00 holds ${TLS}-00.`],
    [
      'another draft, which cites it at its end',
      { body: `${text}\n   [KEY]  Jena, J., ${KEY}-00, July 2021.\n` },
      `The page for ${KEY}-00 holds ${TLS}-00.`,
    ],
    [
      'another revision',
      { body: text.replaceAll(`${TLS}-00`, `${KEY}-03`) },
      `The page for ${KEY}-00 holds ${KEY}-03.`,
    ],
    [
      'an error page with status 200',
      { body: missing.body as string },
      `The page for ${KEY}-00 is not that draft.`,
    ],
    [
      'a page in HTML that names the draft',
      { body: `\n<html><body>${KEY}-00, an Internet-Draft, page 1</body></html>` },
      `The page for ${KEY}-00 is not that draft.`,
    ],
    ['an empty body', {}, `The page for ${KEY}-00 is not that draft.`],
    [
      'the words of an error',
      { body: 'Service temporarily unavailable\n' },
      `The page for ${KEY}-00 is not that draft.`,
    ],
    [
      'a text without pages that speaks of drafts',
      { body: macIpText.replace(/ Page 1\b/, '') },
      `The page for ${KEY}-00 is not that draft.`,
    ],
    [
      'a text with pages that is no draft',
      { body: macIpText.replace(/internet([ -])draft/gi, 'Internet$1Memo') },
      `The page for ${KEY}-00 is not that draft.`,
    ],
    ['a host that fails', { status: 500 }],
  ])('is refused when the archive has %s', async (_, served, message) => {
    const { result } = read(textOnly(KEY, '00'), { '00.txt': served });
    await expect(result).rejects.toMatchObject(refused(`${ARCHIVE}/${KEY}-00.txt`, message));
  });

  it('is nothing to a caller who has left', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const { io, requests } = fakeHosts({}, AbortSignal.abort(reason));
    await expect(readDraft({ entry: draft(KEY, '09') }, io)).rejects.toBe(reason);
    expect(requests).toHaveLength(1);
  });
});
