/**
 * @fileoverview W3C's older specifications: excerpts of XML 1.0 and ten others, against values written by hand from the pages, and short pieces for the boxes that those don't have.
 * @module tests/services/sources/shared/profiles/xmlspec
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedSection } from '../../../../../src/domain/model.js';
import { readHtml } from '../../../../../src/services/sources/shared/html-reader.js';
import { xmlspec } from '../../../../../src/services/sources/shared/profiles/xmlspec.js';
import { fixtureText } from '../../../../helpers/fixtures.js';
import {
  documentIds,
  documentWords,
  firstWords,
  pageIds,
  pageWords,
  wordsAt,
} from '../../../../helpers/page-words.js';

const URL = 'https://www.w3.org/TR/xml/';
const read = (html: string) => readHtml([{ html, url: URL }], xmlspec);
const page = (name: string) => fixtureText(`w3c/kinds/${name}.html`);

/** A part of a page that has no heading of its own, under one. */
const under = (name: string) => `<h2>1 Part</h2>${page(name)}`;

function sectionOf(html: string, id: string): ParsedSection {
  const { sections } = read(html);
  const found = sections.find((each) => each.id === id);
  if (found === undefined) throw new Error(`There is no ${id}, only ${sections.map((s) => s.id)}.`);
  return found;
}

const rowsOf = (html: string) =>
  read(html).sections.map(({ anchor, heading, id, informative, level, number, parent, role }) => [
    id,
    number,
    heading,
    level,
    parent,
    role,
    informative,
    anchor === id,
  ]);

const termsOf = (blocks: readonly Block[]) => blocks.flatMap(({ defines = [] }) => defines);
const keywordsOf = (blocks: readonly Block[]) => blocks.flatMap(({ keywords = [] }) => keywords);
const none = undefined;

