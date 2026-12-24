/**
 * @fileoverview The RFC Editor's index: real records of both its forms against values written by hand from them, the numbers that were never issued, and when one form stands in for the other.
 * @module tests/services/sources/ietf-rfc/rfc-index
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { SourceStamp } from '../../../../src/domain/model.js';
import {
  loadNeverIssued,
  loadRfcIndex,
} from '../../../../src/services/sources/ietf-rfc/rfc-index.js';
import type {
  ListedEntry,
  ListLoad,
  SourceIo,
} from '../../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../../helpers/fake-hosts.js';
import { fixtureJson, fixtureText } from '../../../helpers/fixtures.js';

const JSON_URL = 'https://www.rfc-editor.org/api/v1/rfc-index.json';
const XML_URL = 'https://www.rfc-editor.org/rfc-index.xml';

interface IndexRecord {
  authors: Record<string, unknown>[];
  number: number;
  [field: string]: unknown;
}

/** The real records, each with an address for its authors, which the excerpt leaves out. */
const REAL = (fixtureJson('ietf/rfc-index.json') as { index: IndexRecord[] }).index.map(
  (record): IndexRecord => ({
    ...record,
    authors: record.authors.map((author) => ({ ...author, email: 'somebody@example.org' })),
  }),
);
const REAL_XML = fixtureText('ietf/rfc-index.xml');

/** RFCs about nothing, up to the number at which an index counts as whole. */
const filler = (count: number): IndexRecord[] =>
  Array.from({ length: count }, (_, i) => ({
    authors: [],
    formats: [],
    number: 20_000 + i,
    obsoleted_by: [],
    published: '2026-01-01',
    status: { name: 'unknown' },
    subseries: [],
    title: 'Nothing',
    updated_by: [],
  }));
const fillerXml = (count: number) =>
  filler(count)
    .map(
      ({ number }) =>
        `<rfc-entry><doc-id>RFC${number}</doc-id><title>Nothing</title><date><month>January</month><year>2026</year></date><current-status>UNKNOWN</current-status></rfc-entry>\n`,
    )
    .join('');

const LEAST = 9000;
const VALIDATORS = { etag: '"1a"', lastModified: 'Wed, 23 Dec 2026 09:00:00 GMT' };

const jsonPage = (records: readonly IndexRecord[], total = LEAST): FakePage => ({
  body: JSON.stringify({
    createdOn: '2026-12-23',
    index: [...records, ...filler(total - records.length)],
  }),
  ...VALIDATORS,
});

/** The excerpt has 17 RFCs. */
const FILLED_XML = REAL_XML.replace('</rfc-index>', `${fillerXml(LEAST - 17)}</rfc-index>`);
const xmlPage = (xml = FILLED_XML): FakePage => ({ body: xml, etag: '"2b"' });

/** An XML index with one piece of it replaced. */
function xmlWith(from: string, to: string): FakePage {
  if (FILLED_XML.split(from).length !== 2) throw new Error(`Not once in the index: ${from}`);
  return xmlPage(FILLED_XML.replace(from, () => to));
}

type Loaded = Extract<ListLoad, { state: 'loaded' }>;
async function loaded(load: Promise<ListLoad>): Promise<Loaded> {
  const result = await load;
  if (result.state !== 'loaded') throw new Error('The list was not loaded.');
  return result;
}

const fromJson = (records: readonly IndexRecord[] = REAL) =>
  loaded(loadRfcIndex(undefined, fakeHosts({ [JSON_URL]: jsonPage(records) }).io));
const fromXml = (page = xmlPage()) =>
  loaded(loadRfcIndex(undefined, fakeHosts({ [JSON_URL]: { status: 500 }, [XML_URL]: page }).io));

function entry({ entries }: Loaded, id: string): ListedEntry {
  const found = entries.find((each) => each.id === id);
  if (found === undefined) throw new Error(`The list has no ${id}.`);
  return found;
}

