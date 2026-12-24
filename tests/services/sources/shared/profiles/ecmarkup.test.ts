/**
 * @fileoverview Pages of ECMA-262 and ECMA-402, made by Ecmarkup or written by hand before it: excerpts of six editions and of the drafts, against values written by hand from the pages.
 * @module tests/services/sources/shared/profiles/ecmarkup
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedSection } from '../../../../../src/domain/model.js';
import { readHtml } from '../../../../../src/services/sources/shared/html-reader.js';
import { ecmarkup } from '../../../../../src/services/sources/shared/profiles/ecmarkup.js';
import { fixtureText } from '../../../../helpers/fixtures.js';
import {
  documentIds,
  documentWords,
  firstWords,
  pageIds,
  pageWords,
  wordsAt,
} from '../../../../helpers/page-words.js';

const URL = 'https://262.ecma-international.org/17.0/';
const read = (html: string) => readHtml([{ html, url: URL }], ecmarkup);

const PAGES = [
  '262-5.1',
  '262-6',
  '262-7',
  '262-16',
  '262-17',
  '402-13',
  '262-draft/indexed-collections',
  '262-draft/numbers-and-dates',
  '262-draft/additional-ecmascript-features-for-web-browsers',
  '262-draft/copyright-and-software-license',
] as const;
type Page = (typeof PAGES)[number];
const pageOf = (page: Page) => fixtureText(`ecma/${page}.html`);
const sectionsOf = (page: Page) => read(pageOf(page)).sections;

function section(page: Page, id: string): ParsedSection {
  const found = sectionsOf(page).find((each) => each.id === id);
  if (found === undefined) throw new Error(`${page} has no section ${id}.`);
  return found;
}
const blocksOf = (page: Page, id: string) => section(page, id).blocks;
const textsOf = (page: Page, id: string) => blocksOf(page, id).map(({ text }) => text);
const codeOf = (page: Page, id: string) =>
  blocksOf(page, id)
    .filter(({ kind }) => kind === 'code')
    .map(({ text }) => text.split('\n').filter((line) => line !== ''));

const outline = (sections: readonly ParsedSection[]) =>
  sections.map(({ anchor, heading, informative, level, number, parent, role }) => [
    anchor,
    number,
    heading,
    level,
    parent,
    role,
    informative,
  ]);

/** A step: its number, how deep it is, and its first words. */
const steps = (blocks: readonly Block[]) =>
  blocks
    .filter(({ algorithm }) => algorithm)
    .map(({ depth, marker, text }) => [marker, depth, text.split(' ').slice(0, 4).join(' ')]);

const none = undefined;

