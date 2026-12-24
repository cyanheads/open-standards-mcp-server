/**
 * @fileoverview The HTML that Word, OpenOffice, and LibreOffice export, as the elements its look stands for: excerpts of OASIS's pages against values written by hand from them, and short pieces for what those don't have.
 * @module tests/services/sources/shared/word-html
 */

import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../../src/domain/model.js';
import { readHtml } from '../../../../src/services/sources/shared/html-reader.js';
import { decodeHtml } from '../../../../src/services/sources/shared/html-walk.js';
import { wordExport } from '../../../../src/services/sources/shared/profiles/word-export.js';
import {
  isOfficeExport,
  rewriteWordHtml,
  type WordOptions,
} from '../../../../src/services/sources/shared/word-html.js';
import { fixtureBytes } from '../../../helpers/fixtures.js';

const page = (name: string) => decodeHtml(fixtureBytes(`oasis/html/${name}.html`));
const read = (html: string, options?: WordOptions) =>
  readHtml(
    [{ html: rewriteWordHtml(html, options), url: 'https://docs.oasis-open.org/a' }],
    wordExport,
  );
const none = undefined;

function sectionOf(html: string, id: string, options?: WordOptions): ParsedSection {
  const { sections } = read(html, options);
  const found = sections.find((each) => each.id === id);
  if (found === undefined) throw new Error(`There is no ${id}, only ${sections.map((s) => s.id)}.`);
  return found;
}

const WORD = '<meta name=Generator content="Microsoft Word 15 (filtered)">';
/** A page of Word's with this in its style sheet and body. */
const word = (body: string, css = '') =>
  `<html><head>${WORD}<style><!-- /* Font Definitions */ ${css} --></style></head><body>${body}</body></html>`;
/** What the body of one becomes. */
const rewritten = (body: string, css = '', options?: WordOptions) =>
  rewriteWordHtml(word(body, css), options).replace(/^<html><body>|<\/body><\/html>$/g, '');
const GAP = `<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span>`;
const item = (marker: string, text: string, margin: string) =>
  `<p class=MsoNormal style='margin-left:${margin}'>${marker}${GAP}${text}</p>`;

it('knows the pages of a word processor by what they say of themselves', () => {
  for (const name of ['mqtt5', 'stix21', 'ws-trust13', 'ebms3']) {
    expect([name, isOfficeExport(page(name))]).toEqual([name, true]);
  }
  for (const name of ['csaf', 'amqp10', 'cmis11', 'oslc-core30', 'wsrp20']) {
    expect([name, isOfficeExport(page(name))]).toEqual([name, false]);
  }
  const libreOffice =
    '<html><head><!--This file was converted to xhtml by LibreOffice - see https://cgit.freedesktop.org/libreoffice/core/tree/filter/source/xslt for the code.--></head>';
  expect(isOfficeExport(libreOffice)).toBe(true);
  expect(isOfficeExport('<html><body><p>Made with Microsoft Word 15</p></body></html>')).toBe(
    false,
  );
});

describe('headings and contents', () => {
  it('reads contents without a class as lines, up to the first heading', () => {
    const { sections, title } = read(page('stix21'));
    expect(title).toBe('STIX Version 2.1');
    const [, , contents, next] = sections;
    expect(contents).toMatchObject({ heading: 'Table of Contents', role: 'toc' });
    expect(contents?.blocks.map(({ kind, text }) => [kind, text])).toEqual([
      ['list_item', '1 Introduction 14'],
      ['list_item', '1.1 Document Conventions 14'],
      ['list_item', '1.2 Overview 14'],
      ['list_item', '1.2.5 STIX Cyber Observable Observed Data Relationships (Deprecated) 17'],
    ]);
    expect(next?.id).toBe('1');
  });

  it('leaves out the page numbers that Word hides, and reads a heading that is a paragraph', () => {
    const html = page('wss111');
    expect(html).toContain('<p class=Heading1WP>');
    const { sections } = read(html);
    expect(sections.map(({ heading, id, level }) => [id, heading, level])).toEqual([
      ['table-of-contents', 'Table of Contents', 1],
      ['1', 'Introduction', 1],
      ['2', 'Notations and Terminology', 1],
      ['2.2', 'Namespaces', 2],
      ['2.3', 'Acronyms and Abbreviations', 2],
    ]);
    expect(sections[0]?.blocks.map(({ text }) => text)).toEqual([
      '1 Introduction',
      '2 Notations and Terminology',
    ]);
  });

  it('gives a heading of OpenOffice’s the number that the contents print, one after another', () => {
    const { sections } = read(page('ebms3'));
    expect(sections.map(({ heading, id, parent }) => [id, heading, parent])).toEqual([
      ['front', 'OASIS ebXML Messaging Services Version 3.0: Part 1, Core Features', none],
      ['table-of-contents', 'Table of Contents', none],
      ['table-of-figures', 'Table of Figures', none],
      ['1', 'Introduction', none],
      ['4', 'Processing Modes', none],
      ['6', 'Error Handling', none],
      ['6.1', 'Terminology', '6'],
      ['6.2', 'Packaging of ebMS Errors', '6'],
      ['6.2.1', 'eb:Error Element', '6.2'],
      // The second heading with these words is that of an appendix.
      ['D', 'Processing Modes', none],
    ]);
  });

  it('knows the headings of an appendix by class, at three levels', () => {
    const appendix = (level: number, text: string) =>
      `<p class=AppendixHeading${level}><a name="a${level}"></a>${text}</p>`;
    expect(
      rewritten(
        `${appendix(1, 'Appendix A. One')}${appendix(2, 'A.1 Two')}${appendix(3, 'A.1.1 Three')}`,
      ),
    ).toBe(
      '<h1><a id="a1"></a>Appendix A. One</h1><h2><a id="a2"></a>A.1 Two</h2><h3><a id="a3"></a>A.1.1 Three</h3>',
    );
  });
});