describe('XML 1.0', () => {
  it('has these sections, and its appendices have letters', () => {
    expect(rowsOf(page('xml10'))).toEqual([
      [
        'front',
        none,
        'Extensible Markup Language (XML) 1.0 (Fifth Edition)',
        1,
        none,
        'front',
        false,
        false,
      ],
      ['abstract', none, 'Abstract', 1, none, 'body', false, true],
      ['status', none, 'Status of this Document', 1, none, 'boilerplate', false, true],
      ['contents', none, 'Table of Contents', 1, none, 'toc', false, true],
      ['appendices', none, 'Appendices', 2, 'contents', 'toc', false, true],
      ['sec-intro', '1', 'Introduction', 1, none, 'body', false, true],
      ['sec-terminology', '1.2', 'Terminology', 2, 'sec-intro', 'body', false, true],
      ['sec-documents', '2', 'Documents', 1, none, 'body', false, true],
      [
        'sec-well-formed',
        '2.1',
        'Well-Formed XML Documents',
        2,
        'sec-documents',
        'body',
        false,
        true,
      ],
      ['sec-logical-struct', '3', 'Logical Structures', 1, none, 'body', false, true],
      [
        'elemdecls',
        '3.2',
        'Element Type Declarations',
        2,
        'sec-logical-struct',
        'body',
        false,
        true,
      ],
      ['sec-physical-struct', '4', 'Physical Structures', 1, none, 'body', false, true],
      ['TextEntities', '4.3', 'Parsed Entities', 2, 'sec-physical-struct', 'body', false, true],
      [
        'charencoding',
        '4.3.3',
        'Character Encoding in Entities',
        3,
        'TextEntities',
        'body',
        false,
        true,
      ],
      ['sec-bibliography', 'A', 'References', 1, none, 'references', false, true],
      [
        'sec-existing-stds',
        'A.1',
        'Normative References',
        2,
        'sec-bibliography',
        'references',
        false,
        true,
      ],
      ['CharClasses', 'B', 'Character Classes', 1, none, 'body', false, true],
      ['sec-xml-and-sgml', 'C', 'XML and SGML (Non-Normative)', 1, none, 'body', true, true],
      [
        'sec-entexpand',
        'D',
        'Expansion of Entity and Character References (Non-Normative)',
        1,
        none,
        'body',
        true,
        true,
      ],
    ]);
  });

  it('defines the term in a link’s title, where the text says "Definition"', () => {
    const { blocks } = sectionOf(page('xml10'), 'sec-intro');
    expect(blocks.at(-1)).toEqual({
      kind: 'paragraph',
      text: '[Definition: A software module called an XML processor is used to read XML documents and provide access to their content and structure.] [Definition: It is assumed that an XML processor is doing its work on behalf of another module, called the application.] This specification describes the required behavior of an XML processor in terms of how it must read XML data and the information it must provide to the application.',
      anchor: 'dt-xml-proc',
      ids: ['dt-xml-proc', 'dt-app'],
      defines: [
        { term: 'XML Processor', id: 'dt-xml-proc' },
        { term: 'Application', id: 'dt-app' },
      ],
    });
    // The links to terms have titles too: `<a title="XML Document" href="#dt-xml-doc">`.
    expect(page('xml10')).toContain('<a title="XML Document" href="#dt-xml-doc">');
    expect(termsOf(blocks)).toHaveLength(2);
  });

  it('has the keywords that its authors tagged, and the terms of a list', () => {
    const { blocks } = sectionOf(page('xml10'), 'sec-terminology');
    expect(blocks.map(({ kind, terms }) => [kind, terms])).toEqual([
      ['paragraph', none],
      ['definition', ['error']],
      ['definition', ['fatal error']],
      ['definition', ['at user option']],
      ['definition', ['validity constraint']],
      ['definition', ['for interoperability']],
    ]);
    expect(blocks[1]).toEqual({
      kind: 'definition',
      text: 'error\n[Definition: A violation of the rules of this specification; results are undefined. Unless otherwise specified, failure to observe a prescription of this specification indicated by one of the keywords MUST, REQUIRED, MUST NOT, SHALL and SHALL NOT is an error. Conforming software MAY detect and report an error and MAY recover from it.]',
      anchor: 'dt-error',
      ids: ['dt-error'],
      terms: ['error'],
      defines: [{ term: 'Error', id: 'dt-error' }],
      keywords: ['MUST', 'REQUIRED', 'MUST NOT', 'SHALL', 'SHALL NOT', 'MAY', 'MAY'],
    });
  });

  it('has a production as a row, and what stands over it as a line, not a section', () => {
    const { blocks } = sectionOf(page('xml10'), 'sec-well-formed');
    expect(blocks.slice(0, 7)).toEqual([
      {
        kind: 'paragraph',
        text: '[Definition: A textual object is a well-formed XML document if:]',
        anchor: 'dt-wellformed',
        ids: ['dt-wellformed'],
        defines: [{ term: 'Well-Formed', id: 'dt-wellformed' }],
      },
      {
        kind: 'list_item',
        text: 'Taken as a whole, it matches the production labeled document.',
        marker: '1.',
        depth: 1,
      },
      {
        kind: 'list_item',
        text: 'It meets all the well-formedness constraints given in this specification.',
        marker: '2.',
        depth: 1,
      },
      {
        kind: 'list_item',
        text: 'Each of the parsed entities which is referenced directly or indirectly within the document is well-formed.',
        marker: '3.',
        depth: 1,
      },
      { kind: 'paragraph', text: 'Document', anchor: 'document', ids: ['document'] },
      {
        kind: 'table',
        text: '[1]\tdocument\t::=\tprolog element Misc*',
        anchor: 'NT-document',
        ids: ['NT-document'],
        headerRows: 0,
      },
      { kind: 'paragraph', text: 'Matching the document production implies that:' },
    ]);
  });

  it('keeps the text after the name of a production in § 4.3.3', () => {
    const { blocks } = sectionOf(page('xml10'), 'charencoding');
    const at = blocks.findIndex(({ text }) => text === 'Encoding Declaration');
    expect(blocks.slice(at, at + 3)).toEqual([
      { kind: 'paragraph', text: 'Encoding Declaration', anchor: 'd0e4623', ids: ['d0e4623'] },
      {
        kind: 'table',
        text: `[80]\tEncodingDecl\t::=\tS 'encoding' Eq ('"' EncName '"' | "'" EncName "'" )\n[81]\tEncName\t::=\t[A-Za-z] ([A-Za-z0-9._] | '-')*\t/* Encoding name contains only Latin characters */`,
        anchor: 'NT-EncodingDecl',
        ids: ['NT-EncodingDecl', 'NT-EncName'],
        headerRows: 0,
      },
      {
        kind: 'paragraph',
        text: 'In the document entity, the encoding declaration is part of the XML declaration. The EncName is the name of the encoding used.',
      },
    ]);
  });

  it('has a heading as deep as its division as a section: § 3.11.1.1 of XPath 3.1', () => {
    const html = `<div class="div3"><h4>3.11.1 Maps</h4>
      <div class="div4"><h5>3.11.1.1 Map Constructors</h5><p>One.</p><h6>Map Constructor</h6><p>Two.</p></div></div>`;
    expect(rowsOf(html).map(([id, , , level]) => [id, level])).toEqual([
      ['3.11.1', 1],
      ['3.11.1.1', 2],
    ]);
    expect(sectionOf(html, '3.11.1.1').blocks.map(({ text }) => text)).toEqual([
      'One.',
      'Map Constructor',
      'Two.',
    ]);
  });

  it('has a constraint by its name, with its fragment and its rule', () => {
    const { blocks } = sectionOf(page('xml10'), 'elemdecls');
    const at = blocks.findIndex(({ anchor }) => anchor === 'EDUnique');
    expect(blocks.slice(at - 2, at + 4)).toEqual([
      {
        kind: 'table',
        text: "[45]\telementdecl\t::=\t'<!ELEMENT' S Name S contentspec S? '>'\t[VC: Unique Element Type Declaration]\n[46]\tcontentspec\t::=\t'EMPTY' | 'ANY' | Mixed | children",
        anchor: 'NT-elementdecl',
        ids: ['NT-elementdecl', 'NT-contentspec'],
        headerRows: 0,
      },
      { kind: 'paragraph', text: 'where the Name gives the element type being declared.' },
      {
        kind: 'paragraph',
        text: 'Validity constraint: Unique Element Type Declaration',
        anchor: 'EDUnique',
        ids: ['EDUnique'],
      },
      {
        kind: 'paragraph',
        text: 'An element type MUST NOT be declared more than once.',
        keywords: ['MUST NOT'],
      },
      { kind: 'paragraph', text: 'Examples of element type declarations:' },
      {
        kind: 'code',
        text: '<!ELEMENT br EMPTY>\n<!ELEMENT p (#PCDATA|emph)* >\n<!ELEMENT %name.para; %content.para; >\n<!ELEMENT container ANY>',
        informative: true,
        label: 'example',
      },
    ]);
  });
});

