/**
 * @fileoverview Documents typed for a printer, read from excerpts of the RFC Editor's pages and from lines typed here. The expected rows were written by hand from the pages.
 * @module tests/services/sources/shared/page-text
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { Block, ParsedSection } from '../../../../src/domain/model.js';
import {
  type PagedDocument,
  readPagedHtml,
  readPagedText,
} from '../../../../src/services/sources/shared/page-text.js';
import { fixtureText } from '../../../helpers/fixtures.js';
import {
  documentWords,
  type Furniture,
  printedText,
  printedWords,
} from '../../../helpers/printed-page.js';

const source = { title: 'Listed title', url: 'https://example.org/doc' };
const fromHtml = (html: string) => readPagedHtml(html, source);
const fromFixture = (name: string) => fromHtml(fixtureText(`ietf/${name}.html`));
/** Reads a text file of these lines. `'\f'` begins a page. */
const fromLines = (...lines: string[]) =>
  readPagedText(lines.join('\n').replaceAll('\f\n', '\f'), source);

/** One row for each section: its id, heading, parent, role, and the fragment of its link. */
const outlineOf = ({ sections }: PagedDocument) =>
  sections.map(({ id, heading, parent = '', role, url }) => [
    id,
    heading,
    parent,
    role,
    url.slice(source.url.length),
  ]);
/** Only what tells the sections apart where the rest is known. */
const headingsOf = ({ sections }: PagedDocument) =>
  sections.map(({ id, heading }) => `${id} | ${heading}`);

const rowOf = ({ kind, depth, marker, text }: Block) => [
  depth === undefined ? kind : `${kind} ${depth}`,
  marker ?? '',
  text,
];
const blocksOf = ({ sections }: PagedDocument, id: string) =>
  sections.find((section) => section.id === id)?.blocks.map(rowOf);

/** Pages of text that begin like no other page, and end in the numbers after `last`. */
const morePages = (count: number) =>
  Array.from(
    { length: count },
    (_, i) =>
      `<pre class='newpage'>     ${'x'.repeat(i + 1)} begins another page of this document.\n</pre>\n`,
  ).join('');

describe('a table of contents', () => {
  // The 1822L figures are numbered 2.1 and 2.2, as two of its sections are.
  it('names the headings, and its lines and the figures after them are none (RFC 878)', () => {
    const document = fromFixture('rfc878');
    expect(outlineOf(document)).toEqual([
      ['front', 'The ARPANET 1822L Host Access Protocol', '', 'front', ''],
      ['table-of-contents', 'Table of Contents', '', 'toc', ''],
      ['1', 'INTRODUCTION', '', 'body', '#section-1'],
      ['2', 'THE ARPANET 1822L HOST ACCESS PROTOCOL', '', 'body', '#section-2'],
      ['2.1', 'Addresses and Names', '2', 'body', '#section-2.1'],
    ]);
    const table = blocksOf(document, 'table-of-contents') ?? [];
    expect(table.map(([kind]) => kind)).toEqual(Array(table.length).fill('code'));
    expect(table[0]?.[2]).toMatch(/^1 {3}INTRODUCTION\.+ 1\n2 {3}THE ARPANET 1822L HOST ACC/);
    expect(table[0]?.[2]?.split('\n')).toHaveLength(17);
    expect(table.at(-1)?.[2]).toContain(
      '2.1  1822 Address Format.................................. 5\n2.2  1822L Name Format.................................... 6\n',
    );
  });

  // Two entries take three lines each. No heading of this document is marked, and an even right edge widens the gaps in the last one.
  it('has entries longer than a line, and names headings longer than one (RFC 905)', () => {
    const document = fromHtml(fixtureText('ietf/rfc905.html') + morePages(20));
    expect(headingsOf(document)).toEqual([
      'table-of-contents | Table of Contents',
      '5.4.6 | Characteristics of Class 2',
      '5.4.6.1 | General',
      '5.4.6.2 | Use of explicit flow control',
      '5.4.6.3 | Non-use of explicit flow control',
      '5.4.7 | Characteristics of Class 3',
      '5.4.8 | Characteristics of Class 4',
      '11 | SPECIFICATION FOR CLASS 3: ERROR RECOVERY AND MULTIPLEXING CLASS',
      '11.1 | Functions of Class 3',
    ]);
  });

  // "2.2.     Network Configurations 7": a page number after one space. The text prints no numbers, and "Introduction" is a heading twice. The entry of H is "H.  Appendix H. Analysis of …".
  it('gives a heading the number that the text leaves out (RFC 1305)', () => {
    const document = fromFixture('rfc1305');
    expect(headingsOf(document)).toEqual([
      'front | Listed title',
      'table-of-contents | Table of Contents',
      '1 | Introduction',
      '1.1 | Related Technology',
      '2 | System Architecture',
      '2.2 | Network Configurations',
      'H | Analysis of Errors and Correctness Principles',
      'H.1 | Introduction',
      'H.2 | Timestamp Errors',
    ]);
    expect(document.sections.map(({ anchor }) => anchor).filter(Boolean)).toEqual(['appendix-H']);
  });

  // "o C.1.8 Entity Tag": the heading isn't marked, and no other rule takes that number first.
  it('may have a bullet before each entry (RFC 2326)', () => {
    expect(outlineOf(fromFixture('rfc2326'))).toEqual([
      ['front', 'Listed title', '', 'front', ''],
      ['table-of-contents', 'Table of Contents', '', 'toc', ''],
      ['10', 'Method Definitions', '', 'body', '#section-10'],
      ['C.1.8', 'Entity Tag', '', 'body', '#page-82'],
    ]);
  });

  // The table says 8 and 9, the text 9 and 9.
  it('gives way to the number the text prints (RFC 2046)', () => {
    expect(outlineOf(fromFixture('rfc2046'))).toEqual([
      ['table-of-contents', 'Table of Contents', '', 'toc', '#page-2'],
      ['1', 'Introduction', '', 'body', '#section-1'],
      ['9', 'Security Considerations', '', 'body', '#section-9'],
      ['9~2', "Authors' Addresses", '', 'boilerplate', '#section-9'],
    ]);
  });

  // Section 1 is only in the table, and 1.1 and 7.4.10 are there twice.
  it('may have one number twice (draft-ietf-tls-rfc4346-bis-00)', () => {
    const document = readPagedText(fixtureText('ietf/draft-2005.txt'), source);
    expect(outlineOf(document)).toEqual([
      ['front', 'Listed title', '', 'front', ''],
      ['table-of-contents', 'Table of Contents', '', 'toc', ''],
      ['1.1', 'Differences from TLS 1.1', '', 'changes', ''],
      ['1.1~2', 'Requirements Terminology', '', 'body', ''],
      ['2', 'Goals', '', 'body', ''],
      ['7.4.10', 'Certificate verify', '', 'body', ''],
      ['7.4.10~2', 'Finished', '', 'body', ''],
      ['intellectual-property-statement', 'Intellectual Property Statement', '', 'boilerplate', ''],
      ['disclaimer-of-validity', 'Disclaimer of Validity', '', 'boilerplate', ''],
      ['copyright-statement', 'Copyright Statement', '', 'boilerplate', ''],
    ]);
  });

  it('is followed by a heading that it does not name (RFC 1058)', () => {
    const document = fromFixture('rfc1058');
    expect(headingsOf(document)).toEqual([
      'front | Routing Information Protocol',
      'status-of-this-memo | Status of this Memo',
      'table-of-contents | Table of Contents',
      'overview | Overview',
      '1 | Introduction',
    ]);
    expect(blocksOf(document, 'table-of-contents')).toHaveLength(1);
  });

  it('can be the name of a section with text (RFC 7994)', () => {
    const document = fromFixture('rfc7994');
    expect(outlineOf(document)).toEqual([
      ['table-of-contents', 'Table of Contents', '', 'toc', '#page-2'],
      ['1', 'Introduction', '', 'body', '#section-1'],
      ['4.2', 'Table of Contents', '', 'body', '#section-4.2'],
      ['4.3', 'Line Width', '', 'body', '#section-4.3'],
    ]);
    expect(blocksOf(document, '4.2')).toEqual([
      [
        'paragraph',
        '',
        'In order to retain similar content wherever possible between the various publication formats, the table of contents will list section and subsection numbers and titles but will not include page numbers.',
      ],
    ]);
  });
});