describe('the 17th edition of ECMA-262', () => {
  it('has these sections, with the anchors and the numbers of its clauses', () => {
    const { sections, title } = read(pageOf('262-17'));
    expect(title).toBe('ECMAScript® 2026 Language Specification');
    const rows = outline(sections);
    expect(rows.slice(0, 9)).toEqual([
      [none, none, title, 1, none, 'front', false],
      [none, none, 'About this Specification', 1, none, 'boilerplate', false],
      [none, none, 'Contributing to this Specification', 1, none, 'boilerplate', false],
      ['sec-intro', none, 'Introduction', 1, none, 'body', false],
      ['sec-conformance', '2', 'Conformance', 1, none, 'body', false],
      [
        'sec-conformance-normative-optional',
        '2.1',
        'Example Normative Optional Clause Heading',
        2,
        'sec-conformance',
        'body',
        false,
      ],
      [
        'sec-conformance-legacy',
        '2.2',
        'Example Legacy Clause Heading',
        2,
        'sec-conformance',
        'body',
        false,
      ],
      [
        'sec-conformance-legacy-normative-optional',
        '2.3',
        'Example Legacy Normative Optional Clause Heading',
        2,
        'sec-conformance',
        'body',
        false,
      ],
      ['sec-notational-conventions', '5', 'Notational Conventions', 1, none, 'body', false],
    ]);
    const annexB = 'sec-additional-ecmascript-features-for-web-browsers';
    expect(rows.slice(-8)).toEqual([
      // An annex is information unless it says that it is normative, and one inside another is as that one.
      ['sec-grammar-summary', 'A', 'Grammar Summary', 1, none, 'body', true],
      ['sec-lexical-grammar', 'A.1', 'Lexical Grammar', 2, 'sec-grammar-summary', 'body', true],
      [annexB, 'B', 'Additional ECMAScript Features for Web Browsers', 1, none, 'body', false],
      ['sec-additional-syntax', 'B.1', 'Additional Syntax', 2, annexB, 'body', false],
      [
        'sec-html-like-comments',
        'B.1.1',
        'HTML-like Comments',
        3,
        'sec-additional-syntax',
        'body',
        false,
      ],
      ['sec-bibliography', none, 'Bibliography', 1, none, 'references', true],
      ['sec-colophon', none, 'Colophon', 1, none, 'boilerplate', true],
      [
        'sec-copyright-and-software-license',
        none,
        'Copyright & Software License',
        1,
        none,
        'boilerplate',
        true,
      ],
    ]);
  });

  it('has the mark above a heading as the first words of its clause, whose address stays its own', () => {
    expect(section('262-17', 'sec-conformance-normative-optional')).toMatchObject({
      ids: ['sec-conformance-normative-optional', 'sec-conformance.normative-optional'],
      blocks: [
        { kind: 'paragraph', text: 'Normative Optional' },
        { kind: 'paragraph', text: 'Example clause contents.' },
      ],
    });
    expect(textsOf('262-17', 'sec-conformance-legacy')[0]).toBe('Legacy');
    expect(textsOf('262-17', 'sec-conformance-legacy-normative-optional')[0]).toBe(
      'Normative Optional, Legacy',
    );
  });

  it('has text that stands after a subclause in the clause around it', () => {
    const last = blocksOf('262-17', 'sec-conformance').at(-1);
    expect(last?.text).toMatch(
      /^A conforming implementation of ECMAScript must implement Legacy subclauses/,
    );
    expect(last?.defines).toEqual([{ term: 'Legacy' }]);
  });

  it('has the mark on a step before the step, which keeps its number', () => {
    expect(blocksOf('262-17', 'sec-toboolean').slice(1)).toEqual([
      {
        kind: 'list_item',
        text: 'If argument is a Boolean, return argument.',
        marker: '1.',
        algorithm: true,
        depth: 1,
      },
      {
        kind: 'list_item',
        text: 'If argument is one of undefined, null, +0𝔽, -0𝔽, NaN, 0ℤ, or the empty String, return false.',
        marker: '2.',
        algorithm: true,
        depth: 1,
      },
      {
        kind: 'paragraph',
        text: 'Normative Optional',
        depth: 1,
        anchor: 'step-to-boolean-web-compat-insertion-point',
        ids: ['step-to-boolean-web-compat-insertion-point'],
      },
      {
        kind: 'list_item',
        text: 'If the host is a web browser or otherwise supports The [[IsHTMLDDA]] Internal Slot, then',
        marker: '3.',
        algorithm: true,
        depth: 1,
      },
      {
        kind: 'list_item',
        text: 'If argument is an Object and argument has an [[IsHTMLDDA]] internal slot, return false.',
        marker: 'a.',
        algorithm: true,
        depth: 2,
      },
      { kind: 'list_item', text: 'Return true.', marker: '4.', algorithm: true, depth: 1 },
    ]);
  });

  it('writes a power with the sign that the page hides, and brackets where it has them', () => {
    const texts = textsOf('262-17', 'sec-number.prototype.toexponential');
    expect(texts.find((text) => text.startsWith('Let e and n be'))).toBe(
      'Let e and n be integers such that 10**f ≤ n < 10**(f + 1) and for which n × 10**(e - f) - x is as close to zero as possible. If there are two such sets of e and n, pick the e and n for which n × 10**(e - f) is larger.',
    );
    // A word raised over a number is its exponent too.
    expect(texts.at(-1)).toContain('10**ff ≤ n < 10**(ff + 1), 𝔽(n × 10**(e - ff)) is 𝔽(x)');
    expect(textsOf('262-17', 'sec-number.max_value')[0]).toMatch(
      / approximately 1\.7976931348623157 × 10\*\*308\.$/,
    );
  });

  it('numbers a step in a note as the one it replaces', () => {
    expect(blocksOf('262-17', 'sec-number.prototype.toexponential').at(-1)).toMatchObject({
      kind: 'list_item',
      marker: 'i.',
      depth: 1,
      algorithm: true,
      informative: true,
    });
  });

  it('has a grammar as code, with a line for each right-hand side and a space between symbols', () => {
    expect(codeOf('262-17', 'sec-one-of')).toEqual([
      ['NonZeroDigit :: one of', '    1 2 3 4 5 6 7 8 9'],
      ['NonZeroDigit ::', '    1', '    2'],
    ]);
    expect(codeOf('262-17', 'sec-lookahead-restrictions')).toEqual([
      [
        'LookaheadExample ::',
        '    n [lookahead ∉ { 1, 3, 5, 7, 9 }] DecimalDigits',
        '    DecimalDigit [lookahead ∉ DecimalDigit]',
      ],
    ]);
    expect(codeOf('262-17', 'sec-but-not')).toEqual([
      ['Identifier ::', '    IdentifierName but not ReservedWord'],
    ]);
    expect(codeOf('262-17', 'sec-lexical-grammar')[0]).toEqual([
      'SourceCharacter ::',
      '    any Unicode code point',
    ]);
  });

  it('has "Syntax" as a line, and a grammar with its parameters and the ids of its alternatives', () => {
    expect(blocksOf('262-17', 'sec-return-statement').slice(0, 3)).toEqual([
      { kind: 'paragraph', text: 'Syntax' },
      {
        kind: 'code',
        text: 'ReturnStatement[Yield, Await] :\n    return ;\n    return [no LineTerminator here] Expression[+In, ?Yield, ?Await] ;',
        anchor: 'prod-ReturnStatement',
        ids: ['prod-ReturnStatement', 'prod-zZYaGxQ8', 'prod-TbDZIC37'],
      },
      { kind: 'note', text: 'Note', informative: true },
    ]);
  });

  it('has an empty cell where a span covers one, and the caption as a line before the table', () => {
    const [, caption, table] = blocksOf('262-17', 'sec-numeric-types');
    expect(caption).toEqual({
      kind: 'paragraph',
      text: 'Table 2: Numeric Type Operations',
      anchor: 'table-numeric-type-ops',
      ids: ['table-numeric-type-ops'],
    });
    expect(table?.headerRows).toBe(1);
    expect(table?.text.split('\n').map((row) => row.split('\t'))).toEqual([
      ['Operation', 'Example source', 'Invoked by the Evaluation semantics of ...', 'Result'],
      ['Number::unaryMinus', '-x', 'Unary - Operator', 'Number'],
      ['BigInt::unaryMinus', '', '', 'BigInt'],
    ]);
  });

  it('has each equation as a line with its address', () => {
    expect(blocksOf('262-17', 'sec-time-related-constants').slice(1, 3)).toEqual([
      {
        kind: 'paragraph',
        text: 'HoursPerDay = 24',
        anchor: 'eqn-HoursPerDay',
        ids: ['eqn-HoursPerDay'],
      },
      {
        kind: 'paragraph',
        text: 'MinutesPerHour = 60',
        anchor: 'eqn-MinutesPerHour',
        ids: ['eqn-MinutesPerHour'],
      },
    ]);
  });
});