describe('a number', () => {
  it('can be a capital alone only in an appendix', () => {
    const heading = '<h2>A Common Approach</h2><p>Text.</p>';
    expect(rowsOf(`<div class="body">${heading}</div>`)).toEqual([
      ['a-common-approach', none, 'A Common Approach', 1, none, 'body', false, false],
    ]);
    expect(rowsOf(`<div class="back">${heading}</div>`)).toEqual([
      ['A', 'A', 'Common Approach', 1, none, 'body', false, false],
    ]);
    // A heading with a number keeps it, and its words begin with an article.
    expect(rowsOf('<div class="back"><h3>B.2 A Simple Model</h3></div>')).toEqual([
      ['B.2', 'B.2', 'A Simple Model', 1, none, 'body', false, false],
    ]);
  });

  it('can stand before a dash: VoiceXML', () => {
    const { heading, ids, number, parent } = sectionOf(page('voicexml20'), 'Appendix');
    expect({ heading, ids, number, parent }).toEqual({
      heading: 'Glossary of Terms',
      ids: ['Appendix', 'dmlATerms'],
      number: 'A',
      parent: 'Appendices',
    });
    expect(
      ['A — Glossary of Terms', 'Appendix F —Conformance', 'Appendix G – Internationalization'].map(
        (text) => rowsOf(`<h2>${text}</h2>`)[0]?.slice(1, 3),
      ),
    ).toEqual([
      ['A', 'Glossary of Terms'],
      ['F', 'Conformance'],
      ['G', 'Internationalization'],
    ]);
  });
});

