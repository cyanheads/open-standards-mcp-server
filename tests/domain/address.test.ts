/**
 * @fileoverview Where a cited address lands in a parsed document: each rule in its order, against an input that a later rule would match too, and what is offered when none does.
 * @module tests/domain/address
 */

import { describe, expect, it } from 'vitest';
import {
  blockRun,
  controlId,
  findAddress,
  indexAddresses,
  nearestSections,
  type Place,
} from '../../src/domain/address.js';
import type {
  Block,
  BlockKind,
  DocumentPage,
  Locator,
  ParsedSection,
} from '../../src/domain/model.js';
import { parseLocator } from '../../src/domain/reference/parse.js';

const block =
  (kind: BlockKind) =>
  (text: string, more: Partial<Block> = {}): Block => ({ kind, text, ...more });
const paragraph = block('paragraph');
const note = (text: string) => block('note')(text, { informative: true });
const code = block('code');
const definition = block('definition');
const item = (text: string, depth = 1, more: Partial<Block> = {}) =>
  block('list_item')(text, { depth, ...more });
const section = (
  id: string,
  heading: string,
  more: Partial<ParsedSection> = {},
): ParsedSection => ({
  id,
  heading,
  level: 1,
  informative: false,
  role: 'body',
  url: `https://www.example.org/spec#${id}`,
  blocks: [],
  ...more,
});
const numbered = (number: string, heading: string, more: Partial<ParsedSection> = {}) =>
  section(number, heading, { number, anchor: `section-${number}`, ...more });

/** A section's id, with the range of blocks when the address is inside it. */
const written = ({ section: { id }, blocks }: Place) =>
  blocks ? `${id} [${blocks.first}, ${blocks.end})` : id;
const finder =
  (sections: ParsedSection[], pages?: DocumentPage[]) =>
  (value: string, kind: Locator['kind'] = 'text') =>
    findAddress(indexAddresses(sections, pages), { kind, value }).map(written);