/** The numbers that a page prints in its steps, in order. */
const printedNumbers = (html: string) =>
  [...html.matchAll(/class="list-marker">\s*([^<]*?)\s*</g)].map(([, number]) => number);

it.each<[Page, number]>([
  ['262-17', 48],
  ['262-16', 10],
  ['402-13', 51],
])('the steps of %s are numbered as the page prints them', (page, count) => {
  const printed = printedNumbers(pageOf(page));
  expect(printed).toHaveLength(count);
  const read = sectionsOf(page).flatMap(({ blocks }) => blocks.filter(({ marker }) => marker));
  expect(read.filter(({ algorithm }) => algorithm).map(({ marker }) => marker)).toEqual(printed);
});

describe('steps', () => {
  it('that replace others start where those stand', () => {
    expect(
      steps(blocksOf('262-16', 'sec-web-compat-blockdeclarationinstantiation')).map(
        ([marker, depth]) => [marker, depth],
      ),
    ).toEqual([
      ['1.', 1],
      ['a.', 2],
      ['iii.', 1],
      ['1.', 2],
      ['a.', 3],
      ['2.', 2],
      ['a.', 3],
      ['b.', 3],
    ]);
    expect(steps(blocksOf('262-16', 'sec-variablestatements-in-catch-blocks'))).toEqual([
      ['i.', 1, 'If thisEnv is not'],
      ['i.', 1, 'If thisEnv is not'],
    ]);
  });

  it('are numbered by their depth where the page prints no number, and past six levels as the last', () => {
    const all = steps(blocksOf('262-7', 'sec-web-compat-evaldeclarationinstantiation'));
    expect(all.slice(0, 5)).toEqual([
      ['1.', 1, 'If strict is false,'],
      ['a.', 2, 'Let declaredFunctionOrVarNames be a'],
      ['b.', 2, 'Append to declaredFunctionOrVarNames the'],
      ['c.', 2, 'Append to declaredFunctionOrVarNames the'],
      ['d.', 2, 'For each FunctionDeclaration f'],
    ]);
    const at = all.findIndex(
      ([, , text]) => text === 'Perform ! varEnvRec.CreateMutableBinding(F, true).',
    );
    expect(at).toBeGreaterThan(0);
    expect(all.slice(at - 5, at + 3)).toEqual([
      ['i.', 6, 'If varEnvRec is a'],
      ['i.', 7, 'Perform ? varEnvRec.CreateGlobalFunctionBinding(F, undefined,'],
      ['ii.', 6, 'Else,'],
      ['i.', 7, 'Let bindingExists be varEnvRec.HasBinding(F).'],
      ['ii.', 7, 'If bindingExists is false,'],
      ['i.', 8, 'Perform ! varEnvRec.CreateMutableBinding(F, true).'],
      ['ii.', 8, 'Perform ! varEnvRec.InitializeBinding(F, undefined).'],
      ['iii.', 6, 'Append F to declaredFunctionOrVarNames.'],
    ]);
  });
});