describe('the title page', () => {
  /** The first blocks of `front`, whose title is `title`. */
  const frontOf = (name: string, count: number) => {
    const { sections, title } = read(page(name));
    const [front] = sections;
    return { id: front?.id, title, texts: front?.blocks.slice(0, count).map(({ text }) => text) };
  };

  it('has the dated name above the title, and the status under it, as lines', () => {
    expect(frontOf('rec-smil', 3)).toEqual({
      id: 'front',
      title: 'Synchronized Multimedia Integration Language (SMIL) 1.0 Specification',
      texts: [
        'REC-smil-19980615',
        'W3C Recommendation 15-June-1998',
        'This version:\nhttp://www.w3.org/TR/1998/REC-smil-19980615',
      ],
    });
    expect(frontOf('wd-proxy', 3)).toEqual({
      id: 'front',
      title: 'Notification for Proxy Caches',
      texts: [
        'WD-proxy-960221',
        'W3C Working Draft WD-proxy-960221',
        'This version:\nhttp://www.w3.org/pub/WWW/TR/WD-proxy-960221.html',
      ],
    });
    expect(frontOf('voicexml20', 1).texts).toEqual(['W3C Recommendation 16 March 2004']);
  });

  it('has every heading of its box as a line', () => {
    const html = `<div class="head"><h1>Title</h1><h2>Second Edition</h2><h3>Editors</h3><p>A. Name</p></div>
      <h2>Abstract</h2>`;
    const { sections } = read(html);
    expect(sections.map(({ heading }) => heading)).toEqual(['Title', 'Abstract']);
    expect(sections[0]?.blocks.map(({ text }) => text)).toEqual([
      'Second Edition',
      'Editors',
      'A. Name',
    ]);
  });

  it('ends where a heading isn’t a line of it', () => {
    const page = (heading: string) =>
      `<h1>Title</h1><h2>${heading}</h2><p>Text.</p><h2>1 Scope</h2><p>Text.</p>`;
    const firstTwo = (heading: string) => rowsOf(page(heading)).map(([id]) => id);
    expect(firstTwo('World Wide Web Consortium 26-August-1999')).toEqual(['front', '1']);
    expect(firstTwo('W3C Recommendation')).toEqual(['w3c-recommendation', '1']);
    expect(firstTwo('W3C XML Core Working Group')).toEqual(['w3c-xml-core-working-group', '1']);
    expect(firstTwo('Changes in REC-smil-19980615')).toEqual(['changes-in-rec-smil-19980615', '1']);
  });
});

