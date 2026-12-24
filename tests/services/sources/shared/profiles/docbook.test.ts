/**
 * @fileoverview The markup of DocBook's XSL style sheets, in pages of UBL 2.1, XLIFF 2.1, and DocBook 4.5: which pages have it, which headings open a section, what the boxes and the indented rules are, and the contents.
 * @module tests/services/sources/shared/profiles/docbook
 */

import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../../../src/domain/model.js';
import { readOasisHtml } from '../../../../../src/services/sources/oasis/html.js';
import type { HtmlDocument } from '../../../../../src/services/sources/shared/html-reader.js';
import { fixtureText } from '../../../../helpers/fixtures.js';
import { replaced } from '../../../../helpers/nist-site.js';
import { documentWords, pageWords } from '../../../../helpers/page-words.js';

const URL = 'https://docs.oasis-open.org/page.html';
const page = (name: string) => fixtureText(`oasis/docbook/${name}.html`);
const read = (html: string) => readOasisHtml({ html, url: URL });
const ubl = () => read(page('ubl-2.1'));
const xliff = () => read(page('xliff-core-2.1'));
const docbook45 = () => read(page('docbook-4.5'));

/** The address, the heading, the level, the section around it, the role, and the link of each section. The number of one that has it is its address. */
const heads = (sections: readonly ParsedSection[]) =>
  sections.map(({ heading, id, level, number, parent, role, url }) => {
    expect(number ?? id).toBe(id);
    return [id, heading, level, parent, role, url.replace(URL, '')];
  });

const sectionAt = ({ sections }: HtmlDocument, id: string): ParsedSection => {
  const section = sections.find((each) => each.id === id);
  if (section === undefined) throw new Error(`The document has no ${id}.`);
  return section;
};
const blocksOf = (document: HtmlDocument, id: string) => sectionAt(document, id).blocks;
/** The kind and the first words of each block. */
const opening = (document: HtmlDocument, id: string) =>
  blocksOf(document, id).map(({ kind, text }) => [kind, text.split(' ').slice(0, 4).join(' ')]);

