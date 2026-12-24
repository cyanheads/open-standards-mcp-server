/**
 * @fileoverview The pages of JSON Schema that xml2rfc made before 2.35: draft-01 by version 1, and draft-04, draft-07, and the first printing of 2020-12 by version 2, in excerpts, against values written by hand from the pages.
 * @module tests/services/sources/shared/profiles/xml2rfc-legacy.json-schema
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedSection } from '../../../../../src/domain/model.js';
import { readHtml } from '../../../../../src/services/sources/shared/html-reader.js';
import { xml2rfc } from '../../../../../src/services/sources/shared/profiles/xml2rfc.js';
import { xml2rfcProfile } from '../../../../../src/services/sources/shared/profiles/xml2rfc-legacy.js';
import { fixtureText } from '../../../../helpers/fixtures.js';
import { documentIds, documentWords, pageIds, pageWords } from '../../../../helpers/page-words.js';

const PAGE_URL = 'https://json-schema.org/draft-07/draft-handrews-json-schema-01';
const PAGES = {
  draft01: fixtureText('jsonschema/core-draft-01.html'),
  draft04: fixtureText('jsonschema/core-draft-04.html'),
  draft07: fixtureText('jsonschema/core-draft-07.html'),
  /** The first printing of 2020-12, made by a later version 2. */
  first2020: fixtureText('jsonschema/validation-2020-12-00.html'),
} as const;
type Page = keyof typeof PAGES;

function read(html: string) {
  const profile = xml2rfcProfile(html);
  if (profile === undefined) throw new Error('The page names no version of xml2rfc.');
  return readHtml([{ html, url: PAGE_URL }], profile);
}
const sectionsOf = (page: Page) => read(PAGES[page]).sections;
function section(page: Page, id: string): ParsedSection {
  const found = sectionsOf(page).find((each) => each.id === id);
  if (found === undefined) throw new Error(`${page} has no section ${id}.`);
  return found;
}
const paragraph = (text: string, anchor?: string): Block => ({
  kind: 'paragraph',
  text,
  ...(anchor !== undefined && { anchor, ids: [anchor] }),
});
const item = (text: string, depth = 1): Block => ({ kind: 'list_item', text, depth });
const code = (...lines: string[]): Block => ({ kind: 'code', text: lines.join('\n') });
const pair = (term: string, text: string, more: Partial<Block> = {}): Block => ({
  kind: 'definition',
  text: `${term}\n${text}`,
  terms: [term],
  ...more,
});
/** A term whose description is a list, so that it stands alone. */
const term = (text: string): Block => ({ kind: 'definition', text, terms: [text] });
const cited = (label: string, text: string): Block =>
  pair(`[${label}]`, text, { anchor: label, ids: [label] });

const none = undefined;
const rowsOf = (page: Page) =>
  sectionsOf(page).map(({ anchor, heading, id, level, number, parent, role }) => [
    id,
    number,
    heading,
    level,
    parent,
    role,
    anchor,
  ]);

describe('the version of a page', () => {
  it('is 1 for draft-01, 2 from draft-04 on, and the current one for 2020-12', () => {
    const first = xml2rfcProfile(PAGES.draft01);
    const second = xml2rfcProfile(PAGES.draft07);
    expect(first).toBe(xml2rfcProfile(fixtureText('openid/core.html')));
    expect(second).toBe(xml2rfcProfile(fixtureText('openid/openid-caep-specification-1_0.html')));
    expect(second).not.toBe(first);
    expect(xml2rfcProfile(PAGES.draft04)).toBe(second);
    // `xml2rfc version 2.30.0`, whose corrected text is on a page by `xml2rfc 3.12.2`.
    expect(xml2rfcProfile(PAGES.first2020)).toBe(second);
    expect(xml2rfcProfile(fixtureText('jsonschema/validation-2020-12.html'))).toBe(xml2rfc);
    expect(xml2rfcProfile(fixtureText('jsonschema/error-404.html'))).toBeUndefined();
  });
});

