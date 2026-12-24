/**
 * @fileoverview The markup that OASIS's word processors and generators leave: excerpts of AMQP 1.0, CSAF 2.0, and WSRP 2.0, against values written by hand from the pages, and short pieces for the headings that those don't have.
 * @module tests/services/sources/shared/profiles/word-export
 */

import { describe, expect, it } from 'vitest';
import type { ParsedSection } from '../../../../../src/domain/model.js';
import { readHtml } from '../../../../../src/services/sources/shared/html-reader.js';
import { decodeHtml } from '../../../../../src/services/sources/shared/html-walk.js';
import { wordExport } from '../../../../../src/services/sources/shared/profiles/word-export.js';
import { fixtureBytes } from '../../../../helpers/fixtures.js';

const page = (name: string) => decodeHtml(fixtureBytes(`oasis/html/${name}.html`));
const read = (html: string) =>
  readHtml([{ html, url: 'https://docs.oasis-open.org/a' }], wordExport);
const none = undefined;

function sectionOf(html: string, id: string): ParsedSection {
  const { sections } = read(html);
  const found = sections.find((each) => each.id === id);
  if (found === undefined) throw new Error(`There is no ${id}, only ${sections.map((s) => s.id)}.`);
  return found;
}

const rowsOf = (html: string) =>
  read(html).sections.map(({ anchor, heading, id, level, number, parent, role }) => [
    id,
    number,
    heading,
    level,
    parent,
    role,
    anchor,
  ]);

describe('AMQP 1.0', () => {
  const html = page('amqp10');

  it('leaves out the arrow beside a heading, and takes the parent from the number', () => {
    expect(html).toContain('<h3><a class="toc" href="#toc">←</a>2.7.1 <a name="type-open">');
    expect(read(html).title).toBe(
      'OASIS Advanced Message Queuing Protocol (AMQP) Version 1.0 Part 2: Transport',
    );
    expect(rowsOf(html).filter(([id]) => id !== 'front')).toEqual([
      ['2.1', '2.1', 'Transport', 1, none, 'body', 'section-transport'],
      ['2.1.1', '2.1.1', 'Conceptual Model', 2, '2.1', 'body', 'doc-idp2176'],
      ['2.7', '2.7', 'Performatives', 1, none, 'body', 'section-performatives'],
      ['2.7.1', '2.7.1', 'Open', 2, '2.7', 'body', 'type-open'],
    ]);
  });

  it('keeps the lines and the spaces of a drawing and of a type', () => {
    const [caption, drawing] = sectionOf(html, '2.1.1').blocks.slice(-2);
    expect(caption).toEqual({
      kind: 'paragraph',
      text: 'Figure 2.1: Message Transfer between Nodes',
    });
    expect(drawing?.kind).toBe('code');
    expect(drawing?.text.split('\n').filter((line) => line !== '')).toEqual([
      '  +------------+                             +------------+',
      ' /    Node A    \\                           /    Node B    \\',
      '+----------------+    +--filter            +----------------+',
      '|                |   /                     |                |',
      '|  MSG_3 <MSG_1> | _/                    _ |         MSG_1  |',
      '|                |(_)------------------>(_)|                |',
      '| <MSG_2> MSG_4  | |                     | |  MSG_2         |',
      '|                | |    Link(Src,Tgt)    | |                |',
      '+----------------+ |                     | +----------------+',
      '                   |                     |',
      '                  Src                   Tgt',
      '            Key: <MSG_n> = old location of MSG_n',
    ]);
    const type = sectionOf(html, '2.7.1').blocks[1];
    expect(type?.kind).toBe('code');
    expect(type?.text.split('\n').slice(0, 3)).toEqual([
      '<type name="open" class="composite" source="list" provides="frame">',
      '    <descriptor name="amqp:open:list" code="0x00000000:0x00000010"/>',
      '    <field name="container-id" type="string" mandatory="true"/>',
    ]);
  });
});

describe('WSRP 2.0', () => {
  it('has headings and a title that are set as paragraphs, and code that is set as a table', () => {
    const html = page('wsrp20');
    expect(read(html).title).toBe('Web Services for Remote Portlets Specification v2.0');
    expect(rowsOf(html)).toEqual([
      ['1', '1', 'Introduction', 1, none, 'body', '_Toc04'],
      ['1.1', '1.1', 'Terminology', 2, '1', 'body', '_Toc12'],
      ['1.2', '1.2', 'Normative References', 2, '1', 'references', '_Toc61'],
    ]);
    const { blocks } = sectionOf(html, '1.1');
    expect(blocks).toHaveLength(2);
    expect(blocks[1]?.kind).toBe('code');
    expect(blocks[1]?.text.match(/\S+/g)).toEqual([
      'NewTypeDefinition',
      '[R]',
      'WSRPDefinedType',
      'someRequiredField',
      '[O]',
      'xsdDefinedType',
      'someOptionalField',
    ]);
  });
});

