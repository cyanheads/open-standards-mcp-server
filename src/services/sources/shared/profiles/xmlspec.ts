/**
 * @fileoverview The markup of W3C's XML specifications and of the pages W3C's editors wrote by hand before about 2010: XML 1.0, WCAG 2.0, HTML 4.01.
 * @module src/services/sources/shared/profiles/xmlspec
 */

import { headingSlug, type ListStyle, type Meaning, type Profile } from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';

const SKIP: Meaning = { as: 'skip' };
const HEAD: Meaning = { as: 'block', region: 'head' };
const BACK: Meaning = { as: 'block', region: 'back' };
const BLOCK: Meaning = { as: 'block' };
const SECTION: Meaning = { as: 'section' };
const CONTENTS: Meaning = { as: 'section', region: 'contents' };
const KEYWORD: Meaning = { as: 'keyword' };
const CRITERION_NAME: Meaning = { as: 'heading', level: 5 };
const NOTE: Meaning = { as: 'block', note: true, informative: true };
const EXAMPLE: Meaning = {
  as: 'block',
  informative: true,
  label: 'example',
  region: 'example',
};
const EXAMPLE_CODE: Meaning = { as: 'pre', informative: true, label: 'example' };

const LEFT_OUT: readonly string[] = [
  // Links to the pages before and after.
  'navbar',
  // Links out of WCAG to its Understanding and Quick Reference pages.
  'doclinks',
  'supportlinks',
  'und-gl-link',
  'screenreader',
];

const EXAMPLES: readonly string[] = ['example', 'exampleOuter', 'exampleInner'];

/** The stylesheet numbers a list by its class. */
const LISTS: ReadonlyMap<string, Meaning> = new Map(
  (
    [
      ['enumar', '1'],
      ['enumla', 'a'],
      ['enumlr', 'i'],
      ['enumua', 'A'],
      ['enumur', 'I'],
    ] satisfies [string, ListStyle][]
  ).map(([name, style]) => [name, { as: 'ol', style }]),
);

/** WCAG 2.0 prints a criterion's number and name in bold and has no heading for them. Its exceptions and the conformance requirements have the same class: those are lines of a list, and "1." to "5." */
const isCriterionName = (element: HtmlElement) =>
  element.has('sc-handle') &&
  element.parent?.has('sctxt') === true &&
  element.closest((around) => around.has('sc')) !== undefined;

function boxOf(element: HtmlElement): Meaning | undefined {
  if (element.has('note')) return NOTE;
  return EXAMPLES.some((name) => element.has(name)) ? EXAMPLE : undefined;
}

/** The name printed above a group of productions, such as "Encoding Declaration" in XML § 4.3.3. A heading of `div.div3` is an `h4`, and a deeper one there opens no division: the text that follows still belongs to § 4.3.3. */
function namesProductions({ parent }: HtmlElement, level: number): boolean {
  const division = /^div(\d)$/.exec(parent?.attributes.get('class') ?? '')?.[1];
  return division !== undefined && level > Number(division) + 1;
}

function meaningOf(element: HtmlElement): Meaning | undefined {
  const { attributes, tag } = element;
  if (tag === 'h5' || tag === 'h6') {
    return namesProductions(element, Number(tag.slice(1))) ? BLOCK : undefined;
  }
  // XML 1.0 marks the word "Definition" and gives the term as its title.
  const term = tag === 'a' && !attributes.has('href') && attributes.get('title')?.trim();
  if (term && element.id !== undefined) return { as: 'dfn', term };
  if (!attributes.has('class')) return undefined;
  if (LEFT_OUT.some((name) => element.has(name))) return SKIP;
  switch (tag) {
    case 'div':
      if (element.has('head')) return HEAD;
      if (element.has('back')) return BACK;
      if (element.has('toc')) return CONTENTS;
      // A success criterion of WCAG 2.0.
      return element.has('sc') ? SECTION : boxOf(element);
    case 'p':
      return boxOf(element);
    case 'pre':
      return EXAMPLES.some((name) => element.has(name)) ? EXAMPLE_CODE : undefined;
    case 'strong':
      return isCriterionName(element) ? CRITERION_NAME : undefined;
    case 'em':
      return element.has('rfc2119') ? KEYWORD : undefined;
    case 'ol':
      return LISTS.get(attributes.get('class') ?? '');
    default:
      return;
  }
}

/** Appendices have a letter and no word before it: "D Expansion of Entity and Character References". */
const LETTERED = /^([A-Z])\s+(\S.*)$/;

export const xmlspec: Profile = {
  introducedSteps: true,
  element: meaningOf,
  heading({ container, documentTitle, element, heading, ids, level, number, region }) {
    if (level === 1 && documentTitle === undefined) return { as: 'title' };
    // "W3C Recommendation 26 November 2008" is a line of the title page.
    if (region === 'head' || region === 'example') return { as: 'paragraph' };
    const [, letter, words] =
      (region === 'back' && number === undefined && LETTERED.exec(heading)) || [];
    const printed = letter ?? number;
    const isCriterion = container?.has('sc') ?? false;
    const name = isCriterion ? heading.replace(/:$/, '') : (words ?? heading);
    const anchor = (isCriterion ? container?.id : element.id) ?? ids[0];
    return {
      as: 'section',
      id: anchor ?? printed ?? headingSlug(name),
      anchor,
      heading: name,
      ...(printed !== undefined && { number: printed }),
      ...(region === 'contents' && { role: 'toc' }),
    };
  },
};