describe('version 1', () => {
  it('has the file name in its title', () => {
    const { complete, pageTitle, title } = read(PAGES.draft01);
    const name = 'A JSON Media Type for Describing the Structure and Meaning of JSON Documents';
    expect({ complete, pageTitle, title }).toEqual({
      complete: true,
      pageTitle: name,
      title: `${name} draft-zyp-json-schema-01`,
    });
  });

  it('has no names for its sections but those the tool made, and prefers the one with a number', () => {
    const title = read(PAGES.draft01).title;
    expect(rowsOf('draft01')).toEqual([
      ['front', none, title, 1, none, 'front', none],
      ['abstract', none, 'Abstract', 1, none, 'body', none],
      ['status-of-this-memo', none, 'Status of This Memo', 1, none, 'boilerplate', none],
      ['copyright-notice', none, 'Copyright Notice', 1, none, 'boilerplate', none],
      ['table-of-contents', none, 'Table of Contents', 1, none, 'toc', 'toc'],
      ['1', '1', 'Introduction', 1, none, 'body', 'rfc.section.1'],
      ['2', '2', 'Conventions', 1, none, 'body', 'rfc.section.2'],
      ['3', '3', 'Overview', 1, none, 'body', 'rfc.section.3'],
      ['3.1', '3.1', 'Terminology', 2, '3', 'body', 'rfc.section.3.1'],
      ['4', '4', 'Schema/Instance Association', 1, none, 'body', 'rfc.section.4'],
      ['4.1', '4.1', 'Self-Descriptive Schema', 2, '4', 'body', 'rfc.section.4.1'],
      ['9', '9', 'References', 1, none, 'references', 'rfc.references'],
      ['9.2', '9.2', 'Informative References', 2, '9', 'references', 'rfc.references2'],
      ['A', 'A', 'Change Log', 1, none, 'changes', 'rfc.section.A'],
      ['authors-address', none, "Author's Address", 1, none, 'boilerplate', 'rfc.authors'],
    ]);
    // The list of releases links to the changes by this one.
    expect(fixtureText('jsonschema/links.html')).toContain(
      'draft-zyp-json-schema-01.html#anchor54"',
    );
    expect(section('draft01', 'A').ids).toEqual(['anchor54', 'rfc.section.A']);
  });

  it('has a line for each cell of its title page', () => {
    expect(section('draft01', 'front').blocks).toEqual(
      [
        ...['Internet Engineering Task Force', 'K. Zyp, Ed.', 'Internet-Draft', 'SitePen (USA)'],
        ...['Intended status: Informational', 'December 5, 2009', 'Expires: June 8, 2010'],
      ].map((text) => paragraph(text)),
    );
  });

  it('has code in a box between two halves of a sentence, with its spaces', () => {
    const [, first, or, second, last, ...rest] = section('draft01', '4').blocks;
    expect([first, or, second]).toEqual([
      code(
        'Content-Type: application/json;',
        '              describedby=http://json.com/my-hyper-schema',
      ),
      paragraph(
        'or if the content is being transferred by a protocol (such as HTTP) that provides headers, a Link header can be used:',
      ),
      code('Link: <http://json.com/my-hyper-schema>; rel="describedby"'),
    ]);
    expect(last?.text).toMatch(/^Instances MAY specify .* for each item in the collection\.$/);
    expect(rest).toEqual([]);
    const [, , schema] = section('draft01', '3').blocks;
    expect(schema?.text.split('\n').slice(0, 6)).toEqual([
      '{',
      '  "name":"Product",',
      '  "properties":{',
      '    "id":{',
      '      "type":"number",',
      '      "description":"Product identifier"',
    ]);
    expect(schema?.text.split('\n')).toHaveLength(34);
  });

  it('has its contents as lines, its references as pairs, and its author in a table', () => {
    expect(section('draft01', 'table-of-contents').blocks).toEqual([
      paragraph(
        [
          ...['1. Introduction', '2. Conventions', '3. Overview', '3.1. Terminology'],
          ...['3.2. Design Considerations', '4. Schema/Instance Association'],
          ...['4.1. Self-Descriptive Schema', 'Appendix A. Change Log'],
        ].join('\n'),
      ),
    ]);
    expect(section('draft01', '9.2').blocks).toEqual([
      cited(
        'RFC4627',
        'Crockford, D., “The application/json Media Type for JavaScript Object Notation (JSON),” RFC 4627, July 2006 (TXT).',
      ),
      cited(
        'RFC5226',
        'Narten, T. and H. Alvestrand, “Guidelines for Writing an IANA Considerations Section in RFCs,” BCP 26, RFC 5226, May 2008 (TXT).',
      ),
    ]);
    expect(section('draft01', 'A').blocks).toEqual([
      paragraph('-01'),
      item('Fixed category and updates from template'),
      paragraph('-00'),
      item('Initial draft'),
    ]);
    expect(section('draft01', 'authors-address').blocks).toEqual([
      { kind: 'table', headerRows: 0, text: '\tKris Zyp (editor)\n\tSitePen (USA)' },
    ]);
  });
});

