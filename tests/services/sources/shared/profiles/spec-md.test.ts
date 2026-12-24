/**
 * @fileoverview Pages made by Spec Markdown, in excerpts of four editions of the GraphQL specification from 2015 to the working draft, against values written by hand from the pages and from the words that their style sheet prints.
 * @module tests/services/sources/shared/profiles/spec-md
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedSection } from '../../../../../src/domain/model.js';
import { readHtml } from '../../../../../src/services/sources/shared/html-reader.js';
import { isSpecMd, specMd } from '../../../../../src/services/sources/shared/profiles/spec-md.js';
import { fixtureText } from '../../../../helpers/fixtures.js';
import { replaced } from '../../../../helpers/nist-site.js';
import { documentIds, documentWords, pageIds, pageWords } from '../../../../helpers/page-words.js';

const PAGE_URL = 'https://spec.graphql.org/page/';
const page = (name: string) => fixtureText(`graphql/${name}.html`);
const PAGES = {
  first: page('july-2015'),
  bold: page('june-2018'),
  latest: page('september-2026'),
  /** Other sections of the same edition. */
  grammar: page('september-2026-grammar'),
  draft: page('draft'),
} as const;
type Page = keyof typeof PAGES;

const read = (html: string) => readHtml([{ html, url: PAGE_URL }], specMd);
const DOCUMENTS = {
  first: read(PAGES.first),
  bold: read(PAGES.bold),
  latest: read(PAGES.latest),
  grammar: read(PAGES.grammar),
  draft: read(PAGES.draft),
} as const;

function sectionIn(sections: readonly ParsedSection[], id: string): ParsedSection {
  const found = sections.find((each) => each.id === id);
  if (found === undefined) throw new Error(`The page has no section ${id}.`);
  return found;
}
const section = (name: Page, id: string) => sectionIn(DOCUMENTS[name].sections, id);
const blocksOf = (name: Page, id: string) => section(name, id).blocks;

const paragraph = (text: string): Block => ({ kind: 'paragraph', text });
const item = (text: string, more: Partial<Block> = {}): Block => ({
  kind: 'list_item',
  text,
  depth: 1,
  ...more,
});
/** A production is one block of code: its name, then a line for each alternative. */
function production(name: string, colon: string, ...lines: string[]): Block {
  // `Value[Const]` is cited as `#Value`.
  const [anchor = ''] = name.split('[');
  return {
    kind: 'code',
    text: [`${name} ${colon}`, ...lines.map((line) => `    ${line}`)].join('\n'),
    anchor,
    ids: [anchor],
  };
}
/** The steps of an algorithm, each with its depth, its marker, and its words. */
const stepsOf = (blocks: readonly Block[]) =>
  blocks
    .filter(({ algorithm }) => algorithm)
    .map(({ depth, marker, text }) => [depth, marker, text]);

const none = undefined;
const rowsOf = (name: Page) =>
  DOCUMENTS[name].sections.map(({ heading, id, level, number, parent, role }) => [
    id,
    number,
    heading,
    level,
    parent,
    role,
  ]);

describe('a page of Spec Markdown', () => {
  it('is known by the numbers of its sections, under both names', () => {
    for (const html of Object.values(PAGES)) expect(isSpecMd(html)).toBe(true);
    expect(PAGES.first).not.toContain('spec-secid');
    expect(PAGES.bold).not.toContain('spec-secnum');
  });

  it('is not the list of editions, nor the page for an address that is not there', () => {
    expect(isSpecMd(page('index'))).toBe(false);
    expect(isSpecMd(page('error-404'))).toBe(false);
    expect(isSpecMd('')).toBe(false);
    // The tool names itself above the title, and the text can still be missing.
    const start = PAGES.latest.slice(0, PAGES.latest.indexOf('<nav'));
    expect(start).toContain('<!-- Built with spec-md');
    expect(isSpecMd(start)).toBe(false);
  });

  it('has its title in the first h1, though later sections have an h1 too', () => {
    expect(PAGES.latest.match(/<h1/g)).toHaveLength(8);
    for (const { complete, pageTitle, title } of Object.values(DOCUMENTS)) {
      expect({ complete, pageTitle, title }).toEqual({
        complete: true,
        pageTitle: 'GraphQL',
        title: 'GraphQL',
      });
    }
  });
});