describe('a heading', () => {
  it('has the address of its part when numbers start again in each (RFC 733)', () => {
    expect(headingsOf(fromFixture('rfc733')).slice(0, 11)).toEqual([
      'front | Listed title',
      'contents | CONTENTS',
      'I | Introduction',
      'II | FRAMEWORK',
      'III | SYNTAX',
      'III.A | NOTATIONAL CONVENTIONS',
      'III.A.1 | Rule naming',
      'III.A.4 | <number>element',
      'IV | SEMANTICS',
      'IV.A | ADDRESS FIELDS',
      'IV.A.1 | General',
    ]);
  });

  // A known limit: pages 25 to 28 have the name of the part and of the section in their header, such as "B. Address Lists", and the RFC Editor marked them. `A` and `B` are no sections.
  it('can be the name of the open section in a page header, in one document (RFC 733)', () => {
    expect(headingsOf(fromFixture('rfc733')).slice(11)).toEqual([
      'A | Addresses',
      'V | EXAMPLES',
      'V.A | ADDRESSES',
      'V.A.1 | Alfred E. Neuman <Neuman at BBN-TENEXA>',
      'V.A.2 | Neuman@BBN-TENEXA',
      'B | Address Lists',
      'V.B | ADDRESS LISTS',
      'V.C | ORIGINATOR ITEMS',
      'V.C.1 | Author-sent',
      'V.C.4 | Secretary-sent, for user of shared directory',
      'V.C.8 | Example of INCORRECT use',
    ]);
  });

  // "A.  ADDRESS FIELDS" on page 17 is IV.A, whether or not the text has a V.A, "Addresses".
  it('belongs to one entry of the table of contents (RFC 733 without part V)', () => {
    const [parts = ''] = fixtureText('ietf/rfc733.html').split(/(?=<pre[^>]*>Standard.* 25\n)/);
    expect(parts).toContain('ADDRESS FIELDS');
    expect(headingsOf(fromHtml(parts)).slice(-2)).toEqual([
      'IV.A | ADDRESS FIELDS',
      'IV.A.1 | General',
    ]);
  });

  it('is no line that only begins with a number, though it is marked (RFC 768, 1035)', () => {
    const udp = fixtureText('ietf/rfc768.html');
    expect(udp).toContain('id="section-28" href="#section-28">28</a> Aug 1980</span>');
    expect(outlineOf(fromHtml(udp))).toEqual([
      ['front', 'User Datagram Protocol', '', 'front', ''],
      ['introduction', 'Introduction', '', 'body', ''],
      ['format', 'Format', '', 'body', ''],
      ['fields', 'Fields', '', 'body', ''],
      ['user-interface', 'User Interface', '', 'body', '#page-2'],
      ['ip-interface', 'IP Interface', '', 'body', '#page-3'],
      ['protocol-application', 'Protocol Application', '', 'body', '#page-3'],
      ['protocol-number', 'Protocol Number', '', 'body', '#page-3'],
      ['references', 'References', '', 'references', '#page-3'],
    ]);

    const wks = fixtureText('ietf/rfc1035.html');
    expect(wks).toContain('href="#section-25">25</a> (SMTP).  </span>If this bit');
    const { sections } = fromHtml(wks);
    expect(sections.map(({ id }) => id)).toEqual(['front']);
    expect(sections[0]?.blocks[1]?.text).toBe(
      'For example, if PROTOCOL=TCP (6), the 26th bit corresponds to TCP port 25 (SMTP). If this bit is set, a SMTP server should be listening on TCP port 25; if zero, SMTP service is not supported on the specified address.',
    );
  });

  it('goes on in a second line, marked or not (RFC 6749 § 10.16, RFC 1122 § 4.2.2)', () => {
    expect(outlineOf(fromFixture('rfc6749')).slice(1)).toEqual([
      ['10.15', 'Open Redirectors', '', 'body', '#section-10.15'],
      [
        '10.16',
        'Misuse of Access Token to Impersonate Resource Owner in Implicit Flow',
        '',
        'body',
        '#section-10.16',
      ],
    ]);
    expect(outlineOf(fromFixture('rfc1122')).slice(-13)).toEqual([
      ['4.1', 'USER DATAGRAM PROTOCOL -- UDP', '4', 'body', '#page-77'],
      ['4.1.1', 'INTRODUCTION', '4.1', 'body', '#page-77'],
      ['4.2', 'TRANSMISSION CONTROL PROTOCOL -- TCP', '4', 'body', '#page-82'],
      ['4.2.1', 'INTRODUCTION', '4.2', 'body', '#page-82'],
      ['4.2.2', 'PROTOCOL WALK-THROUGH', '4.2', 'body', '#page-82'],
      ['4.2.2.1', 'Well-Known Ports: RFC-793 Section 2.7', '4.2.2', 'body', '#page-82'],
      ['4.2.2.3', 'Window Size: RFC-793 Section 3.1', '4.2.2', 'body', '#page-83'],
      ['4.2.2.5', 'TCP Options: RFC-793 Section 3.1', '4.2.2', 'body', '#page-85'],
      ['4.2.2.6', 'Maximum Segment Size Option: RFC-793 Section 3.1', '4.2.2', 'body', '#page-85'],
      ['4.2.2.7', 'TCP Checksum: RFC-793 Section 3.1', '4.2.2', 'body', '#page-86'],
      [
        '4.2.2.8',
        'TCP Connection State Diagram: RFC-793 Section 3.2, page 23',
        '4.2.2',
        'body',
        '#page-86',
      ],
      [
        '4.2.2.9',
        'Initial Sequence Number Selection: RFC-793 Section 3.3, page 27',
        '4.2.2',
        'body',
        '#page-87',
      ],
      [
        '4.2.2.10',
        'Simultaneous Open Attempts: RFC-793 Section 3.4, page 32',
        '4.2.2',
        'body',
        '#page-87',
      ],
    ]);
  });

  it('can have its text on the same line (RFC 2119)', () => {
    const document = fromFixture('rfc2119');
    expect(outlineOf(document)).toEqual([
      ['front', 'Key words for use in RFCs to Indicate Requirement Levels', '', 'front', ''],
      ['status-of-this-memo', 'Status of this Memo', '', 'boilerplate', ''],
      ['abstract', 'Abstract', '', 'body', ''],
      ['1', 'MUST', '', 'body', '#section-1'],
      ['2', 'MUST NOT', '', 'body', '#section-2'],
      ['3', 'SHOULD', '', 'body', '#section-3'],
      ['4', 'SHOULD NOT', '', 'body', '#section-4'],
      ['5', 'MAY', '', 'body', '#section-5'],
      ['6', 'Guidance in the use of these Imperatives', '', 'body', '#section-6'],
      ['7', 'Security Considerations', '', 'body', '#section-7'],
      ['8', 'Acknowledgments', '', 'acknowledgements', '#section-8'],
    ]);
    expect(blocksOf(document, '2')).toEqual([
      [
        'paragraph',
        '',
        'This phrase, or the phrase "SHALL NOT", mean that the definition is an absolute prohibition of the specification.',
      ],
    ]);
  });

  it('is printed below "APPENDIX A" (RFC 821), or after "Chapter 1 --" (RFC 987)', () => {
    expect(outlineOf(fromFixture('rfc821')).slice(1)).toEqual([
      ['A', 'TCP Transport service', '', 'body', '#page-44'],
      ['B', 'NCP Transport service', '', 'body', '#page-45'],
    ]);
    expect(outlineOf(fromFixture('rfc987'))).toEqual([
      ['front', 'Mapping between X.400 and RFC 822', '', 'front', ''],
      ['status-of-this-memo', 'Status of This Memo', '', 'boilerplate', ''],
      ['1', 'Overview', '', 'body', '#page-2'],
      // The only heading without two letters in a row.
      ['1.1', 'X.400', '1', 'body', '#page-2'],
      ['1.2', 'RFC 822', '1', 'body', '#page-2'],
      ['1.3', 'The Need for Conversion', '1', 'body', '#page-3'],
      ['2', 'Service Elements', '', 'body', '#page-9'],
    ]);
  });

  // Three legal names say nothing else. "Acknowledgment" can be a word of the text.
  it('is no other known name in the column of the text (draft-ietf-tls-rfc4346-bis-00)', () => {
    const document = readPagedText(fixtureText('ietf/draft-2005.txt'), source);
    expect(blocksOf(document, 'copyright-statement')?.slice(1)).toEqual([
      ['paragraph', '', 'Acknowledgment'],
      [
        'paragraph',
        '',
        'Funding for the RFC Editor function is currently provided by the Internet Society.',
      ],
    ]);
  });

  it('stands alone at the margin of a document without numbers (RFC 854)', () => {
    expect(outlineOf(fromFixture('rfc854'))).toEqual([
      ['front', 'TELNET PROTOCOL SPECIFICATION', '', 'front', ''],
      ['introduction', 'INTRODUCTION', '', 'body', ''],
      ['the-network-virtual-terminal', 'THE NETWORK VIRTUAL TERMINAL', '', 'body', '#page-4'],
      ['transmission-of-data', 'TRANSMISSION OF DATA', '', 'body', '#page-4'],
      ['connection-establishment', 'CONNECTION ESTABLISHMENT', '', 'body', '#page-15'],
      ['port-assignment', 'Port Assignment', '', 'body', '#page-15'],
    ]);
  });

  // The title is marked, so the first line that is set like this is a heading too.
  it('is centred in capitals in a document without numbers (RFC 739)', () => {
    expect(outlineOf(fromFixture('rfc739'))).toEqual([
      ['front', 'ASSIGNED NUMBERS', '', 'front', ''],
      ['assigned-link-numbers', 'ASSIGNED LINK NUMBERS', '', 'body', '#page-2'],
      ['assigned-socket-numbers', 'ASSIGNED SOCKET NUMBERS', '', 'body', '#page-3'],
      ['assigned-network-numbers', 'ASSIGNED NETWORK NUMBERS', '', 'body', '#page-5'],
      [
        'assigned-internet-message-versions',
        'ASSIGNED INTERNET MESSAGE VERSIONS',
        '',
        'body',
        '#page-6',
      ],
      [
        'assigned-internet-message-formats',
        'ASSIGNED INTERNET MESSAGE FORMATS',
        '',
        'body',
        '#page-7',
      ],
      ['assigned-internet-message-types', 'ASSIGNED INTERNET MESSAGE TYPES', '', 'body', '#page-8'],
      ['references', 'REFERENCES', '', 'references', '#page-9'],
    ]);
  });
});

