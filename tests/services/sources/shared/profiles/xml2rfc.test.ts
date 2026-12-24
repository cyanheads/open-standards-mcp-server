/**
 * @fileoverview Pages made by xml2rfc 2.35 and later: excerpts of RFC 8650, 9110, 9293, and 9846 and of an Internet-Draft, against values written by hand from the pages, and short pieces for what those don't have.
 * @module tests/services/sources/shared/profiles/xml2rfc
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedSection } from '../../../../../src/domain/model.js';
import { readHtml } from '../../../../../src/services/sources/shared/html-reader.js';
import { xml2rfc } from '../../../../../src/services/sources/shared/profiles/xml2rfc.js';
import { fixtureText } from '../../../../helpers/fixtures.js';
import {
  documentIds,
  documentWords,
  firstWords,
  pageIds,
  pageWords,
  wordsAt,
} from '../../../../helpers/page-words.js';

const URL = 'https://www.rfc-editor.org/rfc/rfc9110.html';
const read = (html: string) => readHtml([{ html, url: URL }], xml2rfc);

const PAGES = {
  rfc8650: 'ietf/rfc8650.html',
  rfc9110: 'ietf/rfc9110.html',
  rfc9293: 'ietf/rfc9293.html',
  rfc9846: 'ietf/rfc9846.html',
  draft: 'ietf/draft-ietf-httpapi-idempotency-key-header-07.html',
} as const;
type Page = keyof typeof PAGES;
const sectionsOf = (page: Page) => read(fixtureText(PAGES[page])).sections;

function section(page: Page, id: string): ParsedSection {
  const found = sectionsOf(page).find((each) => each.id === id);
  if (found === undefined) throw new Error(`${page} has no section ${id}.`);
  return found;
}

/** A block that has its own id and no other. */
const at = (anchor: string, text: string, more: Partial<Block> = {}): Block => ({
  kind: 'paragraph',
  text,
  anchor,
  ids: [anchor],
  ...more,
});