describe('sections', () => {
  it('are the section elements, with a number or without', () => {
    const conformance = 'sec-Appendix-Conformance';
    const rights = 'sec-Appendix-Copyright-and-Licensing';
    const parse = 'sec-Language.Lexical-Analysis-Syntactic-Parse';
    expect(rowsOf('latest')).toEqual([
      ['front', none, 'GraphQL', 1, none, 'front'],
      ['sec-Introduction', none, 'Introduction', 1, none, 'body'],
      ['contents', none, 'Contents', 1, none, 'toc'],
      ['sec-Overview', '1', 'Overview', 1, none, 'body'],
      ['sec-Language', '2', 'Language', 1, none, 'body'],
      [parse, none, 'Lexical Analysis & Syntactic Parse', 2, 'sec-Language', 'body'],
      ['sec-Type-System', '3', 'Type System', 1, none, 'body'],
      ['sec-Scalars', '3.5', 'Scalars', 2, 'sec-Type-System', 'body'],
      ['sec-Int', '3.5.1', 'Int', 3, 'sec-Scalars', 'body'],
      ['sec-Int.Result-Coercion', none, 'Result Coercion', 4, 'sec-Int', 'body'],
      ['sec-Int.Input-Coercion', none, 'Input Coercion', 4, 'sec-Int', 'body'],
      ['sec-Objects', '3.6', 'Objects', 2, 'sec-Type-System', 'body'],
      ['sec-Objects.Result-Coercion', none, 'Result Coercion', 3, 'sec-Objects', 'body'],
      ['sec-Objects.Type-Validation', none, 'Type Validation', 3, 'sec-Objects', 'body'],
      ['sec-Type-System.Directives', '3.13', 'Directives', 2, 'sec-Type-System', 'body'],
      ['sec--skip', '3.13.1', '@skip', 3, 'sec-Type-System.Directives', 'body'],
      ['sec-Response', '7', 'Response', 1, none, 'body'],
      ['sec-Response-Format', '7.1', 'Response Format', 2, 'sec-Response', 'body'],
      ['sec-Response-Position', '7.1.4', 'Response Position', 3, 'sec-Response-Format', 'body'],
      [conformance, 'A', 'Appendix: Conformance', 1, none, 'body'],
      [
        `${conformance}.Conforming-Algorithms`,
        none,
        'Conforming Algorithms',
        2,
        conformance,
        'body',
      ],
      [
        ...[`${conformance}.Non-Normative-Portions`, none, 'Non-Normative Portions'],
        ...[2, conformance, 'body'],
      ],
      [rights, 'E', 'Appendix: Copyright and Licensing', 1, none, 'boilerplate'],
      [`${rights}.Copyright-Notice`, none, 'Copyright Notice', 2, rights, 'boilerplate'],
      [`${rights}.Licensing`, none, 'Licensing', 2, rights, 'boilerplate'],
      // Its number is the sign alone.
      ['index', none, 'Index', 1, none, 'back-index'],
    ]);
  });

  it('are the paragraphs in bold too until 2018, whose names are made from their words', () => {
    expect(rowsOf('bold')).toEqual([
      ['front', none, 'GraphQL', 1, none, 'front'],
      ['introduction', none, 'Introduction', 1, none, 'body'],
      ['copyright-notice', none, 'Copyright notice', 1, none, 'boilerplate'],
      ['conformance', none, 'Conformance', 1, none, 'body'],
      ['non-normative-portions', none, 'Non‐Normative Portions', 1, none, 'body'],
      ['contents', none, 'Contents', 1, none, 'toc'],
      ['sec-Language', '2', 'Language', 1, none, 'body'],
      ['sec-Input-Values', '2.9', 'Input Values', 2, 'sec-Language', 'body'],
      ['sec-String-Value', '2.9.4', 'String Value', 3, 'sec-Input-Values', 'body'],
      ['block-strings', none, 'Block Strings', 4, 'sec-String-Value', 'body'],
      ['semantics', none, 'Semantics', 4, 'sec-String-Value', 'body'],
      ['sec-Type-System', '3', 'Type System', 1, none, 'body'],
      ['sec-Scalars', '3.5', 'Scalars', 2, 'sec-Type-System', 'body'],
      ['sec-Int', '3.5.1', 'Int', 3, 'sec-Scalars', 'body'],
      ['result-coercion', none, 'Result Coercion', 4, 'sec-Int', 'body'],
      ['input-coercion', none, 'Input Coercion', 4, 'sec-Int', 'body'],
      ['sec-Unions', '3.8', 'Unions', 2, 'sec-Type-System', 'body'],
      ['index', none, 'Index', 1, none, 'back-index'],
    ]);
  });

  it('have another name for their numbers in the first release, and six levels', () => {
    expect(rowsOf('first').filter(([, number]) => number !== undefined)).toEqual([
      ['sec-Overview', '1', 'Overview', 1, none, 'body'],
      ['sec-Language', '2', 'Language', 1, none, 'body'],
      ['sec-Language.Operations', '2.2', 'Operations', 2, 'sec-Language', 'body'],
      ['sec-Type-System', '3', 'Type System', 1, none, 'body'],
      ['sec-Type-System.Types', '3.1', 'Types', 2, 'sec-Type-System', 'body'],
      ['sec-Scalars', '3.1.1', 'Scalars', 3, 'sec-Type-System.Types', 'body'],
      ['sec-Built-in-Scalars', '3.1.1.1', 'Built-in Scalars', 4, 'sec-Scalars', 'body'],
      ['sec-Int', '3.1.1.1.1', 'Int', 5, 'sec-Built-in-Scalars', 'body'],
      ['sec-Objects', '3.1.2', 'Objects', 3, 'sec-Type-System.Types', 'body'],
      ['sec-Execution', '6', 'Execution', 1, none, 'body'],
      [
        ...['sec-Evaluating-selection-sets', '6.3', 'Evaluating selection sets'],
        ...[2, 'sec-Execution', 'body'],
      ],
      ['sec-Response', '7', 'Response', 1, none, 'body'],
      ['sec-Serialization-Format', '7.1', 'Serialization Format', 2, 'sec-Response', 'body'],
      [
        ...['sec-JSON-Serialization', '7.1.1', 'JSON Serialization'],
        ...[3, 'sec-Serialization-Format', 'body'],
      ],
      ['sec-Grammar', '8', 'Grammar', 1, none, 'body'],
      ['sec-Tokens', '8.1', 'Tokens', 2, 'sec-Grammar', 'body'],
      ['sec-Syntax', '8.2', 'Syntax', 2, 'sec-Grammar', 'body'],
      ['sec-Syntax.Fragments', '8.2.3', 'Fragments', 3, 'sec-Syntax', 'body'],
      ['sec-Array-Value', '8.2.4.1', 'Array Value', 3, 'sec-Syntax', 'body'],
    ]);
    // Two sections have headings with the same words.
    expect(rowsOf('first').filter(([id]) => String(id).includes('coercion'))).toEqual([
      ['result-coercion', none, 'Result Coercion', 6, 'sec-Int', 'body'],
      ['input-coercion', none, 'Input Coercion', 6, 'sec-Int', 'body'],
      ['result-coercion~2', none, 'Result Coercion', 4, 'sec-Objects', 'body'],
      ['input-coercion~2', none, 'Input Coercion', 4, 'sec-Objects', 'body'],
    ]);
  });

  it('have the number that is marked, and none that their words begin with', () => {
    const { sections } = read(
      replaced(PAGES.latest, '>Conforming Algorithms</a>', '>2 Conforming Algorithms</a>'),
    );
    const found = sectionIn(sections, 'sec-Appendix-Conformance.Conforming-Algorithms');
    expect(found.heading).toBe('2 Conforming Algorithms');
    expect(found).not.toHaveProperty('number');
  });

  it('are cited by the id of their element, or at the section around them', () => {
    expect(section('latest', 'sec-Int.Result-Coercion')).toMatchObject({
      anchor: 'sec-Int.Result-Coercion',
      ids: ['sec-Int.Result-Coercion'],
      url: `${PAGE_URL}#sec-Int.Result-Coercion`,
    });
    for (const [name, id, url] of [
      ['bold', 'result-coercion', `${PAGE_URL}#sec-Int`],
      ['bold', 'introduction', PAGE_URL],
      ['latest', 'contents', PAGE_URL],
    ] as const) {
      expect(section(name, id).url).toBe(url);
      expect(section(name, id)).not.toHaveProperty('anchor');
    }
  });

  it('are found by the name they had before too, which stands below the heading', () => {
    expect(PAGES.latest).toContain('"><a name="sec-Path">  </a></p>');
    const [first, ...others] = blocksOf('latest', 'sec-Response-Position');
    expect(first).toMatchObject({
      kind: 'paragraph',
      text: expect.stringMatching(/^A response position is a uniquely identifiable position in /),
      ids: ['sec-Path', 'response-position'],
      defines: [{ term: 'response position', id: 'response-position' }],
    });
    // Its own paragraph is empty and leaves none.
    expect(others.map(({ kind }) => kind)).toEqual(['note']);
  });

  it('keep the first heading when the page has lost its title', () => {
    const { sections, title } = read(replaced(PAGES.grammar, '<h1>GraphQL</h1>', ''));
    expect(title).toBeUndefined();
    expect(sections.slice(1)).toEqual(DOCUMENTS.grammar.sections.slice(1));
  });

  it('are normative, that on "Non-Normative Portions" included', () => {
    expect(blocksOf('latest', 'sec-Appendix-Conformance.Non-Normative-Portions')[0]?.text).toBe(
      'All contents of this document are normative except portions explicitly declared as non-normative.',
    );
    for (const { sections } of Object.values(DOCUMENTS)) {
      expect(sections.length).toBeGreaterThan(5);
      expect(sections.filter(({ informative }) => informative)).toEqual([]);
    }
  });

  it('open at no other words in bold', () => {
    expect(PAGES.bold).toContain('do not define any fields, so <strong>no</strong> fields may be');
    expect(blocksOf('bold', 'sec-Unions')).toEqual([
      paragraph(
        'With interfaces and objects, only those fields defined on the type can be queried directly; to query other fields on an interface, typed fragments must be used. This is the same as for unions, but unions do not define any fields, so no fields may be queried on this type without the use of type refining fragments or inline fragments.',
      ),
    ]);
    expect(PAGES.first).toContain('<li><strong>Product&#8208;centric</strong>:');
    expect(blocksOf('first', 'sec-Overview').at(-1)).toEqual(
      item(
        'Product‐centric: GraphQL is unapologetically driven by the requirements of views and the front‐end engineers that write them. GraphQL starts with their way of thinking and requirements and build the language and runtime necessary to enable that.',
      ),
    );
  });

  it('come after a title page with the name of the edition alone', () => {
    const front = (name: Page) => blocksOf(name, 'front');
    const edition = (text: string) => [{ ...paragraph(text), anchor: 'intro', ids: ['intro'] }];
    expect(front('latest')).toEqual(edition('September 2026 Edition'));
    expect(front('draft')).toEqual(edition('Current Working Draft'));
    expect(front('bold')).toEqual(edition('June 2018 Edition'));
    expect(front('first')).toEqual(edition('Working Draft – July 2015'));
  });
});