/** Pages with these first and last lines around a sentence that names the page. */
const printed = (pages: readonly { top?: string[]; text?: string[]; bottom?: string }[]) =>
  pages.flatMap(({ top = [], text, bottom }, i) => [
    ...(i === 0 ? [] : ['\f']),
    ...top,
    '',
    ...(text ?? [`   Sheet ${'x'.repeat(i + 1)} says no more than this.`]),
    '',
    ...(bottom === undefined ? [] : [bottom]),
  ]);
/** Every heading and block in order, since a line at the margin of these pages can be read as a heading. */
const textOf = ({ sections }: PagedDocument) =>
  sections.flatMap(({ id, heading, blocks }) => [
    ...(id === 'front' ? [] : [heading]),
    ...blocks.map(({ text }) => text),
  ]);
const sheets = (count: number) =>
  Array.from({ length: count }, (_, i) => `Sheet ${'x'.repeat(i + 1)} says no more than this.`);

describe('the header and footer of a page', () => {
  it('are left out on either side, with the name of the open section (RFC 791)', () => {
    const document = fromFixture('rfc791');
    expect(outlineOf(document)).toEqual([
      ['front', 'Listed title', '', 'front', ''],
      ['table-of-contents', 'TABLE OF CONTENTS', '', 'toc', '#page-i'],
      ['preface', 'PREFACE', '', 'body', '#page-iii'],
      ['1', 'INTRODUCTION', '', 'body', '#page-1'],
      ['1.1', 'Motivation', '1', 'body', '#section-1.1'],
      ['1.2', 'Scope', '1', 'body', '#section-1.2'],
      ['2', 'OVERVIEW', '', 'body', '#page-5'],
      ['2.1', 'Relation to Other Protocols', '2', 'body', '#section-2.1'],
      ['2.3', 'Function Description', '2', 'body', '#section-2.3'],
    ]);
    // Page 6 begins with a date, "Internet Protocol", and "Overview".
    expect(blocksOf(document, '2.1')?.slice(1)).toEqual([
      [
        'paragraph',
        '',
        'It sends this datagram and the local network address to the local network interface.',
      ],
      [
        'paragraph',
        '',
        'The local network interface creates a local network header, and attaches the datagram to it, then sends the result via the local network.',
      ],
    ]);
    // "RFC:  791" is the first line of a page too, but of the title page.
    expect(blocksOf(document, 'preface')?.[1]).toEqual([
      'code',
      '',
      'RFC:  791\nReplaces:  RFC 760\nIENs 128, 123, 111,\n80, 54, 44, 41, 28, 26',
    ]);
  });

  it('are not a line of text, though it is printed in grey (RFC 197)', () => {
    expect(fixtureText('ietf/rfc197.html')).toContain(
      '<span class="grey">a similar, simple mechanism is desirable for the ICP.</span>',
    );
    expect(blocksOf(fromFixture('rfc197'), 'icp-commands')?.[0]).toEqual([
      'paragraph',
      '',
      'To establish a regular connection one party can issue an INIT (NCP sends RTS or STR commands), then the other party can accept the request for connection by responding with an INIT or refusing it with a CLOSE. We think that a similar, simple mechanism is desirable for the ICP. Furthermore, the ICP should allow for simplex as well as duplex connections from user to server.',
    ]);
  });

  // "28 Aug 1980", "User Datagram Protocol … RFC 768", and "Fields" are the header of page 2.
  it('name the RFC in their second line and the section in their third (RFC 768)', () => {
    const texts = textOf(fromFixture('rfc768'));
    expect(texts.filter((text) => /RFC 768|28 Aug/.test(text))).toEqual([
      expect.stringMatching(/^RFC 768 +J\. Postel\n/),
    ]);
    expect(texts.filter((text) => text === 'Fields' || text === 'IP Interface')).toEqual([
      'Fields',
      'IP Interface',
    ]);
  });

  it('keep a third line that is no name of a section', () => {
    const top = (line: string) => ['   1 May 1980', 'A Protocol          RFC 9', line];
    const pages = (line: string) =>
      textOf(fromLines(...printed([{ text: ['SCOPE'] }, { top: top(line) }, {}])));
    expect(pages('   Scope')).toEqual([
      'SCOPE',
      'Sheet xx says no more than this.',
      'Sheet xxx says no more than this.',
    ]);
    expect(pages('   Rules')).toContain('Rules');
    expect(pages('   Rules').join()).not.toContain('RFC 9');
  });

  it('are no sentence that names an RFC in its second line', () => {
    const top = [
      '   A page can begin in the middle of a sentence, as this one',
      '   does about RFC 9.',
    ];
    expect(textOf(fromLines(...printed([{}, { top }])))).toContain(
      'A page can begin in the middle of a sentence, as this one does about RFC 9.',
    );
  });

  it('are none on the first page, and are known from one page when they name the RFC', () => {
    const [first, second] = ['RFC 9 1 May 1980', 'RFC 9 A Protocol 1 May 1980'];
    expect(textOf(fromLines(...printed([{ top: [first] }, { top: [second] }])))).toEqual([
      first,
      ...sheets(2),
    ]);
    const unknown = 'A Protocol, 1 May 1980';
    expect(textOf(fromLines(...printed([{}, { top: [unknown] }])))).toContain(unknown);
  });

  it('are lines that a tenth of the pages have, whatever their numbers', () => {
    const top = (i: number) => [`Version ${i} of a Protocol`];
    const of30 = (having: number) =>
      textOf(
        fromLines(
          ...printed(
            Array.from({ length: 31 }, (_, i) => (i > 0 && i <= having ? { top: top(i) } : {})),
          ),
        ),
      );
    expect(of30(3)).toEqual(sheets(31));
    expect(of30(2)).toHaveLength(33);
    expect(of30(2)).toContain('Version 1 of a Protocol');
  });

  it('have four lines at most', () => {
    const top = ['Header One', 'Header Two', 'Header Three', 'Header Four'];
    const three = (lines: string[]) =>
      textOf(fromLines(...printed([{}, { top: lines }, { top: lines }, { top: lines }])));
    expect(three(top)).toEqual(sheets(4));
    expect(three([...top, 'Header Five']).filter((text) => text.startsWith('Header'))).toEqual([
      'Header Five',
      'Header Five',
      'Header Five',
    ]);
  });

  it.each([
    ['[Page 7]', ['Author [Page 7]', 'Author [Page 8]']],
    ['[page iv]', ['Author [page iv]', '[page v] Author']],
    ['[Page A-3]', ['Author [Page A-3]', 'Author [Page A-4]']],
    ['7', ['7', '8', '9']],
    ['- 7 -', ['- 7 -', '- 8 -', '- 9 -']],
    ['Page 7', ['Page 7', 'Page 8', 'Page 9']],
    ['a name', ['A. Author, May 1980', 'A. Author, May 1980', 'A. Author, May 1980']],
  ])('end a page in %s', (_, bottoms) => {
    const pages = bottoms.map((bottom) => ({ bottom }));
    expect(textOf(fromLines(...printed(pages)))).toEqual(sheets(bottoms.length));
  });

  // The rows of a table can end pages in numbers too.
  it.each([
    ['go down', ['9', '8', '7']],
    ['are only two', ['7', '8']],
  ])('are no numbers that %s', (_, bottoms) => {
    const pages = bottoms.map((bottom) => ({ bottom }));
    expect(textOf(fromLines(...printed(pages)))).toHaveLength(2 * bottoms.length);
  });

  it('give the number of the page, which finds it in a text file too', () => {
    const { sections } = fromLines(
      ...printed([{ bottom: 'Author [Page iii]' }, { bottom: 'Author [Page 1]' }]),
    );
    expect(
      sections.flatMap(({ blocks }) => blocks.map(({ anchor, ids }) => [anchor, ids])),
    ).toEqual([
      [undefined, ['page-iii']],
      [undefined, ['page-1']],
    ]);
  });
});