describe('RFC 9110', () => {
  const page = fixtureText(PAGES.rfc9110);

  it('has its title from the page and not from the window', () => {
    const { complete, pageTitle, title } = read(page);
    expect({ complete, pageTitle, title }).toEqual({
      complete: true,
      pageTitle: 'RFC 9110: HTTP Semantics',
      title: 'HTTP Semantics',
    });
  });

  it('has these sections', () => {
    const rows = sectionsOf('rfc9110').map(
      ({ anchor, heading, id, level, number, parent, role }) => [
        id,
        number,
        heading,
        level,
        parent,
        role,
        anchor,
      ],
    );
    const none = undefined;
    expect(rows).toEqual([
      ['front', none, 'HTTP Semantics', 1, none, 'front', none],
      ['abstract', none, 'Abstract', 1, none, 'body', 'section-abstract'],
      [
        'status-of-this-memo',
        none,
        'Status of This Memo',
        1,
        none,
        'boilerplate',
        'section-boilerplate.1',
      ],
      [
        'copyright-notice',
        none,
        'Copyright Notice',
        1,
        none,
        'boilerplate',
        'section-boilerplate.2',
      ],
      ['table-of-contents', none, 'Table of Contents', 1, none, 'toc', 'section-toc.1'],
      ['1', '1', 'Introduction', 1, none, 'body', 'section-1'],
      ['1.4', '1.4', 'Specifications Obsoleted by This Document', 2, '1', 'body', 'section-1.4'],
      ['2', '2', 'Conformance', 1, none, 'body', 'section-2'],
      ['2.2', '2.2', 'Requirements Notation', 2, '2', 'body', 'section-2.2'],
      ['5', '5', 'Fields', 1, none, 'body', 'section-5'],
      ['5.6', '5.6', 'Common Rules for Defining Field Values', 2, '5', 'body', 'section-5.6'],
      ['5.6.2', '5.6.2', 'Tokens', 3, '5.6', 'body', 'section-5.6.2'],
      ['9', '9', 'Methods', 1, none, 'body', 'section-9'],
      ['9.3', '9.3', 'Method Definitions', 2, '9', 'body', 'section-9.3'],
      ['9.3.4', '9.3.4', 'PUT', 3, '9.3', 'body', 'section-9.3.4'],
      ['15', '15', 'Status Codes', 1, none, 'body', 'section-15'],
      ['15.5', '15.5', 'Client Error 4xx', 2, '15', 'body', 'section-15.5'],
      ['15.5.5', '15.5.5', '404 Not Found', 3, '15.5', 'body', 'section-15.5.5'],
      ['15.6', '15.6', 'Server Error 5xx', 2, '15', 'body', 'section-15.6'],
      ['15.6.4', '15.6.4', '503 Service Unavailable', 3, '15.6', 'body', 'section-15.6.4'],
      ['19', '19', 'References', 1, none, 'references', 'section-19'],
      ['19.1', '19.1', 'Normative References', 2, '19', 'references', 'section-19.1'],
      ['19.2', '19.2', 'Informative References', 2, '19', 'references', 'section-19.2'],
      ['A', 'A', 'Collected ABNF', 1, none, 'body', 'appendix-A'],
      ['B', 'B', 'Changes from Previous RFCs', 1, none, 'changes', 'appendix-B'],
      ['B.1', 'B.1', 'Changes from RFC 2818', 2, 'B', 'changes', 'appendix-B.1'],
      ['C', none, 'Acknowledgements', 1, none, 'acknowledgements', 'appendix-C'],
      ['D', none, 'Index', 1, none, 'back-index', 'appendix-D'],
      ['E', none, "Authors' Addresses", 1, none, 'boilerplate', 'appendix-E'],
    ]);
    expect(sectionsOf('rfc9110').filter(({ informative }) => informative)).toEqual([]);
  });

  it('keeps every fragment that lands on a heading, those of the older specifications too', () => {
    const { ids, url } = section('rfc9110', '15.6.4');
    expect(url).toBe(`${URL}#section-15.6.4`);
    expect(ids).toEqual(['status.503', 'section-15.6.4', 'name-503-service-unavailable']);
  });

  it('has the facts of its title page as pairs', () => {
    const { blocks } = section('rfc9110', 'front');
    expect(blocks.slice(0, 3)).toEqual([
      {
        kind: 'definition',
        text: 'Stream:\nInternet Engineering Task Force (IETF)',
        terms: ['Stream:'],
        ids: ['external-metadata', 'internal-metadata', 'identifiers'],
      },
      { kind: 'definition', text: 'RFC:\n9110', terms: ['RFC:'] },
      { kind: 'definition', text: 'STD:\n97', terms: ['STD:'] },
    ]);
    expect(blocks.slice(-6).map(({ text }) => text)).toEqual([
      'Authors:\nR. Fielding, Ed.',
      'Adobe',
      'M. Nottingham, Ed.',
      'Fastly',
      'J. Reschke, Ed.',
      'greenbytes',
    ]);
  });

  it('has a table with its caption before it', () => {
    expect(section('rfc9110', '1.4').blocks).toEqual([
      { kind: 'paragraph', text: 'Table 1' },
      {
        kind: 'table',
        text: [
          'Title\tReference\tSee',
          'HTTP Over TLS\t[RFC2818]\tB.1',
          'HTTP/1.1 Message Syntax and Routing [*]\t[RFC7230]\tB.2',
        ].join('\n'),
        headerRows: 1,
        ids: ['table-1'],
      },
      at(
        'section-1.4-2',
        '[*] This document only obsoletes the portions of RFC 7230 that are independent of the HTTP/1.1 messaging syntax and connection management; the remaining bits of RFC 7230 are obsoleted by "HTTP/1.1" [HTTP/1.1].',
      ),
    ]);
  });

  it('has its tagged keywords, quoted ones included', () => {
    expect(section('rfc9110', '2.2').blocks.map(({ keywords }) => keywords)).toEqual([
      [
        'MUST',
        'MUST NOT',
        'REQUIRED',
        'SHALL',
        'SHALL NOT',
        'SHOULD',
        'SHOULD NOT',
        'RECOMMENDED',
        'NOT RECOMMENDED',
        'MAY',
        'OPTIONAL',
      ],
      ['MUST NOT', 'MUST NOT'],
    ]);
  });

  it('has its grammar as printed, and the ids of a box on the text in it', () => {
    expect(section('rfc9110', '5.6.2').blocks).toMatchObject([
      { anchor: 'section-5.6.2-1', ids: ['rule.token.separators', 'section-5.6.2-1'] },
      at(
        'section-5.6.2-2',
        [
          '  token          = 1*tchar',
          '',
          `  tchar          = "!" / "#" / "$" / "%" / "&" / "'" / "*"`,
          '                 / "+" / "-" / "." / "^" / "_" / "`" / "|" / "~"',
          '                 / DIGIT / ALPHA',
          '                 ; any VCHAR, except delimiters',
        ].join('\n'),
        { kind: 'code' },
      ),
      {
        kind: 'paragraph',
        text: 'Many HTTP field values are defined using common syntax components, separated by whitespace or specific delimiting characters. Delimiters are chosen from the set of US-ASCII visual characters not allowed in a token (DQUOTE and "(),/:;<=>?@[\\]{}").',
        anchor: 'section-5.6.2-3',
        ids: ['delimiters', 'section-5.6.2-3'],
      },
    ]);
  });

  // xml2rfc before version 3.15 puts the class on the `pre`, and later ones on the box around it.
  it('names the language of its grammar', () => {
    expect(section('rfc9110', '5.6.2').blocks[1]?.language).toBe('abnf9110');
  });

  it('has a list with letters', () => {
    const [created, example, ...items] = section('rfc9110', '9.3.4').blocks;
    expect(created?.keywords).toEqual(['MUST', 'MUST']);
    expect(example?.text.endsWith('the origin server ought to do one of:')).toBe(true);
    expect(items).toEqual([
      at('section-9.3.4-5.1', 'reconfigure the target resource to reflect the new media type;', {
        kind: 'list_item',
        marker: 'a.',
        depth: 1,
        ids: ['section-9.3.4-5', 'section-9.3.4-5.1'],
      }),
      at(
        'section-9.3.4-5.2',
        'transform the PUT representation to a format consistent with that of the resource before saving it as the new resource state; or,',
        { kind: 'list_item', marker: 'b.', depth: 1 },
      ),
      at(
        'section-9.3.4-5.3',
        'reject the request with a 415 (Unsupported Media Type) response indicating that the target resource is limited to "text/html", perhaps including a link to a different resource that would be a suitable target for the new representation.',
        { kind: 'list_item', marker: 'c.', depth: 1 },
      ),
    ]);
  });

  it('has an aside as a note', () => {
    expect(section('rfc9110', '15.6.4').blocks[1]).toEqual({
      kind: 'note',
      text: 'Note: The existence of the 503 status code does not imply that a server has to use it when becoming overloaded. Some servers might simply refuse the connection.',
      anchor: 'section-15.6.4-2.1',
      ids: ['section-15.6.4-2', 'section-15.6.4-2.1'],
      informative: true,
    });
  });

  it('has a reference as a pair, and one that names several RFCs whole', () => {
    expect(section('rfc9110', '19.1').blocks).toEqual([
      {
        kind: 'definition',
        text: '[CACHING]\nFielding, R., Ed., Nottingham, M., Ed., and J. Reschke, Ed., "HTTP Caching", STD 98, RFC 9111, DOI 10.17487/RFC9111, June 2022, <https://www.rfc-editor.org/info/rfc9111>.',
        terms: ['[CACHING]'],
        ids: ['CACHING'],
      },
    ]);
    expect(section('rfc9110', '19.2').blocks.map(({ ids, kind }) => [kind, ids])).toEqual([
      ['definition', ['BCP13', 'RFC4289']],
      ['paragraph', ['RFC6838']],
      ['paragraph', undefined],
    ]);
  });

  it('has the entries of its index below their letter', () => {
    expect(
      section('rfc9110', 'D').blocks.map(({ depth, kind, text }) => [kind, depth, text]),
    ).toEqual([
      ['list_item', 1, 'X'],
      ['definition', 2, 'x-compress (content coding)\nSection 8.4.1'],
      ['definition', 2, 'x-gzip (content coding)\nSection 8.4.1'],
    ]);
  });
});

