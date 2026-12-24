/**
 * @fileoverview The markup of ReSpec: many W3C specifications, and OpenAPI with Arazzo and Overlay.
 * @module src/services/sources/shared/profiles/respec
 */

import { headingSlug, type Meaning, type Profile } from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';

const SKIP: Meaning = { as: 'skip' };
const BLOCK: Meaning = { as: 'block' };
const HEAD: Meaning = { as: 'block', region: 'head' };
const NUMBER: Meaning = { as: 'number' };
const KEYWORD: Meaning = { as: 'keyword' };
const SECTION: Meaning = { as: 'section' };
const INFORMATIVE: Meaning = { as: 'section', informative: true };
const NORMATIVE: Meaning = { as: 'section', informative: false };
const NOTE: Meaning = { as: 'block', note: true, informative: true };
const ISSUE: Meaning = { ...NOTE, label: 'issue' };
const ADVISEMENT: Meaning = { as: 'block', note: true, informative: false, label: 'warning' };
const WARNING: Meaning = { ...NOTE, label: 'warning' };
const EXAMPLE = { informative: true, label: 'example' } as const;

const LEFT_OUT: readonly string[] = [
  // Panels that open over a term or a feature.
  'dfn-panel',
  'mdn',
  'mdn-anno',
  'caniuse-stats',
  // Links out of WCAG to its Understanding and Quick Reference pages.
  'doclinks',
  'supportlinks',
  // Tabs over JSON-LD's examples, with the links that open one in a playground.
  'selectors',
  'playground',
  'logos',
  'screenreader',
  // A link from a heading to itself.
  'permalink',
];

/** A class beginning `lang-` or `language-`. The class a highlighter adds is its guess, and it takes DID documents for CSS. */
const languageOf = (pre: HtmlElement) =>
  /(?:^|\s)lang(?:uage)?-(\S+)/.exec(pre.attributes.get('class') ?? '')?.[1];

/** What a box around text is, by its class. */
function boxOf(element: HtmlElement): Meaning | undefined {
  if (element.has('note')) return NOTE;
  if (element.has('issue') || element.has('ednote')) return ISSUE;
  if (element.has('advisement')) return ADVISEMENT;
  if (element.has('warning')) return WARNING;
  if (element.has('example')) return { as: 'block', ...EXAMPLE };
  return element.has('head') ? HEAD : undefined;
}

function meaningOf(element: HtmlElement): Meaning | undefined {
  const { tag } = element;
  if (element.attributes.has('class') && LEFT_OUT.some((name) => element.has(name))) return SKIP;
  // "Note" and "Issue 3" are marked as headings of their boxes. Older pages mark their real headings so too.
  if (element.attributes.get('role') === 'heading' && !/^h[1-6]$/.test(tag)) return BLOCK;
  switch (tag) {
    case 'a': {
      if (!element.has('self-link')) return;
      // The number of an example is a link to itself.
      return element.closest((around) => around.has('marker')) ? undefined : SKIP;
    }
    case 'bdi':
    case 'span':
      return element.has('secno') ? NUMBER : undefined;
    case 'em':
      return element.has('rfc2119') ? KEYWORD : undefined;
    case 'nav':
      return element.id === 'toc' ? SECTION : undefined;
    case 'p':
      return element.id === 'back-to-top' ? SKIP : boxOf(element);
    case 'pre': {
      const language = languageOf(element);
      const named = language === undefined ? {} : { language };
      if (element.has('example')) return { as: 'pre', ...named, ...EXAMPLE };
      return language === undefined ? undefined : { as: 'pre', language };
    }
    case 'section':
      if (element.has('informative')) return INFORMATIVE;
      if (element.has('normative')) return NORMATIVE;
      return element.has('note') ? NOTE : undefined;
    case 'aside':
    case 'div':
      return boxOf(element);
    default:
      return;
  }
}

export const respec: Profile = {
  numbersAreMarked: true,
  introducedSteps: true,
  element: meaningOf,
  heading({ container, documentTitle, element, heading, ids, level, number, region }) {
    if (level === 1 && documentTitle === undefined) return { as: 'title' };
    // "W3C Recommendation 19 July 2022" is a line of the title page.
    if (region === 'head' && container === undefined) return { as: 'paragraph' };
    const anchor = container?.id ?? element.id ?? ids[0];
    const id = anchor ?? number ?? headingSlug(heading);
    if (anchor === 'sotd') return { as: 'section', id, anchor, role: 'boilerplate' };
    return { as: 'section', id, anchor };
  },
};