describe('a heading set as bold text without a class', () => {
  const entry = (level: number, id: string, line: string) =>
    `<p class=MsoToc${level}><a href="#${id}">${line}<span style='display:none'>. </span><span style='display:none'>16</span></a></p>`;
  const contents = `<p class=MsoNormal><b>Table of Contents</b></p>${entry(1, 'a', `3${GAP}Data dictionary`)}${entry(2, 'b', '3.1 Conventions')}${entry(3, 'c', '3.1.1 BaseBIRType')}`;
  const bold = (id: string, words: string) =>
    `<p class=MsoNormal><a name="${id}"></a><b><span lang=X-NONE>${words}</span></b></p>`;

  it('is one when a line of the contents with its number and words links to it', () => {
    const { sections } = read(
      word(
        `${contents}<h1><a name="a"></a>3${GAP}Data dictionary</h1>${bold('b', '3.1 Conventions')}<p class=MsoNormal>One.</p>${bold('c', '3.1.1  BaseBIRType')}<p class=MsoNormal>Two.</p>`,
      ),
    );
    expect(
      sections
        .slice(1)
        .map(({ anchor, blocks, heading, id, level, parent }) => [
          id,
          heading,
          level,
          parent,
          anchor,
          blocks.map(({ text }) => text),
        ]),
    ).toEqual([
      ['3', 'Data dictionary', 1, none, 'a', []],
      ['3.1', 'Conventions', 2, '3', 'b', ['One.']],
      ['3.1.1', 'BaseBIRType', 3, '3.1', 'c', ['Two.']],
    ]);
  });

  it.each([
    ['other words', bold('b', '3.1 Conventions of this table')],
    ['another number', bold('b', '3.2 Conventions')],
    ['another anchor', bold('z', '3.1 Conventions')],
  ])('is a paragraph with %s', (_, paragraph) => {
    const { sections } = read(
      word(`${contents}<h1><a name="a"></a>3${GAP}Data dictionary</h1>${paragraph}`),
    );
    expect(sections.map(({ id }) => id)).toEqual(['table-of-contents', '3']);
    expect(sections[1]?.blocks).toHaveLength(1);
  });
});