describe('RFC 9293', () => {
  it('numbers the items of a list as printed, and keeps the powers of two', () => {
    const blocks = section('rfc9293', '3.4').blocks;
    expect(blocks[0]?.text).toContain('from 0 to 2^32 - 1. Since the space is finite');
    expect(blocks.slice(1, 6)).toEqual([
      at(
        'section-3.4-3',
        'The typical kinds of sequence number comparisons that the TCP implementation must perform include:',
      ),
      at(
        'section-3.4-4.1',
        'Determining that an acknowledgment refers to some sequence number sent but not yet acknowledged.',
        {
          kind: 'list_item',
          marker: '(a)',
          depth: 1,
          ids: ['section-3.4-4', 'section-3.4-4.1'],
        },
      ),
      at(
        'section-3.4-4.2',
        'Determining that all sequence numbers occupied by a segment have been acknowledged (e.g., to remove the segment from a retransmission queue).',
        { kind: 'list_item', marker: '(b)', depth: 1 },
      ),
      at(
        'section-3.4-4.3',
        'Determining that an incoming segment contains sequence numbers that are expected (i.e., that the segment "overlaps" the receive window).',
        { kind: 'list_item', marker: '(c)', depth: 1 },
      ),
      at(
        'section-3.4-5',
        'In response to sending data, the TCP endpoint will receive acknowledgments. The following comparisons are needed to process the acknowledgments:',
      ),
    ]);
  });

  it('keeps every fragment, that of a list with printed numbers too', () => {
    const ids = pageIds(fixtureText(PAGES.rfc9293), [LEFT_OUT.ears]);
    expect(ids).toContain('section-3.4-4');
    expect(documentIds(sectionsOf('rfc9293'))).toEqual(ids);
  });

  it('has a quotation as its paragraphs', () => {
    expect(section('rfc9293', '3.9.2.3').blocks.slice(1)).toEqual([
      at(
        'section-3.9.2.3-2.1',
        'An incoming SYN with an invalid source address MUST be ignored either by TCP or by the IP layer [(MUST-63)] (see Section 3.2.1.3).',
        { ids: ['section-3.9.2.3-2', 'section-3.9.2.3-2.1'], keywords: ['MUST'] },
      ),
      at(
        'section-3.9.2.3-2.2',
        'A TCP implementation MUST silently discard an incoming SYN segment that is addressed to a broadcast or multicast address [(MUST-57)].',
        { keywords: ['MUST'] },
      ),
    ]);
  });
});