describe('findAddress', () => {
  describe('1. the address of a section', () => {
    const find = finder([
      section('sec-tokens', 'Tokens', { anchor: 'tokens', ids: ['tokens', 'dfn-tokens', 'TOKEN'] }),
      section('token', 'The token', { blocks: [paragraph('A token.', { anchor: 'dfn-tokens' })] }),
      section('x', 'dfn-tokens'),
    ]);

    it('is its id, its anchor, or any other fragment that lands on it, with or without `#`', () => {
      expect(find('sec-tokens')).toEqual(['sec-tokens']);
      expect(find('tokens', 'anchor')).toEqual(['sec-tokens']);
      expect(find('#tokens', 'anchor')).toEqual(['sec-tokens']);
    });

    it('goes before a block with that id and a heading with those words', () => {
      expect(find('dfn-tokens', 'anchor')).toEqual(['sec-tokens']);
    });

    it('is matched exactly, and only then without regard to case', () => {
      expect(find('TOKEN')).toEqual(['sec-tokens']);
      expect(find('token')).toEqual(['token']);
      expect(find('Token')).toEqual(['sec-tokens', 'token']);
      expect(find('SEC-TOKENS')).toEqual(['sec-tokens']);
    });
  });

  describe('2. an address inside a section', () => {
    it('is the anchor or an id of a block, or the id of a term it defines', () => {
      const find = finder([
        numbered('1', 'Intro'),
        numbered('2', 'Terms', {
          blocks: [
            paragraph('One.', { anchor: 'section-2-1', ids: ['section-2-1', 'p1'] }),
            paragraph('Two.', { defines: [{ term: 'map', id: 'concept-map' }, { term: 'set' }] }),
          ],
        }),
      ]);
      expect(find('section-2-1', 'anchor')).toEqual(['2 [0, 1)']);
      expect(find('P1', 'anchor')).toEqual(['2 [0, 1)']);
      expect(find('concept-map', 'anchor')).toEqual(['2 [1, 2)']);
    });

    it('goes before a number and a heading of the same form', () => {
      const find = finder([
        numbered('3', 'The third'),
        section('x', '3', { blocks: [paragraph('A.'), paragraph('B.', { ids: ['3.'] })] }),
      ]);
      expect(find('3.', 'number')).toEqual(['x [1, 2)']);
      expect(find('3', 'number')).toEqual(['3']);
    });

    it('goes after a section, also where it is the id of an example', () => {
      const find = finder([
        numbered('1', 'A', { blocks: [paragraph('Example 42: A form')] }),
        section('x', 'A longer example', { anchor: 'example-42' }),
      ]);
      expect(find('example-42', 'anchor')).toEqual(['x']);
      expect(find('42', 'example')).toEqual(['1 [0, 1)']);
    });

    it('is the id of a requirement in any case, in the text and in the appendix that repeats it', () => {
      const requirement = { id: 'MQTT-3.1.0-2', text: 'A second CONNECT is an error' };
      const find = finder([
        numbered('3.1', 'CONNECT', {
          blocks: [paragraph('First.'), paragraph('It is.', { requirements: [requirement] })],
        }),
        numbered('B', 'Statements', {
          blocks: [paragraph('It is.', { requirements: [requirement] })],
        }),
      ]);
      expect(find('mqtt-3.1.0-2', 'requirement')).toEqual(['3.1 [1, 2)', 'B [0, 1)']);
      expect(find('MQTT-3.1.0-3', 'requirement')).toEqual([]);
    });

    describe('example', () => {
      const find = finder([
        numbered('7', 'Forms', {
          blocks: [
            paragraph('It is like example 5, and unlike\nexample 42.'),
            paragraph('Example 42: A form'),
            code('{ "a": 1 }'),
            code('{ "a": 2 }'),
            paragraph('It is short.'),
            code('{ "b": 1 }'),
            paragraph('EXAMPLE № 5'),
            paragraph('Counter-example 6'),
            paragraph('A caption', { anchor: 'example-7', ids: ['example-7', 'x7'] }),
            code('{ "c": 1 }', { ids: ['example-8'] }),
          ],
        }),
      ]);

      it('is its label with the code printed under it, by its printed number or its id', () => {
        // The first block mentions two of them.
        expect(find('42', 'example')).toEqual(['7 [1, 4)']);
        expect(find('example-42', 'anchor')).toEqual(['7 [1, 4)']);
        expect(find('5', 'example')).toEqual(['7 [6, 7)']);
        expect(find('6', 'example')).toEqual(['7 [7, 8)']);
        expect(find('7', 'example')).toEqual(['7 [8, 10)']);
        expect(find('example-7', 'anchor')).toEqual(['7 [8, 10)']);
        expect(find('8', 'example')).toEqual(['7 [9, 10)']);
        expect(find('9', 'example')).toEqual([]);
      });
    });

    describe('page', () => {
      it('is the blocks a PDF has on it, in every section', () => {
        const find = finder([
          numbered('1', 'A', {
            blocks: [paragraph('a', { page: 3 }), paragraph('b', { page: 4 })],
          }),
          numbered('1.1', 'B', {
            blocks: [
              paragraph('c', { page: 4 }),
              paragraph('d', { page: 4 }),
              paragraph('e', { page: 6 }),
            ],
          }),
        ]);
        expect(find('4', 'page')).toEqual(['1 [1, 2)', '1.1 [0, 2)']);
        expect(find('4-6', 'page')).toEqual(['1 [1, 2)', '1.1 [0, 3)']);
        expect(find('5', 'page')).toEqual([]);
        expect(find('four', 'page')).toEqual([]);
      });

      // RFC 2616 has its contents on the pages 2 to 7, in one block.
      it('is the block in which it begins when the next one begins there too', () => {
        const find = finder([
          numbered('1', 'A', { blocks: [paragraph('a', { ids: ['page-1'] })] }),
          section('contents', 'Contents', {
            ids: ['page-2'],
            blocks: [paragraph('b', { ids: ['page-3', 'page-4'] }), paragraph('c')],
          }),
          numbered('2', 'B', { ids: ['page-5', 'page-6'] }),
          numbered('2.1', 'C', { ids: ['page-7'], blocks: [paragraph('d')] }),
          numbered('3', 'D', { ids: ['page-8'] }),
          numbered('4', 'E'),
        ]);
        expect(find('2', 'page')).toEqual(['contents [0, 1)']);
        expect(find('3', 'page')).toEqual(['contents [0, 1)']);
        expect(find('4', 'page')).toEqual(['contents [0, 2)']);
        expect(find('2-3', 'page')).toEqual(['contents [0, 1)']);
        // A heading without text is on the page it begins, the last one of the document included.
        expect(find('5', 'page')).toEqual(['2 [0, 0)']);
        expect(find('6', 'page')).toEqual(['2 [0, 0)']);
        expect(find('7', 'page')).toEqual(['2.1 [0, 1)']);
        expect(find('8', 'page')).toEqual(['3 [0, 0)', '4 [0, 0)']);
      });

      it('runs from its mark to the next one where a text prints its pages', () => {
        const find = finder([
          numbered('1', 'A', { blocks: [paragraph('a'), paragraph('b', { ids: ['page-2'] })] }),
          numbered('2', 'B'),
          numbered('3', 'C', {
            blocks: [paragraph('c'), paragraph('d', { ids: ['page-3'] }), paragraph('e')],
          }),
          numbered('4', 'D', { ids: ['page-5'], blocks: [paragraph('f')] }),
        ]);
        // Nothing marks the page a text begins on.
        expect(find('1', 'page')).toEqual(['1 [0, 1)']);
        expect(find('2', 'page')).toEqual(['1 [1, 2)', '2 [0, 0)', '3 [0, 1)']);
        expect(find('3', 'page')).toEqual(['3 [1, 3)']);
        expect(find('5', 'page')).toEqual(['4 [0, 1)']);
        expect(find('2-3', 'page')).toEqual(['1 [1, 2)', '2 [0, 0)', '3 [0, 3)']);
        for (const missing of ['4', '6', '3-4', '0']) expect(find(missing, 'page')).toEqual([]);
      });

      it('is in no document without marks', () => {
        expect(finder([numbered('1', 'A', { blocks: [paragraph('a')] })])('1', 'page')).toEqual([]);
      });
    });

    it('is the block a printed line stands in, or the blocks of a range (SAML 2.0)', () => {
      const find = finder([
        numbered('2.3', 'A', {
          blocks: [
            paragraph('a', { ids: ['line-850', 'line-855'] }),
            paragraph('b', { ids: ['line-860'] }),
          ],
        }),
        numbered('2.4', 'B', {
          blocks: [paragraph('c', { ids: ['line-865'] }), paragraph('d', { ids: ['line-870'] })],
        }),
      ]);
      expect(find('861', 'line')).toEqual(['2.3 [1, 2)']);
      expect(find('860', 'line')).toEqual(['2.3 [1, 2)']);
      expect(find('859', 'line')).toEqual(['2.3 [0, 1)']);
      expect(find('852-866', 'line')).toEqual(['2.3 [0, 2)', '2.4 [0, 1)']);
      expect(find('870', 'line')).toEqual(['2.4 [1, 2)']);
      for (const outside of ['849', '871', '866-852', '861-860', '860-871']) {
        expect(find(outside, 'line')).toEqual([]);
      }
    });
  });

  describe('3. a section number', () => {
    const find = finder([
      numbered('15.6.4', '504 Gateway Timeout'),
      section('app', 'Collected Rules', { number: 'B.3' }),
      section('03.01.01', 'Account Management', { number: '03.01.01' }),
      section('n', 'B.3'),
    ]);

    it.each(['B.3', 'b.3', 'B.3.', 'Appendix B.3', 'appendix-B.3', 'Annex B.3'])(
      'is one address however it is written: %s',
      (value) => {
        expect(find(value, 'number')).toEqual(['app']);
      },
    );

    it('is found by what it says, and not by its beginning', () => {
      expect(find('Section 15.6.4', 'number')).toEqual(['15.6.4']);
      expect(find('sect-15.6.4', 'anchor')).toEqual(['15.6.4']);
      expect(find('3.1.1', 'number')).toEqual(['03.01.01']);
      expect(find('15.6', 'number')).toEqual([]);
      expect(find('5.6.4', 'number')).toEqual([]);
    });
  });

  describe('4. a control', () => {
    const find = finder([
      section('ac-2', 'Account Management', {
        blocks: [
          paragraph('The organization:', { ids: ['ac-2_smt'] }),
          item('Defines them.', 1, { ids: ['ac-2_smt.a'] }),
          item('Reviews them.', 1, { ids: ['ac-2_smt.b'] }),
        ],
      }),
      section('ac-2.3', 'Disable Accounts', { parent: 'ac-2' }),
      section('x', 'AC-2(3)'),
    ]);

    it.each([
      ['AC-2', 'ac-2'],
      ['ac-02', 'ac-2'],
      ['AC-2(3)', 'ac-2.3'],
      ['AC-2 (03)', 'ac-2.3'],
      ['ac-2.3', 'ac-2.3'],
      ['AC-2a.', 'ac-2 [1, 2)'],
      ['AC-2(b)', 'ac-2 [2, 3)'],
      ['ac-2_smt.b', 'ac-2 [2, 3)'],
    ])('is found in its printed form %s, before a heading that prints it', (value, place) => {
      expect(find(value, 'control')).toEqual([place]);
    });

    it('is not another one when the document lacks it', () => {
      expect(find('AC-2(4)', 'control')).toEqual([]);
      expect(find('AC-2c', 'control')).toEqual([]);
    });
  });

  it('5. finds a success criterion by its number, though its id is a name', () => {
    const find = finder([
      section('non-text-contrast', 'Non-text Contrast', {
        number: '1.4.11',
        conformanceLevel: 'AA',
      }),
      section('contrast', 'Contrast', { number: '1.4.1', conformanceLevel: 'A' }),
    ]);
    expect(find('1.4.11', 'criterion')).toEqual(['non-text-contrast']);
    expect(find('non-text contrast')).toEqual(['non-text-contrast']);
  });

  describe('6. a page of a document kept as several files', () => {
    const onPage = (
      page: string,
      anchor: string,
      heading: string,
      more: Partial<ParsedSection> = {},
    ) => section(`${page}#${anchor}`, heading, { anchor, ...more });
    const sections = [
      section('client/sampling', 'Sampling'),
      onPage('client/sampling', 'tool-use', 'Tools', { number: '1' }),
      onPage('client/sampling', 'messages', 'Messages', { number: '2' }),
      section('server/tools', 'Tools'),
      onPage('server/tools', 'tool-names', 'Tool Names', { number: '1' }),
      onPage('server/tools', 'messages', 'Protocol Messages', {
        number: '2',
        blocks: [paragraph('It lists.', { anchor: 'listing' })],
      }),
      section('basic/utilities/ping', 'Ping'),
      onPage('schema', 'ping', 'ping'),
      onPage('basic/utilities/ping', 'schema', 'The schema of a ping'),
      section('schema', 'Schema Reference'),
    ];
    const pages = [
      {
        id: 'server/tools',
        path: 'docs/server/tools.mdx',
        was: ['server/functions', 'legacy/sampling'],
      },
      { id: 'client/sampling', path: 'docs/client/sampling.mdx' },
      { id: 'basic/utilities/ping', path: 'docs/basic/utilities/ping.mdx' },
      { id: 'schema', path: 'docs/schema.mdx' },
    ];
    const find = finder(sections, pages);

    it('is found by its path, its last segment, and a name it had before', () => {
      expect(find('server/tools')).toEqual(['server/tools']);
      expect(find('/Server/Tools/')).toEqual(['server/tools']);
      expect(find('functions')).toEqual(['server/tools']);
      expect(find('server/functions')).toEqual(['server/tools']);
      // The name another page has now wins over a former one.
      expect(find('sampling')).toEqual(['client/sampling']);
    });

    it('goes before a heading of the same words on another page', () => {
      expect(find('tools')).toEqual(['server/tools']);
    });

    // design.md § Addresses inside a document: a page's short name goes before an anchor, so `ping` is the page `basic/utilities/ping` and not `schema#ping`.
    it('goes before an anchor of the same name on another page', () => {
      expect(find('ping')).toEqual(['basic/utilities/ping']);
      expect(find('schema')).toEqual(['schema']);
      expect(find('schema#ping')).toEqual(['schema#ping']);
    });

    it('holds the place that follows `#`: an anchor, a number, a heading, or a block', () => {
      expect(find('tools#tool-names')).toEqual(['server/tools#tool-names']);
      expect(find('server/tools#2')).toEqual(['server/tools#messages']);
      expect(find('tools#Protocol messages')).toEqual(['server/tools#messages']);
      expect(find('tools#listing')).toEqual(['server/tools#messages [0, 1)']);
      expect(find('tools#')).toEqual(['server/tools']);
      expect(find('tools#Sampling')).toEqual([]);
      expect(find('prompts#messages')).toEqual([]);
    });

    it('has numbers and anchors of its own, so one without a page is on each of them', () => {
      expect(find('2', 'number')).toEqual(['client/sampling#messages', 'server/tools#messages']);
      expect(find('messages', 'anchor')).toEqual([
        'client/sampling#messages',
        'server/tools#messages',
      ]);
    });
  });

  describe('7. a heading', () => {
    const find = finder([
      numbered('8.3', 'Representation Data'),
      numbered('8.4', 'Client’s Notes'),
      numbered('9', 'Example'),
      numbered('10', 'Example'),
      section('c-sharp', 'C#: Notes'),
      section('c', 'C notes'),
    ]);

    it('is compared without its number, its case, and its typography', () => {
      expect(find('representation data')).toEqual(['8.3']);
      expect(find('8.3 Representation Data')).toEqual(['8.3']);
      expect(find("client's notes")).toEqual(['8.4']);
      expect(find('Representation')).toEqual([]);
      expect(find('9.3 Representation Data')).toEqual([]);
    });

    it('gives all that have it', () => {
      expect(find('Example')).toEqual(['9', '10']);
    });

    it('is preferred as printed', () => {
      expect(find('c notes')).toEqual(['c']);
    });

    // GraphQL has "Directives" as § 2.12, § 3.13, and § 5.7, and the first one has the anchor of that name too.
    it('gives all that have it where one of them has it as its anchor, and only that one for the anchor', () => {
      const repeated = finder([
        numbered('4.2.4', 'Countermeasures', { ids: ['countermeasures'] }),
        numbered('4.3.4', 'Countermeasures', { ids: ['countermeasures-2'] }),
        numbered('5', 'More', { blocks: [paragraph('x', { ids: ['Countermeasures'] })] }),
      ]);
      expect(repeated('Countermeasures')).toEqual(['4.2.4', '4.3.4']);
      expect(repeated('countermeasures')).toEqual(['4.2.4', '4.3.4']);
      expect(repeated('countermeasures', 'anchor')).toEqual(['4.2.4']);
    });

    it('is not the title of the document while anything else has that name', () => {
      const front = section('front', 'URL', { role: 'front' });
      const cls = numbered('6.1', 'URL class', { blocks: [paragraph('x', { ids: ['url'] })] });
      expect(finder([front, cls])('URL')).toEqual(['6.1 [0, 1)']);
      expect(finder([front])('URL')).toEqual(['front']);
    });

    it('can begin with the word that announces a section, and is then no heading without it', () => {
      const found = (heading: string, value: string, ...headings: string[]) =>
        findAddress(indexAddresses(headings.map((each, i) => section(`s${i}`, each))), {
          kind: 'text',
          value,
          heading,
        }).map(written);
      expect(found('Section Headings', 'Headings', 'Headings', 'Section Headings')).toEqual(['s1']);
      expect(found('section “headings”', 'headings', 'Headings', 'Section Headings')).toEqual([
        's1',
      ]);
      expect(found('Section Headings', 'Headings', 'Headings', 'Sections')).toEqual(['s0']);
      expect(found('Section Headings', 'Headings', 'Sections')).toEqual([]);
    });

    // RFC 7519 § 4.1.4 is headed: "exp" (Expiration Time) Claim.
    it('is named by what it alone puts in quotation marks', () => {
      const claims = finder([
        numbered('4.1.2', '"sub" (Subject) Claim'),
        numbered('4.1.4', '“exp” (Expiration Time) Claim'),
        numbered('5.1', '"typ" (Type) Header Parameter'),
        numbered('6', 'Use of the "typ" and "Client ID" Values'),
        numbered('7', 'exports'),
      ]);
      expect(claims('exp')).toEqual(['4.1.4']);
      expect(claims('client id')).toEqual(['6']);
      // Two headings have it, and neither is the one that was meant.
      expect(claims('typ')).toEqual([]);
      expect(claims('Expiration Time')).toEqual([]);
    });

    it('is taken whole before a name in quotation marks', () => {
      const both = finder([numbered('1', 'The "exp" Claim'), numbered('2', 'exp')]);
      expect(both('exp')).toEqual(['2']);
    });
  });
});