describe('the editions before Ecmarkup', () => {
  it('have an annex under its name, and what the page prints before the name as its mark', () => {
    const rows = outline(sectionsOf('262-6')).filter(([, number]) => /^[A-Z]/.test(`${number}`));
    const annexB = 'sec-additional-ecmascript-features-for-web-browsers';
    const strict = 'sec-strict-mode-of-ecmascript';
    expect(rows).toEqual(
      [
        ['sec-grammar-summary', 'A', 'Grammar Summary', 1, none, 'body', true],
        ['sec-lexical-grammar', 'A.1', 'Lexical Grammar', 2, 'sec-grammar-summary', 'body', true],
        [annexB, 'B', 'Additional ECMAScript Features for Web Browsers', 1, none, 'body', false],
        ['sec-additional-syntax', 'B.1', 'Additional Syntax', 2, annexB, 'body', false],
        [
          'sec-additional-syntax-numeric-literals',
          'B.1.1',
          'Numeric Literals',
          3,
          'sec-additional-syntax',
          'body',
          false,
        ],
        [strict, 'C', 'The Strict Mode of ECMAScript', 1, none, 'body', true],
      ].filter(([, number]) => number !== none),
    );
    expect(outline(sectionsOf('262-5.1')).filter(([anchor]) => anchor === 'sec-C')).toEqual([
      ['sec-C', 'C', 'The Strict Mode of ECMAScript', 1, none, 'body', true],
    ]);
  });

  it('have the lines of the title page as text, and a section without an id under its words', () => {
    const { sections, title } = read(pageOf('262-6'));
    expect(title).toBe('ECMAScript® 2015 Language Specification');
    expect(sections[0]?.blocks.slice(0, 2).map(({ text }) => text)).toEqual([
      'Standard ECMA-262',
      '6th Edition / June 2015',
    ]);
    const introduction = section('262-6', 'introduction');
    expect(introduction.anchor).toBeUndefined();
    expect(introduction.url).toBe(URL);
    expect(section('262-6', 'contents').role).toBe('toc');
    // A list in a list has letters, and one in that has Roman numbers.
    expect(
      blocksOf('262-6', 'contents')
        .slice(4, 9)
        .map(({ depth, marker }) => [marker, depth]),
    ).toEqual([
      ['5.', 1],
      ['a.', 2],
      ['b.', 2],
      ['i.', 3],
      ['ii.', 3],
    ]);
  });

  it('number the steps of `proc` and of the `block` lists in it to five levels', () => {
    const all = steps(blocksOf('262-6', 'sec-setintegritylevel'));
    expect(all).toHaveLength(23);
    expect(all.slice(7, 20).map(([marker, depth]) => [marker, depth])).toEqual([
      ['8.', 1],
      ['a.', 2],
      ['i.', 3],
      ['ii.', 3],
      ['9.', 1],
      ['a.', 2],
      ['i.', 3],
      ['ii.', 3],
      ['iii.', 3],
      ['1.', 4],
      ['a.', 5],
      ['2.', 4],
      ['a.', 5],
    ]);
    // A `proc` in a step starts again from decimal numbers.
    expect(
      steps(blocksOf('262-6', 'sec-disjunction')).map(([marker, depth]) => [marker, depth]),
    ).toEqual([
      ['1.', 1],
      ['2.', 1],
      ['3.', 1],
      ['1.', 2],
      ['2.', 2],
      ['3.', 2],
    ]);
  });

  it('have a grammar as lines, or as one line in front of its steps', () => {
    expect(codeOf('262-6', 'sec-return-statement')).toEqual([
      [
        'ReturnStatement[Yield] :',
        '    return ;',
        '    return [no LineTerminator here] Expression[In, ?Yield] ;',
      ],
    ]);
    expect(codeOf('262-6', 'sec-return-statement-runtime-semantics-evaluation')).toEqual([
      ['ReturnStatement : return ;'],
      ['ReturnStatement : return Expression ;'],
    ]);
    expect(textsOf('262-6', 'sec-disjunction')[0]).toBe(
      'The production Disjunction :: Alternative | Disjunction evaluates as follows:',
    );
    expect(codeOf('262-6', 'sec-lexical-grammar')[0]).toEqual([
      'See 10.1',
      'SourceCharacter ::',
      '    any Unicode code point',
    ]);
  });

  it('have a note in whatever element it is, and the code of a note as beside the rules', () => {
    expect(blocksOf('262-6', 'sec-number.max_safe_integer').slice(0, 2)).toEqual([
      {
        kind: 'note',
        text: 'NOTE The value of Number.MAX_SAFE_INTEGER is the largest integer n such that n and n + 1 are both exactly representable as a Number value.',
        informative: true,
      },
      {
        kind: 'paragraph',
        text: 'The value of Number.MAX_SAFE_INTEGER is 9007199254740991 (2**53−1).',
      },
    ]);
    expect(
      blocksOf('262-5.1', 'sec-15.9.1.15').map(({ informative, kind, text }) => [
        kind,
        informative,
        text.split('\n')[0],
      ]),
    ).toEqual([
      ['note', true, 'This format includes date-only forms:'],
      ['code', true, 'YYYY'],
      [
        'paragraph',
        none,
        'It also includes “date-time” forms that consist of one of the above date-only forms immediately followed by one of the following time forms with an optional time zone offset appended:',
      ],
      ['code', none, 'THH:mm'],
    ]);
  });

  // The page uses the class `proc` for the look of the list.
  it('have the entries of the bibliography as a list, and not as steps', () => {
    const entries = blocksOf('262-5.1', 'bibliography');
    expect(entries.map(({ algorithm, kind, marker }) => [kind, marker, algorithm])).toEqual([
      ['list_item', '1.', none],
      ['list_item', '2.', none],
    ]);
  });
});