describe('a page', () => {
  it('of UBL has a section for each numbered heading', () => {
    const { complete, sections, title } = ubl();
    expect(complete).toBe(true);
    expect(title).toBe('Universal Business Language Version 2.1');
    expect(heads(sections)).toStrictEqual([
      ['oasis-standard', 'OASIS Standard', 1, undefined, 'front', '#d0e3'],
      ['notices', 'Notices', 1, undefined, 'boilerplate', ''],
      ['table-of-contents', 'Table of Contents', 1, undefined, 'toc', ''],
      ['appendixes', 'Appendixes', 1, undefined, 'toc', ''],
      ['1', 'Introduction', 1, undefined, 'body', '#S-INTRODUCTION'],
      ['1.1', 'Terminology', 2, '1', 'body', '#S-TERMINOLOGY'],
      ['1.1.1', 'Terms and Definitions', 3, '1.1', 'body', '#S-TERMS-AND-DEFINITIONS'],
      ['1.1.2', 'Symbols and Abbreviations', 3, '1.1', 'body', '#S-SYMBOLS-AND-ABBREVIATIONS'],
      ['1.2', 'Normative References', 2, '1', 'references', '#S-NORMATIVE-REFERENCES'],
      ['2', 'UBL 2.1 Business Objects', 1, undefined, 'body', '#S-UBL-2.1-BUSINESS-OBJECTS'],
      ['2.1', 'General Business Rules', 2, '2', 'body', '#S-GENERAL-BUSINESS-REQUIREMENTS'],
      ['2.1.1', 'Items', 3, '2.1', 'body', '#S-ITEMS'],
      [
        '4',
        'Additional Document Constraints',
        1,
        undefined,
        'body',
        '#S-ADDITIONAL-DOCUMENT-CONSTRAINTS',
      ],
      ['4.1', 'Validation', 2, '4', 'body', '#S-VALIDATION'],
      ['4.2', 'Character Encoding', 2, '4', 'body', '#S-CHARACTER-ENCODING'],
      [
        '4.4',
        'Natural language text elements',
        2,
        '4',
        'body',
        '#S-NATURAL-LANGUAGE-TEXT-ELEMENTS',
      ],
      ['A', 'Release Notes (Non-Normative)', 1, undefined, 'body', '#A-RELEASE-NOTES'],
      ['A.2', 'Status of this Release', 2, 'A', 'body', '#S-STATUS-OF-THIS-RELEASE'],
    ]);
    expect(sections.filter(({ informative }) => informative).map(({ id }) => id)).toStrictEqual([
      'A',
      'A.2',
    ]);
  });

  it('of XLIFF has its sections where their numbers put them', () => {
    const html = page('xliff-core-2.1');
    // The page never closes 1.0, so that all the others stand inside it.
    expect(html.match(/<div[\s>]/g)).toHaveLength((html.match(/<\/div>/g)?.length ?? 0) + 1);
    const { sections, title } = read(html);
    expect(title).toBe('XLIFF Version 2.1');
    expect(heads(sections).slice(4)).toStrictEqual([
      ['1', 'Introduction', 1, undefined, 'body', '#d0e287'],
      ['1.0', 'IPR Policy', 2, '1', 'body', '#iprpolicy'],
      ['1.1', 'Terminology', 2, '1', 'body', '#terminology'],
      ['1.1.1', 'Key words', 3, '1.1', 'body', '#d0e314'],
      ['1.1.2', 'Definitions', 3, '1.1', 'body', '#definitions'],
      ['1.2', 'Normative References', 2, '1', 'references', '#d0e673'],
      ['2', 'Conformance', 1, undefined, 'body', '#Conformance'],
      ['4', 'The Core Specification', 1, undefined, 'body', '#core'],
      ['4.7', 'Inline Content', 2, '4', 'body', '#inline'],
      ['4.7.2', 'Inline Codes', 3, '4.7', 'body', '#inlineCodes'],
      ['4.7.2.1', 'Representation of the codes', 4, '4.7.2', 'body', '#representingcodes'],
      ['5', 'The Modules Specifications', 1, undefined, 'body', '#modules'],
      ['5.9', 'ITS Module', 2, '5', 'body', '#ITS-module'],
      ['5.9.1', 'Introduction', 3, '5.9', 'body', '#d0e17762'],
      [
        '5.9.6',
        'ITS data categories defined in the ITS Module',
        3,
        '5.9',
        'body',
        '#itsm_defined_categories',
      ],
      ['5.9.6.1', 'Allowed Characters', 4, '5.9.6', 'body', '#Allowed_Characters'],
      ['5.9.6.1.1', 'Structural Elements', 5, '5.9.6.1', 'body', '#Allowed_Characters_Structural'],
      [
        'B',
        'Machine Readable Validation Artifacts (Informative)',
        1,
        undefined,
        'body',
        '#coreValidation',
      ],
      ['B.1', 'XML Schemas Tree', 2, 'B', 'body', '#schema_tree'],
    ]);
  });

  it('of DocBook can print a period and a no-break space after a number', () => {
    const { sections, title } = docbook45();
    expect(title).toBe('The DocBook Document Type');
    const own = sections.filter(({ id }) => /^(?:[1-4]|3\.[16]|3\.6\.\d|A)$/.test(id));
    expect(heads(own)).toStrictEqual([
      ['1', 'Introduction', 1, undefined, 'body', '#s.intro'],
      ['2', 'Terminology', 1, undefined, 'body', '#s.terminology'],
      ['3', 'The DocBook Document Type V4.5', 1, undefined, 'body', '#docbook'],
      ['3.1', 'Changes in the OASIS Standard of DocBook V4.5', 2, '3', 'changes', '#release'],
      ['3.6', 'Changes in DocBook V4.5b1', 2, '3', 'changes', '#s.b1'],
      ['3.6.1', 'Bug Fixes', 3, '3.6', 'changes', '#sb1.bugs'],
      ['3.6.2', 'Enhancements', 3, '3.6', 'changes', '#sb1.enhancements'],
      ['4', 'Release Notes', 1, undefined, 'body', '#releasenotes'],
      ['A', 'The DocBook Media Type', 1, undefined, 'body', '#a.mimetype'],
    ]);
  });

  // The page has "References" after Appendix E and not in it, and so do its contents. In UBL 2.0 the appendix before it is informative.
  it('has a heading without a number at the top when the page has it there', () => {
    expect(sectionAt(docbook45(), 'references')).not.toHaveProperty('parent');
  });

  it('stands in the appendix that counts it from 1 again', () => {
    const { sections } = docbook45();
    const numbered = sections.filter(({ number }) => number === '1' || number === '2');
    expect(
      numbered.map(({ heading, id, level, parent }) => [id, heading, level, parent]),
    ).toStrictEqual([
      ['1', 'Introduction', 1, undefined],
      ['2', 'Terminology', 1, undefined],
      ['1~2', 'Registration of MIME media type application/docbook+xml', 2, 'A'],
      ['2~2', 'Fragment Identifiers', 2, 'A'],
    ]);
  });

  it('has its date, a heading of its own, in the text of the title page', () => {
    expect(page('ubl-2.1').includes('<h2>04 November 2013</h2>')).toBe(true);
    expect(sectionAt(ubl(), 'oasis-standard').blocks[0]).toStrictEqual({
      kind: 'paragraph',
      text: '04 November 2013',
    });
  });

  it('has its title in the first heading of the highest level, and in no other', () => {
    const title = '<h1 class="title">';
    const above = read(replaced(page('ubl-2.1'), title, `<h2>Approved</h2>${title}`));
    expect(above.title).toBe('Universal Business Language Version 2.1');
    expect(above.sections[0]).toMatchObject({ heading: 'Approved', role: 'front' });
    const second = replaced(
      page('ubl-2.1'),
      '<h2 class="notices-heading">Notices</h2>',
      '<h1>Notices</h1>',
    );
    expect(heads(read(second).sections)).toStrictEqual(heads(ubl().sections));
  });

  it('has no section for a heading without words, and keeps its address', () => {
    expect(page('xliff-core-2.1').includes('<a name="d0e678"></a></h4>')).toBe(true);
    const { blocks } = sectionAt(xliff(), '1.2');
    expect(blocks.map(({ ids, kind }) => [kind, ids])).toStrictEqual([
      ['paragraph', ['d0e678', 'bcp47']],
      ['paragraph', ['rfc2119']],
    ]);
  });

  it('is known by its generator or by its title pages', () => {
    const untitled = (html: string) => replaced(html, ' class="titlepage"', '');
    // DocBook 4.5 went through this tool, which put its own name first.
    const tidied = (html: string) => replaced(html, 'DocBook XSL Stylesheets', 'HTML Tidy');
    const { sections } = ubl();
    expect(read(untitled(page('ubl-2.1'))).sections).toStrictEqual(sections);
    expect(read(tidied(page('ubl-2.1'))).sections).toStrictEqual(sections);
    expect(read(untitled(tidied(page('ubl-2.1')))).sections).not.toStrictEqual(sections);
  });
});

