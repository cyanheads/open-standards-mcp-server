/**
 * @fileoverview The source for RFCs: reading one from the RFC Editor's page, by either of the tools that made it, and refusing a page that is something else, another RFC, or not whole.
 * @module tests/services/sources/ietf-rfc
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { CatalogEntry, ParsedDocument } from '../../../src/domain/model.js';
import { ietfRfcAdapter } from '../../../src/services/sources/ietf-rfc.js';
import type { ListLoad, ReadRequest } from '../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureBytes, fixtureText } from '../../helpers/fixtures.js';
import {
  documentIds,
  documentWords,
  firstWords,
  pageIds,
  pageWords,
  wordsAt,
} from '../../helpers/page-words.js';

const addressOf = (number: number) => `https://www.rfc-editor.org/rfc/rfc${number}.html`;

/** The entry of an RFC as the catalog has it. */
function rfc(number: number, title: string, more: Partial<CatalogEntry> = {}): CatalogEntry {
  const url = addressOf(number);
  return {
    id: `RFC${number}`,
    body: 'ietf',
    aliases: [`RFC ${number}`, `rfc${number}`],
    title,
    published: '2017-05-18',
    url,
    textUrl: url,
    indexable: true,
    currency: {
      status: 'Informational',
      supersededBy: [],
      updatedBy: [],
      newerInSeries: [],
      checkedAt: READ_AT,
    },
    ...more,
  };
}

const TEXT_IN_RFCS = rfc(10107, 'Text in RFCs', { published: '2026-12-10' });
const UDP = rfc(768, 'User Datagram Protocol', { published: '1980-08' });
const KEY_WORDS = rfc(2119, 'Key words for use in RFCs to Indicate Requirement Levels', {
  published: '1997-03',
});

const { read: readRfc } = ietfRfcAdapter;
if (readRfc === undefined) throw new Error('The source reads no documents.');

/** Reads an RFC whose address has this page. */
const read = (entry: CatalogEntry, page: FakePage, more: Partial<ReadRequest> = {}) => {
  const { io, requests } = fakeHosts({ [entry.url]: page });
  return { result: readRfc({ entry, ...more }, io), requests };
};

async function documentOf(entry: CatalogEntry, page: FakePage): Promise<ParsedDocument> {
  const result = await read(entry, page).result;
  if (result.state !== 'read') throw new Error(`${entry.id} was not read: ${result.state}`);
  return result.document;
}

const refused = (entry: CatalogEntry, message?: string) => ({
  code: JsonRpcErrorCode.ServiceUnavailable,
  data: { reason: 'source_unavailable', url: entry.url },
  ...(message !== undefined && { message }),
});

