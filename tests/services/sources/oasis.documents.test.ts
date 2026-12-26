/**
 * @fileoverview What the OASIS source does with the page or the file of a document: which address it asks for, what it takes for the document, and what it refuses. DITA's sets of pages and SAML have tests of their own.
 * @module tests/services/sources/oasis.documents
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeAll, describe, expect, it } from 'vitest';
import type {
  Block,
  CatalogEntry,
  DocumentVersion,
  ParsedDocument,
  ParsedSection,
} from '../../../src/domain/model.js';
import { oasisAdapter } from '../../../src/services/sources/oasis.js';
import type { ReadRequest } from '../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureBytes, fixtureJson, fixtureText } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { replaced } from '../../helpers/nist-site.js';
import { allRows, LIST_URL, listPage } from '../../helpers/oasis-list.js';
import { documentWords, pageWords } from '../../helpers/page-words.js';
import { brief } from '../../helpers/pdf-pages.js';

const DOCS = 'https://docs.oasis-open.org';
const MQTT = `${DOCS}/mqtt/mqtt/v3.1.1/errata01/os/mqtt-v3.1.1-errata01-os-complete.html`;
const MQTT_OS = `${DOCS}/mqtt/mqtt/v3.1.1/os/mqtt-v3.1.1-os.html`;
const DOCBOOK = `${DOCS}/docbook/specs/docbook-4.5-spec.html`;
const SOA_RM = `${DOCS}/soa-rm/v1.0/soa-rm.html`;
const DITA = `${DOCS}/dita/v1.0/dita-v1.0-spec-os-ArchitecturalSpecification.pdf`;
const X509 = `${DOCS}/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0.pdf`;
const WEBCGM = `${DOCS}/webcgm/v2.1/os/webcgm-v2.1.pdf`;
const WEBCGM_CS02 = `${DOCS}/webcgm/v2.1/cs02/webcgm-v2.1.pdf`;

const MODIFIED = 'Sun, 05 Apr 2026 13:50:04 GMT';

/** OASIS sends no charset and no `ETag`. */
const html = (body: Uint8Array | string): FakePage => ({
  body,
  contentType: 'text/html',
  lastModified: MODIFIED,
});
const pdf = (name: string): FakePage => ({
  body: fixtureBytes(`oasis/pages/${name}.pdf`),
  contentType: 'application/pdf',
  lastModified: MODIFIED,
});

/** A page in Windows-1252, as text that `fromWord()` turns back into the same bytes. */
const wordPage = (name: string) =>
  Buffer.from(fixtureBytes(`oasis/pages/${name}.html`)).toString('latin1');
const fromWord = (text: string) => html(new Uint8Array(Buffer.from(text, 'latin1')));
const mqttPage = () => fromWord(wordPage('mqtt-v3.1.1-errata01'));

/** What the server answers for a folder, by its path. */
const FOLDERS = fixtureJson('oasis/list/folders.json') as Readonly<Record<string, string>>;

let entries: ReadonlyMap<string, CatalogEntry>;
beforeAll(async () => {
  const rows = fixtureText('oasis/pages/rows.html').split(/(?<=<\/details>\n)\n/);
  const { io } = fakeHosts({ [LIST_URL]: listPage([...allRows(), ...rows]) });
  entries = catalogEntries(listedIn(await oasisAdapter.loadList('oasis', undefined, io)));
});

type Wanted = Omit<ReadRequest, 'entry'> & { entry?: CatalogEntry };

/** Reads a document, with what was asked for. */
async function read(id: string, pages: Record<string, FakePage>, wanted: Wanted = {}) {
  const { io, requests } = fakeHosts(pages);
  const result = await oasisAdapter.read?.({ entry: entryIn(entries, id), ...wanted }, io);
  return { requests, result };
}

async function documentOf(
  id: string,
  pages: Record<string, FakePage>,
  wanted?: Wanted,
): Promise<ParsedDocument> {
  const { result } = await read(id, pages, wanted);
  if (result?.state !== 'read') throw new Error(`${id} was not read: ${JSON.stringify(result)}`);
  return result.document;
}

const stage = (version: string, textUrl?: string): DocumentVersion => ({
  version,
  isLatest: false,
  url: textUrl ?? DOCS,
  ...(textUrl !== undefined && { textUrl }),
});

const broken = (url: string, message?: string) => ({
  code: JsonRpcErrorCode.ServiceUnavailable,
  data: { reason: 'source_unavailable', url },
  ...(message !== undefined && { message }),
});

const sectionAt = ({ sections }: ParsedDocument, id: string): ParsedSection => {
  const section = sections.find((each) => each.id === id);
  if (section === undefined) throw new Error(`The document has no ${id}.`);
  return section;
};

const blockRow = ({ depth, headerRows, kind, text }: Block) => [
  kind,
  ...(depth === undefined ? [] : [depth]),
  ...(headerRows === undefined ? [] : [headerRows]),
  brief(text),
];