describe('the contents', () => {
  const lines = (document: HtmlDocument, id: string) =>
    blocksOf(document, id).map(({ depth, kind, text }) => [kind, depth, text]);

  it('are lists as deep as the page has them, for the sections and for the appendices', () => {
    const document = docbook45();
    expect(lines(document, 'table-of-contents')).toStrictEqual([
      ['list_item', 1, '1. Introduction'],
      ['list_item', 1, '2. Terminology'],
      ['list_item', 1, '3. The DocBook Document Type V4.5'],
      ['list_item', 2, '3.1. Changes in the OASIS Standard of DocBook V4.5'],
      ['list_item', 2, '3.2. Changes in DocBook V4.5CR3'],
      ['list_item', 2, '3.3. Changes in DocBook V4.5CR2'],
      ['list_item', 2, '3.4. Changes in the Public Review Draft of DocBook V4.5'],
      ['list_item', 2, '3.5. Changes in DocBook V4.5CR1'],
      ['list_item', 2, '3.6. Changes in DocBook V4.5b1'],
      ['list_item', 1, '4. Release Notes'],
    ]);
    expect(lines(document, 'appendixes')).toStrictEqual([
      ['list_item', 1, 'A. The DocBook Media Type'],
      ['list_item', 2, '1. Registration of MIME media type application/docbook+xml'],
      ['list_item', 2, '2. Fragment Identifiers'],
      ['list_item', 1, 'B. OASIS DocBook Technical Committee (Non-Normative)'],
      ['list_item', 1, 'C. Notices'],
      ['list_item', 1, 'D. Intellectual Property Rights'],
      ['list_item', 1, 'E. Revision History'],
      ['list_item', 1, 'References'],
    ]);
  });

  it('can be three deep, with a line of the first level after them', () => {
    expect(lines(ubl(), 'table-of-contents').slice(1, 6)).toStrictEqual([
      ['list_item', 2, '1.1 Terminology'],
      ['list_item', 3, '1.1.1 Terms and Definitions'],
      ['list_item', 3, '1.1.2 Symbols and Abbreviations'],
      ['list_item', 2, '1.2 Normative References'],
      ['list_item', 1, '2 UBL 2.1 Business Objects'],
    ]);
  });
});