describe('the contents', () => {
  it('can be known by their heading, their box, or a table', () => {
    const roles = (name: string) =>
      read(page(name))
        .sections.filter(({ role }) => role === 'toc')
        .map(({ heading, parent }) => [heading, parent]);
    expect(roles('rec-smil')).toEqual([['Table of Contents', none]]);
    expect(roles('rif-bld')).toEqual([['Table of Contents', none]]);
    expect(roles('xml10')).toEqual([
      ['Table of Contents', none],
      ['Appendices', 'contents'],
    ]);
    expect(rowsOf('<h2>Contents:</h2><p>1 Scope</p>')[0]?.[5]).toBe('toc');
    // A box alone, whatever its heading says.
    for (const box of ['div class="toc"', 'table class="toc"', 'nav id="toc"']) {
      const [tag = ''] = box.split(' ');
      const cell = tag === 'table' ? '<tr><td>' : '';
      const html = `<${box}>${cell}<h2>Outline</h2><p>1 Scope</p></${tag}><h2>1 Scope</h2>`;
      expect(
        rowsOf(html).map(([, , heading, , , role]) => [heading, role]),
        box,
      ).toEqual([
        ['Outline', 'toc'],
        ['Scope', 'body'],
      ]);
    }
  });

  it('are not what an element of InkML holds', () => {
    const { sections } = read(page('inkml'));
    expect(sections.map(({ heading, id, role }) => [id, heading, role])).toEqual([
      ['front', 'Ink Markup Language (InkML)', 'front'],
      ['contents', 'Table of Contents', 'toc'],
      ['Overview', 'Overview', 'body'],
      ['inkElementAttrs', 'Attributes:', 'body'],
      ['inkContents', 'Contents:', 'body'],
      ['ContextContents', 'Contents:', 'body'],
      ['inkSource', 'Ink Sources', 'body'],
    ]);
    expect(sections[4]?.blocks).toEqual([
      {
        kind: 'paragraph',
        text: 'trace ( definitions | context | trace | traceGroup | traceView | annotation | annotationXML )*',
      },
    ]);
  });
});

describe('a term', () => {
  it('can be on an empty link: XSLT 3.0', () => {
    const { blocks } = sectionOf(under('xslt-30'), '1');
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toEqual({
      kind: 'paragraph',
      text: '[Definition: A stylesheet consists of one or more packages: specifically, one top-level package and zero or more library packages.]',
      anchor: 'dt-stylesheet',
      ids: ['dt-stylesheet'],
      defines: [{ term: 'stylesheet', id: 'dt-stylesheet' }],
    });
    expect(termsOf(blocks).map(({ term }) => term)).toEqual(['stylesheet', 'temporary tree']);
  });

  it('needs a title, a fragment, and no address', () => {
    const defined = (attributes: string) =>
      termsOf(
        sectionOf(`<h2>1 Terms</h2><p><a ${attributes}>Definition</a>: A word.</p>`, '1').blocks,
      );
    expect(defined('id="dt-word" title=" Root\n Element "')).toEqual([
      { term: 'Root Element', id: 'dt-word' },
    ]);
    expect(defined('name="dt-word" title="Word"')).toEqual([{ term: 'Word', id: 'dt-word' }]);
    expect(defined('id="dt-word" title="Word" href="#word"')).toEqual([]);
    expect(defined('title="Word"')).toEqual([]);
    expect(defined('id="dt-word" title=" "')).toEqual([]);
  });

  it('is in bold in XML Schema 1.1, and marked by a class in the Character Model and SPARQL', () => {
    // The anchor stands before the words "[Definition:]", and is the block's.
    const { blocks: schema } = sectionOf(page('xmlschema11-1'), 'ch_xpath');
    expect(schema.filter(({ defines }) => defines)).toEqual([
      {
        kind: 'paragraph',
        text: '[Definition:] user option',
        anchor: 'dt-useroption',
        ids: ['dt-useroption'],
        defines: [{ term: 'user option' }],
      },
    ]);
    expect(read(page('charmod')).sections.map(({ blocks, id }) => [id, termsOf(blocks)])).toEqual([
      ['front', []],
      ['sec-WritingSystem', [{ term: 'phoneme' }]],
      ['sec-VisualRenderingUnits', [{ term: 'Glyphs' }, { term: 'font' }]],
    ]);
    expect(termsOf(sectionOf(page('sparql11-query'), 'solutionModifiers').blocks)).toEqual([
      { term: 'solution sequence modifier' },
    ]);
  });
});