describe('RFC 9846', () => {
  it('keeps the exponents of its limits', () => {
    const [, limit] = section('rfc9846', '5.2').blocks;
    expect(limit?.text).toBe(
      'An AEAD algorithm used in TLS 1.3 MUST NOT produce an expansion greater than 255 octets. An endpoint that receives a record from its peer with TLSCiphertext.length larger than 2^14 + 256 octets MUST terminate the connection with a "record_overflow" alert. This limit is derived from the maximum TLSInnerPlaintext length of 2^14 octets + 1 octet for ContentType + the maximum AEAD expansion of 255 octets.',
    );
    const [keys] = section('rfc9846', '5.5').blocks;
    expect(keys?.text).toContain('up to 2^(24.5) full-size records');
    expect(keys?.text).toContain('approximately 2^(-57) for');
  });
});

describe('RFC 8650, the first of its kind', () => {
  it('has its acknowledgments under their name, since their id is only a place', () => {
    expect(section('rfc8650', 'acknowledgments')).toMatchObject({
      heading: 'Acknowledgments',
      anchor: 'section-appendix.b',
      role: 'acknowledgements',
      url: `${URL}#section-appendix.b`,
    });
  });
});

describe('an Internet-Draft', () => {
  it('names the language of an example', () => {
    const [, example] = section('draft', '2.7').blocks;
    expect(example).toMatchObject({ kind: 'code', language: 'http-message' });
    expect(example?.text.split('\n').slice(0, 2)).toEqual([
      '    HTTP/1.1 400 Bad Request',
      '    Content-Type: application/problem+json',
    ]);
  });

  it('has a note of the working group as a section like others', () => {
    expect(section('draft', 'about-this-document')).toMatchObject({
      anchor: 'section-note.1',
      role: 'body',
    });
  });

  it('has the paragraphs of an item at its depth', () => {
    expect(
      section('draft', '2.6').blocks.map(({ depth, kind, text }) => [
        kind,
        depth,
        text.split(' ').slice(0, 3).join(' '),
      ]),
    ).toEqual([
      ['list_item', 1, 'First time request'],
      ['paragraph', 1, 'The resource SHOULD'],
      ['list_item', 1, 'Duplicate request (idempotency'],
      ['paragraph', 1, 'Retry'],
      ['paragraph', 1, 'The request was'],
      ['paragraph', 1, 'Concurrent Request'],
      ['paragraph', 1, 'The request was'],
    ]);
  });

  it('has a section that says nothing', () => {
    expect(section('draft', 'A')).toMatchObject({
      heading: 'Changes from Draft-06',
      role: 'changes',
      blocks: [],
    });
  });
});