describe('grammar', () => {
  const productions = (name: Page, id: string) =>
    blocksOf(name, id).filter(({ kind }) => kind === 'code');
  /** In the first release and in the latest one. */
  const withParameters = production(
    'Example[Param]',
    ':',
    'A',
    'B[Param]',
    'C[?Param]',
    '[if Param] D',
    '[if not Param] E',
  );

  it('has a line for each alternative, with the notation that only the style sheet prints', () => {
    expect(productions('grammar', 'sec-Input-Values')).toEqual([
      production(
        'Value[Const]',
        ':',
        '[if not Const] Variable',
        'IntValue',
        'FloatValue',
        'StringValue',
        'BooleanValue',
        'NullValue',
        'EnumValue',
        'ListValue[?Const]',
        'ObjectValue[?Const]',
      ),
    ]);
    expect(
      productions('grammar', 'sec-Grammar-Notation.Parameterized-Grammar-Productions'),
    ).toEqual([withParameters]);
  });

  it('says what a symbol is not, and what must not follow it', () => {
    expect(productions('grammar', 'sec-String-Value').slice(0, 3)).toEqual([
      production(
        'StringValue',
        '::',
        '"" [lookahead ≠ "]',
        '" StringCharacter list "',
        'BlockString',
      ),
      production(
        'StringCharacter',
        '::',
        'SourceCharacter but not " or \\ or LineTerminator',
        '\\u EscapedUnicode',
        '\\ EscapedCharacter',
      ),
      production(
        'EscapedUnicode',
        '::',
        '{ HexDigit list }',
        'HexDigit HexDigit HexDigit HexDigit',
      ),
    ]);
    expect(productions('grammar', 'sec-Grammar-Notation.Constraints')).toEqual([
      production('SafeWord', ':', 'Word but not SevenCarlinWords'),
      production('NonBooleanName', ':', 'Name but not true or false'),
    ]);
    expect(productions('grammar', 'sec-Enum-Value')).toEqual([
      production('EnumValue', ':', 'Name but not true or false or null'),
    ]);
    expect(productions('grammar', 'sec-Int-Value')).toEqual([
      production('IntValue', '::', 'IntegerPart [lookahead ∉ { Digit, ., NameStart }]'),
      production(
        'IntegerPart',
        '::',
        'NegativeSign opt 0',
        'NegativeSign opt NonZeroDigit Digit list, opt',
      ),
    ]);
    // Two symbols that are words, one of them after the brackets.
    expect(productions('grammar', 'sec-Appendix-Grammar-Summary.Ignored-Tokens')).toEqual([
      production(
        'LineTerminator',
        '::',
        'New Line (U+000A)',
        'Carriage Return (U+000D) [lookahead ≠ New Line (U+000A)]',
        'Carriage Return (U+000D) New Line (U+000A)',
      ),
    ]);
  });

  it('has the rows of a "one of" as lines, not as a table', () => {
    expect(productions('grammar', 'sec-Punctuators')).toEqual([
      production('Punctuator', ':: one of', '! $ & ( ) ... : = @ [ ] { | }'),
    ]);
    expect(productions('grammar', 'sec-String-Value').slice(3)).toEqual([
      production('HexDigit', ':: one of', '0 1 2 3 4 5 6 7 8 9', 'A B C D E F', 'a b c d e f'),
      production('EscapedCharacter', ':: one of', '" \\ / b f n r t'),
    ]);
    expect(productions('grammar', 'sec-Names')).toEqual([
      production('Name', '::', 'NameStart NameContinue list, opt [lookahead ∉ NameContinue]'),
      production('NameStart', '::', 'Letter', '_'),
      production('NameContinue', '::', 'Letter', 'Digit', '_'),
    ]);
  });

  it('reads the same in the first release, whose markup is another and has line breaks in it', () => {
    expect(productions('first', 'sec-Grammar')).toEqual([withParameters]);
    expect(productions('first', 'sec-Tokens')).toEqual([
      production('Punctuator', ': one of', '! $ ( ) ... : = @ [ ] { | }'),
      production('Name', ':', '/[_A-Za-z][_0-9A-Za-z]*/'),
      production('IntValue', ':', 'Sign opt IntegerPart'),
      production('Sign', ':', '-'),
      production('StringValue', ':', '""', '" StringCharacter list "'),
      production(
        'StringCharacter',
        ':',
        'Any character but not " or \\ or LineTerminator',
        '\\ EscapedUnicode',
        '\\ EscapedCharacter',
      ),
    ]);
    expect(productions('first', 'sec-Syntax.Fragments')).toEqual([
      production('FragmentName', ':', '[lookahead ≠ on] Name'),
    ]);
    expect(productions('first', 'sec-Array-Value')).toEqual([
      production('ArrayValue[Const]', ':', '[ ]', '[ Value[?Const] list ]'),
    ]);
  });

  // The style sheet has these beside the ones above, and no edition uses them.
  it.each([
    ['one symbol that follows', 'spec-lookahead not"', 'spec-lookahead"', '"" [lookahead = "]'],
    [
      'a set that follows',
      'spec-lookahead set not"',
      'spec-lookahead set"',
      'IntegerPart [lookahead ∈ { Digit, ., NameStart }]',
    ],
    [
      'a symbol that stands for a set',
      'spec-lookahead ntset not"',
      'spec-lookahead ntset"',
      'NameStart NameContinue list, opt [lookahead ∈ NameContinue]',
    ],
    ['a parameter that is absent', 'spec-param conditional"', 'spec-param negated"', 'C[!Param]'],
    [
      'two parameters',
      'spec-param">Param</span>',
      'spec-param">Param</span><span class="spec-param conditional">Const</span>',
      'B[Param, ?Const]',
    ],
    ['three colons', 'spec-production d2"', 'spec-production d3"', 'NameStart :::\n    Letter'],
  ])('knows the notation for %s', (_, from, to, line) => {
    const { sections } = read(replaced(PAGES.grammar, `class="${from}`, `class="${to}`));
    const lines = sections.flatMap(({ blocks }) => blocks.map(({ text }) => text)).join('\n');
    expect(lines).toContain(line);
  });

  it('has its notation in a sentence too', () => {
    expect(blocksOf('latest', 'sec-Language.Lexical-Analysis-Syntactic-Parse')[1]?.text).toBe(
      'For example, an IntValue has the restriction [lookahead ∉ Digit], so cannot be followed by a Digit. Because of this, the sequence 123 cannot represent the tokens (12, 3) since 12 is followed by the Digit 3 and so must only represent a single token. Use Whitespace or other Ignored between characters to represent multiple tokens.',
    );
    expect(blocksOf('grammar', 'sec-Grammar-Notation.Lookahead-Restrictions')).toEqual([
      paragraph(
        'A grammar production may specify that certain characters or tokens are not permitted to follow it by using the pattern [lookahead ∉ NotAllowed]. Lookahead restrictions are often used to remove ambiguity from the grammar.',
      ),
      paragraph(
        'The following example makes it clear that Letter list must be greedy, since Word cannot be followed by yet another Letter.',
      ),
      production('Word', '::', 'Letter list [lookahead ∉ Letter]'),
    ]);
    expect(
      blocksOf('grammar', 'sec-Grammar-Notation.Parameterized-Grammar-Productions')[0]?.text,
    ).toMatch(/^A symbol definition subscript suffix parameter in braces “Symbol\[Param\]” is /);
  });

  it('is the same from a page with other line ends', () => {
    expect(read(PAGES.first.replaceAll('\n', '\r\n'))).toEqual(DOCUMENTS.first);
    expect(read(PAGES.grammar.replaceAll('\n', '\r\n'))).toEqual(DOCUMENTS.grammar);
  });
});