describe('a page', () => {
  it('gives the document at the address of the list', async () => {
    const { requests, result } = await read('MQTT-3.1.1', { [MQTT]: mqttPage() });
    expect(requests).toStrictEqual([{ url: MQTT }]);
    expect(result).toStrictEqual({
      state: 'read',
      document: {
        entryId: 'MQTT-3.1.1',
        version: 'errata01',
        isLatest: true,
        partial: false,
        sections: expect.any(Array),
        stamp: { lastModified: MODIFIED, readAt: READ_AT },
        // The list has the date of the standard, which is 29 October 2014.
        statusText: 'OASIS Standard incorporating Approved Errata 01, 10 December 2015',
        copyright: 'Copyright © OASIS Open 2015. All Rights Reserved.',
        legal: expect.stringMatching(
          /^Copyright © OASIS Open 2015\. All Rights Reserved\.\n\nAll capitalized terms .* OASIS website\.\n\nThis document and translations .* languages other than English\.$/,
        ),
        convention: {
          quote:
            'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this specification are to be interpreted as described in IETF RFC 2119 [RFC2119].',
          url: `${MQTT}#_Toc353481298`,
          caseRule: 'upper',
        },
      },
    });
  });

  it('gives its sections by the numbers they have, linked at their first anchor', async () => {
    const { sections } = await documentOf('MQTT-3.1.1', { [MQTT]: mqttPage() });
    expect(
      sections.map(({ blocks, heading, id, level, number, parent, role, url }) => [
        id,
        number,
        heading,
        level,
        parent,
        role,
        url.replace(MQTT, ''),
        blocks.length,
      ]),
    ).toStrictEqual([
      ['front', undefined, 'MQTT Version 3.1.1 Plus Errata 01', 1, undefined, 'front', '', 22],
      ['notices', undefined, 'Notices', 1, undefined, 'boilerplate', '', 3],
      ['table-of-contents', undefined, 'Table of Contents', 1, undefined, 'toc', '', 8],
      [
        'table-of-figures-and-tables',
        undefined,
        'Table of Figures and Tables',
        1,
        undefined,
        'toc',
        '',
        2,
      ],
      ['1', '1', 'Introduction', 1, undefined, 'body', '#_Toc442180821', 0],
      ['1.1', '1.1', 'Organization of MQTT', 2, '1', 'body', '#_Toc304802776', 8],
      ['1.2', '1.2', 'Terminology', 2, '1', 'body', '#_Toc353481298', 21],
      ['1.5', '1.5', 'Data representations', 2, '1', 'body', '#_Toc442180826', 0],
      ['1.5.1', '1.5.1', 'Bits', 3, '1.5', 'body', '#_Toc442180827', 1],
      ['1.5.2', '1.5.2', 'Integer data values', 3, '1.5', 'body', '#_Toc442180828', 1],
      ['1.5.3', '1.5.3', 'UTF-8 encoded strings', 3, '1.5', 'body', '#_Toc442180829', 7],
      ['1.5.3.1', '1.5.3.1', 'Non normative example', 4, '1.5.3', 'body', '#_Toc385349201', 1],
      ['1.6', '1.6', 'Editing conventions', 2, '1', 'body', '#_Toc442180830', 1],
    ]);
  });

  it('gives lists, terms, tables, and numbered requirements as the page has them', async () => {
    const document = await documentOf('MQTT-3.1.1', { [MQTT]: mqttPage() });
    expect(sectionAt(document, 'front').blocks.slice(-5).map(blockRow)).toStrictEqual([
      ['paragraph', 'The protocol runs over TCP/IP, or … connections. Its features include:'],
      ['list_item', 1, 'Three qualities of service for message delivery:'],
      ['list_item', 2, '"At most once", where messages are … be published soon after.'],
      ['list_item', 2, '"At least once", where messages are … but duplicates can occur.'],
      [
        'list_item',
        2,
        '"Exactly once", where message are assured … incorrect charges being applied.',
      ],
    ]);
    expect(sectionAt(document, '1.2').blocks.slice(1, 6).map(blockRow)).toStrictEqual([
      ['definition', 'Network Connection\nA construct provided by the … being used by MQTT.'],
      ['list_item', 1, 'It connects the Client to the Server.'],
      ['list_item', 1, 'It provides the means to send … bytes in both directions.'],
      ['paragraph', 'For examples see Section 4.2.'],
      ['definition', 'Application Message\nThe data carried by the … and a Topic Name.'],
    ]);
    expect(sectionAt(document, '1.2').blocks.flatMap(({ terms = [] }) => terms)).toStrictEqual([
      'Network Connection',
      'Application Message',
      'Client',
      'Server',
      'Subscription',
      'Topic Name',
      'Topic Filter',
      'Session',
      'MQTT Control Packet',
    ]);
    const strings = sectionAt(document, '1.5.3').blocks;
    expect(strings[4]).toStrictEqual({
      kind: 'table',
      headerRows: 1,
      mergedCells: [
        { row: 2, column: 2, rows: 1, columns: 8 },
        { row: 3, column: 2, rows: 1, columns: 8 },
        { row: 4, column: 2, rows: 1, columns: 8 },
      ],
      text: [
        'Bit\t7\t6\t5\t4\t3\t2\t1\t0',
        `byte 1\tString length MSB${'\t'.repeat(7)}`,
        `byte 2\tString length LSB${'\t'.repeat(7)}`,
        `byte 3 ….\tUTF-8 Encoded Character Data, if length > 0.${'\t'.repeat(7)}`,
      ].join('\n'),
    });
    expect(
      strings.flatMap(({ requirements = [] }) =>
        requirements.map(({ id, text }) => [id, brief(text)]),
      ),
    ).toStrictEqual([
      ['MQTT-1.5.3-1', 'The character data in a UTF-8 … close the Network Connection'],
      ['MQTT-1.5.3-2', 'A UTF-8 encoded string MUST NOT … close the Network Connection'],
      ['MQTT-1.5.3-3', 'A UTF-8 encoded sequence 0xEF 0xBB … by a packet receiver'],
    ]);
  });

  it.each([
    [
      'MQTT-3.1.1',
      MQTT,
      'mqtt-v3.1.1-errata01',
      'windows-1252',
      // Word hides the page numbers of its contents.
      [/<p class=MsoTitle>.*?<\/p>/g, /<span\s+style='[^']*display:none'>[^<]*<\/span>/g],
    ],
    // What Word puts in comments, a browser doesn't show. The title page prints the title above its first heading.
    ['SOA-RM-1.0', SOA_RM, 'soa-rm', 'windows-1252', [/<p class=MsoTitle>.*?<\/p>/g]],
    ['DOCBOOK-4.5-SPEC', DOCBOOK, 'docbook-4.5-spec', 'utf-8', [/<h1 class="title">.*?<\/h1>/g]],
  ])('keeps every word of %s', async (id, url, name, charset, leftOut) => {
    const body = fixtureBytes(`oasis/pages/${name}.html`);
    const printed = new TextDecoder(charset).decode(body);
    const { sections } = await documentOf(id, { [url]: html(body) });
    expect(documentWords(sections)).toStrictEqual(pageWords(printed, leftOut));
  });

  it('is decoded by the charset that it declares', async () => {
    const body = fixtureBytes('oasis/pages/mqtt-v3.1.1-os.html');
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(body)).toThrow(TypeError);
    const { copyright } = await documentOf(
      'MQTT-3.1.1',
      { [MQTT_OS]: html(body) },
      { version: stage('os', MQTT_OS) },
    );
    expect(copyright).toBe('Copyright © OASIS Open 2014. All Rights Reserved.');
  });

  it('is not sent again while the stored copy still stands', async () => {
    const have = { lastModified: MODIFIED, readAt: '2026-12-17T06:00:00.000Z' };
    const { requests, result } = await read('MQTT-3.1.1', { [MQTT]: mqttPage() }, { have });
    expect(result).toStrictEqual({ state: 'unchanged' });
    expect(requests).toStrictEqual([{ url: MQTT, ifModifiedSince: MODIFIED }]);
    const { stamp } = await documentOf(
      'MQTT-3.1.1',
      { [MQTT]: mqttPage() },
      { have: { ...have, lastModified: 'Sat, 04 Apr 2026 13:50:04 GMT' } },
    );
    expect(stamp).toStrictEqual({ lastModified: MODIFIED, readAt: READ_AT });
  });
});

