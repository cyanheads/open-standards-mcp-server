/**
 * @fileoverview The markup of Spec Markdown, the tool that makes the GraphQL specification, in every form it has had since 2015.
 * @module src/services/sources/shared/profiles/spec-md
 */

import type { BlockKind } from '../../../../domain/model.js';
import { headingSlug, type Meaning, type Profile } from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';

const SKIP: Meaning = { as: 'skip' };
const BLOCK: Meaning = { as: 'block' };
const INLINE: Meaning = { as: 'inline' };
const SPACED: Meaning = { as: 'spaced' };
const SECTION: Meaning = { as: 'section' };
const NUMBER: Meaning = { as: 'number' };
const CONTENTS_NUMBER: Meaning = { as: 'inline', after: ' ' };
const CAPTION: Meaning = { as: 'caption' };
const CONTENTS: Meaning = { as: 'heading', level: 1 };
const SUBHEADING: Meaning = { as: 'heading', level: 6 };
const ALGORITHM: Meaning = { as: 'block', algorithm: true };
const NOTE: Meaning = { as: 'block', note: true, informative: true };
const GRAMMAR: Meaning = { as: 'pre', isFolded: true };
const ALTERNATIVE: Meaning = { as: 'line', indent: 4 };
const ONE_OF: Meaning = { as: 'spaced', before: 'one of' };
const UNNUMBERED: Meaning = { as: 'ul' };
const DECIMAL: Meaning = { as: 'ol', style: '1' };

const isGrammar = (element: HtmlElement) => element.has('spec-production');
const isAlgorithm = (element: HtmlElement) =>
  element.has('spec-algo') || element.has('spec-semantic');

/** The contents and the index print no numbers before their items. The contents have the number of a section in the item. */
const isDirectory = (element: HtmlElement) => element.has('spec-toc') || element.has('spec-index');

/** The menu. The first release has its contents in a box of the last class, without a heading that would keep them out of the section above. */
const LEFT_OUT: readonly string[] = ['spec-sidebar', 'spec-sidebar-button', 'spec-toc'];

function divMeaning(div: HtmlElement): Meaning | undefined {
  if (!div.attributes.has('class')) return undefined;
  if (LEFT_OUT.some((name) => div.has(name))) return SKIP;
  if (div.has('title')) return div.parent?.tag === 'nav' ? CONTENTS : undefined;
  if (div.has('spec-note')) return NOTE;
  if (isGrammar(div)) return GRAMMAR;
  if (isAlgorithm(div)) return ALGORITHM;
  // The steps of a semantic stand under the one alternative they are for, on the line of its name.
  if (div.has('spec-rhs')) return div.parent && isGrammar(div.parent) ? ALTERNATIVE : SPACED;
  if (div.has('spec-oneof')) return ONE_OF;
  return div.has('spec-oneof-grid') ? INLINE : undefined;
}

/** The colon after the name that a production, a semantic, or an algorithm begins with. A lexical production has two. */
const NAME: Meaning = { as: 'inline', after: ' :' };
const LEXICAL_NAME: Meaning = { as: 'inline', after: ' ::' };
const REGULAR_NAME: Meaning = { as: 'inline', after: ' :::' };

/** What follows a symbol, by class. The words and brackets that say what it does are only in the style sheet: without them "a character but not a quote" reads as a character and a quote. */
const NOTATION: readonly (readonly [name: string, meaning: Meaning])[] = [
  ['spec-params', { as: 'inline', before: '[', between: ', ', after: ']' }],
  ['spec-quantifiers', { as: 'spaced', between: ', ' }],
  // The first release's quantifiers.
  ['spec-mod', SPACED],
  ['spec-butnot', { as: 'spaced', before: 'but not ', between: ' or ' }],
];
const CONDITIONAL_PARAM: Meaning = { as: 'inline', before: '?' };
const NEGATED_PARAM: Meaning = { as: 'inline', before: '!' };
const CONDITION: Meaning = { as: 'spaced', before: '[if ', after: ']' };
const NOT_CONDITION: Meaning = { as: 'spaced', before: '[if not ', after: ']' };

const lookahead = (sign: string, open = '', close = ''): Meaning => ({
  as: 'spaced',
  before: `[lookahead ${sign} ${open}`,
  between: ', ',
  after: `${close}]`,
});
/** What may follow, or may not: one symbol, a set that is spelled out, or the set a symbol stands for. */
const LOOKAHEAD = {
  is: { one: lookahead('='), set: lookahead('∈', '{ ', ' }'), ntset: lookahead('∈') },
  not: { one: lookahead('≠'), set: lookahead('∉', '{ ', ' }'), ntset: lookahead('∉') },
};