describe('an indented paragraph', () => {
  it('stays the rule it is', () => {
    const document = ubl();
    expect(blocksOf(document, '4.1')[1]).toStrictEqual({
      kind: 'paragraph',
      text: '[IND1] All UBL instance documents MUST validate to a corresponding schema.',
    });
    expect(blocksOf(document, '4.2').slice(1, 4)).toStrictEqual([
      {
        kind: 'paragraph',
        text: '[IND2] All UBL instance documents MUST identify their character encoding within the XML declaration.',
      },
      { kind: 'paragraph', text: 'Example:' },
      { kind: 'paragraph', text: '<?xml version="1.0" encoding="UTF-8"?>' },
    ]);
  });

  it('can be two rules', () => {
    expect(blocksOf(ubl(), '4.4').slice(3)).toStrictEqual([
      {
        kind: 'paragraph',
        text: '[IND7] Where two or more sibling “Text. Type” elements of the same name exist in a document, no two can have the same “languageID” attribute value.',
      },
      {
        kind: 'paragraph',
        text: '[IND8] Where two or more sibling “Text. Type” elements of the same name exist in a document, no two can omit the “languageID” attribute.',
      },
    ]);
  });

  it('is not joined with the text beside it', () => {
    const rule =
      '<blockquote class="blockquote"><p><span class="bold"><strong>[IND1]</strong></span> All UBL instance\n          documents MUST validate to a corresponding schema.</p></blockquote>';
    const html = replaced(page('ubl-2.1'), rule, `Rule:${rule.replace(/<\/?p>/g, '')}The end.`);
    expect(blocksOf(read(html), '4.1').slice(1, 4)).toStrictEqual([
      { kind: 'paragraph', text: 'Rule:' },
      {
        kind: 'paragraph',
        text: '[IND1] All UBL instance documents MUST validate to a corresponding schema.',
      },
      { kind: 'paragraph', text: 'The end.' },
    ]);
  });
});

describe('a box', () => {
  const NOTE = 'class="note"';
  const note = [
    { kind: 'note', text: 'Note', informative: true },
    {
      kind: 'note',
      text: 'For a discussion of the difference between item and line item see Section 2.1.9, “Item vs. Line Item”.',
      informative: true,
    },
  ];

  it('that is a note states no rule, and its heading opens no section', () => {
    expect(blocksOf(ubl(), '2.1.1').slice(8)).toStrictEqual(note);
  });

  it('that is a tip is one too', () => {
    const html = replaced(page('ubl-2.1'), NOTE, 'class="tip"');
    expect(blocksOf(read(html), '2.1.1').slice(8)).toStrictEqual(note);
  });

  it('that is a warning says so, and keeps the address of its heading', () => {
    expect(blocksOf(xliff(), '5.9.1').slice(3, 5)).toMatchObject([
      {
        kind: 'note',
        text: 'Warning',
        label: 'warning',
        anchor: 'pseudo-spanWarning',
        ids: ['pseudo-spanWarning'],
      },
      {
        kind: 'note',
        text: expect.stringMatching(
          /^There is an important scope difference .* of segmentation\.$/,
        ),
        label: 'warning',
      },
    ]);
  });

  // XLIFF lists "Warnings (sections with the "Warning" title)" in Section 1 among what is informative. No other captured page has a warning.
  it('that is a warning states no rule either', () => {
    const [warning] = blocksOf(xliff(), '5.9.1').filter(({ label }) => label === 'warning');
    expect(warning?.informative).toBe(true);
  });

  it.each(['caution', 'important'])('of the class "%s" is a warning', (name) => {
    const html = replaced(page('ubl-2.1'), NOTE, `class="${name}"`);
    const blocks = blocksOf(read(html), '2.1.1').slice(8);
    expect(blocks.some(({ informative }) => informative)).toBe(false);
    expect(blocks).toMatchObject(note.map(({ kind, text }) => ({ kind, text, label: 'warning' })));
  });

  it('that is an example says so in every block, its caption included', () => {
    const example = { informative: true, label: 'example' };
    expect(blocksOf(xliff(), '5.9.6.1.1').slice(1)).toStrictEqual([
      {
        kind: 'paragraph',
        text: 'Example 1. Extraction of Allowed Characters at structural levels',
        anchor: 'd0e18380',
        ids: ['d0e18380'],
        ...example,
      },
      { kind: 'paragraph', text: 'Original:', ...example },
      {
        kind: 'code',
        text: '...\n<p its-allowed-characters="[a-ZA-Z]">Text</p>\n...',
        ...example,
      },
      { kind: 'paragraph', text: 'Extraction:', ...example },
      {
        kind: 'code',
        text: '...\n<unit id="1">\n  <segment>\n    <source><mrk id="m1" type="its:generic"\n        its:allowedCharacters="[a-ZA-Z]">Text</mrk></source>\n  </segment>\n</unit>\n...',
        ...example,
      },
    ]);
  });

  it('can stand in a definition, and ends with it', () => {
    expect(opening(xliff(), '1.1.2').slice(2, 12)).toStrictEqual([
      ['definition', 'Enrich\nEnriching\nthe process of associating'],
      ['paragraph', 'Processing Requirements'],
      ['list_item', 'Enriching MAY happen at'],
      ['note', 'Note'],
      ['note', 'Extractor knowledge of the'],
      ['definition', 'Enricher\nEnricher Agent\nany Agent that'],
      ['definition', 'Merger\nMerger Agent\nan Agent that'],
      ['note', 'Warning'],
      ['note', 'Unless specified otherwise, any'],
      ['note', 'Mergers independent of Extractors'],
    ]);
  });
});