describe('the status line', () => {
  it('is the status alone when the title page has no date', async () => {
    const page = replaced(
      wordPage('mqtt-v3.1.1-errata01'),
      '<p class=MsoSubtitle>10 December 2015</p>',
      '',
    );
    const { statusText } = await documentOf('MQTT-3.1.1', { [MQTT]: fromWord(page) });
    expect(statusText).toBe('OASIS Standard incorporating Approved Errata 01');
  });

  it('takes no date from further down than the title page’s first lines', async () => {
    const date = '<p class=MsoSubtitle>10 December 2015</p>';
    const line = '<p class=MsoNormal>Text</p>';
    const at = async (count: number) => {
      const page = replaced(wordPage('mqtt-v3.1.1-errata01'), date, line.repeat(count) + date);
      return (await documentOf('MQTT-3.1.1', { [MQTT]: fromWord(page) })).statusText;
    };
    const status = 'OASIS Standard incorporating Approved Errata 01';
    expect(await at(9)).toBe(`${status}, 10 December 2015`);
    expect(await at(10)).toBe(status);
  });

  it('isn’t a sentence that begins with the status', async () => {
    const page = replaced(
      wordPage('mqtt-v3.1.1-errata01'),
      '<p class=MsoSubtitle>10 December 2015</p>',
      '<p class=MsoNormal>OASIS Standard incorporating Approved Errata 01, the text in force.</p>',
    );
    const { statusText } = await documentOf('MQTT-3.1.1', { [MQTT]: fromWord(page) });
    expect(statusText).toBe('OASIS Standard incorporating Approved Errata 01');
  });

  // On one line with the status, or on the next.
  it('has the date that the title page prints beside the status', async () => {
    const { statusText } = await documentOf('SOA-RM-1.0', {
      [SOA_RM]: html(fixtureBytes('oasis/pages/soa-rm.html')),
    });
    expect(statusText).toBe('OASIS Standard, 12 October 2006');
  });

  // It says that its key words "are not capitalized in this document", so lowercase ones count.
  it('doesn’t keep DocBook’s lowercase key words from counting', async () => {
    const { convention } = await documentOf('DOCBOOK-4.5-SPEC', {
      [DOCBOOK]: html(fixtureBytes('oasis/pages/docbook-4.5-spec.html')),
    });
    expect(convention?.quote).toContain('these words are not capitalized in this document');
    expect(convention?.caseRule).toBe('any');
  });
});