/** What a document doesn't have of its page: the running header and footer, the title and the number, the signs that link to a paragraph, and the word before the letter of an appendix. */
const LEFT_OUT = {
  ears: /<table class="ears">[\s\S]*?<\/table>/g,
  number: /<h1 id="rfcnum">[^<]*<\/h1>/g,
  title: /<h1 id="title">[^<]*<\/h1>/g,
  appendix: /(?<=class="section-number selfRef">)Appendix /g,
};

describe.each<[Page, (keyof typeof LEFT_OUT)[]]>([
  ['rfc8650', ['ears', 'number', 'title']],
  ['rfc9110', ['ears', 'number', 'title', 'appendix']],
  ['rfc9293', ['ears', 'number', 'title']],
  ['rfc9846', ['ears', 'number', 'title']],
  ['draft', ['ears', 'title', 'appendix']],
])('the page of %s', (page, leftOut) => {
  const html = fixtureText(PAGES[page]);
  const sections = sectionsOf(page);

  it('is read without losing, adding, or moving a word', () => {
    const words = pageWords(
      html,
      leftOut.map((name) => LEFT_OUT[name]),
    );
    expect(words.length).toBeGreaterThan(70);
    expect(documentWords(sections)).toEqual(words);
  });

  it('has the text of each section and each block where their fragments land', () => {
    const [, ...linked] = sections;
    expect(linked.length).toBeGreaterThan(1);
    for (const { anchor = '', blocks, heading, number = '', url } of linked) {
      expect(url).toBe(`${URL}#${anchor}`);
      const label = /^appendix-[A-Z]$/.test(anchor) && number !== '' ? 'Appendix' : '';
      const printed = firstWords(`${label} ${number} ${heading}`);
      expect(wordsAt(html, anchor, printed.length)).toEqual(printed);
      for (const { anchor: fragment, terms = [], text } of blocks) {
        if (fragment === undefined) continue;
        // A term stands before the description that has the id.
        const start = firstWords(text.slice(terms.join('\n').length));
        expect([fragment, wordsAt(html, fragment, start.length)]).toEqual([fragment, start]);
      }
    }
  });
});

// RFC 9293 has one of its own above.
it.each<Page>(['rfc8650', 'rfc9110', 'rfc9846', 'draft'])(
  'every fragment of %s is kept',
  (page) => {
    const ids = pageIds(fixtureText(PAGES[page]), [LEFT_OUT.ears]);
    expect(ids.length).toBeGreaterThan(9);
    expect(documentIds(sectionsOf(page))).toEqual(ids);
  },
);

describe('what the excerpts do not have', () => {
  const body = (html: string) =>
    read(`<html><h2 id="name-x"><a class="section-number">1. </a>X</h2>${html}</html>`).sections[0]
      ?.blocks;

  it('is an e-mail address in the list of authors: its line is left out, and the others stay', () => {
    expect(
      body(
        '<address class="vcard"><div class="left"><span class="fn">Jane Doe</span></div><div class="email"><span>Email:</span> <a href="mailto:jane@example.com" class="email">jane@example.com</a></div><div class="url"><span>URI:</span> <a href="https://example.com/">https://example.com/</a></div></address>',
      )?.map(({ text }) => text),
    ).toEqual(['Jane Doe', 'URI: https://example.com/']);
  });

  it('is a pilcrow in the middle, and a list whose printed numbers hold more than one thing', () => {
    expect(
      body(
        '<span class="break"></span><dl class="olPercent"><dt>REQ1.</dt><dd id="section-1-1.1"><p id="section-1-1.1.1">A <span class="bcp14">MUST</span> b.<a href="#x" class="pilcrow">¶</a></p><dl class="olPercent"><dt>1)</dt><dd id="section-1-1.1.2.1">c</dd></dl></dd><dd class="break"></dd><dt>REQ2.</dt><dd id="section-1-1.2">d</dd></dl>',
      ),
    ).toEqual([
      at('section-1-1.1.1', 'A MUST b.', {
        kind: 'list_item',
        marker: 'REQ1.',
        depth: 1,
        ids: ['section-1-1.1', 'section-1-1.1.1'],
        keywords: ['MUST'],
      }),
      at('section-1-1.1.2.1', 'c', {
        kind: 'list_item',
        marker: '1)',
        depth: 2,
      }),
      at('section-1-1.2', 'd', { kind: 'list_item', marker: 'REQ2.', depth: 1 }),
    ]);
  });
});