describe('RFC 10107, made by xml2rfc', () => {
  const html = fixtureText('ietf/rfc10107.html');
  const page: FakePage = { body: html, contentType: 'text/html; charset=utf-8', etag: '"9c"' };
  const URL = addressOf(10107);

  it('is one version, whole, with what it says of its copyright', async () => {
    const { result, requests } = read(TEXT_IN_RFCS, page);
    const read10107 = await result;
    if (read10107.state !== 'read') throw new Error('Not read.');
    const { sections, ...rest } = read10107.document;
    expect(rest).toStrictEqual({
      entryId: 'RFC10107',
      version: '2026-12-10',
      isLatest: true,
      partial: false,
      stamp: { etag: '"9c"', readAt: READ_AT },
      copyright:
        'Copyright (c) 2026 IETF Trust and the persons identified as the document authors. All rights reserved.',
      legal:
        "Copyright (c) 2026 IETF Trust and the persons identified as the document authors. All rights reserved.\n\nThis document is subject to BCP 78 and the IETF Trust's Legal Provisions Relating to IETF Documents (https://trustee.ietf.org/license-info) in effect on the date of publication of this document. Please review these documents carefully, as they describe your rights and restrictions with respect to this document.",
    });
    expect(requests).toEqual([{ url: URL }]);
  });

  it('has these sections', async () => {
    const { sections } = await documentOf(TEXT_IN_RFCS, page);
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
      ['front', none, 'Text in RFCs', 1, none, 'front'],
      ['abstract', none, 'Abstract', 1, none, 'body'],
      ['status-of-this-memo', none, 'Status of This Memo', 1, none, 'boilerplate'],
      ['copyright-notice', none, 'Copyright Notice', 1, none, 'boilerplate'],
      ['table-of-contents', none, 'Table of Contents', 1, none, 'toc'],
      ['1', '1', 'Introduction', 1, none, 'body'],
      ['1.1', '1.1', 'Terminology', 2, '1', 'body'],
      ['2', '2', 'Basic Requirements for Text in RFCs', 1, none, 'body'],
      ['3', '3', 'Policy for Text in RFCs', 1, none, 'body'],
      ['3.1', '3.1', 'Names', 2, '3', 'body'],
      ['3.2', '3.2', 'Examples', 2, '3', 'body'],
      ['4', '4', 'RFC Publication Language', 1, none, 'body'],
      ['5', '5', 'RFC Publication Encoding', 1, none, 'body'],
      ['6', '6', 'IANA Considerations', 1, none, 'body'],
      ['7', '7', 'Security Considerations', 1, none, 'body'],
      ['8', '8', 'References', 1, none, 'references'],
      ['8.1', '8.1', 'Normative References', 2, '8', 'references'],
      ['8.2', '8.2', 'Informative References', 2, '8', 'references'],
      ['A', none, 'Acknowledgements', 1, none, 'acknowledgements'],
      ['B', none, "Author's Address", 1, none, 'boilerplate'],
    ]);
    expect(sections.filter(({ informative }) => informative)).toEqual([]);
  });

  it('has as many blocks of each kind as docs/sources/web.md counted', async () => {
    const { sections } = await documentOf(TEXT_IN_RFCS, page);
    const kinds = sections.flatMap(({ blocks }) => blocks.map(({ kind }) => kind)).sort();
    const count = (kind: string) => kinds.filter((each) => each === kind).length;
    expect(kinds).toHaveLength(67);
    expect([count('paragraph'), count('list_item'), count('definition')]).toEqual([34, 18, 15]);
  });

  it('has every word of the page, in order, but for its title and running heads', async () => {
    const { sections } = await documentOf(TEXT_IN_RFCS, page);
    const words = pageWords(html, [
      /<table class="ears">[\s\S]*?<\/table>/g,
      /<h1 id="rfcnum">.*?<\/h1>/g,
      /<h1 id="title">.*?<\/h1>/g,
    ]);
    expect(words.length).toBeGreaterThan(1200);
    expect(documentWords(sections)).toEqual(words);
  });

  it('has addresses that lead to its sections and blocks', async () => {
    const { sections } = await documentOf(TEXT_IN_RFCS, page);
    let checked = 0;
    for (const { anchor, blocks, heading, number = '', url } of sections) {
      expect(url).toBe(anchor === undefined ? URL : `${URL}#${anchor}`);
      if (anchor !== undefined) {
        const words = firstWords(`${number} ${heading}`, 12);
        expect(wordsAt(html, anchor, words.length)).toEqual(words);
      }
      for (const block of blocks) {
        if (block.anchor === undefined) continue;
        checked++;
        const words = firstWords(block.text, 3);
        expect(wordsAt(html, block.anchor, words.length)).toEqual(words);
      }
    }
    expect(checked).toBeGreaterThan(40);
    const found = new Set(documentIds(sections));
    expect(pageIds(html).filter((id) => !found.has(id))).toEqual([]);
  });
});

