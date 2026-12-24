/**
 * @fileoverview Pages made by ReSpec: excerpts of DID Core 1.0, JSON-LD 1.1, and WAI-ARIA 1.2, against values written by hand from the pages, and short pieces for the boxes those don't have.
 * @module tests/services/sources/shared/profiles/respec
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedSection } from '../../../../../src/domain/model.js';
import { readHtml } from '../../../../../src/services/sources/shared/html-reader.js';
import { respec } from '../../../../../src/services/sources/shared/profiles/respec.js';
import { fixtureText } from '../../../../helpers/fixtures.js';
import {
  documentIds,
  documentWords,
  firstWords,
  pageIds,
  pageWords,
  wordsAt,
} from '../../../../helpers/page-words.js';

const URL = 'https://www.w3.org/TR/did-core/';
const read = (html: string) => readHtml([{ html, url: URL }], respec);

const PAGES = {
  'DID Core': 'w3c/did-core.html',
  'JSON-LD': 'w3c/json-ld11.html',
  'WAI-ARIA': 'w3c/wai-aria-1.2.html',
} as const;
type Page = keyof typeof PAGES;
const sectionsOf = (page: Page) => read(fixtureText(PAGES[page])).sections;

function section(page: Page, id: string): ParsedSection {
  const found = sectionsOf(page).find((each) => each.id === id);
  if (found === undefined) throw new Error(`${page} has no section ${id}.`);
  return found;
}

const EXAMPLE = { informative: true, label: 'example' } as const;

describe('DID Core', () => {
  it('has these sections, which are named as W3C links to them', () => {
    const none = undefined;
    expect(
      sectionsOf('DID Core').map(
        ({ heading, id, informative, level, number, parent, role, url }) => [
          id,
          number,
          heading,
          level,
          parent,
          role,
          informative,
          url,
        ],
      ),
    ).toEqual([
      ['front', none, 'Decentralized Identifiers (DIDs) v1.0', 1, none, 'front', false, URL],
      ['abstract', none, 'Abstract', 1, none, 'body', false, `${URL}#abstract`],
      ['sotd', none, 'Status of This Document', 1, none, 'boilerplate', false, `${URL}#sotd`],
      ['toc', none, 'Table of Contents', 1, none, 'toc', false, `${URL}#toc`],
      ['introduction', '1', 'Introduction', 1, none, 'body', true, `${URL}#introduction`],
      [
        'a-simple-example',
        '1.1',
        'A Simple Example',
        2,
        'introduction',
        'body',
        true,
        `${URL}#a-simple-example`,
      ],
      ['conformance', '1.4', 'Conformance', 2, 'introduction', 'body', false, `${URL}#conformance`],
      ['terminology', '2', 'Terminology', 1, none, 'body', true, `${URL}#terminology`],
      ['identifier', '3', 'Identifier', 1, none, 'body', false, `${URL}#identifier`],
      [
        'did-url-syntax',
        '3.2',
        'DID URL Syntax',
        2,
        'identifier',
        'body',
        false,
        `${URL}#did-url-syntax`,
      ],
      ['path', none, 'Path', 3, 'did-url-syntax', 'body', false, `${URL}#path`],
      ['core-properties', '5', 'Core Properties', 1, none, 'body', false, `${URL}#core-properties`],
      [
        'identifiers',
        '5.1',
        'Identifiers',
        2,
        'core-properties',
        'body',
        false,
        `${URL}#identifiers`,
      ],
      [
        'did-subject',
        '5.1.1',
        'DID Subject',
        3,
        'identifiers',
        'body',
        false,
        `${URL}#did-subject`,
      ],
    ]);
  });

  it('has the lines of its title page as text, the second title too', () => {
    const { blocks } = section('DID Core', 'front');
    expect(blocks.slice(0, 4)).toEqual([
      {
        kind: 'paragraph',
        text: 'Core architecture, data model, and representations',
        anchor: 'title',
        ids: ['title', 'subtitle'],
      },
      {
        kind: 'paragraph',
        text: 'W3C Recommendation 19 July 2022',
        anchor: 'w3c-state',
        ids: ['w3c-state'],
      },
      { kind: 'paragraph', text: 'More details about this document' },
      {
        kind: 'definition',
        text: 'This version:\nhttps://www.w3.org/TR/2022/REC-did-core-20220719/',
        terms: ['This version:'],
      },
    ]);
    expect(blocks.at(-1)?.text).toBe(
      'Copyright © 2022 W3C® (MIT, ERCIM, Keio, Beihang). W3C liability, trademark and permissive document license rules apply.',
    );
  });

  it('has the number and the title of an example, and its code without a guess at the language', () => {
    const [, title, code] = section('DID Core', 'a-simple-example').blocks;
    expect(title).toEqual({
      kind: 'paragraph',
      text: 'Example 1: A simple DID document',
      anchor: 'example-a-simple-did-document',
      ids: ['example-a-simple-did-document'],
      ...EXAMPLE,
    });
    expect(code).toEqual({
      kind: 'code',
      text: [
        '{',
        '  "@context": [',
        '    "https://www.w3.org/ns/did/v1",',
        '    "https://w3id.org/security/suites/ed25519-2020/v1"',
        '  ]',
        '  "id": "did:example:123456789abcdefghi",',
        '  "authentication": [{',
        '    // used to authenticate as did:...fghi',
        '    "id": "did:example:123456789abcdefghi#keys-1",',
        '    "type": "Ed25519VerificationKey2020",',
        '    "controller": "did:example:123456789abcdefghi",',
        '    "publicKeyMultibase": "zH3C2AVvLMv6gmMNam3uVAjZpfkcJCwDwnZn6z3wXmqPV"',
        '  }]',
        '}',
      ].join('\n'),
      ...EXAMPLE,
    });
  });

  it('has a definition with the term its author marked and the keywords in it', () => {
    expect(section('DID Core', 'did-subject').blocks).toEqual([
      {
        kind: 'definition',
        text: 'id\nThe value of id MUST be a string that conforms to the rules in 3.1 DID Syntax and MUST exist in the root map of the data model for the DID document.',
        terms: ['id'],
        defines: [{ term: 'id', id: 'dfn-id' }],
        keywords: ['MUST', 'MUST'],
        anchor: 'dfn-id',
        ids: ['dfn-id'],
      },
      { kind: 'note', text: 'Note: Intermediate representations', informative: true },
      {
        kind: 'note',
        text: 'DID method specifications can create intermediate representations of a DID document that do not contain the id property, such as when a DID resolver is performing DID resolution. However, the fully resolved DID document always contains a valid id property.',
        informative: true,
      },
    ]);
  });

  it('has the contents as the lists that they are', () => {
    expect(
      section('DID Core', 'toc').blocks.map(({ depth, marker, text }) => [depth, marker, text]),
    ).toEqual([
      [1, '1.', 'Abstract'],
      [1, '2.', 'Status of This Document'],
      [1, '3.', '1. Introduction'],
      [2, '1.', '1.1 A Simple Example'],
    ]);
  });
});

describe('JSON-LD 1.1', () => {
  it('has all that the tabs of an example show, without the tabs and the link to a playground', () => {
    const [, title, input, statements, turtle, ...rest] = section(
      'JSON-LD',
      'basic-concepts',
    ).blocks;
    expect(rest).toEqual([]);
    expect(title).toMatchObject({
      text: 'Example 3: Sample JSON-LD document using full IRIs instead of terms',
      ...EXAMPLE,
    });
    expect(input).toMatchObject({ kind: 'code', ...EXAMPLE });
    expect(statements).toEqual({
      kind: 'table',
      text: [
        'Subject\tProperty\tValue',
        '_:b0\tschema:image\thttp://manu.sporny.org/images/manu.png',
        '_:b0\tschema:name\tManu Sporny',
        '_:b0\tschema:url\thttp://manu.sporny.org/',
      ].join('\n'),
      headerRows: 1,
      ...EXAMPLE,
    });
    expect(turtle).toMatchObject({ kind: 'code', ...EXAMPLE });
    expect(turtle?.text.split('\n').slice(-4)).toEqual([
      '   schema:image <http://manu.sporny.org/images/manu.png>;',
      '   schema:name "Manu Sporny";',
      '   schema:url <http://manu.sporny.org/>',
      ' ] .',
    ]);
  });

  it('has a warning as notes that say so', () => {
    const [, title, text] = section('JSON-LD', 'the-context').blocks;
    const warning = { kind: 'note', informative: true, label: 'warning' };
    expect(title).toMatchObject({ text: 'Warning', ...warning });
    expect(text).toMatchObject(warning);
    expect(text?.text.startsWith('If a compact IRI is used as a term, it must expand to')).toBe(
      true,
    );
  });
});

describe('WAI-ARIA 1.2', () => {
  // Nine of them are marked by one tag inside another.
  it('has each keyword once', () => {
    const [block] = section('WAI-ARIA', 'conformance').blocks;
    expect(block?.keywords).toEqual([
      'MUST',
      'MUST NOT',
      'REQUIRED',
      'SHALL',
      'SHALL NOT',
      'SHOULD',
      'RECOMMENDED',
      'MAY',
      'OPTIONAL',
    ]);
  });
});

/** What a document doesn't have of its page. A link to the place it stands in has no text, but in the number of an example. */
const TITLE = /<h1 [^>]*>[\s\S]*?<\/h1>/g;
const LEFT_OUT: Readonly<Record<Page, readonly RegExp[]>> = {
  'DID Core': [
    TITLE,
    /<div class="dfn-panel"[\s\S]*<\/div>(?=\s*<\/body>)/g,
    /<p role="navigation" id="back-to-top">[\s\S]*?<\/p>/g,
  ],
  'JSON-LD': [TITLE, /<a class="playground"[\s\S]*?<\/a>/g],
  'WAI-ARIA': [TITLE],
};