describe('version 2', () => {
  it('takes the level of a section from its number, and its anchor from its author', () => {
    const title = 'JSON Schema: A Media Type for Describing JSON Documents';
    const { complete, pageTitle, title: printed } = read(PAGES.draft07);
    expect({ complete, pageTitle, printed }).toEqual({ complete: true, pageTitle: title });
    expect(rowsOf('draft07')).toEqual([
      ['front', none, title, 1, none, 'front', none],
      ['abstract', none, 'Abstract', 1, none, 'body', 'rfc.abstract'],
      ['note-to-readers', none, 'Note to Readers', 1, none, 'boilerplate', none],
      ['status-of-this-memo', none, 'Status of This Memo', 1, none, 'boilerplate', 'rfc.status'],
      [
        ...['copyright-notice', none, 'Copyright Notice', 1, none],
        ...['boilerplate', 'rfc.copyrightnotice'],
      ],
      ['table-of-contents', none, 'Table of Contents', 1, none, 'toc', 'rfc.toc'],
      ['1', '1', 'Introduction', 1, none, 'body', 'rfc.section.1'],
      ['2', '2', 'Conventions and Terminology', 1, none, 'body', 'rfc.section.2'],
      ['4', '4', 'Definitions', 1, none, 'body', 'rfc.section.4'],
      ['4.1', '4.1', 'JSON Document', 2, '4', 'body', 'rfc.section.4.1'],
      ['4.2', '4.2', 'Instance', 2, '4', 'body', 'rfc.section.4.2'],
      ['4.2.1', '4.2.1', 'Instance Data Model', 3, '4.2', 'body', 'rfc.section.4.2.1'],
      ['4.3', '4.3', 'JSON Schema Documents', 2, '4', 'body', 'rfc.section.4.3'],
      // Its author named this one, and § 8.2.4.
      ['4.3.2', '4.3.2', 'JSON Schema Vocabularies', 3, '4.3', 'body', 'vocabulary'],
      ['4.3.3', '4.3.3', 'Root Schema and Subschemas', 3, '4.3', 'body', 'rfc.section.4.3.3'],
      ['7', '7', 'The "$schema" Keyword', 1, none, 'body', 'rfc.section.7'],
      ['8', '8', 'Base URI and Dereferencing', 1, none, 'body', 'rfc.section.8'],
      ['8.2', '8.2', 'The "$id" Keyword', 2, '8', 'body', 'id-keyword'],
      ['8.2.4', '8.2.4', 'Schema identification examples', 3, '8.2', 'body', 'idExamples'],
      ['12', '12', 'IANA Considerations', 1, none, 'body', 'rfc.section.12'],
      ['12.2', '12.2', 'application/schema-instance+json', 2, '12', 'body', 'rfc.section.12.2'],
      ['13', '13', 'References', 1, none, 'references', 'rfc.references'],
      ['13.1', '13.1', 'Normative References', 2, '13', 'references', 'rfc.references.1'],
      ['13.2', '13.2', 'Informative References', 2, '13', 'references', 'rfc.references.2'],
      ['A', 'A', 'Acknowledgments', 1, none, 'acknowledgements', 'rfc.appendix.A'],
      ['B', 'B', 'ChangeLog', 1, none, 'changes', 'rfc.appendix.B'],
      ['authors-addresses', none, "Authors' Addresses", 1, none, 'boilerplate', 'rfc.authors'],
    ]);
    expect(section('draft07', '4.3.2')).toMatchObject({
      url: `${PAGE_URL}#vocabulary`,
      ids: ['rfc.section.4.3.2', 'vocabulary'],
      informative: false,
    });
    // A heading without an address leads to the page.
    const note = section('draft07', 'note-to-readers');
    expect(note).toMatchObject({ url: PAGE_URL });
    expect(note.blocks).toEqual([
      paragraph(
        'The issues list for this draft can be found at <https://github.com/json-schema-org/json-schema-spec/issues>.',
      ),
    ]);
  });

  it('has a line for each cell of its title page, the title and the file name last', () => {
    expect(section('draft07', 'front').blocks).toEqual(
      [
        ...['Internet Engineering Task Force', 'A. Wright, Ed.', 'Internet-Draft'],
        ...['Intended status: Informational', 'H. Andrews, Ed.', 'Expires: September 20, 2018'],
        ...['Cloudflare, Inc.', 'March 19, 2018'],
        'JSON Schema: A Media Type for Describing JSON Documents\ndraft-handrews-json-schema-01',
      ].map((text) => paragraph(text)),
    );
  });

  it("leaves out its editors' comments, which the page hides, and keeps their labels", () => {
    expect(PAGES.draft07).toContain(
      '<a id="CREF1" class="info">[CREF1]<span class="info">Currently, only a single meta-schema may',
    );
    expect(section('draft07', '4.3.2').blocks[1]).toEqual({
      kind: 'paragraph',
      text: 'A schema that itself describes a schema is called a meta-schema. Meta-schemas are used to validate JSON Schemas and specify which vocabulary it is using. [CREF1]',
      anchor: 'rfc.section.4.3.2.p.4',
      ids: ['rfc.section.4.3.2.p.4', 'CREF1'],
    });
    // This one has a paragraph to itself.
    expect(section('draft07', '7').blocks.slice(2)).toEqual([
      paragraph(
        'The "$schema" keyword SHOULD be used in a root schema. It MUST NOT appear in subschemas.',
        'rfc.section.7.p.4',
      ),
      paragraph('[CREF2]', 'CREF2'),
    ]);
    expect(section('first2020', 'C').blocks[0]).toEqual(paragraph('[CREF7]', 'CREF7'));
  });

  it('has each primitive type with what it is', () => {
    expect(section('draft07', '4.2.1').blocks.slice(1, -1)).toEqual([
      paragraph(
        'An instance has one of six primitive types, and a range of possible values depending on the type:',
        'rfc.section.4.2.1.p.2',
      ),
      pair('null:', 'A JSON "null" production'),
      pair('boolean:', 'A "true" or "false" value, from the JSON "true" or "false" productions'),
      pair(
        'object:',
        'An unordered set of properties mapping a string to an instance, from the JSON "object" production',
      ),
      pair('array:', 'An ordered list of instances, from the JSON "array" production'),
      pair(
        'number:',
        'An arbitrary-precision, base-10 decimal number value, from the JSON "number" production',
      ),
      pair('string:', 'A string of Unicode code points, from the JSON "string" production'),
    ]);
  });

  it('has a list of descriptions without terms inside another', () => {
    const uri = (text: string): Block => ({ kind: 'definition', text });
    expect(section('draft07', '8.2.4').blocks.slice(1)).toEqual([
      term('# (document root)'),
      uri('http://example.com/root.json'),
      uri('http://example.com/root.json#'),
      term('#/definitions/A'),
      uri('http://example.com/root.json#foo'),
      uri('http://example.com/root.json#/definitions/A'),
    ]);
  });

  it('has a list inside an item, one deeper, and a definition at the depth of its item', () => {
    expect(section('draft04', '3.6').blocks).toEqual([
      paragraph('Two JSON values are said to be equal if and only if:', 'rfc.section.3.6.p.1'),
      item('both are nulls; or'),
      item('both are arrays, and:'),
      item('have the same number of items; and', 2),
      item('items at the same index are equal according to this definition; or', 2),
      item('both are objects, and:'),
      item('have the same set of property names; and', 2),
      item('values for a same property name are equal according to this definition.', 2),
    ]);
    const blocks = section('draft07', '12.2').blocks.slice(1);
    expect(blocks.map(({ depth, kind, text }) => [kind, depth, text.split(/[:\n]/)[0]])).toEqual([
      ['list_item', 1, 'Type name'],
      ['list_item', 1, 'Subtype name'],
      ['list_item', 1, 'Required parameters'],
      ['definition', 1, 'schema'],
      ['list_item', 1, 'Security considerations'],
      ['list_item', 1, 'Interoperability considerations'],
      ['list_item', 1, 'Fragment identifier considerations'],
    ]);
  });

  it('has code without the empty lines around it', () => {
    expect(section('draft07', '4.3.3').blocks[2]).toEqual(
      code(
        '{',
        '    "title": "root",',
        '    "items": {',
        '        "title": "array item"',
        '    }',
        '}',
      ),
    );
  });

  it('has its contents three deep', () => {
    const contents = section('draft07', 'table-of-contents').blocks;
    expect(contents.slice(2, 10)).toEqual([
      item('3. Overview'),
      item('3.1. Validation', 2),
      item('4. Definitions'),
      item('4.1. JSON Document', 2),
      item('4.2. Instance', 2),
      item('4.2.1. Instance Data Model', 3),
      item('4.3. JSON Schema Documents', 2),
      item('4.3.1. JSON Schema Values and Keywords', 3),
    ]);
    expect(contents.slice(-3)).toEqual([
      item('5. Fragment Identifiers'),
      item('Appendix B. ChangeLog'),
      item("Authors' Addresses"),
    ]);
  });

  it('has a definition for each reference and each printing, and lines for an author', () => {
    expect([...section('draft07', '13.1').blocks, ...section('draft07', '13.2').blocks]).toEqual([
      cited(
        'RFC2119',
        'Bradner, S., "Key words for use in RFCs to Indicate Requirement Levels", BCP 14, RFC 2119, DOI 10.17487/RFC2119, March 1997.',
      ),
      cited(
        'json-schema-validation',
        'Wright, A., Andrews, H. and G. Luff, "JSON Schema Validation: A Vocabulary for Structural Validation of JSON", Internet-Draft draft-handrews-json-schema-validation-01, November 2017.',
      ),
    ]);
    expect(section('draft07', 'B').blocks).toEqual([
      paragraph('[CREF6]', 'CREF6'),
      term('draft-handrews-json-schema-01'),
      item('This draft is purely a clarification with no functional changes'),
      item('Emphasized annotations as a primary usage of JSON Schema'),
      term('draft-handrews-json-schema-00'),
      item('Make the concept of a schema keyword vocabulary more clear'),
    ]);
    expect(PAGES.draft07).toContain('<span class="family-name">Andrews</span>');
    expect(section('draft07', 'authors-addresses').blocks).toEqual([
      paragraph('Henry Andrews (editor)'),
      paragraph('Cloudflare, Inc.'),
    ]);
  });
});