describe('an address as people type and paste it', () => {
  const index = indexAddresses([
    section('ac-2', 'Account Management'),
    section('ac-2.3', 'Disable Accounts'),
    section('app', 'The “Résumé” of a client’s rules', { number: 'B.3' }),
    numbered('3.1', 'CONNECT', {
      blocks: [paragraph('x', { requirements: [{ id: 'MQTT-3.1.0-2', text: 'x' }] })],
    }),
  ]);

  it.each([
    ['AC-2(3)', 'ac-2.3'],
    ['AC\u20112(3)', 'ac-2.3'],
    ['AC\u20132\u00A0(3)', 'ac-2.3'],
    ['Appendix\u00A0B.3', 'app'],
    ['§\u2009B.3', 'app'],
    ['MQTT\u20113.1.0\u20112', '3.1 [0, 1)'],
    ['The "Résumé" of a client\'s rules', 'app'],
    ['the “Re\u0301sume\u0301” of a client’s rules', 'app'],
  ])('finds its place for %j, once `parseLocator()` has read it', (typed, place) => {
    const locator = parseLocator(typed);
    expect(locator && findAddress(index, locator).map(written)).toEqual([place]);
  });
});

describe('controlId', () => {
  it.each([
    ['AC-2(3)', 'ac-2.3'],
    ['AC-02 (03)', 'ac-2.3'],
    ['ac-2.3', 'ac-2.3'],
    ['SI-10', 'si-10'],
    ['AC-2a.', 'ac-2_smt.a'],
    ['AC-2 a', 'ac-2_smt.a'],
    ['IA-5(1)(h)', 'ia-5.1_smt.h'],
    ['AC-1a.1.(b)', 'ac-1_smt.a.1.b'],
    ['AC-1a.1', 'ac-1_smt.a.1'],
    ['ac-2_SMT.d.1', 'ac-2_smt.d.1'],
    ['ac-2_gdn', 'ac-2_gdn'],
  ])('reads %s as %s', (printed, id) => {
    expect(controlId(printed)).toBe(id);
  });

  it.each(['AC-2 and', 'XX-2', 'AC-', 'AC-123', 'RFC-2', 'AC-2(3', 'my AC-2', 'AC-2(100)'])(
    'takes %s for no control',
    (printed) => {
      expect(controlId(printed)).toBeUndefined();
    },
  );
});