describe('a page break', () => {
  /** What a last line and the first line of the next page become. */
  const across = (last: string, next: string) =>
    textOf(
      fromLines(
        '   The text of this memo stands three columns in.',
        '',
        last,
        '',
        'Author [Page 1]',
        '\f',
        'RFC 9 A Protocol',
        '',
        next,
        '   The text of this memo stands three columns in.',
      ),
    ).slice(1);
  const [full, next, rest] = [
    '   A sentence that goes on over the end of a page and',
    '   Protocols are read on the next one, line by line, as before.',
    'The text of this memo stands three columns in.',
  ];

  it('is inside the paragraph and the item it parts (RFC 1058)', () => {
    const document = fromFixture('rfc1058');
    expect(blocksOf(document, 'overview')?.slice(0, 4)).toEqual([
      ['paragraph', '', 'This memo is intended to do the following things:'],
      [
        'list_item 2',
        '',
        'Document a protocol and algorithms that are currently in wide use for routing, but which have never been formally documented.',
      ],
      [
        'list_item 2',
        '',
        'Specify some improvements in the algorithms which will improve stability of the routes in large networks. These improvements do not introduce any incompatibility with existing implementations. They are to be incorporated into all implementations of this protocol.',
      ],
      [
        'list_item 2',
        '',
        'Suggest some optional features to allow greater configurability and control. These features were developed specifically to solve problems that have shown up in actual use by the NSFnet community. However, they should have more general utility.',
      ],
    ]);
    const item = document.sections.find(({ id }) => id === 'overview')?.blocks[2];
    expect(item?.ids).toEqual(['page-2']);
  });

  it('parts no sentence', () => {
    expect(across(full, next)).toEqual([`${full.trim()} ${next.trim()} ${rest}`]);
    const ended = `${full}.`;
    expect(across(ended, next)).toEqual([ended.trim(), `${next.trim()} ${rest}`]);
    const lower = '   and goes on in lowercase after a period, as "e.g." has one.';
    expect(across(ended, lower)).toEqual([`${ended.trim()} ${lower.trim()} ${rest}`]);
  });

  it.each([
    ['an item', full, '   o  Protocols are read on the next one, line by line.'],
    ['another indentation', full, '     Protocols are read on the next one, line by line.'],
    ['a short line', `   ${'x'.repeat(34)}`, next],
    ['the edge of a drawing', '   A drawing whose right edge is made of lines like |', next],
  ])('comes before %s', (_, last, first) => {
    expect(across(last, first).length).toBeGreaterThan(1);
    expect(across(last, first)[0]).toBe(last.trim());
  });

  // Its other lines stand deeper than its first, below its text.
  it('is inside an item whose first line is the last of its page', () => {
    const item = '   o  An item that goes on over the end of a page, and then on to';
    expect(across(item, '      the next one, line by line, as before.\n')).toEqual([
      'An item that goes on over the end of a page, and then on to the next one, line by line, as before.',
      rest,
    ]);
    expect(across(item, '     the next one, line by line, as before.\n')).toHaveLength(3);
  });

  it('is inside a paragraph from a line of 35 characters on', () => {
    const last = `   ${'x'.repeat(35)}`;
    expect(across(last, next)).toEqual([expect.stringMatching(/^x{35}\nProtocols are read/)]);
  });

  // Nothing joins them: the reader has no rule for a figure or a table that goes on.
  it('makes two blocks of a figure, and of a table (RFC 2328 § A.3.2, RFC 7541 § A)', () => {
    const rule = `+${'-+'.repeat(32)}`;
    const [above, below, mask] = blocksOf(fromFixture('rfc2328'), 'front') ?? [];
    expect([above?.[0], below?.[0], mask?.[0]]).toEqual(['code', 'code', 'definition']);
    expect(above?.[2]).toMatch(/\| {19}Backup Designated Router {20}\|$/);
    expect(below?.[2]).toBe(
      [
        rule,
        '|                          Neighbor                             |',
        rule,
        '|                              ...                              |',
      ].join('\n'),
    );
    const blocks = blocksOf(fromFixture('rfc7541'), 'A') ?? [];
    const rows = blocks.filter(([kind, , text]) => kind === 'code' && text?.includes('|       '));
    expect(rows[0]?.[2]).toMatch(/\n\| 30 {4}\| content-range {15}\| {15}\|$/);
    expect(rows[1]?.[2]).toMatch(/^\| 31 {4}\| content-type {16}\| {15}\|\n\| 32 /);
  });
});