describe('lists', () => {
  it('nests the items by their margins, and leaves out the bullets', () => {
    expect(
      sectionOf(page('stix21'), '1.1').blocks.map(({ depth, kind, marker, text }) => [
        kind,
        depth,
        marker,
        text,
      ]),
    ).toEqual([
      [
        'paragraph',
        none,
        none,
        'The following color, font and font style conventions are used in this document:',
      ],
      [
        'list_item',
        1,
        none,
        'The Consolas font is used for all type names, property names and literals.',
      ],
      ['list_item', 2, none, 'type names are in red with a light red background – threat-actor'],
      [
        'list_item',
        1,
        none,
        "In an object's property table, if a common property is being redefined in some way, then the background is dark grey.",
      ],
    ]);
  });

  it('keeps a number or a letter as the marker, and what is as far in as the item in it', () => {
    const { blocks } = sectionOf(
      word(
        `<h1>1 Rules</h1>${item('1.', 'One', '.5in')}<p style='margin-left:.5in'>More</p>${item('(a)', 'Two', '1.0in')}${item('o', 'Three', '1.5in')}${item('2.', 'Four', '.51in')}<p>After</p>${item('Yes', 'Five', '.5in')}`,
      ),
      '1',
    );
    expect(blocks.map(({ depth, kind, marker, text }) => [kind, depth, marker, text])).toEqual([
      ['list_item', 1, '1.', 'One'],
      ['paragraph', 1, none, 'More'],
      ['list_item', 2, '(a)', 'Two'],
      ['list_item', 3, none, 'Three'],
      ['list_item', 1, '2.', 'Four'],
      ['paragraph', none, none, 'After'],
      // A word before a gap is no marker.
      ['paragraph', none, none, 'Yes Five'],
    ]);
  });

  it('has the numbers that LibreOffice prints before its items', () => {
    const body = `<h1 class="Heading_20_1"><a id="a_1"><span>1</span></a>Scope</h1><p class="Text_20_body">An <span class="Def">OpenDocument Package</span> <span class="ISO_20_Keyword">shall</span> meet the following requirements:</p><ol><li><p class="P28" style="margin-left:0cm;"><span class="Numbering_20_Symbols" style="display:block;float:left;min-width:0cm;padding-right:0.101cm;">A)</span>It <span class="ISO_20_Keyword">shall</span> be a Zip file.</p></li></ol><ul><li><p class="P25" style="margin-left:0cm;"><span class="Bullet_20_Symbols" style="display:block;float:left;min-width:0.64cm;">•</span>Part 1</p></li></ul>`;
    const html = `<html><head><!--This file was converted to xhtml by LibreOffice - see https://cgit.freedesktop.org/--><style></style></head><body><p class="Title">Packages</p>${body}</body></html>`;
    const { sections, title } = read(html);
    expect(title).toBe('Packages');
    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({ id: '1', heading: 'Scope', anchor: 'a_1' });
    expect(sections[0]?.blocks).toEqual([
      {
        kind: 'paragraph',
        text: 'An OpenDocument Package shall meet the following requirements:',
        defines: [{ term: 'OpenDocument Package' }],
        keywords: ['shall'],
      },
      {
        kind: 'list_item',
        text: 'It shall be a Zip file.',
        depth: 1,
        marker: 'A)',
        keywords: ['shall'],
      },
      { kind: 'list_item', text: 'Part 1', depth: 1 },
    ]);
  });
});

describe('what tells two looks apart', () => {
  /** The gap after a marker leaves its spaces, which the reader drops. */
  const withoutGaps = (body: string) => rewritten(body).replace(/>[\s\u00a0]+/g, '>');

  it('reads the contents by a link or by a page number, on the title page alone', () => {
    const contents = '<p><b>Contents</b></p>';
    const lines = '<p>1 Scope 3</p><p><a href="#a">2 Rules</a></p>';
    expect(rewritten(`${contents}${lines}<p>Text</p>`)).toBe(
      '<h1 class="word-contents">Contents</h1><ul><li>1 Scope 3</li><li>2 Rules</li></ul><p>Text</p>',
    );
    expect(rewritten(`<h1>1 Scope</h1>${contents}${lines}`)).toBe(
      '<h1>1 Scope</h1><p><b id="_ref_lead">Contents</b></p><p>1 Scope 3</p><p>2 Rules</p>',
    );
    expect(rewritten(`<p class=AppendixHeading1>A.${GAP}One</p>`)).toMatch(/^<h1>A\.\s+One<\/h1>$/);
  });

  it('has one list for margins that are almost the same, and two for a bullet and a number', () => {
    expect(withoutGaps(`${item('·', 'a', '36.0pt')}${item('·', 'b', '35.0pt')}`)).toBe(
      '<ul><li>a</li><li>b</li></ul>',
    );
    expect(withoutGaps(`${item('1.', 'a', '36.0pt')}${item('·', 'b', '36.0pt')}`)).toBe(
      '<dl class="word-list"><dt>1.</dt><dd>a</dd></dl><ul><li>b</li></ul>',
    );
    // The last of four lengths is the left one. An anchor before the marker stays.
    expect(
      withoutGaps(
        `${item('·', 'a', '36.0pt')}<p style='margin:0in 0in 0in 1.0in'><a name="t"></a>·${GAP}b</p>`,
      ),
    ).toBe('<ul><li>a<ul><li><a id="t"></a>b</li></ul></li></ul>');
  });

  it('adds the margin of a frame to that of the text in it', () => {
    expect(
      withoutGaps(
        `${item('·', 'a', '36.0pt')}<table style='margin-left:.5in'><tr><td><p>b</p></td></tr></table><p>c</p>`,
      ),
    ).toBe('<ul><li>a<p>b</p></li></ul><p>c</p>');
  });

  it('adds up the rules of a class, and passes over a class that HTML Tidy made', () => {
    expect(
      rewritten(
        '<p class=In>a</p><p class="c12 Code">b</p>',
        'p.In {font-family:Courier;} p.In {color:red;}',
      ),
    ).toBe('<pre>a\nb</pre>');
    expect(rewritten("<p><span style='font-weight:600'>x<sup>2</sup></span></p>")).toBe(
      '<p><b id="_ref_lead">x</b><sup>2</sup></p>',
    );
  });
});