describe('algorithms', () => {
  it('have steps numbered as the style sheet has them, which starts again at the fourth depth', () => {
    const blocks = blocksOf('grammar', 'sec-String-Value.Static-Semantics');
    const start = blocks.findIndex(({ anchor }) => anchor === 'BlockStringValue()');
    expect(blocks[start]).toEqual({
      ...paragraph('BlockStringValue(rawValue) :'),
      anchor: 'BlockStringValue()',
      ids: ['BlockStringValue()'],
    });
    expect(stepsOf(blocks.slice(start))).toEqual([
      [1, '1.', 'Let lines be the result of splitting rawValue by LineTerminator.'],
      [1, '2.', 'Let commonIndent be null.'],
      [1, '3.', 'For each line in lines:'],
      [2, 'a.', 'If line is the first item in lines, continue to the next line.'],
      [2, 'b.', 'Let length be the number of characters in line.'],
      [2, 'c.', 'Let indent be the number of leading consecutive Whitespace characters in line.'],
      [2, 'd.', 'If indent is less than length:'],
      [3, 'i.', 'If commonIndent is null or indent is less than commonIndent:'],
      [4, '1.', 'Let commonIndent be indent.'],
      [1, '4.', 'If commonIndent is not null:'],
      [2, 'a.', 'For each line in lines:'],
      [3, 'i.', 'If line is the first item in lines, continue to the next line.'],
      [3, 'ii.', 'Remove commonIndent characters from the beginning of line.'],
      [1, '5.', 'While the first item line in lines contains only Whitespace:'],
      [2, 'a.', 'Remove the first item from lines.'],
      [1, '6.', 'While the last item line in lines contains only Whitespace:'],
      [2, 'a.', 'Remove the last item from lines.'],
      [1, '7.', 'Let formatted be the empty character sequence.'],
      [1, '8.', 'For each line in lines:'],
      [2, 'a.', 'If line is the first item in lines:'],
      [3, 'i.', 'Append formatted with line.'],
      [2, 'b.', 'Otherwise:'],
      [3, 'i.', 'Append formatted with a line feed character (U+000A).'],
      [3, 'ii.', 'Append formatted with line.'],
      [1, '9.', 'Return formatted.'],
    ]);
  });

  it('have the names of others in their steps, without a colon', () => {
    expect(blocksOf('grammar', 'sec-Algorithms').slice(1)).toEqual([
      { ...paragraph('Fibonacci(number) :'), anchor: 'Fibonacci()', ids: ['Fibonacci()'] },
      item('If number is 0:', { marker: '1.', algorithm: true }),
      item('Return 1.', { marker: 'a.', algorithm: true, depth: 2 }),
      item('If number is 1:', { marker: '2.', algorithm: true }),
      item('Return 2.', { marker: 'a.', algorithm: true, depth: 2 }),
      item('Let previousNumber be number - 1.', { marker: '3.', algorithm: true }),
      item('Let previousPreviousNumber be number - 2.', { marker: '4.', algorithm: true }),
      item('Return Fibonacci(previousNumber) + Fibonacci(previousPreviousNumber).', {
        marker: '5.',
        algorithm: true,
      }),
      {
        kind: 'note',
        text: 'Algorithms described in this document are written to be easy to understand. Implementers are encouraged to include observably equivalent but optimized implementations.',
        anchor: 'note-28343',
        ids: ['note-28343'],
        informative: true,
      },
    ]);
  });

  it('are the steps under one alternative of a production too', () => {
    expect(blocksOf('grammar', 'sec-String-Value.Static-Semantics').slice(1, 8)).toEqual([
      paragraph('StringValue :: ""'),
      item('Return an empty sequence.', { marker: '1.', algorithm: true }),
      paragraph('StringValue :: " StringCharacter list "'),
      item('Return the Unicode text by concatenating the evaluation of all StringCharacter.', {
        marker: '1.',
        algorithm: true,
      }),
      paragraph(
        'StringCharacter :: \\u HexDigit HexDigit HexDigit HexDigit \\u HexDigit HexDigit HexDigit HexDigit',
      ),
      item(
        'Let leadingValue be the hexadecimal value represented by the first sequence of HexDigit.',
        { marker: '1.', algorithm: true },
      ),
      item(
        'Let trailingValue be the hexadecimal value represented by the second sequence of HexDigit.',
        { marker: '2.', algorithm: true },
      ),
    ]);
    expect(blocksOf('first', 'semantics')).toEqual([
      paragraph('ArrayValue : [ ]'),
      item('Return a new empty list value.', { marker: '1.', algorithm: true }),
      paragraph('ArrayValue : [ Value list ]'),
      item('Let inputList be a new empty list value.', { marker: '1.', algorithm: true }),
      item('For each Value list', { marker: '2.', algorithm: true }),
      item('Let value be the result of evaluating Value.', {
        ...{ marker: 'a.', algorithm: true, depth: 2 },
      }),
      item('Append value to inputList.', { marker: 'b.', algorithm: true, depth: 2 }),
      item('Return inputList', { marker: '3.', algorithm: true }),
    ]);
  });
});

