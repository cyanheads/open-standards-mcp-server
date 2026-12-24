/**
 * @fileoverview Pages made by Bikeshed and by the HTML Standard's own generator: excerpts of six WHATWG texts, against values written by hand from the pages, and short pieces for the boxes that those don't have.
 * @module tests/services/sources/shared/profiles/bikeshed
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedSection } from '../../../../../src/domain/model.js';
import { readHtml } from '../../../../../src/services/sources/shared/html-reader.js';
import { bikeshed } from '../../../../../src/services/sources/shared/profiles/bikeshed.js';
import { fixtureText } from '../../../../helpers/fixtures.js';
import {
  documentIds,
  documentWords,
  firstWords,
  pageIds,
  pageWords,
  wordsAt,
} from '../../../../helpers/page-words.js';

const URL = 'https://fetch.spec.whatwg.org/';
const read = (html: string) => readHtml([{ html, url: URL }], bikeshed);

const PAGES = {
  URL: 'whatwg/url.html',
  Fetch: 'whatwg/fetch.html',
  Infra: 'whatwg/infra.html',
  DOM: 'whatwg/dom.html',
  Scanning: 'whatwg/scanning.html',
  HTML: 'whatwg/html/forms.html',
  'Review Draft': 'whatwg/html/review-draft-2026-07.html',
} as const;
type Page = keyof typeof PAGES;
const sectionsOf = (page: Page) => read(fixtureText(PAGES[page])).sections;

function section(page: Page, id: string): ParsedSection {
  const found = sectionsOf(page).find((each) => each.id === id);
  if (found === undefined) throw new Error(`${page} has no section ${id}.`);
  return found;
}
const blocksOf = (page: Page, id: string) => section(page, id).blocks;

/** A step: its number, how deep it is, and its text. */
const steps = (blocks: readonly Block[]) =>
  blocks
    .filter(({ algorithm }) => algorithm)
    .map(({ depth, marker, text }) => [marker, depth, text.split(' ').slice(0, 6).join(' ')]);

const none = undefined;