it('has steps that change another algorithm as rules, not as a list of changes', () => {
  const roles = (['262-7', '262-16'] as const).flatMap((page) =>
    sectionsOf(page)
      .filter(({ heading }) => heading.startsWith('Changes to '))
      .map(({ heading, number, role }) => [number, heading, role]),
  );
  expect(roles).toEqual([
    ['B.3.3.2', 'Changes to GlobalDeclarationInstantiation', 'body'],
    ['B.3.3.3', 'Changes to EvalDeclarationInstantiation', 'body'],
    ['B.3.2.6', 'Changes to BlockDeclarationInstantiation', 'body'],
  ]);
});

it('puts the space between symbols where the 7th edition leaves it to its style sheet', () => {
  expect(pageOf('262-7')).toContain('</emu-nt><emu-geq>:</emu-geq><emu-rhs');
  expect(codeOf('262-7', 'sec-return-statement')).toEqual([
    [
      'ReturnStatement[Yield] :',
      '    return ;',
      '    return [no LineTerminator here] Expression[In, ?Yield] ;',
    ],
  ]);
  expect(section('262-7', 'sec-return-statement').heading).toBe('The return Statement');
});

describe('ECMA-402', () => {
  it('has the note after a subclause in the clause around it', () => {
    const { blocks, ids } = section('402-13', 'sec-intl-collator-constructor');
    expect(ids).toEqual(['sec-intl-collator-constructor', 'sec-the-intl-collator-constructor']);
    expect(blocks.at(-1)).toMatchObject({ kind: 'note', informative: true });
    expect(blocks.at(-1)?.text).toMatch(/^The collation associated with the "search" value/);
    expect(blocksOf('402-13', 'sec-intl.collator')).toHaveLength(1);
  });

  it('has a term with its id', () => {
    expect(blocksOf('402-13', 'introduction')[1]).toMatchObject({
      anchor: 'icu',
      defines: [{ term: 'Internationalization Components for Unicode (ICU) library', id: 'icu' }],
    });
  });
});

