/**
 * @fileoverview The CommonMark specification as its three page generators made it: excerpts of versions 0.31.2, 0.21, 0.14, and 0.5, against values written by hand from the pages.
 * @module tests/services/sources/shared/profiles/commonmark
 */

import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../../../src/domain/model.js';
import { readHtml } from '../../../../../src/services/sources/shared/html-reader.js';
import { commonmark } from '../../../../../src/services/sources/shared/profiles/commonmark.js';
import { fixtureText } from '../../../../helpers/fixtures.js';
import {
  documentIds,
  documentWords,
  firstWords,
  pageIds,
  pageWords,
  wordsAt,
} from '../../../../helpers/page-words.js';

type Version = '0.31.2' | '0.21' | '0.14' | '0.5';
const VERSIONS: readonly Version[] = ['0.31.2', '0.21', '0.14', '0.5'];

const pageOf = (version: Version) => fixtureText(`commonmark/${version}.html`);
const readPage = (version: Version, html = pageOf(version)) =>
  readHtml([{ html, url: `https://spec.commonmark.org/${version}/` }], commonmark);

function section(version: Version, id: string): ParsedSection {
  const found = readPage(version).sections.find((each) => each.id === id);
  if (found === undefined) throw new Error(`${version} has no section ${id}.`);
  return found;
}

const outline = (version: Version) =>
  readPage(version).sections.map(({ anchor, heading, id, level, number, parent }) => [
    id,
    number,
    heading,
    level,
    parent,
    anchor,
  ]);

const none = undefined;

describe('the sections of a version', () => {
  it('have the number that is printed, or their anchor when they have none', () => {
    const nested = 'an-algorithm-for-parsing-nested-emphasis-and-links';
    expect(outline('0.31.2')).toEqual([
      ['front', none, 'CommonMark Spec', 1, none, none],
      ['1', '1', 'Introduction', 1, none, 'introduction'],
      ['1.1', '1.1', 'What is Markdown?', 2, '1', 'what-is-markdown-'],
      ['1.3', '1.3', 'About this document', 2, '1', 'about-this-document'],
      ['2', '2', 'Preliminaries', 1, none, 'preliminaries'],
      ['2.1', '2.1', 'Characters and lines', 2, '2', 'characters-and-lines'],
      ['2.2', '2.2', 'Tabs', 2, '2', 'tabs'],
      ['4', '4', 'Leaf blocks', 1, none, 'leaf-blocks'],
      ['4.1', '4.1', 'Thematic breaks', 2, '4', 'thematic-breaks'],
      ['4.4', '4.4', 'Indented code blocks', 2, '4', 'indented-code-blocks'],
      // "A" is a word here and no number.
      [
        'appendix-a-parsing-strategy',
        none,
        'Appendix: A parsing strategy',
        1,
        none,
        'appendix-a-parsing-strategy',
      ],
      ['overview', none, 'Overview', 2, 'appendix-a-parsing-strategy', 'overview'],
      [
        'phase-2-inline-structure',
        none,
        'Phase 2: inline structure',
        2,
        'appendix-a-parsing-strategy',
        'phase-2-inline-structure',
      ],
      [
        nested,
        none,
        'An algorithm for parsing nested emphasis and links',
        3,
        'phase-2-inline-structure',
        nested,
      ],
      [
        'look-for-link-or-image',
        none,
        'look for link or image',
        4,
        nested,
        'look-for-link-or-image',
      ],
    ]);
  });

  it('are read from a number in the text of a heading, as up to 0.21', () => {
    expect(outline('0.21')).toEqual([
      ['front', none, 'CommonMark Spec', 1, none, none],
      ['1', '1', 'Introduction', 1, none, 'introduction'],
      ['1.1', '1.1', 'What is Markdown?', 2, '1', 'what-is-markdown-'],
      ['1.3', '1.3', 'About this document', 2, '1', 'about-this-document'],
      ['2', '2', 'Preliminaries', 1, none, 'preliminaries'],
      ['2.1', '2.1', 'Characters and lines', 2, '2', 'characters-and-lines'],
      [
        'appendix-a-parsing-strategy',
        none,
        'Appendix: A parsing strategy',
        1,
        none,
        'appendix-a-parsing-strategy',
      ],
    ]);
  });

  it('are read from an element around the number, as up to 0.15', () => {
    expect(outline('0.5')).toEqual([
      ['front', none, 'CommonMark Spec', 1, none, none],
      ['1', '1', 'Introduction', 1, none, 'introduction'],
      ['1.3', '1.3', 'About this document', 2, '1', 'about-this-document'],
      ['2', '2', 'Preprocessing', 1, none, 'preprocessing'],
      ['A', 'A', 'A parsing strategy', 1, none, 'appendix-a-a-parsing-strategy'],
      ['overview', none, 'Overview', 2, 'A', 'overview'],
      ['the-document-tree', none, 'The document tree', 2, 'A', 'the-document-tree'],
      [
        'how-source-lines-alter-the-document-tree',
        none,
        'How source lines alter the document tree',
        2,
        'A',
        'how-source-lines-alter-the-document-tree',
      ],
    ]);
  });

  it('are part of the text, and the page title is none of them', () => {
    const { sections, title } = readPage('0.31.2');
    expect(title).toBe('CommonMark Spec');
    expect(sections).toHaveLength(15);
    expect(sections.map(({ informative, role }) => [role, informative])).toEqual([
      ['front', false],
      ...sections.slice(1).map(() => ['body', false]),
    ]);
    expect(sections.at(0)?.blocks).toEqual([
      { kind: 'paragraph', text: 'Version 0.31.2 (2024-01-28)' },
      { kind: 'paragraph', text: 'John MacFarlane' },
      {
        kind: 'paragraph',
        text: 'CommonMark Spec by John MacFarlane is licensed under a Creative Commons Attribution-ShareAlike 4.0 International License.',
      },
    ]);
  });
});