const refused = (url: string, message?: string) => ({
  code: JsonRpcErrorCode.ServiceUnavailable,
  data: { reason: 'source_unavailable', url },
  ...(message !== undefined && { message }),
});

describe('an RFC in the JSON index', () => {
  it('has its number as its id, the names of its authors, and the number of its standard among its keywords', async () => {
    expect(entry(await fromJson(), 'RFC9110')).toStrictEqual({
      id: 'RFC9110',
      body: 'ietf',
      aliases: ['RFC 9110', 'rfc9110'],
      title: 'HTTP Semantics',
      abstract:
        'The Hypertext Transfer Protocol (HTTP) is a stateless application-level protocol for distributed, collaborative, hypertext information systems. This document describes the overall architecture of HTTP, establishes common terminology, and defines aspects of the protocol that are shared by all versions. In this definition are core protocol elements, extensibility mechanisms, and the "http" and "https" Uniform Resource Identifier (URI) schemes. This document updates RFC 3864 and obsoletes RFCs 2818, 7231, 7232, 7233, 7235, 7538, 7615, 7694, and portions of 7230.',
      authors: ['R. Fielding', 'M. Nottingham', 'J. Reschke'],
      group: 'httpbis',
      keywords: [
        'Hypertext Transfer Protocol',
        'HTTP',
        'HTTP semantics',
        'HTTP content',
        'HTTP method',
        'HTTP status code',
        'STD97',
        'STD 97',
      ],
      published: '2022-06-06',
      status: 'Internet Standard',
      url: 'https://www.rfc-editor.org/rfc/rfc9110.html',
      textUrl: 'https://www.rfc-editor.org/rfc/rfc9110.html',
      indexable: true,
    });
  });

  it('that several others replaced names each of them, and those that updated it, by number', async () => {
    const { abstract, authors, ...rest } = entry(await fromJson(), 'RFC2616');
    expect(rest).toStrictEqual({
      id: 'RFC2616',
      body: 'ietf',
      aliases: ['RFC 2616', 'rfc2616'],
      title: 'Hypertext Transfer Protocol -- HTTP/1.1',
      group: 'http',
      keywords: ['HTTP', 'Hypertext Transfer Protocol', 'World Wide Web', 'WWW', 'hypermedia'],
      published: '1999-06',
      status: 'Draft Standard',
      supersededBy: ['RFC7230', 'RFC7231', 'RFC7232', 'RFC7233', 'RFC7234', 'RFC7235'],
      updatedBy: ['RFC2817', 'RFC5785', 'RFC6266', 'RFC6585'],
      url: 'https://www.rfc-editor.org/rfc/rfc2616.html',
      textUrl: 'https://www.rfc-editor.org/rfc/rfc2616.html',
      indexable: true,
    });
  });

  it('that exists as a scan alone has no text to read, and no field for what nobody wrote', async () => {
    expect(entry(await fromJson(), 'RFC8')).toStrictEqual({
      id: 'RFC8',
      body: 'ietf',
      aliases: ['RFC 8', 'rfc8'],
      title: 'ARPA Network Functional Specifications',
      authors: ['G. Deloche'],
      published: '1969-05',
      status: 'Unknown',
      url: 'https://www.rfc-editor.org/rfc/rfc8.html',
      indexable: false,
    });
  });

  it('has its status in title case, its date as far as it is known, and its group when it has one', async () => {
    const { entries } = await fromJson();
    const rows = entries
      .slice(0, REAL.length)
      .map(({ id, group, published, status }) => [id, published, status, group]);
    expect(rows).toEqual([
      ['RFC8', '1969-05', 'Unknown', undefined],
      ['RFC768', '1980-08', 'Internet Standard', undefined],
      ['RFC795', '1981-09', 'Historic', undefined],
      ['RFC1149', '1990-04', 'Experimental', undefined],
      ['RFC1751', '1994-12', 'Informational', undefined],
      ['RFC2102', '1997-02', 'Informational', 'nimrod'],
      ['RFC2119', '1997-03', 'Best Current Practice', undefined],
      ['RFC2616', '1999-06', 'Draft Standard', 'http'],
      // The first with a day of its own, and one of the last without.
      ['RFC3114', '2002-05-23', 'Informational', 'smime'],
      ['RFC3277', '2002-04', 'Informational', 'isis'],
      ['RFC3514', '2003-04-01', 'Informational', undefined],
      ['RFC4949', '2007-08-20', 'Informational', 'gen'],
      ['RFC5996', '2010-09-14', 'Proposed Standard', 'ipsecme'],
      ['RFC8174', '2017-05-18', 'Best Current Practice', undefined],
      ['RFC8808', '2020-08-31', 'Proposed Standard', 'netmod'],
      ['RFC9110', '2022-06-06', 'Internet Standard', 'httpbis'],
      ['RFC10107', '2026-12-10', 'Informational', 'rswg'],
    ]);
  });

  it('knows the day from May 2002 on, that of the month’s first day too', async () => {
    const on = (published: string) => fromJson([{ ...filler(1)[0], published } as IndexRecord]);
    expect((await on('2002-04-30')).entries[0]?.published).toBe('2002-04');
    expect((await on('2002-05-01')).entries[0]?.published).toBe('2002-05-01');
  });

  it('names an RFC that updated it once, though the index has it twice', async () => {
    const real = REAL.find(({ number }) => number === 5996)?.updated_by as { number: number }[];
    expect(real.map(({ number }) => number)).toEqual([5998, 6989, 6989]);
    expect(entry(await fromJson(), 'RFC5996')).toMatchObject({
      supersededBy: ['RFC7296'],
      updatedBy: ['RFC5998', 'RFC6989'],
    });
  });

  it('has the keywords with something in them', async () => {
    const list = await fromJson();
    expect(REAL.find(({ number }) => number === 8808)?.keywords).toEqual(['']);
    expect(entry(list, 'RFC8808')).not.toHaveProperty('keywords');
    expect(entry(list, 'RFC8174').keywords).toEqual(['BCP14', 'BCP 14']);
    expect(entry(list, 'RFC4949').keywords?.slice(-3)).toEqual(['writing', 'FYI36', 'FYI 36']);
  });

  it('has its title, its abstract, and its authors on one line each', async () => {
    const list = await fromJson();
    expect(entry(list, 'RFC2102').title).toBe(
      'Multicast Support for Nimrod : Requirements and Solution Approaches',
    );
    expect(entry(list, 'RFC8808').abstract).toBe(
      'This document defines a YANG data model with the "factory-reset" RPC to allow clients to reset a server back to its factory default condition. It also defines an optional "factory-default" datastore to allow clients to read the factory default configuration for the device. The YANG data model in this document conforms to the Network Management Datastore Architecture (NMDA) defined in RFC 8342.',
    );
    const [connolly] = (
      await fromJson([
        { ...filler(1)[0], authors: [{ titlepage_name: 'T.  Connolly' }, { titlepage_name: ' ' }] },
      ] as IndexRecord[])
    ).entries;
    expect(connolly?.authors).toEqual(['T. Connolly']);
  });

  it('keeps nothing of an author but the name', async () => {
    const list = JSON.stringify(await fromJson());
    expect(JSON.stringify(REAL)).toContain('somebody@example.org');
    expect(list).not.toContain('@');
    expect(list).not.toContain('Fastly');
  });
});

