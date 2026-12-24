/**
 * @fileoverview The markup of Bikeshed, which CSS modules, WebAuthn, and WHATWG's specifications are made with. The HTML Standard's own generator writes the same classes, and so did the tools before Bikeshed.
 * @module src/services/sources/shared/profiles/bikeshed
 */

import type { BlockKind } from '../../../../domain/model.js';
import { headingSlug, type Meaning, type Profile, type Traits } from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';

const SKIP: Meaning = { as: 'skip' };
const HEAD: Meaning = { as: 'block', region: 'head' };
const SECTION: Meaning = { as: 'section' };
const NUMBER: Meaning = { as: 'number' };
const KEYWORD: Meaning = { as: 'keyword' };
const DOMINTRO: Meaning = { as: 'dl', holds: 'definitions', informative: true };

/** What is said of the text in a box, by the class of the box. The first that an element has counts. */
const BOXES: readonly (readonly [string, Traits])[] = [
  ['advisement', { note: true, informative: false, label: 'warning' }],
  ['warning', { note: true, informative: true, label: 'warning' }],
  ['critical', { note: true, informative: true, label: 'warning' }],
  ['issue', { note: true, informative: true, label: 'issue' }],
  ['ednote', { note: true, informative: true, label: 'issue' }],
  // WHATWG's name for an open issue.
  ['XXX', { note: true, informative: true, label: 'issue' }],
  ['example', { informative: true, label: 'example' }],
  ['note', { note: true, informative: true }],
  ['domintro', { informative: true }],
  ['informative', { informative: true }],
  ['non-normative', { informative: true }],
];

/** A meaning for each box, made once: the reader asks about every element. */
const boxes = (meaning: Meaning): ReadonlyMap<string, Meaning> =>
  new Map(BOXES.map(([name, traits]) => [name, { ...meaning, ...traits }]));

const BOX_BLOCKS = boxes({ as: 'block' });
const BOX_ITEMS = boxes({ as: 'li' });
const BOX_CODE = boxes({ as: 'pre' });

/** The elements that hold an algorithm, with what they are besides. */
const ALGORITHMS: ReadonlyMap<string, Meaning> = new Map<string, Meaning>([
  ['div', { as: 'block', algorithm: true }],
  ['li', { as: 'li', algorithm: true }],
  ['ol', { as: 'ol', algorithm: true }],
  ['p', { as: 'block', algorithm: true }],
  ['section', { as: 'section', algorithm: true }],
]);

const LEFT_OUT: readonly string[] = [
  'self-link',
  // Panels that open over a term, and those that say which browsers have a feature.
  'dfn-panel',
  'infopanel',
  'mdn-anno',
  'caniuse-status',
];

/** The language that a `pre` names, or the `code` in it. */
const languageOf = (element: HtmlElement) =>
  /(?:^|\s)lang(?:uage)?-(\S+)/.exec(element.attributes.get('class') ?? '')?.[1];

const isContents = ({ attributes, id }: HtmlElement) =>
  id === 'toc' || attributes.get('data-fill-with') === 'table-of-contents';

/** What the classes of an element make of it. */
function classMeaning(element: HtmlElement, open: BlockKind | undefined): Meaning | undefined {
  const { tag } = element;
  if (LEFT_OUT.some((name) => element.has(name))) return SKIP;
  const box = BOXES.find(([name]) => element.has(name))?.[0];
  switch (tag) {
    case 'pre': {
      const language = languageOf(element);
      const meaning = box === undefined ? undefined : BOX_CODE.get(box);
      if (language === undefined) return meaning;
      return meaning?.as === 'pre' ? { ...meaning, language } : { as: 'pre', language };
    }
    case 'code': {
      const language = languageOf(element);
      return language === undefined ? undefined : { as: 'inline', language };
    }
    case 'li':
      return box === undefined ? undefined : BOX_ITEMS.get(box);
    case 'dl':
      return box === 'domintro' ? DOMINTRO : undefined;
    case 'aside':
    case 'details':
    case 'div':
    case 'figure':
    case 'p':
      if (box !== undefined) return BOX_BLOCKS.get(box);
      return element.has('head') ? HEAD : undefined;
    case 'span':
      if (element.has('secno')) return NUMBER;
      break;
    case 'em':
      if (element.has('rfc2119')) return KEYWORD;
      break;
    case 'strong':
      break;
    case 'header':
      return element.has('head') ? HEAD : undefined;
    default:
      return;
  }
  // A paragraph can be one note from its first word to its last. Within a sentence the mark says nothing of the whole.
  return box === undefined || open !== undefined ? undefined : BOX_BLOCKS.get(box);
}

function meaningOf(element: HtmlElement, open: BlockKind | undefined): Meaning | undefined {
  const { attributes, tag } = element;
  const meaning = attributes.has('class') ? classMeaning(element, open) : undefined;
  if (meaning !== undefined) return meaning;
  switch (tag) {
    case 'nav':
      // The others lead to the pages before and after.
      return isContents(element) ? SECTION : SKIP;
    case 'div':
      if (isContents(element)) return SECTION;
      break;
    default:
      break;
  }
  return attributes.has('data-algorithm') || element.has('algorithm')
    ? ALGORITHMS.get(tag)
    : undefined;
}

/** In the HTML Standard, a link has an id of its own, made of the names of its section and its target and counted: `the-form-element:flow-content-2`. */
const isLinkId = (id: string) => /^[^:]+:[^:]/.test(id);

export const bikeshed: Profile = {
  numbersAreMarked: true,
  introducedSteps: true,
  blockAnchor: (ids) => ids.find((id) => !isLinkId(id)),
  element: meaningOf,
  heading({ container, documentTitle, element, heading, ids, level, number, region }) {
    if (level === 1 && documentTitle === undefined) return { as: 'title' };
    // "W3C Working Draft, 1 March 2016" is a line of the title page.
    if (region === 'head') return { as: 'paragraph' };
    const anchor = element.id ?? container?.id ?? ids[0];
    return { as: 'section', id: anchor ?? number ?? headingSlug(heading), anchor };
  },
};