describe('code', () => {
  it('is a paragraph for each line in a typewriter font, with its spaces', () => {
    expect(sectionOf(page('stix21'), '2.2').blocks.at(-1)).toEqual({
      kind: 'code',
      text: '{\n  ...\n  "summary": true,\n  ...\n}',
    });
    // Two lines before it hold only one word in that font.
    expect(sectionOf(page('stix21'), '2.2').blocks[0]).toMatchObject({
      kind: 'paragraph',
      text: 'Type Name: boolean',
    });
  });

  it('can stand in a table of one cell, which is only its frame', () => {
    const html = page('tosca-yaml13');
    const { blocks } = sectionOf(html, '2');
    expect(blocks[1]?.kind).toBe('code');
    expect(blocks[1]?.text.split('\n').slice(0, 10)).toEqual([
      'tosca_definitions_version: tosca_simple_yaml_1_3tosca_simple_yaml_1_3',
      '',
      'description: Template for deploying a single server with predefined properties.',
      '',
      'topology_template:',
      '  node_templates:',
      '    db_server:',
      '      type: tosca.nodes.Compute',
      '      capabilities:',
      '        # Host container properties',
    ]);
  });

  // "            version: 6.5" is in Consolas, and only the spaces after it are in another font.
  it('goes on to the last line, whatever the font of the spaces after it', () => {
    const { blocks } = sectionOf(page('tosca-yaml13'), '2');
    expect(blocks).toHaveLength(2);
    expect(blocks[1]?.text.split('\n').at(-1)).toBe('            version: 6.5');
  });

  it('is known by class too, and ends at a blank line in another font', () => {
    expect(
      rewritten(
        '<p class=Code>a &lt;b&gt;</p><p class=Code>&nbsp;</p><p class=Code_borderEnd>&nbsp; c</p><p>&nbsp;</p><p class=c12><tt>d</tt></p><p class=c12><tt>e</tt> f</p>',
      ),
    ).toBe('<pre>a &lt;b>\n\n  c</pre><pre>d</pre><p>e f</p>');
  });

  it('goes by the font of the letters, and by that of the spaces when there is nothing else', () => {
    const line = (html: string) => `<p class=c1>${html}</p>`;
    expect(rewritten(line('&nbsp; <tt>a</tt>&nbsp;'))).toBe('<pre>  a</pre>');
    expect(rewritten(line('<tt>&nbsp;</tt>a'))).toBe('<p>\u00a0a</p>');
    expect(rewritten(line('a <tt>b</tt>'))).toBe('<p>a b</p>');
    const between = (blank: string) =>
      rewritten(line('<tt>a</tt>') + line(blank) + line('<tt>b</tt>'));
    expect(between('<tt>&nbsp;</tt>')).toBe('<pre>a\n\nb</pre>');
    expect(between('<tt>&nbsp;</tt>&nbsp;')).toBe('<pre>a</pre><pre>b</pre>');
    // A line break in the source is in no font.
    expect(between('\n<tt>&nbsp;</tt>')).toBe('<pre>a\n\nb</pre>');
  });
});