describe('the draft', () => {
  it('has the same text as the edition for a power that it prints without a sign', () => {
    const id = 'sec-number.max_safe_integer';
    const isValue = (text: string) => text.startsWith('The value of');
    const draft = textsOf('262-draft/numbers-and-dates', id).find(isValue);
    expect(draft).toBe('The value of Number.MAX_SAFE_INTEGER is 9007199254740991𝔽 (𝔽(2**53 - 1)).');
    expect(textsOf('262-17', id).find(isValue)).toBe(draft);
  });

  it('is read without quotes around its attributes', () => {
    const collections = '262-draft/indexed-collections';
    expect(outline(sectionsOf(collections)).slice(-2)).toEqual([
      [
        'sec-array.prototype.flat',
        '23.1.3.13',
        'Array.prototype.flat ( [ depth ] )',
        4,
        'sec-properties-of-the-array-prototype-object',
        'body',
        false,
      ],
      [
        'sec-flattenintoarray',
        '23.1.3.13.1',
        'FlattenIntoArray ( target, source, sourceLength, start, depth [ , mapperFunc [ , thisArg ] ] )',
        5,
        'sec-array.prototype.flat',
        'body',
        false,
      ],
    ]);
    expect(steps(blocksOf(collections, 'sec-array.prototype.flat')).slice(2, 6)).toEqual([
      ['3.', 1, 'Let depthNumber be 1.'],
      ['4.', 1, 'If depth is not'],
      ['a.', 2, 'Set depthNumber to ?'],
      ['b.', 2, 'If depthNumber < 0,'],
    ]);
    const annex = '262-draft/additional-ecmascript-features-for-web-browsers';
    expect(sectionsOf(annex).map(({ informative, number }) => [number, informative])).toEqual([
      ['B', false],
      ['B.1', false],
      ['B.1.1', false],
    ]);
  });

  it('has a list that says how it counts as it says', () => {
    const items = blocksOf(
      '262-draft/copyright-and-software-license',
      'sec-copyright-and-software-license',
    ).filter(({ marker }) => marker);
    expect(items.map(({ algorithm, marker }) => [marker, algorithm])).toEqual([
      ['i.', none],
      ['ii.', none],
      ['iii.', none],
    ]);
  });
});

