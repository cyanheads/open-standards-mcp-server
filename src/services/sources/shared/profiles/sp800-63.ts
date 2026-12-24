/**
 * @fileoverview The markup of NIST's Digital Identity Guidelines, SP 800-63-4 and its three volumes, each of which is one page.
 * @module src/services/sources/shared/profiles/sp800-63
 */

import { headingSlug, type Meaning, type Profile } from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';

const SKIP: Meaning = { as: 'skip' };
const BLOCK: Meaning = { as: 'block' };
const NOTE: Meaning = { as: 'block', note: true, informative: true };

const LEFT_OUT: readonly string[] = [
  // The switch between one page and many.
  'page-switch',
  // The icon that links a heading to itself.
  'header-link',
  // The number of a footnote, and the arrow back to it. The element around the number has the id that the footnote belongs to.
  'footnote',
  'reversefootnote',
];

function meaningOf(element: HtmlElement): Meaning | undefined {
  switch (element.tag) {
    case 'a':
    case 'div':
      // `\clearpage`, a command for the PDF.
      if (element.attributes.has('latex-literal')) return SKIP;
      if (LEFT_OUT.some((name) => element.has(name))) return SKIP;
      return element.has('footnotes') ? NOTE : undefined;
    case 'blockquote':
      return NOTE;
    case 'li':
      return element.id?.startsWith('fn:') ? BLOCK : undefined;
    case 'nav':
      return SKIP;
    case 'ol':
      return element.parent?.has('footnotes') ? BLOCK : undefined;
    default:
      return;
  }
}

/**
 * The profile for one page.
 *
 * A style sheet numbers the headings, so they are counted here: `data-section` names the chapter, `3` or `B`, and the headings under it count within the one around them. A heading without it has no number.
 */
export function sp80063(): Profile {
  let numbers: (number | string)[] = [];
  return {
    numbersAreMarked: true,
    element: meaningOf,
    heading({ element, heading, ids, level }) {
      const chapter = element.attributes.get('data-section');
      const anchor = element.id ?? ids[0];
      if (!chapter) return { as: 'section', id: anchor ?? headingSlug(heading), anchor };
      if (level === 1) numbers = [chapter];
      else {
        const around = Array.from({ length: level - 1 }, (_, i) => numbers[i] ?? 0);
        numbers = [...around, Number(numbers[level - 1] ?? 0) + 1];
      }
      const number = numbers.join('.');
      return { as: 'section', id: number, anchor, number };
    },
  };
}