describe('Fetch', () => {
  it('has these sections, with the anchors and the numbers of its headings', () => {
    expect(
      sectionsOf('Fetch').map(({ anchor, heading, informative, level, number, parent, role }) => [
        anchor,
        number,
        heading,
        level,
        parent,
        role,
        informative,
      ]),
    ).toEqual([
      [none, none, 'Fetch', 1, none, 'front', false],
      ['abstract', none, 'Abstract', 1, none, 'body', false],
      ['contents', none, 'Table of Contents', 1, none, 'toc', false],
      ['goals', none, 'Goals', 1, none, 'body', false],
      ['infrastructure', '2', 'Infrastructure', 1, none, 'body', false],
      ['http', '2.2', 'HTTP', 2, 'infrastructure', 'body', false],
      ['statuses', '2.2.3', 'Statuses', 3, 'http', 'body', false],
      ['http-extensions', '3', 'HTTP extensions', 1, none, 'body', false],
      ['http-cors-protocol', '3.3', 'CORS protocol', 2, 'http-extensions', 'body', false],
      [
        'http-new-header-syntax',
        '3.3.4',
        'HTTP new-header syntax',
        3,
        'http-cors-protocol',
        'body',
        false,
      ],
      [
        'x-content-type-options-header',
        '3.6',
        '`X-Content-Type-Options` header',
        2,
        'http-extensions',
        'body',
        false,
      ],
      [
        'should-response-to-request-be-blocked-due-to-nosniff?',
        '3.6.1',
        'Should response to request be blocked due to nosniff?',
        3,
        'x-content-type-options-header',
        'body',
        false,
      ],
      ['fetching', '4', 'Fetching', 1, none, 'body', false],
      [
        'http-network-or-cache-fetch',
        '4.6',
        'HTTP-network-or-cache fetch',
        2,
        'fetching',
        'body',
        false,
      ],
      ['cors-preflight-fetch', '4.8', 'CORS-preflight fetch', 2, 'fetching', 'body', false],
      ['cors-check', '4.10', 'CORS check', 2, 'fetching', 'body', false],
      // "This section and its subsections are informative only."
      ['background-reading', none, 'Background reading', 1, none, 'body', true],
      [
        'http-header-layer-division',
        none,
        'HTTP header layer division',
        2,
        'background-reading',
        'body',
        true,
      ],
      ['websocket-protocol', none, 'WebSockets', 2, 'background-reading', 'body', true],
      ['fetch-elsewhere', none, 'Using fetch in other standards', 1, none, 'body', false],
      ['ipr', none, 'Intellectual property rights', 1, none, 'boilerplate', false],
      ['idl-index', none, 'IDL Index', 1, none, 'back-index', false],
    ]);
  });

  it('tells a term from the section of the same name', () => {
    const { anchor, blocks } = section('Fetch', 'cors-preflight-fetch');
    expect(anchor).toBe('cors-preflight-fetch');
    expect(blocks[1]).toEqual({
      kind: 'paragraph',
      text: 'To CORS-preflight fetch, given fetchParams (a fetch params):',
      defines: [{ term: 'CORS-preflight fetch', id: 'cors-preflight-fetch-0' }],
      anchor: 'cors-preflight-fetch-0',
      ids: ['cors-preflight-fetch-0'],
    });
  });

  it('has nested steps as steps, and an open issue among them as one', () => {
    const { blocks } = section('Fetch', 'http-network-or-cache-fetch');
    expect(steps(blocks)).toEqual([
      ['1.', 1, 'If response’s status is 401, httpRequest’s'],
      ['1.', 2, 'Needs testing: multiple `WWW-Authenticate` headers, missing,'],
      ['2.', 2, 'If request’s body is non-null, then:'],
      ['1.', 3, 'If request’s body’s source is null,'],
      ['2.', 3, 'Set request’s body to the body'],
      ['3.', 2, 'If request’s use-URL-credentials flag is unset'],
      ['1.', 3, 'If fetchParams is canceled, then return'],
      ['2.', 3, 'Let username and password be the'],
      ['3.', 3, 'Set the username given request’s current'],
      ['4.', 3, 'Set the password given request’s current'],
      ['4.', 2, 'Set response to the result of'],
      ['2.', 1, 'Return response. Typically response’s body’s stream'],
    ]);
    expect(blocks[2]).toEqual({
      kind: 'list_item',
      text: 'Needs testing: multiple `WWW-Authenticate` headers, missing, parsing issues.',
      marker: '1.',
      depth: 2,
      algorithm: true,
      informative: true,
      label: 'issue',
      anchor: 'issue-da951794',
      ids: ['issue-da951794'],
    });
    // "Typically" begins a note within the step, which stays a rule.
    expect(blocks.at(-1)?.informative).toBeUndefined();
  });

  it('has a note in a step at the depth of the step', () => {
    expect(blocksOf('Fetch', 'cors-check')[3]).toEqual({
      kind: 'note',
      text: 'Null is not `null`.',
      depth: 1,
      informative: true,
    });
  });

  it('has a warning and an open issue as notes that say so', () => {
    expect(blocksOf('Fetch', 'fetch-elsewhere').slice(1)).toEqual([
      {
        kind: 'note',
        text: 'Always ask domain experts for review.',
        informative: true,
        label: 'warning',
      },
      {
        kind: 'note',
        text: 'This is a work in progress.',
        informative: true,
        label: 'issue',
        anchor: 'issue-584d31d2',
        ids: ['issue-584d31d2'],
      },
    ]);
  });

  it('keeps the lines and the spaces of a grammar, and the term marked in it', () => {
    const [, code] = blocksOf('Fetch', 'http-new-header-syntax');
    expect(code).toMatchObject({ kind: 'code', defines: [{ term: 'wildcard', id: 'wildcard' }] });
    expect(code?.text.split('\n').slice(0, 5)).toEqual([
      'Access-Control-Request-Method    = method',
      'Access-Control-Request-Headers   = 1#field-name',
      '',
      'wildcard                         = "*"',
      'Access-Control-Allow-Origin      = origin-or-null / wildcard',
    ]);
  });

  it('has the language that the code in a block names, and not one from a sentence', () => {
    expect(blocksOf('Fetch', 'http-new-header-syntax')[1]?.language).toBe('abnf');
    const html = '<h1>T</h1><h2 id="a">A</h2>';
    const [block] =
      read(`${html}<p>a <code class="lang-js">b</code></p>`).sections[0]?.blocks ?? [];
    expect(block).toEqual({ kind: 'paragraph', text: 'a b' });
  });
});

