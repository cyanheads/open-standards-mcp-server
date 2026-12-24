/**
 * @fileoverview The markup of W3C's XML specifications and of the pages W3C's editors wrote by hand, most of them before about 2010: XML 1.0, WCAG 2.0, HTML 4.01, SVG.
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
const TERM: Meaning = { as: 'dfn' };
const NOTE: Meaning = { as: 'block', note: true, informative: true };
const ISSUE: Meaning = { ...NOTE, label: 'issue' };
const WARNING: Meaning = { ...NOTE, label: 'warning' };
const EXAMPLE: Meaning = {
  as: 'block',
  informative: true,
  label: 'example',
  region: 'example',
};
const COUNTER_EXAMPLE: Meaning = { ...EXAMPLE, label: 'counter-example' };
const EXAMPLE_CODE: Meaning = {
  as: 'pre',
  informative: true,
  label: 'example',
};
const COUNTER_EXAMPLE_CODE: Meaning = {
  ...EXAMPLE_CODE,
  label: 'counter-example',
};
const ALGORITHM: Meaning = { as: 'block', algorithm: true };
const STEPS: Meaning = { as: 'ol', algorithm: true };

const LEFT_OUT: readonly string[] = [
  // Links to the pages before and after, and in MathML to the places on the page.
  'navbar',
  'minitoc',
  // Links out of WCAG to its Understanding and Quick Reference pages.
  'doclinks',
  'supportlinks',
  'und-gl-link',
  'screenreader',
];

/** Not MathML's `strict-mathml-example`: it holds rules for rewriting, with headings of their own. */
const EXAMPLE_CLASS =
  /(?:^|\s)(?:(?:an)?example(?:Outer|Inner)?|(?:css|deprecated|dtd|html|mathml|xml)-example)(?=\s|$)/;
/** HTML 4.01 and CSS 2: what the class holds is invalid. */
const INVALID_CLASS = 'illegal-example';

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

const isExample = ({ attributes }: HtmlElement) =>
  EXAMPLE_CLASS.test(attributes.get('class') ?? '');

function boxOf(element: HtmlElement): Meaning | undefined {
  // The second is SVG 2's: a decision of the working group, beside the text that it led to.
  if (element.has('note') || element.has('annotation')) return NOTE;
  if (element.has('issue') || element.has('ednote')) return ISSUE;
  // CSS 2 opens every chapter with the second one.
  if (element.has('warning') || element.has('annoying-warning')) return WARNING;
  if (element.has(INVALID_CLASS)) return COUNTER_EXAMPLE;
  if (isExample(element)) return EXAMPLE;
  return element.has('algorithm') ? ALGORITHM : undefined;
}

/** SVG's line of links to the pages before and after, at the top and the bottom of each. */
const isPageHeader = (element: HtmlElement) =>
  element.has('header') &&
  (element.has('top') || element.has('bottom') || element.closest(isContentsNav) !== undefined);

const isContentsNav = ({ id, tag }: HtmlElement) => tag === 'nav' && id === 'toc';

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
  const term =
    tag === 'a' && !attributes.has('href') && attributes.get('title')?.replace(/\s+/g, ' ').trim();
  if (term && element.id !== undefined) return { as: 'dfn', term };
  if (tag === 'nav') return isContentsNav(element) ? CONTENTS : undefined;
  // XML Schema 1.1 prints the term in bold.
  if (tag === 'b') return element.parent?.has('termdef') === true ? TERM : undefined;
  if (!attributes.has('class')) return undefined;
  if (LEFT_OUT.some((name) => element.has(name))) return SKIP;
  switch (tag) {
    case 'div':
      if (element.has('head')) return HEAD;
      if (element.has('back')) return BACK;
      if (element.has('toc')) return CONTENTS;
      if (isPageHeader(element)) return SKIP;
      // A success criterion of WCAG 2.0.
      return element.has('sc') ? SECTION : boxOf(element);
    case 'table':
      // OWL and RIF lay their contents out in one.
      return element.has('toc') ? CONTENTS : undefined;
    case 'p':
      return boxOf(element);
    case 'pre':
      if (element.has(INVALID_CLASS)) return COUNTER_EXAMPLE_CODE;
      return isExample(element) ? EXAMPLE_CODE : undefined;
    case 'strong':
      return isCriterionName(element) ? CRITERION_NAME : undefined;
    case 'em':
      return element.has('rfc2119') || element.has('RFC2119') ? KEYWORD : undefined;
    case 'span':
      // XML Schema 1.1 and the Character Model.
      if (element.has('rfc2119')) return KEYWORD;
      // XSLT 3.0 writes its keywords in lowercase, and its stylesheet shows them in capitals.
      if (element.has('verb')) return KEYWORD;
      // The Character Model, and SPARQL.
      return element.has('new-term') || element.has('definedTerm') ? TERM : undefined;
    case 'ol':
      if (element.has('algorithm')) return STEPS;
      return LISTS.get(attributes.get('class') ?? '');
    default:
      return;
  }
}

/** Appendices have a letter and no word before it: "D Expansion of Entity and Character References". */
const LETTERED = /^([A-Z])\s+(\S.*)$/;
/** VoiceXML: "A — Glossary of Terms", and "Appendix C — Form Interpretation Algorithm", whose number is read by then. */
const DASHED = /^(?:([A-Z])\s*)?[—–]\s*(\S.*)$/;

/** Lines of a title page that has no box around it: `REC-smil-19980615`, `W3C Recommendation 26 November 2008`. */
const TITLE_LINE =
  /^(?:(?:W3C|World Wide Web Consortium)\b.{0,60}\b(?:\d{4}|\d{6}|\d{8})|(?:CR|NOTE|PR|REC|WD)-\S{1,60}-\d{6,8})$/;

/** InkML prints "Contents:" above what an element holds. */
const isElementContents = (heading: string, level: number) =>
  level > 3 && /^contents:?$/i.test(heading);

export const xmlspec: Profile = {
  introducedSteps: true,
  element: meaningOf,
  heading({ container, documentTitle, element, heading, ids, level, number, region }) {
    if (level === 1 && documentTitle === undefined) return { as: 'title' };
    if (region === 'head' || region === 'example' || TITLE_LINE.test(heading)) {
      return { as: 'paragraph' };
    }
    const [, letter, words] =
      DASHED.exec(heading) ??
      ((region === 'back' && number === undefined && LETTERED.exec(heading)) || []);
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
      ...(isElementContents(heading, level) && { role: 'body' }),
    };
  },
};