describe('an RFC of printed pages', () => {
  it('has its title from the page, and links to the page that a section starts on', async () => {
    const html = fixtureText('ietf/rfc768.html');
    const { sections, ...rest } = await documentOf(UDP, { body: html });
    expect(rest).toStrictEqual({
      entryId: 'RFC768',
      version: '1980-08',
      isLatest: true,
      partial: false,
      stamp: { readAt: READ_AT },
    });
    const URL = addressOf(768);
    expect(sections.map(({ heading, id, role, url }) => [id, heading, role, url])).toEqual([
      ['front', 'User Datagram Protocol', 'front', URL],
      ['introduction', 'Introduction', 'body', URL],
      ['format', 'Format', 'body', URL],
      ['fields', 'Fields', 'body', URL],
      ['user-interface', 'User Interface', 'body', `${URL}#page-2`],
      ['ip-interface', 'IP Interface', 'body', `${URL}#page-3`],
      ['protocol-application', 'Protocol Application', 'body', `${URL}#page-3`],
      ['protocol-number', 'Protocol Number', 'body', `${URL}#page-3`],
      ['references', 'References', 'references', `${URL}#page-3`],
    ]);
    expect(pageIds(html)).toEqual(expect.arrayContaining(['page-2', 'page-3']));
  });

  it('says how its keywords are to be read', async () => {
    const { convention, sections } = await documentOf(KEY_WORDS, {
      body: fixtureText('ietf/rfc2119.html'),
    });
    expect(convention).toMatchObject({ caseRule: 'upper', url: addressOf(2119) });
    expect(convention?.quote).toMatch(
      /^The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", .* are to be interpreted as described in RFC 2119\.\n/,
    );
    expect(sections.map(({ heading, id, url }) => [id, heading, url]).slice(3, 6)).toEqual([
      ['1', 'MUST', `${addressOf(2119)}#section-1`],
      ['2', 'MUST NOT', `${addressOf(2119)}#section-2`],
      ['3', 'SHOULD', `${addressOf(2119)}#section-3`],
    ]);
  });

  it('that prints no title has the one in the catalog', async () => {
    const { sections } = await documentOf(rfc(640, 'Revised FTP reply codes'), {
      body: fixtureText('ietf/rfc640.html'),
    });
    expect(sections.map(({ heading, id, role }) => [id, heading, role])).toEqual([
      ['front', 'Revised FTP reply codes', 'body'],
    ]);
  });

  it('is read in the charset that the host names', async () => {
    const [before, after] = fixtureText('ietf/rfc2119.html').split('S. Bradner');
    const text = new TextEncoder();
    const body = Uint8Array.from([
      ...text.encode(`${before}Pawe`),
      // An "ł" in ISO 8859-2, and a "³" in the charset taken when nobody names one.
      0xb3,
      ...text.encode(after),
    ]);
    const contentType = 'text/html; charset=ISO-8859-2';
    const { sections } = await documentOf(KEY_WORDS, { body, contentType });
    expect(sections[0]?.blocks[0]?.text).toContain('Paweł');
  });
});

describe('what stands for a text', () => {
  it('is nothing for an RFC that exists as a scan alone, and nobody is asked', async () => {
    const { textUrl, ...scan } = rfc(8, 'ARPA Network Functional Specifications');
    const { result, requests } = read(scan, {});
    expect(await result).toEqual({ state: 'unreadable', why: 'no_text' });
    expect(requests).toEqual([]);
  });

  it('is a broken link when the page isn’t there', async () => {
    const { result, requests } = read(UDP, { status: 404, body: '404 - Not found' });
    expect(await result).toEqual({ state: 'unreadable', why: 'broken_link' });
    expect(requests).toEqual([{ url: UDP.url }]);
  });

  it('is the stored copy while the page is the same', async () => {
    const page = { body: fixtureBytes('ietf/rfc768.html'), etag: '"9c"' };
    const have = { etag: '"9c"', readAt: '2026-11-01T00:00:00.000Z' };
    const { result, requests } = read(UDP, page, { have });
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([{ url: UDP.url, ifNoneMatch: '"9c"' }]);
    const changed = await read(UDP, page, { have: { ...have, etag: '"9b"' } }).result;
    expect(changed).toMatchObject({ state: 'read', document: { stamp: { etag: '"9c"' } } });
  });
});