describe('a block', () => {
  it('begins with a citation (RFC 8446 § 4.4.2.1)', () => {
    const [block] = blocksOf(fromFixture('rfc8446'), '4.4.2.1') ?? [];
    expect(block?.slice(0, 2)).toEqual(['paragraph', '']);
    expect(block?.[2]).toMatch(/^\[RFC6066\] and \[RFC6961\] provide extensions to negotiate the/);
  });

  it('is a term behind a bullet with its description (RFC 1812 § 1.1.2)', () => {
    const { sections } = fromFixture('rfc1812');
    expect(sections[0]?.blocks.slice(1)).toEqual([
      {
        kind: 'definition',
        depth: 1,
        terms: ['MUST'],
        text: 'MUST\nThis word means that the item is an absolute requirement of the specification. Violation of such a requirement is a fundamental error; there is no case where it is justified.',
      },
      {
        kind: 'definition',
        depth: 1,
        terms: ['MUST IMPLEMENT'],
        text: 'MUST IMPLEMENT\nThis phrase means that this specification requires that the item be implemented, but does not require that it be enabled by default.',
      },
      {
        kind: 'definition',
        depth: 1,
        terms: ['MUST NOT'],
        text: 'MUST NOT\nThis phrase means that the item is an absolute prohibition of the specification.',
      },
    ]);
  });

  it('is a paragraph with an even right edge (RFC 905 § 5.4.8)', () => {
    const document = fromHtml(fixtureText('ietf/rfc905.html') + morePages(20));
    expect(blocksOf(document, '5.4.8')).toEqual([
      [
        'paragraph',
        '',
        'Class 4 provides the characteristics of Class 3, plus the capability to detect and recover from errors which occur as a result of the low grade of service available from the NS-provider. The kinds of errors to be detected include: TPDU loss, TPDU delivery out of sequence, TPDU duplication and TPDU corruption. These errors may affect control TPDUs as well as data TPDUs.',
      ],
      [
        'paragraph',
        '',
        'This class also provides for increased throughput capability and additional resilience against network failure. Class 4 has been designed to be used with type C network connections.',
      ],
    ]);
  });

  // Rows of 66 columns or more, which is as long as the lines of text with an even right edge.
  it('keeps the rows of a wide table apart (RFC 5246 § C)', () => {
    const rows = blocksOf(fromFixture('rfc5246'), 'C')?.at(-1);
    expect(rows?.[0]).toBe('code');
    expect(rows?.[2]).toContain('NULL\nTLS_RSA_WITH_NULL_MD5 ');
  });

  // A known limit: a sentence whose second line stands deeper looks the same as a term with its description. The text is whole.
  it('is a term when the second line of a sentence stands deeper (RFC 197)', () => {
    const { sections } = fromFixture('rfc197');
    const terms = sections.flatMap(({ blocks }) => blocks.filter((block) => block.terms));
    expect(terms.map(({ kind, text }) => [kind, text])).toEqual([
      ['definition', 'L - Server socket name, in one special case the\nserver is "logger".'],
    ]);
  });

  it('has the address of a person without the e-mail address', () => {
    const { sections } = fromLines(
      '1.  Scope',
      '',
      '   Mail to list@example.org is read by the editor of this memo.',
      '',
      "Authors' Addresses",
      '',
      '   A. Author',
      '   Example Company (author@example.org)',
      '   EMail: author@example.org',
      '   E-mail address: author@example.org',
      '   Phone: +1 555 0100',
    );
    expect(sections.map(({ role }) => role)).toEqual(['body', 'boilerplate']);
    expect(sections[0]?.blocks[0]?.text).toBe(
      'Mail to list@example.org is read by the editor of this memo.',
    );
    expect(sections[1]?.blocks.map(({ text }) => text)).toEqual([
      'A. Author\nExample Company\nPhone: +1 555 0100',
    ]);
  });
});

describe('double spacing', () => {
  // RFC 878, as RFC 783, 789, 814, 827, and 852, has a blank line after every line.
  it('makes one paragraph of the lines of a sentence, over a page break too (RFC 878)', () => {
    const document = fromFixture('rfc878');
    expect(blocksOf(document, '1')).toEqual([
      [
        'paragraph',
        '',
        'This RFC specifies the ARPANET 1822L Host Access Protocol, which will allow hosts to use logical addressing (i.e., host names that are independent of their physical location on the ARPANET) to communicate with each other. This new host access protocol is known as the ARPANET 1822L (for Logical) Host Access Protocol,',
      ],
      ['list_item 1', '', 'Section 2.2.4 was rewritten for clarity.'],
    ]);
    // Two blank lines stand between its paragraphs.
    expect(blocksOf(document, '2.1')?.slice(0, 2)).toEqual([
      [
        'paragraph',
        '',
        'The 1822 protocol defines one form of host specification, and the 1822L protocol defines two additional ways to identify network hosts. These three forms are 1822 addresses, 1822L names, and 1822L addresses.',
      ],
      [
        'paragraph',
        '',
        '1822 addresses are the 24-bit host addresses found in 1822 leaders. They have the following format:',
      ],
    ]);
  });

  const line = '   and the words of this sentence go on in the next line of it';
  const single = [line, line, line, ''];
  const spaced = (count: number) => Array.from({ length: count + 1 }, () => [line, '']).flat();
  const paragraphs = (...lines: string[]) => textOf(fromLines(...lines)).length;

  it('takes five sentences that go on below a blank line', () => {
    expect(paragraphs(...spaced(4))).toBe(5);
    expect(paragraphs(...spaced(5))).toBe(1);
  });

  it('takes more of them than of sentences that go on in the next line', () => {
    // Six lines go on in the next line, and two below a blank one.
    const plain = Array.from({ length: 3 }, () => single).flat();
    expect(paragraphs(...plain, '', ...spaced(4))).toBe(3 + 5);
    expect(paragraphs(...plain, '', ...spaced(5))).toBe(2);
  });

  it('is no list of long items with the bullet o', () => {
    const item = '   o  Items stand below a blank line, and each of them is long';
    const items = Array.from({ length: 9 }, () => [item, '']).flat();
    const document = fromLines('1.  Scope', '', ...items, '2.  Model', '', ...items);
    expect(headingsOf(document)).toEqual(['1 | Scope', '2 | Model']);
    expect(blocksOf(document, '1')).toHaveLength(9);
  });
});