describe('another stage', () => {
  const pages = () => ({ [MQTT_OS]: html(fixtureBytes('oasis/pages/mqtt-v3.1.1-os.html')) });

  it('is read at its own address, and has its own status', async () => {
    const { requests, result } = await read('MQTT-3.1.1', pages(), {
      version: stage('os', MQTT_OS),
    });
    expect(requests).toStrictEqual([{ url: MQTT_OS }]);
    expect(result).toMatchObject({
      state: 'read',
      document: {
        entryId: 'MQTT-3.1.1',
        version: 'os',
        isLatest: false,
        statusText: 'OASIS Standard, 29 October 2014',
      },
    });
  });

  it('is looked for beside the text of the list when the version has no address', async () => {
    const document = await documentOf('MQTT-3.1.1', pages(), { version: stage('os') });
    expect(document.version).toBe('os');
    expect(sectionAt(document, '1.5.1').url).toBe(`${MQTT_OS}#_Toc398718014`);
  });

  it.each([
    ['MQTT-5.0', 'cs01', '/mqtt/mqtt/v5.0/cs01/mqtt-v5.0-cs01.html'],
    ['MQTT-3.1.1', 'cos02', '/mqtt/mqtt/v3.1.1/cos02/mqtt-v3.1.1-cos02.html'],
    [
      'ODATA-4.0-PART1-PROTOCOL',
      'errata02',
      '/odata/odata/v4.0/errata02/os/complete/part1-protocol/odata-v4.0-errata02-os-part1-protocol-complete.html',
    ],
    [
      'ODATA-4.0-PART1-PROTOCOL',
      'os',
      '/odata/odata/v4.0/os/part1-protocol/odata-v4.0-os-part1-protocol.html',
    ],
    ['WEBCGM-2.1', 'cs01', '/webcgm/v2.1/cs01/webcgm-v2.1.pdf'],
  ])('of %s that OASIS doesn’t have, %s, is no version', async (id, version, path) => {
    const { requests, result } = await read(
      id,
      { [DOCS + path]: { status: 404 } },
      { version: stage(version) },
    );
    expect(result).toStrictEqual({ state: 'no_such_version' });
    expect(requests.map(({ url }) => url)).toStrictEqual([DOCS + path]);
  });

  it('is asked for by the name that its folder gave', async () => {
    const url = `${DOCS}/ws-sx/ws-trust/v1.4/os/ws-trust-1.4-spec-os.html`;
    const missing = { [url]: { status: 404 } };
    const { requests } = await read('WS-TRUST-1.4', missing, { version: stage('os', url) });
    expect(requests).toStrictEqual([{ url }]);
  });

  it('is no version of a document whose address names no stage', async () => {
    const { requests, result } = await read('SOA-RM-1.0', {}, { version: stage('cs01') });
    expect(result).toStrictEqual({ state: 'no_such_version' });
    expect(requests).toStrictEqual([]);
  });

  it('is not the latest one, which is read at the address of the list', async () => {
    const version = { ...stage('errata01', MQTT_OS), isLatest: true };
    const { document } = {
      document: await documentOf('MQTT-3.1.1', { [MQTT]: mqttPage() }, { version }),
    };
    expect(document).toMatchObject({ version: 'errata01', isLatest: true });
  });
});

describe('a document that can’t be read', () => {
  it('has no text on the list, and is not asked for', async () => {
    for (const wanted of [{}, { version: stage('os') }]) {
      const { requests, result } = await read('CAP-1.1', {}, wanted);
      expect(result).toStrictEqual({ state: 'unreadable', why: 'no_text' });
      expect(requests).toStrictEqual([]);
    }
  });

  it.each([
    ['MQTT-3.1.1', MQTT],
    ['WEBCGM-2.1', WEBCGM],
  ])('has a broken link: %s', async (id, url) => {
    const { requests, result } = await read(id, { [url]: { status: 404 } });
    expect(result).toStrictEqual({ state: 'unreadable', why: 'broken_link' });
    expect(requests).toStrictEqual([{ url }]);
  });

  it('comes as something other than a page', async () => {
    const page = mqttPage();
    const { result } = await read('MQTT-3.1.1', { [MQTT]: { ...page, contentType: 'text/xml' } });
    expect(result).toStrictEqual({ state: 'unreadable', why: 'no_text' });
    for (const contentType of ['application/xhtml+xml', 'TEXT/HTML; charset=windows-1252']) {
      const { version } = await documentOf('MQTT-3.1.1', { [MQTT]: { ...page, contentType } });
      expect(version).toBe('errata01');
    }
    const { body } = page;
    if (body === undefined) throw new Error('The page has no body.');
    expect((await documentOf('MQTT-3.1.1', { [MQTT]: { body } })).version).toBe('errata01');
  });

  it('is a sheet, such as the data dictionary of EML', async () => {
    const sheet = `<html xmlns:x="urn:schemas-microsoft-com:office:excel">\r\n\r\n<head>\r\n<meta name=ProgId content=Excel.Sheet>\r\n<meta name=Generator content="Microsoft Excel 12">\r\n</head><body><table><tr><td>Abstentions</td></tr></table></body></html>`;
    const { result } = await read('MQTT-3.1.1', { [MQTT]: fromWord(sheet) });
    expect(result).toStrictEqual({ state: 'unreadable', why: 'no_text' });
  });
});