describe('a keyword', () => {
  it('is tagged in lowercase in XSLT 3.0', () => {
    const { blocks } = sectionOf(under('xslt-30'), '1');
    expect(blocks[2]?.keywords).toEqual(['may', 'must']);
    expect(blocks[2]?.text).toContain('The processor may, and in some cases must, use');
  });

  // XML Schema 1.1 tags 370 and the Character Model 188 with `<span class="rfc2119">`. Without their marks, `basis` is "keyword" for statements whose words the authors marked.
  it('is tagged with a span in XML Schema 1.1, in lowercase', () => {
    const schema = sectionOf(page('xmlschema11-1'), 'ch_xpath').blocks;
    expect(keywordsOf(schema)).toEqual([
      ...['should', 'must', 'may'],
      ...['may', 'may', 'must not', 'must'],
    ]);
  });
  it('is tagged with a span in the Character Model', () => {
    const { blocks } = sectionOf(page('charmod'), 'sec-WritingSystem');
    expect(keywordsOf(blocks)).toEqual(['MUST NOT']);
  });

  // OWL 2, XML Names 1.1, and PLS write the class in capitals: `<em class="RFC2119">`.
  it('is tagged with a class in capitals in OWL 2', () => {
    const { blocks } = sectionOf(page('owl2-syntax'), 'Introduction');
    expect(keywordsOf(blocks)).toEqual(['MUST', 'MUST NOT', 'SHOULD', 'SHOULD NOT', 'MAY']);
  });
});

describe('the letters and numerals of a list', () => {
  const markersOf = (html: string) =>
    (read(html).sections.at(-1)?.blocks ?? [])
      .filter(({ kind }) => kind === 'list_item')
      .map(({ depth, marker, text }) => [depth, marker, firstWords(text, 3).join(' ')]);

  it('come from its class: XML Schema 1.1 and XQuery 3.1', () => {
    const schema = markersOf(page('xmlschema11-1').split('<div class="giLabel">')[0] ?? '');
    expect(schema).toEqual([
      [1, '1.', 'Support for check'],
      [1, '2.', 'The facility for'],
      [2, 'a.', 'The report element'],
      [2, 'b.', 'The XPath subset'],
      [1, '3.', 'Rules are defined'],
      [2, 'a.', 'The static and'],
      [2, 'b.', 'Rules are provided'],
      [3, 'i.', 'When assertions on'],
      [3, 'ii.', 'For conditional type'],
      [3, 'iii.', 'For assertions on'],
      [1, '4.', 'The conceptual overview'],
    ]);
    expect(markersOf(under('xquery-31'))).toEqual([
      [1, 'A.', 'Each copied node'],
      [1, 'B.', 'If construction mode'],
      [2, 'I.', 'If the copied'],
      [2, 'II.', 'If the copied'],
      [2, 'III.', 'The string value'],
    ]);
  });

  it('are digits for the plain one', () => {
    expect(markersOf('<h2>1 Goals</h2><ol class="enumar"><li>One<li>Two</ol>')).toEqual([
      [1, '1.', 'One'],
      [1, '2.', 'Two'],
    ]);
  });
});