describe('looks', () => {
  it('has the symbol that a letter in a symbol font shows', () => {
    const table = sectionOf(page('pkcs11'), '6.1').blocks[1];
    expect(table?.text.split('\n')).toEqual([
      '\tFunctions\t\t\t\t\t\t',
      'Mechanism\tEncrypt & Decrypt\tSign & Verify\tSR & VR^1\tDigest\tGen. Key/ Key Pair\tWrap & Unwrap\tDerive',
      'CKM_RSA_PKCS_KEY_PAIR_GEN\t\t\t\t\t✓\t\t',
      'CKM_RSA_PKCS\t✓2\t✓2\t✓\t\t\t✓\t',
    ]);
    // PKCS #11 § 6.3 and MQTT 3.1.1 § 2.3.1.
    expect(
      rewritten(
        `<p>Prime <i>p</i> (<span style='font-family:Symbol'>\u00b3</span> 1024 bits)</p><p>---<span style='font-family:Wingdings'>\u00e0</span></p><p>\u00e0 la</p><p><font face="Wingdings">\u00fc<span style='font-family:Arial'>\u00fc</span></font></p>`,
      ),
    ).toBe('<p>Prime p (≥ 1024 bits)</p><p>---→</p><p>\u00e0 la</p><p>✓\u00fc</p>');
  });

  it('has a row in bold as a header', () => {
    expect(sectionOf(page('stix21'), '9.1').blocks[1]?.headerRows).toBe(1);
    expect(
      rewritten(
        '<table><tr><td><b>A</b></td><td></td></tr><tr><td><b>B</b></td><td>c</td></tr></table>',
      ),
    ).toBe('<table><tr><th>A</th><th></th></tr><tr><td>B</td><td>c</td></tr></table>');
  });

  it('has a term and its definition as a pair, and a note as a quotation', () => {
    expect(sectionOf(page('xacml3'), '1.1.1').blocks).toEqual([
      { kind: 'definition', text: 'Access\nPerforming an action', terms: ['Access'] },
      {
        kind: 'definition',
        text: 'Access control\nControlling access in accordance with a policy or policy set',
        terms: ['Access control'],
      },
      { kind: 'definition', text: 'Action\nAn operation on a resource', terms: ['Action'] },
    ]);
    expect(
      rewritten(
        '<p class=Definitionterm>a</p><p class=Definition>b</p><p class=Note>NOTE: c</p><p class=Definition>d</p>',
      ),
    ).toBe('<dl><dt>a</dt><dd>b</dd></dl><blockquote>NOTE: c</blockquote><p>d</p>');
  });

  it('marks what is highlighted in yellow as one piece, and the bold text that opens a paragraph', () => {
    const yellow = (text: string) => `<span style='background:yellow'>${text}</span>`;
    expect(rewritten(`<p>${yellow('A')} ${yellow('MUST')} <b>c</b> ${yellow('d')}</p>`)).toBe(
      '<p><mark>A MUST </mark>c <mark>d</mark></p>',
    );
    expect(rewritten('<p><b>One </b><b>two</b> three <b>four</b></p>')).toBe(
      '<p><b id="_ref_lead">One two</b> three four</p>',
    );
    // The style sheet says what a class looks like, and an element's own style has the last word.
    expect(
      rewritten(
        `<p><span class=Refterm>One</span></p><p><span class=Refterm style='font-weight:normal'>Two</span></p>`,
        'span.Refterm {mso-style-name:"Ref term"; font-weight:bold;}',
      ),
    ).toBe('<p><b id="_ref_lead">One</b></p><p>Two</p>');
  });

  it('sets a passage aside from its bold first line to the next paragraph at the margin', () => {
    const inset = (text: string) => `<p class=In>${text}</p>`;
    const aside = (body: string) =>
      rewritten(body, 'p.In, li.In {margin-left:36.0pt;}', {
        opensAside: (text) => text === 'Comment',
      });
    expect(aside(`${inset('<b>Comment</b>')}${inset('x')}<p>&nbsp;</p>${inset('y')}<p>z</p>`)).toBe(
      '<blockquote><p><b id="_ref_lead">Comment</b></p><p>x</p><p>y</p></blockquote><p>z</p>',
    );
    // It has to be in bold, and to have a margin.
    expect(aside(`${inset('Comment')}<p><b>Comment</b></p>`)).toBe(
      '<p>Comment</p><p><b id="_ref_lead">Comment</b></p>',
    );
    expect(aside(`${inset('<b>Comment</b>')}<h2>2 Next</h2>${inset('x')}`)).toBe(
      '<blockquote><p><b id="_ref_lead">Comment</b></p></blockquote><h2>2 Next</h2><p>x</p>',
    );
  });

  it('says that a page was cut off by leaving out its end', () => {
    expect(rewriteWordHtml(word('<p>a</p>'))).toBe('<html><body><p>a</p></body></html>');
    expect(rewriteWordHtml(word('<p>a').replace('</body></html>', ''))).toBe(
      '<html><body><p>a</p></body>',
    );
  });
});