describe.each(Object.keys(PAGES) as Page[])('the page of %s', (page) => {
  const html = fixtureText(PAGES[page]);
  const sections = sectionsOf(page);

  it('is read without losing, adding, or moving a word', () => {
    const words = pageWords(html, LEFT_OUT[page]);
    expect(words.length).toBeGreaterThan(90);
    expect(documentWords(sections)).toEqual(words);
  });

  it('is read without losing a fragment', () => {
    // The title's own id is kept, on the text after it.
    const ids = pageIds(html, LEFT_OUT[page].slice(1));
    expect(ids.length).toBeGreaterThan(2);
    expect(documentIds(sections)).toEqual(ids);
  });

  it('has the text of each section and each block where their fragments land', () => {
    const linked = sections.filter(({ id }) => id !== 'front');
    expect(linked.length).toBeGreaterThan(0);
    for (const { anchor = '', blocks, heading, number = '', url } of linked) {
      expect(url).toBe(`${URL}#${anchor}`);
      const printed = firstWords(`${number} ${heading}`);
      expect(wordsAt(html, anchor, printed.length)).toEqual(printed);
      for (const { anchor: fragment, text } of blocks) {
        if (fragment === undefined) continue;
        const start = firstWords(text);
        expect([fragment, wordsAt(html, fragment, start.length)]).toEqual([fragment, start]);
      }
    }
  });
});