describe('the URL Standard', () => {
  it('has the cases of a switch as items, with every condition of one above its text', () => {
    const { blocks } = section('URL', 'origin');
    expect(
      blocks
        .slice(2)
        .map(({ depth, kind, marker, text }) => [kind, marker, depth, text.slice(0, 48)]),
    ).toEqual([
      ['list_item', none, 1, '"blob"'],
      ['list_item', '1.', 2, 'If url’s blob URL entry is non-null, then return'],
      ['list_item', '2.', 2, 'Let pathURL be the result of parsing the result '],
      ['list_item', '3.', 2, 'If pathURL is failure, then return a new opaque '],
      ['list_item', '4.', 2, 'If pathURL’s scheme is "http", "https", or "file'],
      ['list_item', '5.', 2, 'Return a new opaque origin.'],
      ['paragraph', none, 1, 'The origin of blob:https://whatwg.org/d0360e2f-c'],
      ['list_item', none, 1, '"ftp"\n"http"\n"https"\n"ws"\n"wss"\nReturn the tuple'],
      ['list_item', none, 1, '"file"\nUnfortunate as it is, this is left as an '],
      ['list_item', none, 1, 'Otherwise\nReturn a new opaque origin.'],
      ['note', none, 1, 'This does indeed mean that these URLs cannot be '],
    ]);
    expect(blocks[8]).toMatchObject({
      informative: true,
      label: 'example',
      anchor: 'example-43b5cea5',
    });
  });

  it('has an empty cell wherever a span covers one, in an example too', () => {
    const table = blocksOf('URL', 'hosts-(domains-and-ip-addresses)').at(-1);
    expect(table).toMatchObject({
      kind: 'table',
      headerRows: 1,
      informative: true,
      label: 'example',
    });
    expect(table?.text.split('\n').map((row) => row.split('\t'))).toEqual([
      ['Input', 'Output (isOpaque = false)', 'Output (isOpaque = true)'],
      ['EXAMPLE.COM', 'example.com (domain)', 'EXAMPLE.COM (opaque host)'],
      ['example%2Ecom', '', 'example%2Ecom (opaque host)'],
      ['faß.example', 'xn--fa-hia.example (domain)', 'fa%C3%9F.example (opaque host)'],
      ['0', '0.0.0.0 (IPv4)', '0 (opaque host)'],
      ['%30', '', '%30 (opaque host)'],
      ['0x', '', '0x (opaque host)'],
      ['0xffffffff', '255.255.255.255 (IPv4)', '0xffffffff (opaque host)'],
      ['[0:0::1]', '[::1] (IPv6)', ''],
      ['[0:0::1%5D', 'Failure', ''],
      ['[0:0::%31]', '', ''],
      ['09', 'Failure', '09 (opaque host)'],
      ['example.255', '', 'example.255 (opaque host)'],
      ['example^example', '', 'Failure'],
    ]);
  });

  it('has the paragraphs, the note, and the example in a cell in that cell', () => {
    const table = blocksOf('URL', 'writing').at(-1);
    const rows = table?.text.split('\n').map((row) => row.split('\t')) ?? [];
    expect(rows.map((row) => row.length)).toEqual([3, 3, 3, 3, 3]);
    expect(rows[4]).toEqual([
      'domain-percent-encoded',
      'The input’s host to be processed as a domain contains a percent-encoded byte. "https://exam%70le.org"',
      '·',
    ]);
    expect(rows[2]?.[1]?.endsWith('triggering this error. "https://exa%23mple.org"')).toBe(true);
    // The row that names a group has header cells alone, as the first has.
    expect(rows.slice(0, 2)).toEqual([
      ['Error type', 'Error description', 'Failure'],
      ['IDNA', '', ''],
    ]);
    expect(table?.headerRows).toBe(2);
  });

  it('keeps the older ids of a term beside its own', () => {
    expect(blocksOf('URL', 'writing')[0]).toMatchObject({
      anchor: 'validation-error',
      ids: ['validation-error', 'syntax-violation'],
      defines: [{ term: 'validation error', id: 'validation-error' }],
    });
  });
});