/** The page up to its contents, with this many paragraphs on its title page. It has 13 blocks more, of which 10 are contents. */
function contentsAlone(paragraphs: number): string {
  const [cover = ''] = wordPage('mqtt-v3.1.1-errata01').split('<div class=WordSection2>');
  const [title = '', ...rest] = cover.split(/(?=<div [^>]*>\s*<p class=Notices>)/);
  const own = title.split(/(?=<p class=(?:Titlepageinfo|Abstract))/);
  return [...own.slice(0, paragraphs - 1), '\r\n', ...rest, '</body>\r\n</html>\r\n'].join('');
}

describe('a page that only leads to others', () => {
  it('has more contents than text and no numbered section', async () => {
    const { result } = await read('MQTT-3.1.1', { [MQTT]: fromWord(contentsAlone(6)) });
    expect(result).toStrictEqual({ state: 'unreadable', why: 'no_text' });
  });

  it('is no index when half of it is text, and then it lacks its sections', async () => {
    await expect(read('MQTT-3.1.1', { [MQTT]: fromWord(contentsAlone(7)) })).rejects.toMatchObject(
      broken(
        MQTT,
        'The text of MQTT-3.1.1 lists 8 numbered sections, and 8 of them were not found below that list.',
      ),
    );
  });

  it('is no index when it has a numbered section', async () => {
    const section = '<h1>1 Introduction</h1>\r\n<h2>1.1 Bits</h2>\r\n<p>One.</p>\r\n</body>';
    const page = replaced(contentsAlone(4), '</body>', section);
    await expect(read('MQTT-3.1.1', { [MQTT]: fromWord(page) })).rejects.toMatchObject(
      broken(
        MQTT,
        'The text of MQTT-3.1.1 lists 8 numbered sections, and 6 of them were not found below that list.',
      ),
    );
  });
});

/** The page with some of its headings set as paragraphs that nothing links to, so that their sections aren't there. */
function withoutHeadings(page: string, numbers: readonly string[]): string {
  let text = page;
  for (const number of numbers) {
    const heading = new RegExp(
      `<h([1-6])[^>]*>(?:<a[^>]*>|</a>|\\s)*${number.replaceAll('.', '\\.')} ([\\s\\S]*?)</h\\1>`,
    );
    const rest = text.replace(heading, `<p class=MsoNormal>${number} $2</p>`);
    if (rest === text) throw new Error(`The page has no heading ${number}.`);
    text = rest;
  }
  return text;
}

