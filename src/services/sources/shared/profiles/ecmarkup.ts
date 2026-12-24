/**
 * @fileoverview The markup of Ecma's ECMAScript specifications: that of Ecmarkup, which has made them since 2016, and the hand-written pages of the editions before it.
 * @module src/services/sources/shared/profiles/ecmarkup
 */

import type { BlockKind } from '../../../../domain/model.js';
import {
  type HeadingMeaning,
  headingSlug,
  type ListStyle,
  type Meaning,
  type Profile,
} from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';
import { sectionRole } from '../section-roles.js';

const SKIP: Meaning = { as: 'skip' };
const BLOCK: Meaning = { as: 'block' };
const INLINE: Meaning = { as: 'inline' };
const SPACED: Meaning = { as: 'spaced' };
const CAPTION: Meaning = { as: 'caption' };
const NUMBER: Meaning = { as: 'number' };
const SECTION: Meaning = { as: 'section' };
const NORMATIVE: Meaning = { as: 'section', informative: false };
const INFORMATIVE: Meaning = { as: 'section', informative: true };
const ALGORITHM: Meaning = { as: 'block', algorithm: true };
const NOTE: Meaning = { as: 'block', note: true, informative: true };
/** Edition 5.1 gives the list of its bibliography the class of an algorithm. */
const REFERENCE: Meaning = { as: 'li', algorithm: false };
const NOTE_CODE: Meaning = { as: 'pre', informative: true };
const EXAMPLE: Meaning = { as: 'block', informative: true, label: 'example' };
const GRAMMAR: Meaning = { as: 'pre', isFolded: true };
const PRODUCTION: Meaning = { as: 'line', indent: 0 };
const ALTERNATIVE: Meaning = { as: 'line', indent: 4 };

/** Menus, search, and the panes that open over the text. */
const PAGE_CONTROLS: ReadonlySet<string> = new Set([
  'menu',
  'menu-spacer',
  'menu-toggle',
  'references-pane-container',
  'shortcuts-help',
]);

const STYLES: readonly ListStyle[] = ['1', 'a', 'i'];
/** The style sheet names two rounds of the styles, and everything deeper is numbered as the last. */
const STEPS = [...STYLES, ...STYLES].map(
  (style): Meaning => ({ as: 'ol', algorithm: true, style }),
);
const stepsAt = (depth: number) => STEPS[Math.min(depth, STEPS.length - 1)];

/** Steps that replace some of another algorithm are numbered as those they replace. */
const NESTED: ReadonlyMap<string, number> = new Map([
  ['nested-once', 1],
  ['nested-twice', 2],
  ['nested-thrice', 3],
  ['nested-four-times', 4],
  ['nested-lots', 5],
]);

/** A list of steps, numbered by how deep it is in its algorithm. Undefined for any other list. */
function stepsOf(list: HtmlElement): Meaning | undefined {
  let depth = 0;
  let element: HtmlElement | undefined = list;
  for (; element !== undefined; element = element.parent) {
    if (element.tag === 'emu-alg') return stepsAt(depth);
    if (element.tag !== 'ol') continue;
    // The editions before Ecmarkup name the outermost list of an algorithm `proc` and those in it `block`.
    const isAround = element !== list;
    if (isAround) depth++;
    if (element.has('proc')) return stepsAt(depth);
    for (const [name, levels] of NESTED) if (element.has(name)) depth += levels;
  }
  return undefined;
}

const isGrammar = ({ tag }: HtmlElement) => tag === 'emu-grammar' || tag === 'emu-production';
const HOLDS_TEXT: ReadonlySet<string> = new Set(['p', 'li', 'td', 'th', 'dt', 'dd', 'h1', 'h2']);

/** Productions stand alone, or in a sentence as in "The production X : Y is evaluated as follows". */
function grammarMeaning(element: HtmlElement, open: BlockKind | undefined): Meaning {
  if (element.closest(isGrammar)) return open === 'code' ? PRODUCTION : INLINE;
  if (element.has('inline') || open !== undefined) return INLINE;
  const isDefinition = element.attributes.has('type') && element.tag === 'emu-grammar';
  return !isDefinition && element.parent && HOLDS_TEXT.has(element.parent.tag) ? INLINE : GRAMMAR;
}

/** An annex is information only unless it says that it is normative. One inside another is as that one. */
function annexMeaning(annex: HtmlElement): Meaning {
  if (annex.closest(({ tag }) => tag === 'emu-annex')) return SECTION;
  return annex.attributes.has('normative') ? NORMATIVE : INFORMATIVE;
}