describe('the number that a page gives itself', () => {
  /** An old page with these first lines. */
  const opening = (text: string): FakePage => ({ body: `<pre>${text}\n\nText.\n</pre>\n` });
  const RFC_8174 =
    'Internet Engineering Task Force (IETF)                          B. Leiba\nRequest for Comments: 8174                           Huawei Technologies\nBCP: 14                                                         May 2017\nUpdates: <a href="./rfc2119">2119</a>\nCategory: Best Current Practice\nISSN: 2070-1721\n\n\n       <span class="h1">Ambiguity of Uppercase vs Lowercase in <a href="./rfc2119">RFC 2119</a> Key Words</span>';

  it.each<[string, number, FakePage]>([
    ['Request for Commments: 2348', 2348, { body: fixtureText('ietf/rfc2348.html') }],
    ['NWG/RFC# 640', 640, { body: fixtureText('ietf/rfc640.html') }],
    ['RFC:  791', 791, { body: fixtureText('ietf/rfc791.html') }],
    ['RFC 768', 768, { body: fixtureText('ietf/rfc768.html') }],
    ['Request for Comments: 987, above RFC 822', 987, { body: fixtureText('ietf/rfc987.html') }],
    ['Request for Comments: 8174, above RFC 2119', 8174, opening(RFC_8174)],
    [
      'Request for Comments: 614, beside RFC #607',
      614,
      opening(
        'Network Working Group                                   K. Pogran (MIT-Multics)\nRequest for Comments: 614                                   N. Neigus (BBN-NET)\nNIC #21530                                                             Jan 1974\nReferences: RFC #607, RFC #542',
      ),
    ],
    [
      'Request for Comments: RFC 1006, above "Request for Comments 983"',
      1006,
      opening(
        'Network Working Group                    Marshall T. Rose, Dwight E. Cass\nRequest for Comments: <a href="./rfc1006">RFC 1006</a>    Northrop Research and Technology Center\nObsoletes: RFC <a href="./rfc983">983</a>                                               May 1987\n\nStatus of this Memo\n\n   This memo specifies version 3 of the protocol and supersedes\n   [<a href="./rfc983">RFC983</a>].  Changes between the protocol as described in Request for\n   Comments 983 and this memo are minor.',
      ),
    ],
    ...(
      [
        ['Network Working Group\nRequest for Comments: #236\nObsoletes: 229', 236],
        ['NETWORK WORKING GROUP\nREQUEST  COMMENTS #297\nNIC #8485', 297],
        ['NIC#:    11796\nRFC#:    396\nUpdates:  RFC 474', 396],
        ["RFC-29\n\nThis is in response to Bill English's Request for Comments:  28.", 29],
        ['Internet Engineering Task Force (IETF)\nRequest for Comments: 6212', 6312],
        ['AUGUST, 1974\n\n      A TITLE of NEW-PROTOCOL SERVERS', 701],
      ] as const
    ).map(([text, number]): [string, number, FakePage] => [text, number, opening(text)]),
    ['RFC-28', 28, { body: '<pre>RFC-28\n\nText.\n<span class="h2">R. Stoughton</pre></span>\n' }],
    // Nothing in it says which of the two it is.
    [
      'RFC 354 and RFC 385',
      385,
      opening('Comments on the File Transfer Protocol (RFC 354)\nRFC 385'),
    ],
  ])('is found in "%s"', async (_, number, page) => {
    expect((await documentOf(rfc(number, 'A title'), page)).entryId).toBe(`RFC${number}`);
  });

  it.each<[string, CatalogEntry, FakePage, string]>([
    [
      'a new one',
      TEXT_IN_RFCS,
      { body: fixtureText('ietf/rfc9110.html') },
      'The page for RFC10107 holds RFC 9110.',
    ],
    [
      'an old one in place of a new one',
      TEXT_IN_RFCS,
      { body: fixtureText('ietf/rfc2119.html') },
      'The page for RFC10107 holds RFC 2119.',
    ],
    [
      'an old one that only calls itself RFC 768',
      KEY_WORDS,
      { body: fixtureText('ietf/rfc768.html') },
      'The page for RFC2119 holds RFC 768.',
    ],
    [
      'one that mentions the one asked for',
      KEY_WORDS,
      opening(RFC_8174),
      'The page for RFC2119 holds RFC 8174.',
    ],
  ])('refuses another RFC: %s', async (_, entry, page, message) => {
    await expect(read(entry, page).result).rejects.toMatchObject(refused(entry, message));
  });
});

it('has no text where the page only names other forms', async () => {
  const body =
    '<pre>This RFC is available in .PS and .PDF format.\n\nPickens    [Page 1]\n</pre>\n';
  expect(await read(rfc(570, 'Experimental input mapping'), { body }).result).toEqual({
    state: 'unreadable',
    why: 'no_text',
  });
});