describe('a box', () => {
  const EXAMPLE = { informative: true, label: 'example' } as const;
  const COUNTER = { informative: true, label: 'counter-example' } as const;
  /** The blocks of a box in a section, after a paragraph before it. */
  const boxed = (html: string) => sectionOf(`<h2>1 Scope</h2><p>Before.</p>${html}`, '1').blocks;
  const code = (text: string, traits: Partial<Block>) => ({ kind: 'code', text, ...traits });
  const line = (text: string, traits: Partial<Block>) => ({ kind: 'paragraph', text, ...traits });
  const note = (text: string, label?: Block['label']) => ({
    kind: 'note',
    text,
    informative: true,
    ...(label && { label }),
  });

  it.each<[string, string, readonly object[]]>([
    [
      'XQuery 3.1',
      '<div class="note"><p class="prefix"><b>Note:</b></p><p>Implementations convert.</p></div>',
      [note('Note:'), note('Implementations convert.')],
    ],
    [
      'a decision of SVG 2',
      '<div class="annotation"><p>Resolution.</p></div>',
      [note('Resolution.')],
    ],
    [
      'an editor’s note of the WAI-ARIA Roadmap',
      '<p class="ednote">Editors Note: This timeline is under revision. </p>',
      [note('Editors Note: This timeline is under revision.', 'issue')],
    ],
    ['an open issue', '<div class="issue"><p>Which one?</p></div>', [note('Which one?', 'issue')]],
    [
      'WordNet in RDF',
      '<p class="warning">Documentation seems to be wrong here.</p>',
      [note('Documentation seems to be wrong here.', 'warning')],
    ],
    [
      'CSS 2, at the top of each chapter',
      '<div class=annoying-warning> <p><strong>Note:</strong> Several sections have been updated.</div>',
      [note('Note: Several sections have been updated.', 'warning')],
    ],
    [
      'HTML 4.01, what is invalid',
      '<div class="illegal-example"><P>ILLEGAL EXAMPLE:<pre>&lt;IMG&gt;</pre></div><pre class="illegal-example">a b</pre>',
      [line('ILLEGAL EXAMPLE:', COUNTER), code('<IMG>', COUNTER), code('a b', COUNTER)],
    ],
    [
      'an example that is invalid and has both classes',
      '<div class="example illegal-example"><p>No.</p></div><pre class="html-example illegal-example">x</pre>',
      [line('No.', COUNTER), code('x', COUNTER)],
    ],
    [
      'HTML 4.01, what is deprecated',
      '<div class="deprecated-example"><P>DEPRECATED EXAMPLE:<pre>&lt;U&gt;</pre></div>',
      [line('DEPRECATED EXAMPLE:', EXAMPLE), code('<U>', EXAMPLE)],
    ],
    [
      'the examples of OWL 2, SOAP, and SMIL',
      '<div class="anexample"><p>One.</p></div><div class="exampleOuter"><div class="exampleHeader">Two</div><div class="exampleInner"><pre>  2</pre></div></div><pre class="xml-example">3</pre>',
      [line('One.', EXAMPLE), line('Two', EXAMPLE), code('  2', EXAMPLE), code('3', EXAMPLE)],
    ],
    [
      'a class that only begins or ends so',
      '<div class="strict-mathml-example"><p>One.</p></div><div class="examples"><p>Two.</p></div>',
      [line('One.', {}), line('Two.', {})],
    ],
  ])('is read as what it is: %s', (_name, html, blocks) => {
    expect(boxed(`${html}<p>After.</p>`)).toEqual([
      line('Before.', {}),
      ...blocks,
      line('After.', {}),
    ]);
  });

  it('opens no section with a heading in it', () => {
    const html = `<h2>1 Scope</h2><div class="example"><h4>Two forms</h4><p>One.</p></div><p>After.</p>
      <div class="strict-mathml-example"><h4>Rewrite: cn sep</h4><p>Two.</p></div>`;
    expect(rowsOf(html).map(([id]) => id)).toEqual(['1', 'rewrite-cn-sep']);
    expect(sectionOf(html, '1').blocks).toEqual([
      line('Two forms', EXAMPLE),
      line('One.', EXAMPLE),
      line('After.', {}),
    ]);
  });

  it('is an algorithm where a list or the box says so, and where it is introduced as one', () => {
    const steps = '<li>Do.</li>';
    const step = { kind: 'list_item', text: 'Do.', marker: '1.', depth: 1 };
    const sure = { ...step, algorithm: true };
    const last = (html: string) => boxed(html).at(-1);
    expect(last(`<ol class="algorithm">${steps}</ol>`)).toEqual(sure);
    expect(last(`<div class="algorithm"><ol>${steps}</ol></div>`)).toEqual(sure);
    expect(last(`<p>The following steps are run:</p><ol>${steps}</ol>`)).toEqual(sure);
    expect(last(`<p>The following are errors:</p><ol>${steps}</ol>`)).toEqual(step);
  });

  it('of links to other pages is left out, and another with nearly its name is not', () => {
    const out = [
      '<div class="navbar"><a href="b.html">next</a></div>',
      '<div class="minitoc">Overview: MathML</div>',
      '<div class="header top"><a href="a.html">Previous</a></div>',
      '<div class="header bottom"><a href="a.html">Previous</a></div>',
      '<div class="doclinks">Links</div>',
      '<p class="supportlinks">How to Meet 1.2.2</p>',
      '<p class="und-gl-link">Understanding Guideline 1.2</p>',
    ];
    expect(boxed(out.join(''))).toEqual([line('Before.', {})]);
    // SVG 2 has a name of its template in place of "top".
    const menu = boxed('<nav id="toc"><div class="header {{side}}">SVG 2</div></nav>');
    expect(menu.map(({ text }) => text)).toEqual(['Before.']);
    expect(boxed('<p>A <span class="screenreader">| </span>B</p>').at(-1)).toEqual(line('A B', {}));
    expect(boxed('<div class="header">Field</div><div class="top">Row</div>').slice(1)).toEqual([
      line('Field', {}),
      line('Row', {}),
    ]);
  });
});