describe('the sets of RFCs', () => {
  const sets = [
    { id: 'BCP14', members: ['RFC2119', 'RFC8174'] },
    { id: 'FYI36', members: ['RFC4949'] },
    { id: 'STD6', members: ['RFC768'] },
    { id: 'STD97', members: ['RFC9110'] },
  ];
  const byId = ({ groups = [] }: Loaded) => [...groups].sort((a, b) => (a.id < b.id ? -1 : 1));

  it('are the BCP, STD, and FYI numbers with every RFC that names them', async () => {
    expect(byId(await fromJson())).toEqual(sets);
  });

  it('have their members by number, whatever the order of the index', async () => {
    expect(byId(await fromJson(REAL.toReversed()))).toEqual(sets);
  });

  it('are the same in the XML index, which also lists numbers without an RFC', async () => {
    expect(REAL_XML).toContain('<doc-id>BCP1</doc-id>');
    expect(byId(await fromXml())).toEqual(sets);
  });
});

describe('the XML index', () => {
  it('gives the same RFCs, with dates to the month and no group but a working group', async () => {
    const [json, xml] = await Promise.all([fromJson(), fromXml()]);
    const common = ({ entries }: Loaded) =>
      entries.slice(0, REAL.length).map(({ group, published, ...rest }) => rest);
    expect(common(xml)).toStrictEqual(common(json));
    const rows = xml.entries
      .slice(0, REAL.length)
      .map(({ id, group, published }) => [id, published, group]);
    expect(rows).toEqual([
      ['RFC8', '1969-05', undefined],
      ['RFC768', '1980-08', undefined],
      ['RFC795', '1981-09', undefined],
      // Printed as 1 April, a day that the JSON index doesn't tell from an unknown one.
      ['RFC1149', '1990-04', undefined],
      ['RFC1751', '1994-12', undefined],
      ['RFC2102', '1997-02', 'nimrod'],
      ['RFC2119', '1997-03', undefined],
      ['RFC2616', '1999-06', 'http'],
      ['RFC3114', '2002-05', 'smime'],
      ['RFC3277', '2002-04', 'isis'],
      ['RFC3514', '2003-04-01', undefined],
      ['RFC4949', '2007-08', undefined],
      ['RFC5996', '2010-09', 'ipsecme'],
      ['RFC8174', '2017-05', undefined],
      ['RFC8808', '2020-08', 'netmod'],
      ['RFC9110', '2022-06', 'httpbis'],
      ['RFC10107', '2026-12', undefined],
    ]);
  });

  it('has its character references read, and the title of an editor is not that of the RFC', async () => {
    const list = await fromXml();
    expect(REAL_XML).toContain('Internet applications &amp; protocols');
    expect(entry(list, 'RFC1751').abstract).toContain('Internet applications & protocols');
    expect(REAL_XML).toContain('<title>Editor</title>');
    expect(entry(list, 'RFC9110')).toMatchObject({
      title: 'HTTP Semantics',
      authors: ['R. Fielding', 'M. Nottingham', 'J. Reschke'],
    });
  });

  it('may write numbers with leading zeros', async () => {
    const page = xmlPage(
      FILLED_XML.replaceAll('<doc-id>RFC768</doc-id>', '<doc-id>RFC0768</doc-id>').replaceAll(
        '<doc-id>STD6</doc-id>',
        '<doc-id>STD0006</doc-id>',
      ),
    );
    const list = await fromXml(page);
    expect(entry(list, 'RFC768').keywords).toEqual(['UDP', 'STD6', 'STD 6']);
    expect(list.groups).toContainEqual({ id: 'STD6', members: ['RFC768'] });
  });

  it.each<[string, FakePage, string]>([
    [
      'was cut after a record',
      xmlPage(FILLED_XML.slice(0, FILLED_XML.lastIndexOf('</rfc-entry>') + 12)),
      'The XML index of the RFCs was cut off.',
    ],
    [
      'has an RFC without a title',
      xmlWith('<title>HTTP Semantics</title>', ''),
      'RFC9110 in the XML index has no title.',
    ],
    [
      'has an RFC without a year',
      xmlWith('<month>May</month>\n      <year>1969</year>', '<month>May</month>'),
      'RFC8 in the XML index has no date/year.',
    ],
    [
      'has a date that is none',
      xmlWith('<month>May</month>\n      <year>1969</year>', '<month>Mai</month><year>1969</year>'),
      'RFC8 in the XML index has the date "Mai 1969".',
    ],
    [
      'has another document among the RFCs',
      xmlWith('<doc-id>RFC7296</doc-id>', '<doc-id>IEN137</doc-id>'),
      '"IEN137" in the XML index is not an RFC.',
    ],
    [
      'has fewer than 9,000 RFCs',
      xmlPage(REAL_XML.replace('</rfc-index>', `${fillerXml(LEAST - 18)}</rfc-index>`)),
      'The RFC index came back with only 8999 RFCs.',
    ],
  ])('is refused when it %s', async (_, page, message) => {
    await expect(fromXml(page)).rejects.toMatchObject(refused(XML_URL, message));
  });
});