/** Elements of Ecmarkup that stand in a word, as in `<emu-xref>integer</emu-xref>s`. */
const IN_A_WORD = /<\/?emu-(?:const|not-ref|val|xref)\b[^>]*>/g;
/** What is printed above a heading, and is in the document below it. */
const MARK =
  /(<div class="attributes-tag">[\s\S]*?<\/div>)((?:<span[^>]*><\/span>)*\s*<h1>[\s\S]*?<\/h1>)/g;
/** Text that stands after a subclause, by the start of the clause before which the document has it. */
const AFTER: Partial<Record<Page, readonly [RegExp, string]>> = {
  '262-17': [
    /<p>A conforming implementation of ECMAScript must implement <dfn[\s\S]*?<\/p>/,
    '<emu-clause id="sec-conformance-normative-optional"',
  ],
  '402-13': [
    /<emu-note><span class="note">Note<\/span><div class="note-contents">\s*The collation[\s\S]*?<\/emu-note>/,
    '<emu-clause id="sec-intl.collator"',
  ],
};
function inReadingOrder(page: Page): string {
  const html = pageOf(page)
    .replace(IN_A_WORD, '')
    // The 7th edition leaves the space after a number to its style sheet.
    .replace(/(<span class="secnum">[^<]*<\/span>)(?=\S)/g, '$1 ')
    .replace(MARK, '$2$1');
  const [text, before] = AFTER[page] ?? [];
  if (text === undefined || before === undefined) return html;
  const [moved = ''] = text.exec(html) ?? [];
  if (moved === '' || !html.includes(before)) throw new Error(`${page} has changed.`);
  return html.replace(moved, '').replace(before, () => `${moved}${before}`);
}