describe('every word and every fragment of a page', () => {
  const heading = (tag = 'h1') => new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`, 'gi');
  it.each<[string, readonly RegExp[]]>([
    ['xml10', [heading()]],
    ['rec-smil', [heading()]],
    ['inkml', [heading()]],
    ['p3p', [/<h1 id="main">[\s\S]*?<\/h1>/g]],
    ['rif-bld', [heading()]],
    ['uaag20', [heading()]],
    [
      'voicexml20',
      [
        /<h1 class="notoc"[\s\S]*?<\/h1>/g,
        /<div class="navbar">[\s\S]*?<\/div>/g,
        /(?<=shape="rect">)Appendix(?= A &#8212;)/g,
      ],
    ],
    ['wd-proxy', [heading()]],
    ['xmlschema11-1', []],
    ['charmod', []],
  ])('is kept: %s', (name, leftOut) => {
    const html = page(name);
    const { sections } = read(html);
    const shown = pageWords(html, leftOut);
    expect(shown.length).toBeGreaterThan(20);
    expect(documentWords(sections)).toEqual(shown);
    const kept = new Set(documentIds(sections));
    const ids = pageIds(html, leftOut);
    expect(ids.filter((id) => !kept.has(id))).toEqual([]);
  });

  it('is where its fragment lands: XML 1.0', () => {
    const html = page('xml10');
    const { sections } = read(html);
    const places = sections.flatMap(({ anchor, blocks, heading, number = '' }) => [
      ...(anchor === undefined ? [] : [[anchor, `${number} ${heading}`]]),
      ...blocks.flatMap(({ ids = [], text }) => ids.slice(0, 1).map((id) => [id, text])),
    ]) as [string, string][];
    expect(places.length).toBeGreaterThan(30);
    const landed = places
      // The title is `heading` of `front`, and its fragment is on the line after it.
      .filter(([id]) => id !== 'title' && !id.startsWith('dt-') && html.includes(`id="${id}"`))
      .map(([id, text]) => ({ id, words: firstWords(text, 3) }));
    expect(landed.length).toBeGreaterThan(20);
    expect(landed).toEqual(
      landed.map(({ id, words }) => ({ id, words: wordsAt(html, id, 3).slice(0, words.length) })),
    );
  });
});