describe('nothing is lost', () => {
  const APPENDIX = /(?<=<h[13][^>]*>\s*(?:<a [^>]*>)?)Appendix/g;
  const COMMENT = /<span class="info">[\s\S]*?<\/span>/g;
  it.each([
    [
      'draft01',
      [/<table[^>]*class="TOCbug"[\s\S]*?<\/table>/g, /<h1>[\s\S]*?<\/h1>/g, APPENDIX],
      800,
    ],
    ['draft04', [], 400],
    ['draft07', [COMMENT, /<span class="n hidden">[\s\S]*?<\/span>\s*<\/span>/g, APPENDIX], 1100],
    ['first2020', [COMMENT, APPENDIX], 400],
  ] as const)(
    'but buttons, hidden words, the title, and the word "Appendix": %s',
    (page, leftOut, least) => {
      const words = documentWords(sectionsOf(page));
      expect(words).toEqual(pageWords(PAGES[page], leftOut));
      expect(words.length).toBeGreaterThan(least);
    },
  );

  it.each([
    ['draft04', 22],
    ['draft07', 54],
    ['first2020', 22],
  ] as const)('of the addresses on a page: %s', (page, count) => {
    const ids = documentIds(sectionsOf(page));
    expect(ids).toEqual(pageIds(PAGES[page]));
    expect(ids).toHaveLength(count);
  });
});