describe('the other standards', () => {
  it('have powers, and ordinals as they are', () => {
    const numbers = blocksOf('Infra', 'numbers').map(({ text }) => text);
    expect(numbers[1]).toBe(
      'An 8-bit unsigned integer is an integer in the range 0 to 255 (0 to 2^8 − 1), inclusive.',
    );
    expect(numbers.at(-2)).toBe(
      'A 64-bit signed integer is an integer in the range −9223372036854775808 to 9223372036854775807 (−2^63 to 2^63 − 1), inclusive.',
    );
    expect(blocksOf('DOM', 'interface-nodelist').at(-1)?.text).toBe(
      'The item(index) method must return the indexth node in the collection. If there is no indexth node in the collection, then the method must return null.',
    );
  });

  it('have a list that no markup calls an algorithm as a list', () => {
    const items = blocksOf('Infra', 'algorithm-conformance').filter(({ marker }) => marker);
    expect(items).toHaveLength(6);
    expect(items[0]).toEqual({
      kind: 'list_item',
      text: 'Peel the orange.',
      marker: '1.',
      depth: 1,
      informative: true,
      label: 'example',
    });
  });

  it('say for developers what each member does, beside the rules', () => {
    const [, idl, ...rest] = blocksOf('DOM', 'interface-nodelist');
    expect(idl?.text).toBe(
      [
        '[Exposed=Window]',
        'interface NodeList {',
        '  getter Node? item(unsigned long index);',
        '  readonly attribute unsigned long length;',
        '  iterable<Node>;',
        '};',
      ].join('\n'),
    );
    expect(rest.slice(0, 2)).toEqual([
      {
        kind: 'definition',
        text: 'collection . length\nReturns the number of nodes in the collection.',
        terms: ['collection . length'],
        informative: true,
      },
      {
        kind: 'definition',
        text: 'element = collection . item(index)\nelement = collection[index]\nReturns the node with index index from the collection. The nodes are sorted in tree order.',
        terms: ['element = collection . item(index)', 'element = collection[index]'],
        informative: true,
      },
    ]);
    expect(rest[2]?.informative).toBeUndefined();
  });

  it('have the language that a class of the code names, and a critical note as a warning', () => {
    expect(blocksOf('DOM', 'introduction-to-dom-events')[1]).toEqual({
      kind: 'code',
      text: 'obj.addEventListener("load", imgFetched)\n\nfunction imgFetched(ev) {\n  // great success\n  …\n}',
      language: 'javascript',
    });
    expect(blocksOf('DOM', 'xslt')[0]).toMatchObject({
      kind: 'note',
      informative: true,
      label: 'warning',
    });
  });

  it('have the steps of a page for a W3C group, with a note among them', () => {
    const { blocks } = section('Scanning', 'advertising-events');
    expect(
      blocks.map(({ algorithm, informative, marker }) => [marker, algorithm, informative]),
    ).toEqual([
      [none, none, none],
      ['1.', true, none],
      ['2.', true, none],
      ['1.', true, none],
      ['2.', true, none],
      ['3.', true, true],
      ['4.', true, none],
      ['5.', true, none],
      ['6.', true, none],
    ]);
    expect(section('Scanning', 'introduction').informative).toBe(true);
    expect(section('Scanning', 'scanning').informative).toBe(false);
  });
});

describe('the HTML Standard', () => {
  it('links to an id of the text itself, not to that of a link in it', () => {
    const block = blocksOf('HTML', 'the-form-element').find(({ text }) => /^Each form/.test(text));
    expect(block).toEqual({
      kind: 'paragraph',
      text: 'Each form element has a mapping of names to elements called the past names map. It is used to persist names of controls even when they change names.',
      defines: [{ term: 'past names map', id: 'past-names-map' }],
      anchor: 'past-names-map',
      ids: ['the-form-element:the-form-element-10', 'past-names-map'],
    });
    const [first] = blocksOf('HTML', 'categories');
    expect(first?.anchor).toBeUndefined();
    expect(first?.ids).toContain('categories:flow-content-2');
  });

  it('has nested steps where end tags are left out', () => {
    expect(steps(blocksOf('HTML', 'the-form-element'))).toEqual([
      ['1.', 1, 'Let sourced names be an initially'],
      ['2.', 1, 'For each listed element candidate whose'],
      ['1.', 2, 'If candidate has an id attribute,'],
      ['2.', 2, 'If candidate has a name attribute,'],
      ['3.', 1, 'For each img element candidate whose'],
      ['1.', 2, 'If candidate has an id attribute,'],
      ['2.', 2, 'If candidate has a name attribute,'],
      ['4.', 1, 'For each entry past entry in'],
      ['5.', 1, 'Sort sourced names by tree order'],
      ['6.', 1, 'Remove any entries in sourced names'],
      ['7.', 1, 'Remove any entries in sourced names'],
      ['8.', 1, 'Return the list of names from'],
    ]);
  });
});

