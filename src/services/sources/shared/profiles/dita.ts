/**
 * @fileoverview The markup of the DITA Open Toolkit, in which OASIS publishes DITA itself: one page a topic, and a page with the title and the table of contents.
 * @module src/services/sources/shared/profiles/dita
 */

import { headingSlug, type Meaning, type Profile } from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';

const SKIP: Meaning = { as: 'skip' };
const BLOCK: Meaning = { as: 'block' };
const NOTE: Meaning = { as: 'block', note: true, informative: true };
const WARNING: Meaning = { as: 'block', note: true, informative: false, label: 'warning' };
const EXAMPLE: Meaning = { as: 'block', informative: true, label: 'example' };
/** The headings of the page with the contents, which are paragraphs. */
const HEADINGS: ReadonlyMap<string, Meaning> = new Map(
  Object.entries({ title: 1, notices: 1, heading1: 1, heading2: 2, heading3: 3 }).map(
    ([name, level]) => [name, { as: 'heading', level }],
  ),
);

/** The foot of a page, and links to the topics around one and below it, each with the first words of that page. */
const LEFT_OUT: readonly string[] = [
  'familylinks',
  'footer',
  'linkpreviews',
  'olchildlink',
  'related-links',
  'ulchildlink',
];
const WARNINGS: readonly string[] = ['attention', 'caution', 'danger', 'important', 'warning'];

function boxOf(element: HtmlElement): Meaning | undefined {
  if (element.has('note')) return WARNINGS.some((name) => element.has(name)) ? WARNING : NOTE;
  return element.has('example') ? EXAMPLE : undefined;
}

function meaningOf(element: HtmlElement): Meaning | undefined {
  if (element.attributes.has('class') && LEFT_OUT.some((name) => element.has(name))) return SKIP;
  switch (element.tag) {
    case 'div':
      return boxOf(element);
    case 'footer':
      return SKIP;
    case 'p':
      return HEADINGS.get(element.attributes.get('class') ?? '');
    // "Figure 1. Simple definition list example"
    case 'span':
      return element.has('figcap') ? BLOCK : undefined;
    default:
      return;
  }
}

/** The id of the topic that a heading stands in. */
const topicOf = (element: HtmlElement) => element.closest(({ tag }) => tag === 'body')?.id;

/**
 * A topic is addressed by its number, and a part of one by its id: `term__attributes`. Every topic about an element has parts called "Attributes" and "Example".
 *
 * A topic without a number has no `anchor` of its own: the contents of DITA 1.1 link such a page and no place on it. Its ids are in `ids`.
 */
export const dita: Profile = {
  element: meaningOf,
  heading({ element, heading, ids, level, number }) {
    if (element.tag === 'p' && element.has('title')) return { as: 'title' };
    if (number !== undefined) return { as: 'section', id: number, anchor: ids[0], level: 1 };
    const topic = topicOf(element);
    if (topic === undefined) return { as: 'section', id: headingSlug(heading), anchor: ids[0] };
    if (level === 1) return { as: 'section', id: topic };
    return {
      as: 'section',
      id: ids[0] ?? `${topic}__${headingSlug(heading)}`,
      anchor: ids[0],
      level,
    };
  },
};