describe('the sections that a page’s own contents name', () => {
  const lacking = (numbers: readonly string[]) =>
    withoutHeadings(wordPage('mqtt-v3.1.1-errata01'), numbers);

  it('can lack a quarter of them, which are misprints', async () => {
    const { sections } = await documentOf('MQTT-3.1.1', {
      [MQTT]: fromWord(lacking(['1.5.1', '1.5.2'])),
    });
    expect(sections.flatMap(({ number }) => number ?? [])).toStrictEqual([
      '1',
      '1.1',
      '1.2',
      '1.5',
      '1.5.3',
      '1.5.3.1',
      '1.6',
    ]);
  });

  it('can’t lack more', async () => {
    const page = lacking(['1.5.1', '1.5.2', '1.6']);
    await expect(read('MQTT-3.1.1', { [MQTT]: fromWord(page) })).rejects.toMatchObject(
      broken(
        MQTT,
        'The text of MQTT-3.1.1 lists 8 numbered sections, and 3 of them were not found below that list.',
      ),
    );
  });

  it('can’t lack 2 of 7', async () => {
    const line = /<p class=MsoToc2>(?:(?!<\/p>)[\s\S])*?Terminology(?:(?!<\/p>)[\s\S])*?<\/p>/;
    const page = lacking(['1.5.1', '1.5.2']);
    const shorter = page.replace(line, '');
    expect(shorter).not.toBe(page);
    await expect(read('MQTT-3.1.1', { [MQTT]: fromWord(shorter) })).rejects.toMatchObject(
      broken(
        MQTT,
        'The text of MQTT-3.1.1 lists 7 numbered sections, and 2 of them were not found below that list.',
      ),
    );
  });

  // "Appendix C.1 Create Sequence" in WS-ReliableMessaging. An appendix itself has no number.
  it('are those of an appendix too', async () => {
    const appendix = [
      '<p class=MsoToc1>Appendix A. Acknowledgements</p>',
      '<p class=MsoToc1>Appendix C. Message Examples</p>',
      '<p class=MsoToc2>Appendix C.1 Create Sequence</p>',
    ].join('\r\n\r\n');
    const page = lacking(['1.5.1', '1.5.2']);
    const figures = page.lastIndexOf('<div ', page.indexOf('>Table of Figures and Tables<'));
    const longer = page.slice(0, figures) + appendix + page.slice(figures);
    await expect(read('MQTT-3.1.1', { [MQTT]: fromWord(longer) })).rejects.toMatchObject(
      broken(
        MQTT,
        'The text of MQTT-3.1.1 lists 9 numbered sections, and 3 of them were not found below that list.',
      ),
    );
  });

  it('can have their numbers from the list they stand in', async () => {
    const page = fixtureText('oasis/pages/docbook-4.5-spec.html');
    const titles = [
      'Introduction',
      'Terminology',
      'The DocBook Document Type V4.5',
      'Release Notes',
      'Fragment Identifiers',
    ];
    const items = titles.map((title) => `<li>${title}</li>`).join('');
    const listed = page.replace(
      /(<h2>Table of Contents<\/h2>)[\s\S]*?(<\/div>\n<hr \/>)/,
      `$1<ol>${items}</ol>$2`,
    );
    expect(listed).not.toBe(page);
    await expect(read('DOCBOOK-4.5-SPEC', { [DOCBOOK]: html(listed) })).rejects.toMatchObject(
      broken(
        DOCBOOK,
        'The text of DOCBOOK-4.5-SPEC lists 5 numbered sections, and 2 of them were not found below that list.',
      ),
    );
  });

  // OpenDocument 1.2 has the contents of its three parts below its own.
  it('are not those of other files that the contents go on to', async () => {
    const withLines = (page: string, lines: string) => {
      const figures = page.lastIndexOf('<div ', page.indexOf('>Table of Figures and Tables<'));
      return page.slice(0, figures) + lines + page.slice(figures);
    };
    const part = (file: string) =>
      Array.from(
        { length: 9 },
        (_, i) => `<p class=MsoToc1><a href="${file}#_Toc${i}">${i + 2}.4 Part of ${i}</a></p>`,
      ).join('\r\n\r\n');
    const elsewhere = withLines(lacking(['1.5.1', '1.5.2']), part('mqtt-part2.html'));
    const { sections } = await documentOf('MQTT-3.1.1', { [MQTT]: fromWord(elsewhere) });
    expect(sections.find(({ role }) => role === 'toc')?.blocks).toHaveLength(8 + 9);
    // The file can link to itself by its name.
    for (const file of ['', MQTT.slice(MQTT.lastIndexOf('/') + 1)]) {
      const own = withLines(lacking(['1.5.1', '1.5.2']), part(file));
      await expect(read('MQTT-3.1.1', { [MQTT]: fromWord(own) })).rejects.toMatchObject(
        broken(
          MQTT,
          'The text of MQTT-3.1.1 lists 17 numbered sections, and 11 of them were not found below that list.',
        ),
      );
    }
    // Its own sections count all the same.
    const both = withLines(lacking(['1.5.1', '1.5.2', '1.6']), part('mqtt-part2.html'));
    await expect(read('MQTT-3.1.1', { [MQTT]: fromWord(both) })).rejects.toMatchObject(
      broken(
        MQTT,
        'The text of MQTT-3.1.1 lists 8 numbered sections, and 3 of them were not found below that list.',
      ),
    );
  });

  it('are not the numbers in a list of figures', async () => {
    const page = replaced(
      replaced(lacking(['1.5.1', '1.5.2']), '>Figure 1.1 Structure', '>8.1 Structure'),
      '>Figure\r\n1.2 UTF-8',
      '>8.2 UTF-8',
    );
    const document = await documentOf('MQTT-3.1.1', { [MQTT]: fromWord(page) });
    expect(sectionAt(document, 'table-of-figures-and-tables').blocks[0]?.text).toBe(
      '8.1 Structure of UTF-8 encoded strings',
    );
  });
});

describe('a page that isn’t the document', () => {
  const folder = FOLDERS['/mqtt/mqtt/v3.1.1/os/'] ?? '';

  it.each<[string, FakePage]>([
    ['is empty', html('')],
    [
      'is the server’s error page with the status 200',
      html(fixtureText('oasis/pages/not-found.html')),
    ],
    ['is the list of the files in its folder', html(folder)],
  ])('%s', async (_, page) => {
    await expect(read('MQTT-3.1.1', { [MQTT]: page })).rejects.toMatchObject(broken(MQTT));
  });

  it('is cut off', async () => {
    const page = wordPage('mqtt-v3.1.1-errata01');
    for (const end of [
      '</html>',
      'It connects',
      'Bit number 7 is',
      '1.6 Editing conventions</a>',
    ]) {
      const cut = page.slice(0, page.indexOf(end));
      expect(cut.length).toBeGreaterThan(10_000);
      await expect(read('MQTT-3.1.1', { [MQTT]: fromWord(cut) })).rejects.toMatchObject(
        broken(MQTT, 'The page of MQTT-3.1.1 was cut off.'),
      );
    }
  });

  it('is another stage, by the first address of the document that it prints', async () => {
    const os = html(fixtureBytes('oasis/pages/mqtt-v3.1.1-os.html'));
    await expect(read('MQTT-3.1.1', { [MQTT]: os })).rejects.toMatchObject(
      broken(MQTT, 'The text for MQTT-3.1.1 at stage errata01 holds stage os.'),
    );
    // It prints the address of the standard too, as that of the "Previous version".
    const page = mqttPage();
    await expect(
      read('MQTT-3.1.1', { [MQTT_OS]: page }, { version: stage('os', MQTT_OS) }),
    ).rejects.toMatchObject(
      broken(MQTT_OS, 'The text for MQTT-3.1.1 at stage os holds stage errata01.'),
    );
  });

  it('is another document at the same stage', async () => {
    const url = entryIn(entries, 'MQTT-5.0').textUrl ?? '';
    const os = html(fixtureBytes('oasis/pages/mqtt-v3.1.1-os.html'));
    await expect(read('MQTT-5.0', { [url]: os })).rejects.toMatchObject(
      broken(url, 'The text for MQTT-5.0 is not that document.'),
    );
  });

  it('is another document that only cites this one', async () => {
    const page = replaced(
      wordPage('soa-rm'),
      'The intended audiences of this document',
      `The readers of ${MQTT}`,
    );
    await expect(read('MQTT-3.1.1', { [MQTT]: fromWord(page) })).rejects.toMatchObject(
      broken(MQTT, 'The text for MQTT-3.1.1 is not that document.'),
    );
  });

  it('is behind a redirect to another address', async () => {
    await expect(
      read('MQTT-3.1.1', { [MQTT]: { ...mqttPage(), finalUrl: MQTT_OS } }),
    ).rejects.toMatchObject(broken(MQTT, `The address of MQTT-3.1.1 leads to ${MQTT_OS}.`));
    const finalUrl = MQTT.replace('https:', 'http:');
    const { version } = await documentOf('MQTT-3.1.1', { [MQTT]: { ...mqttPage(), finalUrl } });
    expect(version).toBe('errata01');
  });
});