const TITLES = [/<title>[\s\S]*?<\/title>/g, /<h1 [^>]*>[\s\S]*?<\/h1>/g];
const SUPPORT = /<details class="mdn-anno[\s\S]*?<\/details>/g;
/** What a document doesn't have of its page, on purpose. */
const LEFT_OUT: Readonly<Record<Page, readonly RegExp[]>> = {
  URL: [...TITLES, SUPPORT],
  Fetch: [...TITLES, SUPPORT],
  Infra: TITLES,
  DOM: TITLES,
  Scanning: TITLES,
  // The title of one panel has a tag in it.
  HTML: [...TITLES, /<div class="mdn-anno[\s\S]*?<\/div><\/div><\/div>/g, /<nav>[\s\S]*?<\/nav>/g],
  'Review Draft': TITLES,
};

describe.each(Object.keys(PAGES) as Page[])('the page of %s', (page) => {
  const html = fixtureText(PAGES[page]);
  const sections = sectionsOf(page);

  it('is read without losing, adding, or moving a word', () => {
    const words = pageWords(html, LEFT_OUT[page]);
    expect(words.length).toBeGreaterThan(300);
    expect(documentWords(sections)).toEqual(words);
  });

  it('is read without losing a fragment', () => {
    const ids = pageIds(
      html,
      LEFT_OUT[page].filter((pattern) => !TITLES.includes(pattern)),
    );
    expect(ids.length).toBeGreaterThan(10);
    // `pageIds()` doesn't read an id with an apostrophe, which § 4.10.1.1 of the HTML Standard has.
    expect(documentIds(sections).filter((id) => !id.includes("'"))).toEqual(ids);
  });

  it('has the text of each section where its fragment lands', () => {
    const linked = sections.filter(({ id }) => id !== 'front');
    expect(linked.length).toBeGreaterThan(4);
    for (const { anchor = '', heading, number = '', url } of linked) {
      expect(url).toBe(`${URL}#${anchor}`);
      const printed = firstWords(`${number} ${heading}`);
      expect(wordsAt(html, anchor, printed.length)).toEqual(printed);
    }
  });
});

describe('a box', () => {
  const inSection = (html: string) =>
    read(`<h1>T</h1><h2 id="x"><span class="secno">1. </span>X</h2>${html}`).sections.at(-1)
      ?.blocks;

  it.each<[string, string, Block[]]>([
    [
      // An advisement is a rule that stands out.
      'an advisement',
      '<strong class="advisement">You <em class="rfc2119">MUST</em>.</strong>',
      [{ kind: 'note', text: 'You MUST.', label: 'warning', keywords: ['MUST'] }],
    ],
    [
      'an editor’s note',
      '<p class="ednote">a</p>',
      [{ kind: 'note', text: 'a', informative: true, label: 'issue' }],
    ],
    [
      'an example that is code, with its language',
      '<pre class="example lang-css">a  {}</pre>',
      [{ kind: 'code', text: 'a  {}', informative: true, label: 'example', language: 'css' }],
    ],
    [
      'a note within a sentence',
      '<p>a <span class="note">b</span></p>',
      [{ kind: 'paragraph', text: 'a b' }],
    ],
    [
      'a span that is a paragraph',
      '<span class="note">b</span>',
      [{ kind: 'note', text: 'b', informative: true }],
    ],
    [
      'a panel over a term',
      '<aside class="dfn-panel"><b>#a</b></aside><p>a</p>',
      [{ kind: 'paragraph', text: 'a' }],
    ],
    [
      'a support panel',
      '<p class="caniuse-status">b</p><p>a</p>',
      [{ kind: 'paragraph', text: 'a' }],
    ],
  ])('is %s', (_, html, blocks) => {
    expect(inSection(html)).toEqual(blocks);
  });

  it('is a list of steps when the list itself is marked so', () => {
    const list = '<ol class="algorithm"><li>a</ol><ol><li>b</ol>';
    expect(inSection(list)?.map(({ algorithm, text }) => [text, algorithm])).toEqual([
      ['a', true],
      ['b', none],
    ]);
  });
});

it('has a list that is introduced as steps as steps, marked or not', () => {
  const html =
    '<h1>T</h1><h2 id="a">A</h2><p>Run these steps:</p><ol><li>a</ol><p>For one:</p><ol><li>b</ol>';
  expect(steps(read(html).sections[0]?.blocks ?? [])).toEqual([['1.', 1, 'a']]);
});

it('has no number for a heading that only begins with one', () => {
  const { sections } = read('<h1>T</h1><h2 id="a">404 Not Found</h2><p>a</p>');
  expect(sections[0]).toMatchObject({ heading: '404 Not Found', id: 'a' });
  expect(sections[0]?.number).toBeUndefined();
});

it('has a line of the title page as text, whatever tag it is in', () => {
  const html =
    '<div class="head"><h1>T</h1><h2>W3C Working Draft, 1 March 2016</h2></div><h2 id="a">A</h2>';
  const [front, first] = read(html).sections;
  expect(front?.blocks).toEqual([{ kind: 'paragraph', text: 'W3C Working Draft, 1 March 2016' }]);
  expect(first?.id).toBe('a');
});