describe('what a page shows', () => {
  /** What the document leaves out, and why. */
  const LEFT_OUT: Record<Version, readonly RegExp[]> = {
    '0.31.2': [
      // The contents, which are links to the sections.
      /<div id="TOC">[\s\S]*?<\/div>/g,
      // "Try It", which opens an example in a playground.
      /<a class="dingus"[^>]*>Try It<\/a>/g,
    ],
    '0.21': [/<div id="TOC">[\s\S]*?<\/div>/g, /<a class="dingus"[^>]*>\(interact\)<\/a>/g],
    '0.14': [/<a class="dingus"[^>]*>\(interact\)<\/a>/g],
    '0.5': [
      /<div id="TOC">[\s\S]*?<\/div>/g,
      /<a class="dingus"[^>]*>\(interact\)<\/a>/g,
      // The number of an appendix is its letter.
      /Appendix (?=A:)/g,
    ],
  };

  it.each(VERSIONS)('is all in the document, in the order of the page: %s', (version) => {
    // A style sheet puts the space between the number and the words of a heading.
    const html = pageOf(version).replace(/(<span class="number">[^<]*<\/span>)/g, '$1 ');
    // The title is the heading of the front section.
    const [first, second, ...words] = pageWords(html, LEFT_OUT[version]);
    expect([first, second]).toEqual(['CommonMark', 'Spec']);
    expect(words.length).toBeGreaterThan(100);
    expect(documentWords(readPage(version).sections)).toEqual(words);
  });

  it.each(VERSIONS)('can be cited by every id on the page: %s', (version) => {
    const { sections } = readPage(version);
    // The contents aren't in the document.
    expect(documentIds(sections)).toEqual(pageIds(pageOf(version)).filter((id) => id !== 'TOC'));
    const cited = sections.flatMap(({ blocks }) => blocks.filter(({ anchor }) => anchor));
    expect(cited.length).toBeGreaterThan(2);
    for (const { anchor = '', text } of cited) {
      // A term has its id on itself, inside the paragraph.
      expect(firstWords(text, 200)).toEqual(
        expect.arrayContaining(wordsAt(pageOf(version), anchor, 1)),
      );
    }
  });
});