function nameMeaning({ parent }: HtmlElement): Meaning {
  if (parent?.has('d2')) return LEXICAL_NAME;
  return parent?.has('d3') ? REGULAR_NAME : NAME;
}

/** The space between symbols is only in the style sheet too. */
function spanMeaning(span: HtmlElement): Meaning | undefined {
  const { parent } = span;
  if (span.has('spec-secid') || span.has('spec-secnum')) {
    return parent?.tag === 'a' ? CONTENTS_NUMBER : NUMBER;
  }
  if (!span.attributes.get('class')?.startsWith('spec-')) return undefined;
  if (span.has('spec-nt') && (parent?.has('spec-production') || parent?.has('spec-semantic'))) {
    return nameMeaning(span);
  }
  if (span.has('spec-call') && parent?.has('spec-algo')) return NAME;
  if (span.has('spec-lookahead')) {
    const sign = span.has('not') ? LOOKAHEAD.not : LOOKAHEAD.is;
    if (span.has('ntset')) return sign.ntset;
    return span.has('set') ? sign.set : sign.one;
  }
  if (span.has('spec-condition')) return span.has('not') ? NOT_CONDITION : CONDITION;
  if (span.has('conditional')) return CONDITIONAL_PARAM;
  if (span.has('negated')) return NEGATED_PARAM;
  const notation = NOTATION.find(([name]) => span.has(name))?.[1];
  return notation ?? (parent?.has('spec-rhs') ? SPACED : undefined);
}

/** "Example № 3", "Counter Example № 28", and "Note" are links to the box they stand in. The kind of a note's block says "Note" already, and a cited note must not come back as that word alone. */
function labelMeaning({ attributes, parent }: HtmlElement): Meaning | undefined {
  if (parent?.id === undefined || attributes.get('href') !== `#${parent.id}`) return undefined;
  if (parent.tag === 'pre') return CAPTION;
  return parent.has('spec-note') ? SKIP : undefined;
}

function preMeaning(pre: HtmlElement): Meaning | undefined {
  const language = pre.attributes.get('data-language');
  const named = language ? { language } : {};
  if (pre.has('spec-counter-example')) {
    return { as: 'pre', informative: true, label: 'counter-example', ...named };
  }
  if (pre.has('spec-example')) return { as: 'pre', informative: true, label: 'example', ...named };
  return language ? { as: 'pre', language } : undefined;
}

function meaningOf(element: HtmlElement, open: BlockKind | undefined): Meaning | undefined {
  switch (element.tag) {
    // Until 2018 a heading without a number is a paragraph in bold: "Semantics", "Copyright notice".
    case 'strong':
      return open === undefined && element.parent?.tag === 'p' ? SUBHEADING : undefined;
    case 'span':
      return spanMeaning(element);
    case 'a':
      return labelMeaning(element);
    case 'div':
      return divMeaning(element);
    // The line that names the tool, and the buttons of the menu.
    case 'footer':
    case 'label':
      return SKIP;
    case 'nav':
      return SECTION;
    // The title page. Until 2018 it has no heading but the title.
    case 'section':
      return element.id === 'intro' ? BLOCK : undefined;
    case 'ol':
      if (element.closest(isAlgorithm)) return undefined;
      return element.closest(isDirectory) ? UNNUMBERED : DECIMAL;
    case 'pre':
      return preMeaning(element);
    // "One of" several symbols, laid out as a table.
    case 'table': {
      const grammar = element.closest(isGrammar);
      // The first release says so on the production.
      return grammar?.has('oneof') ? ONE_OF : grammar && INLINE;
    }
    case 'tbody':
      return element.closest(isGrammar) ? INLINE : undefined;
    case 'tr':
      return element.closest(isGrammar) ? ALTERNATIVE : undefined;
    case 'td':
      return element.closest(isGrammar) ? SPACED : undefined;
    default:
      return undefined;
  }
}

export const specMd: Profile = {
  numbersAreMarked: true,
  // The steps of an algorithm. Any other list says `1`.
  listStyles: ['1', 'a', 'i'],
  element: meaningOf,
  heading({ container, documentTitle, heading, ids }) {
    if (documentTitle === undefined && container === undefined) return { as: 'title' };
    const anchor = container?.id ?? ids[0];
    return { as: 'section', id: anchor ?? headingSlug(heading), anchor };
  },
};

/** Whether Spec Markdown made a page. It names itself in a comment, and only since 2018. */
export const isSpecMd = (html: string): boolean => /class="spec-sec(?:id|num)"/.test(html);