describe('lists that are no algorithm', () => {
  it('have plain numbers at every depth', () => {
    const [intro, ...items] = blocksOf('latest', 'sec-Objects.Type-Validation');
    expect(intro?.kind).toBe('paragraph');
    expect(items).toEqual([
      item('An Object type must define one or more fields.', { marker: '1.' }),
      item('For each field of an Object type:', { marker: '2.' }),
      item(
        'The field must have a unique name within that Object type; no two fields may share the same name.',
        { marker: '1.', depth: 2 },
      ),
      item(
        'The field must not have a name which begins with the characters "__" (two underscores).',
        { marker: '2.', depth: 2 },
      ),
      item('The field must return a type where IsOutputType(fieldType) returns true.', {
        marker: '3.',
        depth: 2,
      }),
      item('For each argument of the field:', { marker: '4.', depth: 2 }),
      item('If argument type is Non-Null and a default value is not defined:', {
        marker: '1.',
        depth: 3,
      }),
      item('The @deprecated directive must not be applied to this argument.', {
        marker: '1.',
        depth: 4,
      }),
      item('An object type may declare that it implements one or more unique interfaces.', {
        marker: '3.',
      }),
    ]);
  });

  it('have no numbers in the contents, whose items begin with that of a section, and in the index', () => {
    expect(blocksOf('latest', 'contents')).toEqual([
      item('1 Overview'),
      item('2 Language'),
      item('2.1 Source Text', { depth: 2 }),
      item('2.1.1 White Space', { depth: 3 }),
      item('2.1.2 Line Terminators', { depth: 3 }),
      item('2.1.7 Punctuators', { depth: 3 }),
      item('2.1.8 Names', { depth: 3 }),
      item('E Appendix: Copyright and Licensing'),
      item('§ Index'),
    ]);
    expect(blocksOf('bold', 'contents')).toEqual([
      item('1 Overview'),
      item('2 Language'),
      item('§ Index'),
    ]);
    expect(blocksOf('bold', 'index')).toEqual(
      ['Alias', 'AreTypesCompatible', 'Argument', 'Arguments', 'ArgumentsDefinition'].map((text) =>
        item(text),
      ),
    );
  });
});