describe('a box', () => {
  const blocksOf = (html: string) =>
    read(`<section id="x"><h2><span class="secno">1. </span>X</h2>${html}</section>`).sections[0]
      ?.blocks;
  const note = (text: string, more: Partial<Block> = {}): Block => ({
    kind: 'note',
    text,
    informative: true,
    ...more,
  });

  it.each<[string, string, Block]>([
    ['an issue', '<div class="issue"><p>a</p></div>', note('a', { label: 'issue' })],
    ['a note of the editor', '<p class="ednote">a</p>', note('a', { label: 'issue' })],
    ['a warning', '<aside class="warning">a</aside>', note('a', { label: 'warning' })],
    ['a note in a section', '<section class="note">a</section>', note('a')],
    ['a note that is an aside', '<aside class="note">a</aside>', note('a')],
    [
      // An advisement is a rule that stands out.
      'an advisement',
      '<div class="advisement">You <em class="rfc2119">MUST</em>.</div>',
      { kind: 'note', text: 'You MUST.', label: 'warning', keywords: ['MUST'] },
    ],
    [
      'an example that is code',
      '<pre class="example language-json hljs css">{}</pre>',
      { kind: 'code', text: '{}', language: 'json', ...EXAMPLE },
    ],
    [
      'code with its language',
      '<pre class="lang-turtle">a</pre>',
      { kind: 'code', text: 'a', language: 'turtle' },
    ],
    ['code with a guess at it', '<pre class="hljs css">a</pre>', { kind: 'code', text: 'a' }],
  ])('of %s is this block', (_, html, block) => {
    expect(blocksOf(html)).toEqual([block]);
  });

  it('that a script opens over the text is left out, and so is each link of a page to itself', () => {
    const panels = [
      'dfn-panel',
      'mdn',
      'mdn-anno',
      'caniuse-stats',
      'doclinks',
      'supportlinks',
      'selectors',
      'playground',
      'logos',
      'screenreader',
      'permalink',
      'self-link',
    ];
    for (const name of panels) {
      expect([name, blocksOf(`<p>a <a class="x ${name}">b</a> c</p>`)]).toEqual([
        name,
        [{ kind: 'paragraph', text: 'a c' }],
      ]);
    }
    expect(blocksOf('<p>a <a class="dfn">b</a> c</p>')?.[0]?.text).toBe('a b c');
  });

  it('has a title that is no section, though it is marked as a heading', () => {
    const { sections } = read(
      '<section id="x"><h2 role="heading">X</h2><div class="note"><div role="heading" aria-level="3">Note</div><p>a</p></div></section>',
    );
    expect(sections.map(({ heading }) => heading)).toEqual(['X']);
    expect(sections[0]?.blocks).toEqual([note('Note'), note('a')]);
  });

  it('is information only in a section that is not, and the other way round', () => {
    const { sections } = read(
      '<section class="informative" id="a"><h2>A</h2><section id="b"><h3>B</h3></section><section class="normative" id="c"><h3>C</h3><div class="note">x</div>y</section></section>',
    );
    expect(sections.map(({ id, informative }) => [id, informative])).toEqual([
      ['a', true],
      ['b', true],
      ['c', false],
    ]);
    expect(sections[2]?.blocks).toEqual([note('x'), { kind: 'paragraph', text: 'y' }]);
  });

  it('is an algorithm when its steps are introduced as that', () => {
    expect(blocksOf('<p>The <em>algorithm</em> is:</p><ol><li>a</ol>')?.[1]).toEqual({
      kind: 'list_item',
      text: 'a',
      marker: '1.',
      depth: 1,
      algorithm: true,
    });
  });
});