describe('nearestSections', () => {
  const nearest = (sections: ParsedSection[], value: string, kind: Locator['kind'] = 'text') =>
    nearestSections(indexAddresses(sections), { kind, value }).map(({ id }) => id);

  it('gives the sections beside a number, closest first, and the one above them', () => {
    const sections = ['15', '15.1', '15.2', '15.2.1', '15.5', '15.6', '15.9', '16'].map((number) =>
      numbered(number, `Section ${number}`),
    );
    expect(nearest(sections, '15.7', 'number')).toEqual(['15.6', '15.5', '15.9', '15.2', '15']);
    expect(nearest(sections, 'Section 15.2.4')).toEqual(['15.2.1', '15.2']);
  });

  it('goes up to the longest beginning that exists', () => {
    const sections = ['1', '4', '4.1', '4.2', 'A', 'B'].map((number) => numbered(number, 'Name'));
    expect(nearest(sections, '4.7.2.1', 'number')).toEqual(['4.2', '4.1', '4']);
    expect(nearest(sections, '6.1', 'number')).toEqual(['4', '1', 'A', 'B']);
    expect(nearest(sections, 'Appendix C.1').slice(0, 2)).toEqual(['B', 'A']);
    // A number stands closer to any number than to a letter.
    expect(nearest([numbered('A', 'Name'), numbered('1', 'Name')], '150.1')).toEqual(['1', 'A']);
    // Nothing is numbered `4.2`, and what is below it is still beside `4.2.9`.
    const gap = [numbered('4', 'Name'), numbered('4.2.1', 'Name')];
    expect(nearest(gap, '4.2.9', 'number')).toEqual(['4.2.1']);
  });

  it('gives the enhancements beside a control, and the control of an item', () => {
    const sections = ['ac-1', 'ac-2', 'ac-2.1', 'ac-2.3', 'ia-5'].map((id) => section(id, 'Name'));
    expect(nearest(sections, 'AC-2(4)', 'control')).toEqual(['ac-2.3', 'ac-2.1', 'ac-2']);
    expect(nearest(sections, 'IA-5(1)(h)', 'control')).toEqual(['ia-5']);
    expect(nearest(sections, 'AC-2q', 'control')).toEqual(['ac-2']);
  });

  it('gives the headings that share the most words, the shortest first of those', () => {
    const sections = [
      section('a', 'The Use of a Client'),
      section('b', 'Token Introspection and Client Registration'),
      section('c', 'Client Registration Response'),
      section('d', 'Client registration'),
      section('e', 'Notes of the Editors'),
    ];
    expect(nearest(sections, 'the registration of clients, by client-id')).toEqual([
      'd',
      'c',
      'b',
      'a',
    ]);
    expect(nearest(sections, 'the of a')).toEqual([]);
    expect(nearest(sections, 'regist')).toEqual([]);
  });

  it('gives five at most, and one for each number of a text before a second for any', () => {
    const sections = ['9', '9.1', '9.2', '9.3', '15', '15.6', '15.6.1', '15.6.4'].map((number) =>
      numbered(number, 'Retry and more'),
    );
    expect(nearest(sections, '15.6.5 and §9.4, retry')).toEqual([
      '15.6.4',
      '9.3',
      '15.6.1',
      '9.2',
      '15.6',
    ]);
    expect(nearest(sections, 'Retry')).toEqual(['9', '9.1', '9.2', '9.3', '15']);
  });

  it('gives none for a page, a line, and an example', () => {
    const sections = [numbered('4', 'Page 4')];
    for (const kind of ['page', 'line', 'example'] as const) {
      expect(nearest(sections, '4', kind)).toEqual([]);
    }
    expect(nearest(sections, '4', 'number')).toEqual(['4']);
  });
});