describe('a page that is not to be believed', () => {
  it.each<[string, FakePage]>([
    ['an empty body', {}],
    ['the words of a missing page, with status 200', { body: '404 - Not found' }],
    ['an error page with status 200', { body: fixtureText('ietf/archive-404.html') }],
  ])('is %s', async (_, page) => {
    for (const entry of [TEXT_IN_RFCS, KEY_WORDS]) {
      await expect(read(entry, page).result).rejects.toMatchObject(refused(entry));
    }
  });

  it.each<[string, string]>([
    ['printed', '<pre>Service temporarily unavailable\n\nTry again later.\n</pre>\n'],
    [
      'made by xml2rfc',
      '<html><head><title>Oops</title><meta name="generator" content="xml2rfc 3.35.0"></head><body><h1 id="title">Oops</h1><section id="section-1"><h2>1. Oops</h2><p>RFC 10107, RFC 2119</p></section></body></html>',
    ],
  ])('is one %s that gives itself no number', async (_, body) => {
    for (const entry of [TEXT_IN_RFCS, KEY_WORDS]) {
      await expect(read(entry, { body }).result).rejects.toMatchObject(
        refused(entry, `The page for ${entry.id} is not that RFC.`),
      );
    }
  });

  it.each<[string, CatalogEntry, string, number]>([
    ['in a section', TEXT_IN_RFCS, 'ietf/rfc10107.html', 20_000],
    ['before its last tags', TEXT_IN_RFCS, 'ietf/rfc10107.html', -20],
    ['in a printed page', UDP, 'ietf/rfc768.html', 4000],
    ['before its last tag', UDP, 'ietf/rfc768.html', -10],
  ])('is one that was cut off %s', async (_, entry, file, end) => {
    const body = fixtureText(file).slice(0, end);
    await expect(read(entry, { body }).result).rejects.toMatchObject(
      refused(entry, `The page of ${entry.id} was cut off.`),
    );
  });

  it('is what a host that fails has', async () => {
    const pages: FakePage[] = [{ status: 500 }, { fails: unreachable(UDP.url) }];
    for (const page of pages) {
      await expect(read(UDP, page).result).rejects.toMatchObject(refused(UDP));
    }
  });

  it('is not what a caller who left is told', async () => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const { io } = fakeHosts({ [UDP.url]: {} }, AbortSignal.abort(reason));
    await expect(readRfc({ entry: UDP }, io)).rejects.toBe(reason);
  });

  it('is not the trouble when the catalog has no date for an RFC', async () => {
    const { published, ...undated } = UDP;
    const { result, requests } = read(undated, { body: fixtureText('ietf/rfc768.html') });
    await expect(result).rejects.toThrow(new Error('RFC768 has no date in the catalog.'));
    expect(requests).toEqual([]);
  });
});

describe('the lists', () => {
  const JSON_URL = 'https://www.rfc-editor.org/api/v1/rfc-index.json';
  const XML_URL = 'https://www.rfc-editor.org/rfc-index.xml';
  const ERRATA_URL = 'https://www.rfc-editor.org/api/v1/errata.json';
  const have = { etag: '"1"', readAt: '2026-12-23T00:00:00.000Z' };
  const same = { etag: '"1"' };

  it('are each read from their own address, with the stamp of the copy at hand', async () => {
    const pages = { [JSON_URL]: same, [XML_URL]: same, [ERRATA_URL]: same };
    const asked = await Promise.all(
      ietfRfcAdapter.lists.map(async ({ id }) => {
        const { io, requests } = fakeHosts(pages);
        const load: ListLoad = await ietfRfcAdapter.loadList(id, have, io);
        return [id, load.state, requests];
      }),
    );
    expect(asked).toEqual([
      ['ietf-rfc', 'unchanged', [{ url: JSON_URL, ifNoneMatch: '"1"' }]],
      ['ietf-errata', 'unchanged', [{ url: ERRATA_URL, ifNoneMatch: '"1"' }]],
      ['ietf-never-issued', 'unchanged', [{ url: XML_URL, ifNoneMatch: '"1"' }]],
    ]);
  });

  it('take every id that an RFC, a set of them, or an unissued number can have, and no draft', () => {
    const holders = (id: string) =>
      ietfRfcAdapter.lists.filter(({ ids }) => ids?.test(id)).map((list) => list.id);
    expect(holders('RFC10107')).toEqual(['ietf-rfc', 'ietf-never-issued']);
    expect(holders('rfc26')).toEqual(['ietf-rfc', 'ietf-never-issued']);
    for (const set of ['BCP14', 'STD97', 'FYI36']) expect(holders(set)).toEqual(['ietf-rfc']);
    for (const other of ['draft-ietf-tls-rfc4346-bis', 'RFC', 'WCAG22']) {
      expect(holders(other)).toEqual([]);
    }
  });

  it('are no others', async () => {
    const { io, requests } = fakeHosts({});
    await expect(ietfRfcAdapter.loadList('ietf-draft', undefined, io)).rejects.toThrow(
      new Error('The RFC source has no list "ietf-draft".'),
    );
    expect(requests).toEqual([]);
  });
});