describe('the title page', () => {
  it('can hold a section, and any other heading in it is a line of text', () => {
    const { sections } = read(
      '<div class="head"><h1>T</h1><h2>W3C Note 1 May 2020</h2><section id="a"><h2>A</h2></section></div>',
    );
    expect(sections.map(({ blocks, id }) => [id, blocks.map(({ text }) => text)])).toEqual([
      ['front', ['W3C Note 1 May 2020']],
      ['a', []],
    ]);
  });
});

describe('the address of a section', () => {
  it.each([
    ['its own id', '<section id="a"><h2 id="b">1 X</h2></section>', 'a'],
    ['the id of its heading', '<section><h2 id="b">X</h2></section>', 'b'],
    ['an anchor before it', '<a name="c"></a><h2>X</h2>', 'c'],
    ['an anchor in it', '<h2><a id="d"></a>X</h2>', 'd'],
  ])('is %s', (_, html, id) => {
    expect(read(`<h1>T</h1>${html}`).sections).toMatchObject([
      { id, anchor: id, url: `${URL}#${id}`, heading: expect.stringContaining('X') },
    ]);
  });

  it('is its number, or its name, when the page has no fragment for it', () => {
    const { sections } = read(
      '<h1>T</h1><h2><span class="secno">2.1 </span>404 Not Found</h2><h2>404 Not Found</h2>',
    );
    expect(sections.map(({ heading, id, number, url }) => [id, number, heading, url])).toEqual([
      ['2.1', '2.1', '404 Not Found', URL],
      ['404-not-found', undefined, '404 Not Found', URL],
    ]);
  });
});