describe('the words of a page', () => {
  const page = /\[Page \w+\]/;
  it.each<[string, Furniture]>([
    ['rfc197', { footer: page }],
    ['rfc739', { footer: page, header: /^NWG\/RFC# 739|^(?:Assigned|References)\b/ }],
    [
      'rfc791',
      {
        footer: page,
        header: /^ *September 1981$|^ *(?:Internet Protocol|Introduction|Overview)$/,
      },
    ],
    ['rfc821', { footer: page, header: /^(?:RFC 821|August 1982)|^ *Simple Mail Transfer P/ }],
    ['rfc854', { footer: page, header: /^RFC 854 / }],
    ['rfc878', { footer: /^ +- \w+ -$/, header: /^1822L Host Access Protocol {9}|^ +RFC 878$/ }],
    ['rfc987', { footer: page, header: /^RFC 987 |^Mapping between X/ }],
    ['rfc1035', {}],
    ['rfc1058', { footer: page, header: /^RFC 1058 / }],
    ['rfc1122', { footer: page, header: /^RFC1122 / }],
    ['rfc1149', { footer: page, header: /^RFC 1149 / }],
    ['rfc1812', {}],
    ['rfc2046', { header: /^RFC 2046 {3}/ }],
    ['rfc2119', { footer: page, header: /^RFC 2119 {3}/ }],
    ['rfc2326', { footer: page, header: /^RFC 2326 / }],
    ['rfc2328', { footer: page, header: /^RFC 2328 / }],
    ['rfc5246', {}],
    ['rfc6749', { footer: page, header: /^RFC 6749 / }],
    ['rfc7541', { footer: page, header: /^RFC 7541 / }],
    ['rfc7994', { footer: page, header: /^RFC 7994 / }],
    ['rfc8446', { footer: page }],
  ])('are all in the document, in their order, and nothing else is: %s', (name, furniture) => {
    const html = fixtureText(`ietf/${name}.html`);
    const words = printedWords(printedText(html), furniture);
    expect(words.length).toBeGreaterThan(50);
    expect(documentWords(fromHtml(html).sections)).toEqual(words);
  });

  it('are all in the document of a text file', () => {
    const text = fixtureText('ietf/draft-2005.txt');
    const words = printedWords(text, { footer: page, header: /^draft-ietf-tls-rfc4346-bis-00/ });
    expect(documentWords(readPagedText(text, source).sections)).toEqual(words);
  });

  // The numbers of RFC 1305 come from its table of contents, and "III.A.1" is printed "1.".
  it.each<[string, Furniture, (number?: string) => string | undefined]>([
    ['rfc1305', {}, (number) => (number === 'H' ? 'H' : undefined)],
    [
      'rfc733',
      { header: /^Standard for the|^(?:II|III|IV)\. [A-Z][a-z]|^ {1,2}[AB]\. [A-Z][a-z]/ },
      (number) => number?.split('.').at(-1),
    ],
  ])('are all in a document whose numbers are not as printed: %s', (name, furniture, printedAs) => {
    const [html = ''] = fixtureText(`ietf/${name}.html`).split(/(?=<pre[^>]*>Standard.* 25\n)/);
    const sections = fromHtml(html).sections.map(({ number, ...section }): ParsedSection => {
      const shown = printedAs(number);
      return shown === undefined ? section : { ...section, number: shown };
    });
    expect(documentWords(sections)).toEqual(printedWords(printedText(html), furniture));
  });
});

describe('a line of a document that marks no headings', () => {
  const prose = (name: string) => [
    `   The ${name} of this protocol is told in lines that are as long as a`,
    '   page has room for, three columns in from its left edge.',
    '',
  ];
  /** The sections that open after "1.  Scope" and "2.  Model" when these lines come next. */
  const opened = (...lines: string[]) =>
    headingsOf(
      fromLines('1.  Scope', '', ...prose('scope'), '2.  Model', '', ...prose('model'), ...lines),
    ).slice(2);
  const opens = (line: string) => opened(line, '', ...prose('rest'));

  it.each([
    ['the next number', '3.  Rules', ['3 | Rules']],
    ['a first subsection', '2.1  Rules', ['2.1 | Rules']],
    ['one inside the text', '   2.1.  Rules', ['2.1 | Rules']],
    ['a word that begins in lowercase and has a capital', '3.  ftpServer', ['3 | ftpServer']],
    ['an abbreviation at its end', '3.  Example, Inc.', ['3 | Example, Inc.']],
    ['70 characters', `3.  R${'u'.repeat(69)}`, [`3 | R${'u'.repeat(69)}`]],
    ['a name before a row of dashes', '3.  Rules -----', ['3 | Rules']],
    ['an appendix', 'Appendix A.  Rules', ['A | Rules']],
    ['a section of one', 'Appendix A.1  Rules', ['A.1 | Rules']],
    ['an annex', 'ANNEX B - Rules', ['B | Rules']],
    [
      'a known name',
      'Security Considerations',
      ['security-considerations | Security Considerations'],
    ],
    ['a centred name', `${' '.repeat(30)}Abstract`, ['abstract | Abstract']],
  ])('is a heading: %s', (_, line, expected) => {
    expect(opens(line)).toEqual(expected);
  });

  it.each([
    ['a number that comes later', '4.  Rules'],
    ['the same number', '2.  Rules'],
    ['a third subsection without a first', '2.3  Rules'],
    ['a number in the text', '   3  octets are read before the next one'],
    ['a list item below the text', '      3.  Rules are read before the others'],
    ['the end of a sentence', '3.  Rules are read before the others.'],
    ['a word in lowercase', '3.  rules are read'],
    ['71 characters', `3.  R${'u'.repeat(70)}`],
    ['a row of a table', '3.  Rules    12    yes'],
    ['no word', '3.  7 + 5'],
    ['a letter', 'C  Rules'],
    ['a sentence on an appendix', 'Appendix A has the rules for this protocol.'],
    ['a name that is not known', 'Security of the Protocol'],
    ['a known name with more behind it', 'Security considerations are in section 1'],
    ['a known name in the text', '     Security Considerations'],
  ])('is no heading: %s', (_, line) => {
    expect(opens(line)).toEqual([]);
  });

  it('is no heading when it does not stand alone', () => {
    expect(opened('   The rules are read first.', '3.  Rules', '', ...prose('rest'))).toEqual([]);
    expect(opened('3.  Rules', '   The rules are read first.', '', ...prose('rest'))).toEqual([]);
  });

  it('is the title of the appendix above it, up to 60 characters', () => {
    const below = (length: number) =>
      opened('Appendix A', '', `R${'u'.repeat(length - 1)}`, '', ...prose('rest'));
    expect(below(60)).toEqual([`A | R${'u'.repeat(59)}`]);
    expect(below(61)).toEqual(['A | Appendix A']);
  });

  it('leaves out up to three numbers below the top level', () => {
    const [first, last] = [
      ['2.1  Rules', '', ...prose('rules')],
      (n: number) => [`2.${n}  Limits`, '', ...prose('limits')],
    ] as const;
    expect(opened(...first, ...last(4))).toEqual(['2.1 | Rules', '2.4 | Limits']);
    expect(opened(...first, ...last(5))).toEqual(['2.1 | Rules']);
  });

  // RFC 5322 § 7 comes after its appendices.
  it('has numbers that go on after the appendices', () => {
    expect(
      opened('Appendix A.  Rules', '', ...prose('rules'), '3.  References', '', ...prose('rest')),
    ).toEqual(['A | Rules', '3 | References']);
  });

  /** Two numbered items in section 1, so many columns in, and then section 2. */
  const withItems = (column: number) => {
    const items = ['1.  Read the next line', '2.  Write it'];
    return fromLines(
      ...['1.  Scope', '', ...prose('scope'), '   These are the steps:', ''],
      ...items.flatMap((item) => [' '.repeat(column) + item, '']),
      ...['2.  Model', '', ...prose('model')],
    );
  };

  it('is a list item among numbered sections', () => {
    const document = withItems(6);
    expect(headingsOf(document)).toEqual(['1 | Scope', '2 | Model']);
    expect(blocksOf(document, '1')?.slice(2)).toEqual([
      ['list_item 2', '1.', 'Read the next line'],
      ['list_item 2', '2.', 'Write it'],
    ]);
  });

  // "2.  Write it" would take the number of the section that comes later at the margin.
  it('is a list item in the column of the text when its number comes again at the margin', () => {
    const document = withItems(3);
    expect(headingsOf(document)).toEqual(['1 | Scope', '2 | Model']);
    expect(blocksOf(document, '1')?.slice(2)).toEqual([
      ['list_item 1', '1.', 'Read the next line'],
      ['list_item 1', '2.', 'Write it'],
    ]);
  });

  // RFC 97 and RFC 1026 have headings in both places. RFC 675 has its references read as sections 8 to 14 for this.
  it('is a heading in the column of the text when its number comes nowhere else', () => {
    expect(opens('   3.  Rules')).toEqual(['3 | Rules']);
    const wrapped = ['3.  rules are read, and this line begins with a number', ''];
    expect(opened('   3.  Rules', '', ...prose('rest'), ...wrapped)).toEqual(['3 | Rules']);
  });

  it('is no row of a table that has a number in front and no words', () => {
    const row = (title: string) =>
      headingsOf(
        fromHtml(
          `<pre>Counts\n\n<span class="h2"><a class="selflink" id="section-1" href="#section-1">1</a>  ${title}</span>  86     100\n\n   Words.\n</pre>`,
        ),
      );
    expect(row('487.6')).toEqual(['front | Listed title']);
    expect(row('Hops')).toEqual(['front | Listed title', '1 | Hops']);
  });

  // RFC 1011 has "OTHER REFERENCES:" under each of its protocols.
  it('is a label when it comes back more than three times', () => {
    const labels = (times: number) =>
      opened(...Array.from({ length: times }, () => ['References:', '', ...prose('rest')]).flat());
    expect(labels(3)).toEqual(
      ['references', 'references~2', 'references~3'].map((id) => `${id} | References`),
    );
    expect(labels(4)).toEqual([]);
  });

  it('is a heading above a rule of about its length', () => {
    const above = (length: number) =>
      opened('Flow control', '-'.repeat(length), '', ...prose('rest'));
    for (const length of [10, 12, 14]) {
      expect(above(length)).toEqual(['flow-control | Flow control']);
    }
    for (const length of [9, 15]) expect(above(length)).toEqual([]);
  });

  it('is an entry in a table of contents that has only three', () => {
    const table = ['Contents', '', '1.  Scope', '2.  Model', '3.  Rules', ''];
    const body = [
      ...['1.  Scope', '', ...prose('scope'), '2.  Model', '', ...prose('model')],
      ...['3.  Rules', '', ...prose('rules')],
    ];
    expect(headingsOf(fromLines(...table, ...body))).toEqual([
      'contents | Contents',
      '1 | Scope',
      '2 | Model',
      '3 | Rules',
    ]);
  });
});

describe('a table of contents typed here', () => {
  const text = (name: string) => ['', `   The ${name} is told here.`, ''];

  it('gives a number that goes on from part to part no part of its own', () => {
    const document = fromLines(
      ...['Contents', '', '   I.   FIRST ............ 1', '        1.  Scope ........ 1'],
      ...[
        '        2.  Model ........ 2',
        '   II.  SECOND ........... 3',
        '        3.  Rules ........ 3',
        '',
      ],
      ...['I.  FIRST', '', '1.  Scope', ...text('scope'), '2.  Model', ...text('model')],
      ...['II.  SECOND', '', '3.  Rules', ...text('rules')],
    );
    expect(headingsOf(document)).toEqual([
      'contents | Contents',
      'I | FIRST',
      '1 | Scope',
      '2 | Model',
      'II | SECOND',
      '3 | Rules',
    ]);
  });

  it('has no headings when it is too short to be read as one', () => {
    const document = fromLines(
      ...['Table of Contents', '', '1.  Scope ........ 2', '', '2.  Model ........ 3', ''],
      ...['1.  Scope', ...text('scope'), '2.  Model', ...text('model')],
    );
    expect(headingsOf(document)).toEqual([
      'table-of-contents | Table of Contents',
      '1 | Scope',
      '2 | Model',
    ]);
  });

  // RFC 1305 has "H.  Appendix H. Analysis of …", and others give an appendix the next number.
  it('has the letter of an appendix once, and keeps it behind a number', () => {
    const names = ['Scope', 'Model', 'Rules', 'Appendix A.  Old Rules'];
    const last = 'Appendix B.  Older Rules';
    const document = fromLines(
      ...['Contents', '', ...names.map((name, i) => `   ${i + 1}.  ${name} ........ ${i + 1}`)],
      ...[`   B.  ${last} ........ 5`, ''],
      ...names.flatMap((name, i) => [`${i + 1}.  ${name}`, ...text(name)]),
      ...[last, ...text('end')],
    );
    expect(headingsOf(document).slice(3)).toEqual([
      '3 | Rules',
      '4 | Appendix A. Old Rules',
      'B | Older Rules',
    ]);
  });

  it('ends the numbers of sections, so that the references after them have none', () => {
    const names = ['Scope', 'Model', 'Rules', 'References'];
    const document = fromLines(
      ...['Contents', '', ...names.map((name, i) => `   ${i + 1}.  ${name} ........ ${i + 1}`), ''],
      ...names.flatMap((name, i) => [`${i + 1}.  ${name}`, ...text(name)]),
      ...['5  Postel and The Internet Protocol', ''],
    );
    expect(headingsOf(document)).toEqual([
      'contents | Contents',
      ...names.map((name, i) => `${i + 1} | ${name}`),
    ]);
  });
});

describe('parts with Roman numbers and no table of contents', () => {
  it('have the numbers that start again in each', () => {
    const text = ['', '   Words are read in this part.', ''];
    const document = fromLines(
      ...['I.  FIRST', '', '1.  Scope', ...text, '2.  Model', ...text],
      ...['II.  SECOND', '', '1.  Reading', ...text, '2.  Writing', ...text],
    );
    expect(headingsOf(document)).toEqual([
      'I | FIRST',
      'I.1 | Scope',
      'I.2 | Model',
      'II | SECOND',
      'II.1 | Reading',
      'II.2 | Writing',
    ]);
  });
});

describe('the markup of a line', () => {
  const marked = (number: string, title: string) =>
    `<span class="h2"><a class="selflink" id="section-${number}" href="#section-${number}">${number}</a>${title}</span>`;

  it('makes no heading of a line in a figure', () => {
    const html = `<pre>${marked('1', '.  Scope')}\n\n   Words.\n\n   01 r r a\n   ${marked('2', ' c c a where a is an amount')}\n   03 x x a\n</pre>`;
    expect(headingsOf(fromHtml(html))).toEqual(['1 | Scope']);
  });

  it('makes no heading of a line with an address in front, such as 127.1', () => {
    const html = (title: string) =>
      `<pre>${marked('1', '.  Scope')}\n\n   Words.\n\n${marked('127.1', title)}\n\n   Words.\n</pre>`;
    expect(headingsOf(fromHtml(html('  Loopback Host')))).toEqual(['1 | Scope']);
    expect(headingsOf(fromHtml(html('.  Loopback Host')))).toEqual([
      '1 | Scope',
      '127.1 | Loopback Host',
    ]);
  });

  it('leaves the number of a marked heading to it, and the first number too', () => {
    const words = '\n\n   Words are read.\n\n';
    const item = `<pre>${marked('1', '.  Scope')}${words}2.  Write it${words}${marked('2', '.  Model')}${words}</pre>`;
    expect(headingsOf(fromHtml(item))).toEqual(['1 | Scope', '2 | Model']);
    const first = `<pre>   1.  Read it first${words}${marked('3', '.  Rules')}${words}</pre>`;
    expect(headingsOf(fromHtml(first))).toEqual(['front | Listed title', '3 | Rules']);
  });

  it('has eight columns for a tab, and the characters that entities stand for', () => {
    const document = fromHtml(
      '<pre>\ta &lt;b&gt;\t&amp;c = 1\n\n   <i>Words</i> are read.\n</pre>',
    );
    expect(blocksOf(document, 'front')).toEqual([
      ['code', '', 'a <b>        &c = 1'],
      ['paragraph', '', 'Words are read.'],
    ]);
  });
});

describe('the titles of a document that numbers nothing', () => {
  /** Two paragraphs, so many columns in. */
  const text = (column: number, name: string) =>
    [
      'is told in lines as long as a page has room for, and no line',
      'ends before the next word would have gone over its edge.',
    ]
      .map((line, i) => ' '.repeat(column) + (i === 0 ? `The ${name} ${line}` : line))
      .concat('');
  const titles = (column: number, ...list: string[]) =>
    headingsOf(
      fromLines(
        ...['MAIL SERVICE', '', ...text(column, 'mail'), ...text(column, 'service')],
        ...list,
        ...['HIDDEN HOSTS', '', ...text(column, 'host'), ...text(column, 'end')],
      ),
    );

  it('stand to the left of its text', () => {
    expect(titles(3)).toEqual(['mail-service | MAIL SERVICE', 'hidden-hosts | HIDDEN HOSTS']);
  });

  // One of the items can be read as a section, when it is the only number.
  it('are still read when a list in the text has numbers (RFC 771, 773)', () => {
    expect(titles(3, '      1.  Unchanged mail', '', '      2.  Changed mail', '')).toEqual([
      'mail-service | MAIL SERVICE',
      'hidden-hosts | HIDDEN HOSTS',
    ]);
  });

  it('give way to one number when there is only one of them', () => {
    const document = fromLines(
      ...['MAIL SERVICE', '', ...text(3, 'mail'), ...text(3, 'service')],
      ...['1.  Reading', '', ...text(3, 'rule'), ...text(3, 'end')],
    );
    expect(headingsOf(document)).toEqual(['front | Listed title', '1 | Reading']);
  });

  // A known limit: in RFC 734 and RFC 828 the text begins at the margin too, and nothing sets a title apart.
  it('are text in the column of the text', () => {
    expect(titles(0)).toEqual(['front | Listed title']);
  });

  it('are read beside one number, and not beside two', () => {
    const numbered = (...lines: string[]) =>
      titles(3, ...['OPEN HOSTS', ...lines].flatMap((line) => [line, '', ...text(3, 'rule')]));
    expect(numbered('1.  Reading')).toEqual([
      'mail-service | MAIL SERVICE',
      'open-hosts | OPEN HOSTS',
      'hidden-hosts | HIDDEN HOSTS',
    ]);
    expect(numbered('1.  Reading', '2.  Writing')).toEqual([
      'front | Listed title',
      '1 | Reading',
      '2 | Writing',
    ]);
  });

  // "1       487.6   288.7    86     100" is a row.
  it('are not the rows of a table that the RFC Editor marked (RFC 619)', () => {
    expect(fixtureText('ietf/rfc619.html')).toContain('id="section-1" href="#section-1">1</a>');
    expect(headingsOf(fromFixture('rfc619'))).toEqual(['front | Listed title']);
  });
});

describe('a section', () => {
  const lines = (count: number) =>
    Array.from({ length: count }, (_, i) => [
      `   ${'x'.repeat(i + 1)} is a line of its own.`,
      '',
    ]).flat();

  it('holds the whole document when there is no heading', () => {
    const { sections, title } = fromLines(...lines(2));
    expect(title).toBeUndefined();
    expect(sections).toEqual([
      {
        id: 'front',
        heading: 'Listed title',
        level: 1,
        informative: false,
        role: 'body',
        url: source.url,
        blocks: [
          { kind: 'paragraph', text: 'x is a line of its own.' },
          { kind: 'paragraph', text: 'xx is a line of its own.' },
        ],
      },
    ]);
  });

  it('on the status or the copyright is the text of the document from 13 blocks on', () => {
    const roleOf = (heading: string, count: number) =>
      fromLines(heading, '', ...lines(count)).sections.map(({ role }) => role);
    expect(roleOf('Status of this Memo', 12)).toEqual(['boilerplate']);
    expect(roleOf('Status of this Memo', 13)).toEqual(['body']);
    expect(roleOf('Copyright Notice', 13)).toEqual(['body']);
    expect(roleOf('Intellectual Property', 13)).toEqual(['boilerplate']);
  });

  it('has the role and the mark of the one it is in, and says itself that it is no rule', () => {
    const { sections } = fromLines(
      ...['1.  Scope', '', ...lines(2), '   This section is non-normative.', ''],
      ...['1.1  Terms', '', ...lines(1), '2.  References', '', ...lines(1)],
      ...['2.1  Books', '', ...lines(3), '   This section is non-normative.', ''],
    );
    expect(
      sections.map(({ id, level, role, informative }) => [id, level, role, informative]),
    ).toEqual([
      ['1', 1, 'body', true],
      ['1.1', 2, 'body', true],
      ['2', 1, 'references', false],
      ['2.1', 2, 'references', false],
    ]);
  });

  it('has the role of text when it is about what its heading names', () => {
    // RFC 1459 § 4.4.2 is about a command.
    const { sections } = fromLines(
      ...['1.  Messages', '', ...lines(1), '1.1  Sending messages', '', ...lines(1)],
      ...['1.1.1  Notice', '', ...lines(1), '2.  Notices', '', ...lines(1)],
    );
    expect(sections.map(({ id, role }) => [id, role])).toEqual([
      ['1', 'body'],
      ['1.1', 'body'],
      ['1.1.1', 'body'],
      ['2', 'boilerplate'],
    ]);
  });

  // The RFC Editor marks an anchor in the text of a section too, as RFC 768 does for its references.
  it('lists every fragment that leads to it, and its link names the first', () => {
    const { sections } = fromFixture('rfc768');
    expect(sections.at(-1)?.blocks.map(({ anchor, ids, marker }) => [marker, anchor, ids])).toEqual(
      ['1', '2', '3', '4', '5'].map((n) => [`[${n}]`, `ref-${n}`, [`ref-${n}`]]),
    );
    const [, , , , five, six] = fromFixture('rfc6749').sections.slice(-1).concat(sections);
    expect([five?.anchor, five?.ids, six?.anchor]).toEqual([undefined, undefined, 'page-2']);
  });
});

describe('a page without text', () => {
  it.each([
    ['an empty page', ''],
    ['a page with text that is not the document', '<h1>RFC 9999</h1><pre>\n \n</pre><p>Search</p>'],
  ])('is a failure of the publisher: %s', (_, html) => {
    expect(() => fromHtml(html)).toThrowError(
      expect.objectContaining({
        code: JsonRpcErrorCode.ServiceUnavailable,
        data: expect.objectContaining({ reason: 'source_unavailable', url: source.url }),
      }),
    );
  });
});