function divMeaning(div: HtmlElement): Meaning | undefined {
  if (div.id !== undefined && PAGE_CONTROLS.has(div.id)) return SKIP;
  if (!div.attributes.has('class')) return undefined;
  if (div.has('toolbox-container') || div.has('toolbox')) return SKIP;
  if (div.has('note')) return NOTE;
  // "Normative Optional", before the clause or the step it is said of.
  if (div.has('attributes-tag')) return CAPTION;
  // The grammar of the editions before Ecmarkup.
  if (div.has('gp')) return GRAMMAR;
  if (div.has('lhs')) return PRODUCTION;
  return div.has('rhs') ? ALTERNATIVE : undefined;
}

function spanMeaning(span: HtmlElement): Meaning | undefined {
  const { attributes } = span;
  if (attributes.has('class')) {
    if (span.has('secnum')) return NUMBER;
    // Editions print the number of a step in its text, and links to a heading beside it.
    return span.has('list-marker') || span.has('utils') ? SKIP : undefined;
  }
  // The sign of a power, for those who copy the text. The reader writes it, since drafts don't have it.
  return attributes.get('aria-hidden') === 'true' ? SKIP : undefined;
}

function meaningOf(element: HtmlElement, open: BlockKind | undefined): Meaning | undefined {
  switch (element.tag) {
    case 'span':
      return spanMeaning(element);
    case 'ol':
      return stepsOf(element);
    case 'li':
      return element.has('bibliography-entry') ? REFERENCE : undefined;
    case 'div':
      return divMeaning(element);
    case 'emu-rhs':
      return ALTERNATIVE;
    case 'emu-geq':
      return element.parent?.tag === 'emu-production' ? SPACED : undefined;
    case 'emu-grammar':
    case 'emu-production':
      return grammarMeaning(element, open);
    case 'emu-alg':
      return ALGORITHM;
    case 'emu-clause':
    case 'emu-intro':
      return SECTION;
    case 'emu-annex':
      return annexMeaning(element);
    case 'emu-note':
      return NOTE;
    case 'emu-example':
      return EXAMPLE;
    case 'emu-figure':
    case 'emu-import':
    case 'emu-table':
      return BLOCK;
    case 'emu-eqn':
      return element.has('inline') ? INLINE : BLOCK;
    case 'p':
      return /^Note/.test(element.attributes.get('class') ?? '') ? NOTE : undefined;
    case 'pre':
      return /^Note/.test(element.attributes.get('class') ?? '') ? NOTE_CODE : undefined;
    default:
      // The symbols of a production. The seventh and eighth editions leave the space between them to a style sheet.
      return element.parent?.tag === 'emu-rhs' ? SPACED : undefined;
  }
}

/** `ECMA-262, 17th edition, June 2026`, `6th Edition / June 2015`, `Standard ECMA-262`, `Draft ECMA-402 / December 23, 2026`. */
const EDITION_LINE = /^(?:(?:standard|draft) )?ecma-\d+\b|\bedition \/ /i;

/** A heading outside every clause: the title page, the notes to contributors, and the contents. */
function frontHeading(
  anchor: string | undefined,
  heading: string,
  documentTitle: string | undefined,
): HeadingMeaning {
  if (documentTitle === undefined && /\bspecification\b/i.test(heading)) return { as: 'title' };
  if (EDITION_LINE.test(heading)) return { as: 'paragraph' };
  const role = sectionRole(heading) ?? 'boilerplate';
  return { as: 'section', id: anchor ?? headingSlug(heading), anchor, role };
}

export const ecmarkup: Profile = {
  numbersAreMarked: true,
  listStyles: STYLES,
  power: '**',
  element: meaningOf,
  heading({ container, documentTitle, element, heading, ids, number, repeated }) {
    // "Syntax", above the grammar of a clause.
    if (repeated) return { as: 'paragraph' };
    if (container === undefined) return frontHeading(element.id, heading, documentTitle);
    const anchor = container.id ?? ids[0];
    // The editions before Ecmarkup print it between the number and the words.
    const words = heading.replace(/^\((?:informative|normative)\) /, '');
    return {
      as: 'section',
      id: anchor ?? number ?? headingSlug(words),
      anchor,
      heading: words,
      // "Changes to FunctionDeclarationInstantiation", in Annex B, are steps that web browsers follow.
      ...(/^changes to /i.test(words) && { role: 'body' }),
    };
  },
};