describe('CSAF 2.0', () => {
  const html = page('csaf');

  it('has a date on its title page for no section 18', () => {
    expect(read(html).title).toBe('Common Security Advisory Framework Version 2.0');
    expect(
      rowsOf(html)
        .slice(0, 2)
        .map(([id]) => id),
    ).toEqual(['oasis-standard', 'this-stage']);
    expect(sectionOf(html, 'oasis-standard').blocks).toEqual([
      {
        kind: 'paragraph',
        text: '18 November 2022',
        anchor: '18-november-2022',
        ids: ['18-november-2022'],
      },
    ]);
  });

  it('has a quotation for an informative note', () => {
    expect(sectionOf(html, '1.5').blocks.at(-1)).toEqual({
      kind: 'note',
      informative: true,
      text: 'This is a pure informative comment that may be present, because the information conveyed is deemed useful advice or common pitfalls learned from implementer or operator experience and often given including the rationale.',
    });
  });
});

describe('a heading', () => {
  const headings = (html: string) =>
    rowsOf(`<html><body>${html}</body></html>`).map(([id, number, heading, level, parent]) => [
      id,
      number,
      heading,
      level,
      parent,
    ]);

  it('is a paragraph when it is a caption or a date', () => {
    const html = `<html><body><h1>1 Format</h1><h5>Figure 2.1 - Structure</h5><h5>Table 3: Types</h5><h2>7 March 2019</h2><h2>1.1 Tables 4</h2></body></html>`;
    expect(
      read(html).sections.map(({ blocks, id }) => [id, blocks.map(({ text }) => text)]),
    ).toEqual([
      ['1', ['Figure 2.1 - Structure', 'Table 3: Types', '7 March 2019']],
      ['1.1', []],
    ]);
  });

  it('has the level of its number, whatever its size', () => {
    expect(headings('<h1>1 Scope</h1><h4>1.1 Rules</h4><h2>1.1.1 One</h2>')).toEqual([
      ['1', '1', 'Scope', 1, none],
      ['1.1', '1.1', 'Rules', 2, '1'],
      ['1.1.1', '1.1.1', 'One', 3, '1.1'],
    ]);
  });

  it('of a numbered appendix is not that of the section with its number', () => {
    expect(
      headings(
        '<h1>1 Scope</h1><h1>Appendix 1 - Acknowledgments</h1><h1>Annex A - RelaxNG schema</h1>',
      ),
    ).toEqual([
      ['1', '1', 'Scope', 1, none],
      ['appendix-1', '1', 'Acknowledgments', 1, none],
      ['A', 'A', 'RelaxNG schema', 1, none],
    ]);
  });

  it('is the title again where it repeats it, and a section where it has a number', () => {
    expect(
      headings(
        '<p class="title">Portlets</p><h1>Portlets</h1><h1>1 Portlets</h1><p class="heading7">No</p>',
      ),
    ).toEqual([['1', '1', 'Portlets', 1, none]]);
    expect(headings('<p class="title">1 Scope</p><h1>1 Scope</h1>')).toEqual([
      ['1', '1', 'Scope', 1, none],
    ]);
    // Only a paragraph's class makes a title, and it has to be that class alone.
    expect(headings('<h1 class="title">Scope</h1><p class="title x">Text</p>')).toEqual([
      ['scope', none, 'Scope', 1, none],
    ]);
  });
});

it('links a heading at the first of its anchors', () => {
  const html = '<html><body><h1><a id="x"></a><a id="y"></a>1 Scope</h1></body></html>';
  expect(read(html).sections[0]).toMatchObject({ anchor: 'x', ids: ['x', 'y'] });
});

describe('what the rewriter writes', () => {
  it('has its contents, its numbered lists, and its marked words', () => {
    const { sections } = read(
      `<html><body><h1 class="word-title">A</h1><h1 class="word-contents">Inhalt</h1><ul><li>1 B</li></ul><h1>1 B</h1><dl class="word-list"><dt>B.2.1)</dt><dd>One <em class="keyword">shall</em> <em>do</em></dd></dl><dl><dt>x</dt><dd>y</dd></dl><p><b id="_ref_lead">Term</b> and <b>more</b></p></body></html>`,
    );
    expect(sections.map(({ heading, id, role }) => [id, heading, role])).toEqual([
      ['inhalt', 'Inhalt', 'toc'],
      ['1', 'B', 'body'],
    ]);
    expect(sections[1]?.blocks).toEqual([
      { kind: 'list_item', depth: 1, marker: 'B.2.1)', text: 'One shall do', keywords: ['shall'] },
      { kind: 'definition', terms: ['x'], text: 'x\ny' },
      { kind: 'paragraph', text: 'Term and more', defines: [{ term: 'Term', id: '_ref_lead' }] },
    ]);
  });
});