describe('definitions, lists, and tables', () => {
  it('give each term with its description', () => {
    expect(blocksOf(ubl(), '1.1.2')).toStrictEqual([
      {
        kind: 'definition',
        text: 'ABIE\nAggregate Business Information Entity',
        terms: ['ABIE'],
      },
      {
        kind: 'definition',
        text: 'CPFR\nCollaborative Planning, Forecasting, and Replenishment [CPFR]',
        terms: ['CPFR'],
      },
      {
        kind: 'definition',
        text: 'XSLT\nExtensible Stylesheet Language Transformations (a transformation language) [XSLT 2.0]',
        terms: ['XSLT'],
      },
    ]);
  });

  // It prints "Enrich, Enriching". Ten of XLIFF's definitions have two terms.
  it('give every term of a definition that has several', () => {
    expect(blocksOf(xliff(), '1.1.2')[2]?.terms).toStrictEqual(['Enrich', 'Enriching']);
  });

  it('number the items of a list that has a title', () => {
    const items = blocksOf(xliff(), '2').slice(0, 8);
    expect(
      items.map(({ depth, marker, text }) => [depth, marker, text.slice(0, 30)]),
    ).toStrictEqual([
      [1, '1.', 'Document Conformance'],
      [2, 'a.', 'XLIFF is an XML vocabulary, th'],
      [2, 'b.', 'Conformant XLIFF Documents MUS'],
      [2, 'c.', 'As not all aspects of the XLIF'],
      [2, 'd.', 'XLIFF Documents MAY contain cu'],
      [1, '2.', 'Backwards Compatibility'],
      [2, 'a.', 'Conformant applications are RE'],
      [2, 'b.', 'Conformant applications are NO'],
    ]);
  });

  it('keep the caption of a table and of a figure, where a link to either leads', () => {
    expect(blocksOf(xliff(), '4.7.2.1')).toStrictEqual([
      {
        kind: 'paragraph',
        text: 'Table 1. Inline code use cases',
        anchor: 'd0e8469',
        ids: ['d0e8469'],
      },
      {
        kind: 'table',
        headerRows: 1,
        text: [
          'Use Case\tExample of Representation',
          "Standalone code\t<ph id='1'/>",
          "Well-formed spanning code\t<pc id='1'>text</pc>",
          "Start marker of spanning code\t<sc id='1'/>",
          "End marker of spanning code\t<ec startRef='1'/>",
          "Orphan start marker of spanning code\t<sc id='1' isolated='yes'/>",
          "Orphan end marker of spanning code\t<ec id='1' isolated='yes'/>",
        ].join('\n'),
      },
    ]);
    expect(blocksOf(ubl(), '2')[2]).toStrictEqual({
      kind: 'paragraph',
      text: 'Figure 1. UBL 2.1 Use Case',
      anchor: 'F-UBL-2.1-USE-CASE',
      ids: ['F-UBL-2.1-USE-CASE'],
    });
  });
});

describe('the words of a page', () => {
  const TITLE = /<h1 class="title"[\s\S]*?<\/h1>/g;
  /** The letter alone is the number of an appendix. */
  const APPENDIX = /\bAppendix (?=[A-Z] [^<]+<\/h2>)/g;

  it.each([
    { name: 'ubl-2.1', leftOut: [TITLE, APPENDIX] },
    { name: 'xliff-core-2.1', leftOut: [TITLE, APPENDIX] },
    { name: 'docbook-4.5', leftOut: [TITLE] },
  ])('of $name are all there but its title', ({ leftOut, name }) => {
    const words = pageWords(page(name), leftOut);
    expect(words.length).toBeGreaterThan(1000);
    expect(documentWords(read(page(name)).sections)).toStrictEqual(words);
  });
});
