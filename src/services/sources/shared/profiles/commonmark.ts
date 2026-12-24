/**
 * @fileoverview The markup of the CommonMark specification, whose pages come from three generators: up to 0.15, up to 0.21, and since then.
 * @module src/services/sources/shared/profiles/commonmark
 */

import { headingSlug, type Meaning, type Profile } from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';

const SKIP: Meaning = { as: 'skip' };
const NUMBER: Meaning = { as: 'number' };
const DEFINED: Meaning = { as: 'dfn' };
/** The examples are the tests a parser has to pass, so they aren't informative. */
const EXAMPLE: Meaning = { as: 'block', label: 'example' };

function meaningOf(element: HtmlElement): Meaning | undefined {
  switch (element.tag) {
    case 'a':
      // "Try It" opens the example in a playground.
      if (element.has('dingus')) return SKIP;
      return element.has('definition') ? DEFINED : undefined;
    case 'div':
      // The contents have no heading, and are links to the sections.
      if (element.id === 'TOC') return SKIP;
      return element.has('example') ? EXAMPLE : undefined;
    case 'span':
      return element.has('number') || element.has('header-section-number') ? NUMBER : undefined;
    default:
      return;
  }
}

export const commonmark: Profile = {
  element: meaningOf,
  heading({ documentTitle, element, heading, ids, level, number }) {
    if (level === 1 && documentTitle === undefined) return { as: 'title' };
    const anchor = element.id ?? ids[0];
    return { as: 'section', id: number ?? anchor ?? headingSlug(heading), anchor };
  },
};