describe('a page is known as the document', () => {
  /** The page without what stands from one text to another. */
  const cutOut = (page: string, from: string, to: string) => {
    const [start, end] = [page.indexOf(from), page.indexOf(to)];
    if (start === -1 || end < start) throw new Error(`Nothing from "${from}" to "${to}".`);
    return page.slice(0, start) + page.slice(end);
  };
  /** The title page without the lines that give the dated address. */
  const undated = () =>
    cutOut(
      wordPage('mqtt-v3.1.1-os'),
      '<p class=Titlepageinfo>This version:',
      '<p class=Titlepageinfo>Latest version:',
    );
  const version = stage('os', MQTT_OS);

  it('by an address that names no stage', async () => {
    const page = undated();
    expect(page).toContain('>http://docs.oasis-open.org/mqtt/mqtt/v3.1.1/mqtt-v3.1.1.html<');
    const { statusText } = await documentOf(
      'MQTT-3.1.1',
      { [MQTT_OS]: fromWord(page) },
      { version },
    );
    expect(statusText).toBe('OASIS Standard, 29 October 2014');
  });

  it('by the name of its folder, when that has the version', async () => {
    const page = wordPage('soa-rm');
    const { version: read1 } = await documentOf('SOA-RM-1.0', { [SOA_RM]: fromWord(page) });
    expect(read1).toBe('os');
    const other = replaced(page, '>http://docs.oasis-open.org/soa-rm/v1.0/<', '>soa-rm/v1.0/<');
    // It prints "soa-rm" too, the name of the file, which any version could have.
    expect(other).toContain('>soa-rm<');
    await expect(read('SOA-RM-1.0', { [SOA_RM]: fromWord(other) })).rejects.toMatchObject(
      broken(SOA_RM, 'The text for SOA-RM-1.0 is not that document.'),
    );
  });

  it('by the name of its file, when that has the version', async () => {
    const page = fixtureText('oasis/pages/docbook-4.5-spec.html');
    expect((await documentOf('DOCBOOK-4.5-SPEC', { [DOCBOOK]: html(page) })).version).toBe('os');
    const next = entryIn(entries, 'DOCBOOK-5.0-SPEC').textUrl ?? '';
    // Both stand in this folder, whose name has no version.
    const placed = replaced(
      page,
      '>http://www.oasis-open.org/docbook/specs<',
      '>http://docs.oasis-open.org/docbook/specs/<',
    );
    expect(next).toBe(`${DOCS}/docbook/specs/docbook-5.0-spec-os.html`);
    await expect(read('DOCBOOK-5.0-SPEC', { [next]: html(placed) })).rejects.toMatchObject(
      broken(next, 'The text for DOCBOOK-5.0-SPEC is not that document.'),
    );
  });

  it('by a title that has its name, or that its name has', async () => {
    // Without any address, the title is all there is.
    const bare = cutOut(
      undated(),
      '<p class=Titlepageinfo>Latest version:',
      '<p class=Notices>Notices',
    );
    const entry = entryIn(entries, 'MQTT-3.1.1');
    const readAs = (names: Partial<CatalogEntry>) =>
      read(entry.id, { [MQTT_OS]: fromWord(bare) }, { entry: { ...entry, ...names }, version });
    for (const names of [
      { title: 'MQTT', aliases: [] },
      { title: 'OASIS MQTT Version 3.1.1 (Message Queuing)', aliases: [] },
      { title: 'Message Queuing', aliases: ['mqtt-version-3.1.1'] },
    ]) {
      expect((await readAs(names)).result?.state).toBe('read');
    }
    const refused = broken(MQTT_OS, 'The text for MQTT-3.1.1 is not that document.');
    await expect(readAs({ title: 'MQTT Version 5.0', aliases: [] })).rejects.toMatchObject(refused);
  });

  it('by the title of the window, when it prints none', async () => {
    const title = 'The DocBook Document Type';
    const entry = { ...entryIn(entries, 'DOCBOOK-4.5-SPEC'), title };
    const readAs = (text: string) => read(entry.id, { [DOCBOOK]: html(text) }, { entry });
    const page = fixtureText('oasis/pages/docbook-4.5-spec.html');
    const untitled = replaced(
      cutOut(page, '<h1 class="title">', '<h2>OASIS Standard'),
      '<p>docbook-4.5-spec (',
      '<p>(',
    );
    expect((await readAs(untitled)).result?.state).toBe('read');
    const nameless = replaced(untitled, `<title>${title}</title>`, '');
    await expect(readAs(nameless)).rejects.toMatchObject(
      broken(DOCBOOK, 'The text for DOCBOOK-4.5-SPEC is not that document.'),
    );
  });
});