describe('examples and notes', () => {
  const example = (number: string, id: string, code: string, language?: string): Block[] => {
    const label = number.startsWith('Counter') ? 'counter-example' : 'example';
    const more = { informative: true, label } as const;
    return [
      { ...paragraph(number), ...more },
      {
        kind: 'code',
        text: code,
        anchor: id,
        ids: [id],
        ...more,
        ...(language !== undefined && { language }),
      },
    ];
  };

  it('have their number as a line of its own, so that the code is exact', () => {
    expect(blocksOf('latest', 'sec-Overview').slice(1, 7)).toEqual([
      paragraph(
        'For example, this GraphQL request will receive the name of the user with id 4 from the Facebook implementation of GraphQL.',
      ),
      ...example('Example № 1', 'example-85684', '{\n  user(id: 4) {\n    name\n  }\n}', 'graphql'),
      paragraph('Which produces the resulting data (in JSON):'),
      ...example(
        'Example № 2',
        'example-90fe6',
        '{\n  "user": {\n    "name": "Mark Zuckerberg"\n  }\n}',
        'json',
      ),
    ]);
  });

  it('say which of them is wrong', () => {
    const open =
      '"""\nThis starts with and ends with an empty line,\nwhich makes it easier to read.\n"""';
    const tight =
      '"""This does not start with or end with any empty lines,\nwhich makes it a little harder to read."""';
    expect(blocksOf('grammar', 'sec-String-Value.Block-Strings').slice(1, 5)).toEqual([
      ...example('Example № 27', 'example-8e831', open, 'graphql'),
      ...example('Counter Example № 28', 'example-b874e', tight, 'graphql'),
    ]);
    // Without a language, and in 2018 with a quote in each of three elements.
    expect(blocksOf('bold', 'block-strings').slice(1, 3)).toEqual(
      example('Counter Example № 28', 'example-b874e', tight),
    );
    // The first release has no numbers.
    expect(blocksOf('first', 'sec-Objects').at(-1)).toEqual({
      kind: 'code',
      text: '{\n  name,\n  relationship\n}',
      informative: true,
      label: 'counter-example',
    });
  });

  it('are plain code without a number, which can have a language', () => {
    expect(blocksOf('latest', 'sec--skip')).toEqual([
      {
        kind: 'code',
        text: 'directive @skip(if: Boolean!) on FIELD | FRAGMENT_SPREAD | INLINE_FRAGMENT',
        language: 'graphql',
      },
    ]);
    // In the first release it is an example too, and nothing says so.
    expect(blocksOf('first', 'sec-Overview').filter(({ kind }) => kind === 'code')).toEqual([
      { kind: 'code', text: '{\n  user(id: 4) {\n    name\n  }\n}' },
      { kind: 'code', text: '{\n  "user": {\n    "name": "Mark Zuckerberg"\n  }\n}' },
    ]);
  });

  it('have the words of a note without its label, which would be all that a link to it finds', () => {
    const text =
      'If non-printable ASCII characters are needed in a string value, a standard quoted string with appropriate escape sequences must be used instead of a block string.';
    expect(PAGES.grammar).toContain('<a href="#note-65771">Note</a>');
    expect(blocksOf('grammar', 'sec-String-Value.Block-Strings').at(-1)).toEqual({
      kind: 'note',
      text,
      anchor: 'note-65771',
      ids: ['note-65771'],
      informative: true,
    });
    // Until 2018 it has neither a label nor an id.
    expect(blocksOf('bold', 'block-strings').at(-1)).toEqual({
      kind: 'note',
      text: text.replace('non-printable', 'non‐printable'),
      informative: true,
    });
    // This one begins with a link, which leads elsewhere.
    expect(blocksOf('latest', 'sec-Language').at(-1)?.text).toBe(
      'See Appendix A for more information about the lexical and syntactic grammar and other notational conventions used throughout this document.',
    );
  });
});