describe('which of the two is read', () => {
  const have: SourceStamp = { ...VALIDATORS, readAt: '2026-12-23T06:00:00.000Z' };
  const older: SourceStamp = { etag: '"0"', readAt: '2026-12-22T06:00:00.000Z' };
  const both = (json: FakePage) => fakeHosts({ [JSON_URL]: json, [XML_URL]: xmlPage() });

  it('is the JSON one alone, with the validators of the copy at hand', async () => {
    const { io, requests } = both(jsonPage(REAL));
    expect(await loadRfcIndex(have, io)).toEqual({
      state: 'unchanged',
      stamp: { ...VALIDATORS, readAt: READ_AT },
    });
    expect(requests).toEqual([
      { url: JSON_URL, ifNoneMatch: '"1a"', ifModifiedSince: 'Wed, 23 Dec 2026 09:00:00 GMT' },
    ]);
  });

  it('is the JSON one alone, with the validators it came with, when 9,000 RFCs are in it', async () => {
    const { io, requests } = both(jsonPage(REAL, 9000));
    const list = await loaded(loadRfcIndex(older, io));
    expect(list.entries).toHaveLength(9000);
    expect(list.stamp).toEqual({ ...VALIDATORS, readAt: READ_AT });
    expect(requests.map(({ url }) => url)).toEqual([JSON_URL]);
  });

  /** One of the real records with a field that it can't have. */
  const damaged = (field: Partial<IndexRecord>) =>
    jsonPage(REAL.map((record, i) => (i === 5 ? { ...record, ...field } : record)));
  it.each<[string, FakePage]>([
    ['can’t be reached', { fails: unreachable(JSON_URL) }],
    ['isn’t there', { status: 404 }],
    ['is an error page', { body: '<html><body>Bad gateway</body></html>' }],
    ['is cut short', { body: String(jsonPage(REAL).body).slice(0, -3) }],
    ['has another form', { body: '{"rfcs":[]}' }],
    ['has 8,999 RFCs', jsonPage(REAL, 8999)],
    ['has an RFC without a title', damaged({ title: ' ' })],
    ['has an RFC without a status', damaged({ status: { name: '' } })],
    ['has an RFC with a date that is none', damaged({ published: '1997-02-30' })],
    ['has an RFC without a number', damaged({ number: 0 })],
  ])('is the XML one when the other %s, and then without validators', async (_, json) => {
    const { io, requests } = both(json);
    const list = await loaded(loadRfcIndex(older, io));
    // The validators of one address say nothing about the other.
    expect(list.stamp).toStrictEqual({ readAt: READ_AT });
    expect(entry(list, 'RFC9110').published).toBe('2022-06');
    expect(requests).toEqual([{ url: JSON_URL, ifNoneMatch: '"0"' }, { url: XML_URL }]);
  });

  it('is neither when both fail, and the failure is the second one', async () => {
    const { io, requests } = fakeHosts({
      [JSON_URL]: { status: 503 },
      [XML_URL]: { status: 502 },
    });
    await expect(loadRfcIndex(undefined, io)).rejects.toMatchObject(refused(XML_URL));
    expect(requests).toHaveLength(2);
  });

  it('is not the XML one for a caller who has left', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const { io, requests } = fakeHosts(
      { [JSON_URL]: jsonPage(REAL), [XML_URL]: xmlPage() },
      AbortSignal.abort(reason),
    );
    await expect(loadRfcIndex(undefined, io)).rejects.toBe(reason);
    expect(requests).toHaveLength(1);
  });

  it('is not the XML one for a caller who leaves while the other fails', async () => {
    const caller = new AbortController();
    const failure = unreachable(JSON_URL);
    const { io, requests } = fakeHosts(
      {
        [JSON_URL]: {
          get fails() {
            caller.abort();
            return failure;
          },
        },
        [XML_URL]: xmlPage(),
      },
      caller.signal,
    );
    await expect(loadRfcIndex(undefined, io)).rejects.toBe(failure);
    expect(requests).toHaveLength(1);
  });

  it('is not the XML one for a mistake in the code', async () => {
    const mistake = new TypeError('No such thing.');
    const { io, requests } = both({ fails: mistake });
    await expect(loadRfcIndex(undefined, io)).rejects.toBe(mistake);
    expect(requests).toHaveLength(1);
  });
});