describe('a PDF', () => {
  it('is checked and dated as a page is', async () => {
    const { requests, result } = await read('DITA-1.0-ARCHSPEC', {
      [DITA]: pdf('dita-1.0-archspec'),
    });
    expect(requests).toStrictEqual([{ url: DITA }]);
    if (result?.state !== 'read') throw new Error('The file was not read.');
    const { sections, ...rest } = result.document;
    const notice = 'Copyright © OASIS Open 2005. All Rights Reserved.';
    expect(rest).toStrictEqual({
      entryId: 'DITA-1.0-ARCHSPEC',
      version: 'os',
      isLatest: true,
      partial: false,
      stamp: { lastModified: MODIFIED, readAt: READ_AT },
      statusText: 'OASIS Standard, 09 May 2005',
      copyright: notice,
      legal: notice,
    });
    expect(
      sections.map(({ heading, id, role, url }) => [id, heading, role, url.replace(DITA, '')]),
    ).toStrictEqual([
      ['front', 'Front matter', 'front', '#page=1'],
      ['contents', 'Contents', 'toc', '#page=2'],
      ['1', 'About the DITA Specification', 'body', '#page=3'],
    ]);
  });

  it('of another stage has the status of that stage', async () => {
    const { result } = await read(
      'WEBCGM-2.1',
      { [WEBCGM_CS02]: pdf('webcgm-2.1-cs02') },
      { version: stage('cs02', WEBCGM_CS02) },
    );
    expect(result).toMatchObject({
      state: 'read',
      document: {
        version: 'cs02',
        isLatest: false,
        statusText: expect.stringMatching(/^Committee Specification 02\b/),
      },
    });
  });

  it('is known by its own address, printed without the ending', async () => {
    const { version } = await documentOf('WSS-X509TOKENPROFILE-1.0', {
      [X509]: pdf('wss-x509-1.0'),
    });
    expect(version).toBe('os');
    const other = entryIn(entries, 'WSS-USERNAMETOKENPROFILE-1.0').textUrl ?? '';
    await expect(
      read('WSS-USERNAMETOKENPROFILE-1.0', { [other]: pdf('wss-x509-1.0') }),
    ).rejects.toMatchObject(
      broken(other, 'The text for WSS-USERNAMETOKENPROFILE-1.0 is not that document.'),
    );
  });

  it('is not sent again while the stored copy still stands', async () => {
    const have = { lastModified: MODIFIED, readAt: '2026-12-17T06:00:00.000Z' };
    const { requests, result } = await read(
      'DITA-1.0-ARCHSPEC',
      { [DITA]: pdf('dita-1.0-archspec') },
      { have },
    );
    expect(result).toStrictEqual({ state: 'unchanged' });
    expect(requests).toStrictEqual([{ url: DITA, ifModifiedSince: MODIFIED }]);
  });

  it('is refused for another stage, another address, and the sections it lacks', async () => {
    const page = () => pdf('webcgm-2.1-cs02-unfinished');
    await expect(read('WEBCGM-2.1', { [WEBCGM]: page() })).rejects.toMatchObject(
      broken(WEBCGM, 'The text for WEBCGM-2.1 at stage os holds stage cs02.'),
    );
    const version = stage('cs02', WEBCGM_CS02);
    await expect(read('WEBCGM-2.1', { [WEBCGM_CS02]: page() }, { version })).rejects.toMatchObject({
      ...broken(WEBCGM_CS02),
      message: expect.stringMatching(/^The text of WEBCGM-2\.1 lists \d+ numbered sections/),
    });
    await expect(
      read('WEBCGM-2.1', { [WEBCGM_CS02]: { ...page(), finalUrl: WEBCGM } }, { version }),
    ).rejects.toMatchObject(broken(WEBCGM_CS02, `The address of WEBCGM-2.1 leads to ${WEBCGM}.`));
  });
});

describe('a read that fails on the way', () => {
  it.each([
    ['MQTT-3.1.1', MQTT],
    ['DITA-1.0-ARCHSPEC', DITA],
  ])('of %s names the address', async (id, url) => {
    for (const page of [{ status: 500 }, { status: 403 }, { fails: unreachable(url) }]) {
      await expect(read(id, { [url]: page })).rejects.toMatchObject(broken(url));
    }
  });

  it.each([
    ['MQTT-3.1.1', MQTT, mqttPage()],
    ['DITA-1.0-ARCHSPEC', DITA, pdf('dita-1.0-archspec')],
  ])('of %s gives back the caller’s own cancellation', async (id, url, page) => {
    const reason = new DOMException('The caller left.', 'AbortError');
    const { io } = fakeHosts({ [url]: page }, AbortSignal.abort(reason));
    await expect(oasisAdapter.read?.({ entry: entryIn(entries, id) }, io)).rejects.toBe(reason);
  });
});