describe('blockRun', () => {
  const run = (first: number, ...blocks: Block[]) => {
    const range = blockRun(section('x', 'X', { blocks }), first);
    return [range.first, range.end];
  };

  it('takes the list after a colon, with what is nested in it and stands between its items', () => {
    const blocks = [
      paragraph('Before:'),
      paragraph('Send one of: '),
      item('A, as in:'),
      code('a'),
      item('a1', 2),
      paragraph('More of A.', { depth: 1 }),
      note('Note: A is old.'),
      item('B'),
      note('Note: So is B.'),
      paragraph('After.'),
      item('C'),
    ];
    expect(run(1, ...blocks)).toEqual([1, 8]);
    // An item that introduces a list of its own takes that one only.
    expect(run(2, ...blocks)).toEqual([2, 3]);
    expect(run(0, ...blocks)).toEqual([0, 1]);
    expect(run(9, ...blocks)).toEqual([9, 10]);
    expect(run(7, ...blocks)).toEqual([7, 8]);
  });

  it('takes the items below an item, and stops at the next one beside it', () => {
    expect(run(0, item('A:'), item('a1', 2), item('a11', 3), item('a2', 2), item('B'))).toEqual([
      0, 4,
    ]);
  });

  it('looks past a note for the list, and gives a note no list ends with to nobody', () => {
    expect(run(0, paragraph('Send:'), note('Note: Soon.'), item('A'), note('Note: End.'))).toEqual([
      0, 3,
    ]);
    expect(run(0, paragraph('Send:'), note('Note: Soon.'), paragraph('After.'))).toEqual([0, 1]);
  });

  it('takes the steps of an algorithm after any sentence', () => {
    const step = (text: string, depth = 1) => item(text, depth, { algorithm: true });
    expect(
      run(0, paragraph('The parser takes a string.'), step('Let x be 1.'), step('Return x.')),
    ).toEqual([0, 3]);
    expect(run(0, paragraph('It takes a string.'), item('A'), item('B'))).toEqual([0, 1]);
  });

  it('takes terms with their descriptions after a colon, and the lists in those', () => {
    const terms = [
      definition('code\nThe code.'),
      item('letters'),
      definition('state\nAny string.'),
    ];
    expect(run(0, paragraph('It has these members:'), ...terms, paragraph('After.'))).toEqual([
      0, 4,
    ]);
    expect(run(0, paragraph('It has members.'), ...terms)).toEqual([0, 1]);
    // A term isn't introduced by the one before it.
    expect(run(0, definition('a\nOne of:'), definition('b\nTwo.'))).toEqual([0, 1]);
    expect(run(0, definition('a\nOne of:'), item('A'), definition('b\nTwo.'))).toEqual([0, 2]);
  });

  it('gives a position past the end back alone', () => {
    expect(run(3, paragraph('A:'), item('B'))).toEqual([3, 4]);
  });
});