describe('the terms of the specification', () => {
  const terms = (version: Version) =>
    readPage(version).sections.flatMap(({ blocks, id }) =>
      blocks.flatMap(({ defines = [] }) =>
        defines.map(({ term, id: anchor }) => [id, term, anchor]),
      ),
    );

  it('are the links of the class "definition", and not the headings of that class', () => {
    expect(terms('0.31.2')).toEqual([
      ['2.1', 'character', 'character'],
      ['2.1', 'blank line', 'blank-line'],
      ['2.1', 'ASCII punctuation character', 'ascii-punctuation-character'],
      ['2.1', 'Unicode punctuation character', 'unicode-punctuation-character'],
      ['4.1', 'thematic break', 'thematic-break'],
      ['4.4', 'indented code block', 'indented-code-block'],
      ['4.4', 'indented chunk', 'indented-chunk'],
      ['an-algorithm-for-parsing-nested-emphasis-and-links', 'delimiter stack', 'delimiter-stack'],
    ]);
    // 0.5 marks none, and has an empty anchor beside each term.
    expect(terms('0.5')).toEqual([]);
    expect(section('0.5', '2').blocks.at(0)).toMatchObject({ anchor: 'line', ids: ['line'] });
  });

  it('stand in a paragraph whose characters are all there', () => {
    expect(section('0.31.2', '2.1').blocks.at(3)?.text).toBe(
      'An ASCII punctuation character is !, ", #, $, %, &, \', (, ), *, +, ,, -, ., / (U+0021–2F), :, ;, <, =, >, ?, @ (U+003A–0040), [, \\, ], ^, _, ` (U+005B–0060), {, |, }, or ~ (U+007B–007E).',
    );
  });
});

describe('the examples', () => {
  it('have a paragraph with their printed number and its anchor, then the Markdown and the HTML', () => {
    expect(section('0.31.2', '2.2').blocks.slice(2, 5)).toEqual([
      {
        kind: 'paragraph',
        text: 'Example 1',
        anchor: 'example-1',
        ids: ['example-1'],
        label: 'example',
      },
      { kind: 'code', text: '→foo→baz→→bim', label: 'example' },
      { kind: 'code', text: '<pre><code>foo→baz→→bim\n</code></pre>', label: 'example' },
    ]);
  });

  it('are the only blocks with that mark, and none is informative', () => {
    const blocks = readPage('0.31.2').sections.flatMap((each) => each.blocks);
    expect(blocks.filter(({ label }) => label === 'example')).toHaveLength(20);
    expect(blocks.filter(({ informative }) => informative)).toEqual([]);
    // A sample in the introduction is code and no example.
    expect(section('0.31.2', '1.3').blocks.at(1)).toEqual({
      kind: 'code',
      text: 'python test/spec_tests.py --spec spec.txt --program PROGRAM',
    });
  });
});

describe('lists', () => {
  it('keep the depth of each item, and the number of one that has it', () => {
    const items = (id: string) =>
      section('0.31.2', id)
        .blocks.filter(({ kind }) => kind === 'list_item')
        .map(({ depth, marker, text }) => [depth, marker, text.split(' ').slice(0, 5).join(' ')]);
    expect(items('overview')).toEqual([
      [1, '1.', 'In the first phase, lines'],
      [1, '2.', 'In the second phase, the'],
    ]);
    expect(items('look-for-link-or-image')).toEqual([
      [1, none, 'If we don’t find one,'],
      [1, none, 'If we do find one,'],
      [1, none, 'If we find one and'],
      [2, none, 'If we don’t, then we'],
      [2, none, 'If we do, then'],
      [3, none, 'We return a link or'],
      [3, none, 'We run process emphasis on'],
      [3, none, 'We remove the opening delimiter.'],
      [3, none, 'If we have a link'],
    ]);
  });
});