describe('the numbers that were never issued', () => {
  /** The excerpt has five of them. */
  const withNumbers = (total: number) =>
    REAL_XML.replace(
      '</rfc-index>',
      `${filler(total - 5)
        .map(
          ({ number }) =>
            `<rfc-not-issued-entry><doc-id>RFC${number}</doc-id></rfc-not-issued-entry>`,
        )
        .join('\n')}</rfc-index>`,
    );
  const load = (page: FakePage, have?: SourceStamp, signal?: AbortSignal) => {
    const { io, requests } = fakeHosts({ [XML_URL]: page }, signal);
    return { result: loadNeverIssued(have, io as SourceIo), requests };
  };

  it('are those that the XML index lists as such, and no RFC', async () => {
    const { result, requests } = load(xmlPage(withNumbers(150)));
    const { entries, neverIssued, stamp } = await loaded(result);
    expect(neverIssued).toHaveLength(150);
    expect(neverIssued?.slice(0, 5)).toEqual(['RFC14', 'RFC26', 'RFC853', 'RFC8648', 'RFC10000']);
    expect(entries).toEqual([]);
    expect(stamp).toEqual({ etag: '"2b"', readAt: READ_AT });
    expect(requests).toEqual([{ url: XML_URL }]);
  });

  it('are asked for with the validators of the copy at hand', async () => {
    const have = { etag: '"2b"', readAt: '2026-12-17T06:00:00.000Z' };
    const { result, requests } = load(xmlPage(withNumbers(150)), have);
    expect(await result).toEqual({ state: 'unchanged', stamp: { etag: '"2b"', readAt: READ_AT } });
    expect(requests).toEqual([{ url: XML_URL, ifNoneMatch: '"2b"' }]);
  });

  it.each<[string, FakePage, string?]>([
    [
      'fewer than 150',
      xmlPage(withNumbers(149)),
      'Only 149 RFC numbers were listed as never issued.',
    ],
    [
      'an index cut after a record',
      xmlPage(withNumbers(151).slice(0, -'</rfc-index>\n'.length)),
      'The XML index of the RFCs was cut off.',
    ],
    ['an empty body', {}, 'The XML index of the RFCs was cut off.'],
    ['an error page', { body: '<html></html>' }, 'The XML index of the RFCs was cut off.'],
    ['no page', { status: 404 }],
  ])('are not taken from %s', async (_, page, message) => {
    await expect(load(page).result).rejects.toMatchObject(refused(XML_URL, message));
  });

  it('are nothing to a caller who has left', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const { result } = load(xmlPage(withNumbers(150)), undefined, AbortSignal.abort(reason));
    await expect(result).rejects.toBe(reason);
  });
});