describe('the rest of the text', () => {
  it('marks a power, so that it reads as one', () => {
    expect(PAGES.latest).toContain('less than -2<sup>31</sup> or');
    expect(blocksOf('latest', 'sec-Int.Result-Coercion').at(-1)?.text).toBe(
      'If the integer internal value represents a value less than -2^31 or greater than or equal to 2^31, an execution error should be raised.',
    );
  });

  it('has its tables, with their first row as the header', () => {
    const table = (...rows: string[]): Block => ({
      kind: 'table',
      text: rows.join('\n'),
      headerRows: 1,
    });
    const tablesOf = (name: Page, id: string) =>
      blocksOf(name, id).filter(({ kind }) => kind === 'table');
    expect(tablesOf('grammar', 'sec-String-Value.Static-Semantics')).toEqual([
      table('Escaped Character\tScalar Value\tCharacter Name', '"\tU+0022\tdouble quote'),
    ]);
    expect(tablesOf('bold', 'semantics')).toEqual([
      table(
        'Escaped Character\tCode Unit Value\tCharacter Name',
        '"\tU+0022\tdouble quote',
        '\\\tU+005C\treverse solidus (back slash)',
      ),
    ]);
    expect(tablesOf('first', 'sec-JSON-Serialization')).toEqual([
      table('GraphQL Value\tJSON Value', 'Map\tObject', 'List\tArray'),
    ]);
  });

  it('has the terms that the authors marked, with their places', () => {
    expect(blocksOf('draft', 'sec-Wrapping-Types').at(-1)).toEqual({
      ...paragraph(
        'The unwrapped type of a type is its underlying named type. If the type is a List or Non-Null type, the unwrapped type is the unwrapped type of the type it wraps; otherwise, the unwrapped type is the type itself. For example, the unwrapped type of [String!]! is String.',
      ),
      anchor: 'unwrapped-type',
      ids: ['unwrapped-type'],
      defines: [{ term: 'unwrapped type', id: 'unwrapped-type' }],
    });
    const defined = (name: Page) =>
      DOCUMENTS[name].sections.flatMap(({ blocks }) =>
        blocks.flatMap(({ defines = [] }) => defines),
      );
    expect(defined('grammar')).toEqual([{ term: 'Unicode text', id: 'unicode-text' }]);
    expect(defined('bold')).toEqual([]);
  });
});