const PAGE_TITLE = /<title>[\s\S]*?<\/title>/g;
const TITLE = /<h1 class="title">[\s\S]*?<\/h1>/g;
/** The two editions of a time when the title was the largest line. */
const OLD_TITLE = /<h1 style="[^"]*size[^"]*">[\s\S]*?<\/h1>/g;
const MENU =
  /(?:<div id="?menu-spacer"?[^>]*><\/div>)?<div id="?menu"?>[\s\S]*?<\/ol><\/div><\/div>/g;
/** The box that says which keys do what, and the menu's button. */
const HELP = /<div id="shortcuts-help">[\s\S]*?(?=<div id="menu-spacer")/g;
/** The panes at the end of a page. */
const PANES = /<div id="references-pane-container">[\s\S]*$/g;
const NUMBERS = /<span aria-hidden="true" class="list-marker">[^<]*<\/span>/g;
/** `Annex A (informative)`: a number is only the letter, and the mark is a field of the section. */
const ANNEX = [/Annex(?=(?:&nbsp;|\s)[A-Z])/g, /\((?:informative|normative)\)(?=<\/span>)/g];
/** What a document doesn't have of its page, on purpose. */
const LEFT_OUT: Readonly<Record<Page, readonly RegExp[]>> = {
  '262-5.1': [PAGE_TITLE, OLD_TITLE, ...ANNEX],
  '262-6': [OLD_TITLE, ...ANNEX],
  '262-7': [TITLE, MENU],
  '262-16': [TITLE, HELP, MENU, PANES, NUMBERS, ...ANNEX],
  '262-17': [TITLE, HELP, MENU, PANES, NUMBERS, ...ANNEX],
  '402-13': [TITLE, HELP, MENU, PANES, NUMBERS, ...ANNEX],
  '262-draft/indexed-collections': [PAGE_TITLE, MENU],
  '262-draft/numbers-and-dates': [PAGE_TITLE, MENU],
  '262-draft/additional-ecmascript-features-for-web-browsers': [PAGE_TITLE, MENU, ...ANNEX],
  '262-draft/copyright-and-software-license': [PAGE_TITLE, MENU],
};

describe.each(PAGES)('the page %s', (page) => {
  const html = inReadingOrder(page);
  const sections = sectionsOf(page);

  it('is read without losing, adding, or moving a word', () => {
    const words = pageWords(html, LEFT_OUT[page]);
    expect(words.length).toBeGreaterThan(100);
    expect(documentWords(sections)).toEqual(words);
  });

  it('is read without losing a fragment', () => {
    const menus = LEFT_OUT[page].filter((pattern) => [HELP, MENU, PANES].includes(pattern));
    const ids = pageIds(html, menus);
    expect(ids.length).toBeGreaterThan(0);
    expect(documentIds(sections)).toEqual(ids);
  });

  it('has the text of each section where its fragment lands', () => {
    const linked = sections.filter(({ anchor }) => anchor !== undefined);
    expect(linked.length).toBeGreaterThan(0);
    const shown = ANNEX.reduce((rest, pattern) => rest.replace(pattern, ''), html);
    for (const { anchor = '', heading, number = '', url } of linked) {
      expect(url).toBe(`${URL}#${encodeURI(anchor)}`);
      const printed = firstWords(`${number} ${heading}`);
      expect(wordsAt(shown, anchor, printed.length)).toEqual(printed);
    }
  });
});

describe('a clause', () => {
  const production = (name: string, symbol: string) =>
    `<emu-production name="${name}"><emu-nt>${name}</emu-nt> <emu-geq>:</emu-geq> <emu-rhs><emu-t>${symbol}</emu-t></emu-rhs></emu-production>`;
  const blocksIn = (html: string) =>
    read(`<emu-clause id="x"><h1><span class="secnum">1</span> X</h1>${html}</emu-clause>`)
      .sections[0]?.blocks;

  it.each<[string, string, Block[]]>([
    [
      'a grammar of several productions as one block',
      `<emu-grammar type="definition">${production('A', 'a')}\n${production('B', 'b')}</emu-grammar>`,
      [{ kind: 'code', text: 'A :\n    a\nB :\n    b' }],
    ],
    [
      'a production at the start of a sentence in it',
      `<p><emu-grammar>${production('A', 'a')}</emu-grammar> is evaluated.</p>`,
      [{ kind: 'paragraph', text: 'A : a is evaluated.' }],
    ],
    [
      'a production within the text of a note in it',
      `<emu-note><div class="note-contents">The production <emu-grammar>${production('A', 'a')}</emu-grammar> is.</div></emu-note>`,
      [{ kind: 'note', text: 'The production A : a is.', informative: true }],
    ],
    [
      'an example as beside the rules',
      '<emu-example><p>a</p></emu-example>',
      [{ kind: 'paragraph', text: 'a', informative: true, label: 'example' }],
    ],
  ])('has %s', (_, html, blocks) => {
    expect(blocksIn(html)).toEqual(blocks);
  });

  it('has only the number that is marked as one, and the address of its heading when it has none', () => {
    const [first] = read('<emu-clause><h1 id="y">404 Not Found</h1><p>a</p></emu-clause>').sections;
    expect(first).toMatchObject({ anchor: 'y', id: 'y', heading: '404 Not Found' });
    expect(first?.number).toBeUndefined();
  });
});

it('fails for a page without a heading of the document', () => {
  expect(() => read('<!doctype html><title>Error</title><p>Try again later.</p>')).toThrow(
    'without the document',
  );
});