/** What a page has beside its text: the title, the line that names the tool, and the menu with its button. */
const TITLE = /<h1>GraphQL<\/h1>/g;
const FOOTER = /<footer>[\s\S]*?<\/footer>/g;
const MENU_BUTTON = /<label for="spec-sidebar-toggle"[\s\S]*?<\/label>/g;
const MENU = /<div class="spec-sidebar"[\s\S]*$/g;
const NOTE_LABEL = /<a href="#note-\w+">Note<\/a>/g;
/** The contents of the first release, which have no heading. */
const CONTENTS_BOX = /<div class="spec-toc">[\s\S]*?<\/div>/g;
/** They are boxes to tick. Their ids are no part of the text. */
const SWITCHES = /<input hidden [^>]*>/g;

const LEFT_OUT: Readonly<Record<Page, readonly RegExp[]>> = {
  first: [TITLE, FOOTER, CONTENTS_BOX],
  bold: [TITLE, FOOTER, MENU_BUTTON, MENU],
  latest: [TITLE, FOOTER, MENU_BUTTON, MENU, NOTE_LABEL],
  grammar: [TITLE, NOTE_LABEL],
  draft: [TITLE],
};

/** A page with the words and the spaces that a browser takes from the style sheet, each put where its rule has it. */
const asPrinted = (html: string): string =>
  html
    .replace(/<span class="spec-butnot">.*?<\/span><\/span>/g, (found) =>
      found
        .replaceAll('</span><span class="spec-', '</span> or <span class="spec-')
        .replace(/^/, ' but not '),
    )
    .replace(/<span class="spec-lookahead/g, ' lookahead $&')
    .replace(/<span class="spec-condition">/g, ' if $&')
    .replace(/<span class="spec-condition not">/g, ' if not $&')
    .replace(/<div class="spec-oneof">/g, ' one of $&')
    .replace(/(<div class="spec-production oneof".*<\/span>)/g, '$1 one of ')
    .replace(/<span class="spec-/g, ' $&')
    .replace(/<span class="spec-sec(?:id|num)".*?<\/span>/g, '$& ')
    // "Example № 1" is a line above the code.
    .replace(/(<pre id="[^>]*>)(<a .*?<\/a>)/g, '$1$2 ');

describe('nothing is lost', () => {
  it.each([
    ['first', 900],
    ['bold', 600],
    ['latest', 1400],
    ['grammar', 900],
    ['draft', 300],
  ] as const)('of the words of the page, in order: %s', (name, least) => {
    const words = documentWords(DOCUMENTS[name].sections);
    expect(words).toEqual(pageWords(asPrinted(PAGES[name]), LEFT_OUT[name]));
    expect(words.length).toBeGreaterThan(least);
  });

  it.each(Object.keys(PAGES) as Page[])('of the ids that can be cited: %s', (name) => {
    const hasSwitches = name === 'latest' || name === 'bold';
    const leftOut = hasSwitches ? [...LEFT_OUT[name], SWITCHES] : LEFT_OUT[name];
    // The old name of a section stands in an `a`.
    const names = name === 'latest' ? ['sec-Path'] : [];
    const ids = documentIds(DOCUMENTS[name].sections);
    expect(ids).toEqual([...pageIds(PAGES[name], leftOut), ...names].sort());
    expect(ids.length).toBeGreaterThan(5);
  });

  it('but the menu, which would have every heading again', () => {
    expect(PAGES.latest).toContain('id="_sidebar_1"><a href="#sec-Overview">');
    expect(PAGES.latest).toContain('&#x2630;');
    expect(PAGES.bold).toContain('aria-hidden>&#x2630;</label>');
    for (const { sections } of [DOCUMENTS.latest, DOCUMENTS.bold]) {
      const text = JSON.stringify(sections);
      expect(text.split('1 Overview')).toHaveLength(2);
      expect(text).not.toContain('☰');
      expect(text).not.toContain('Written in');
    }
  });
});
