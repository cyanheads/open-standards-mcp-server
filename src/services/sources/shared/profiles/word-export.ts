/**
 * @fileoverview The markup of documents written in Word or generated from Markdown and XML, as OASIS publishes them. A page from Word goes through `rewriteWordHtml()` first.
 * @module src/services/sources/shared/profiles/word-export
 */

import { headingSlug, type Meaning, type Profile } from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';

const SKIP: Meaning = { as: 'skip' };
const NOTE: Meaning = { as: 'block', note: true, informative: true };
const NUMBERED: Meaning = { as: 'dl', holds: 'numbered' };
const CODE: Meaning = { as: 'pre' };
const TITLE: Meaning = { as: 'heading', level: 1 };

function meaningOf(element: HtmlElement): Meaning | undefined {
  switch (element.tag) {
    case 'a':
      // The "←" beside each heading, which leads back to the contents.
      return element.has('toc') ? SKIP : undefined;
    case 'blockquote':
      return NOTE;
    case 'dl':
      return element.has('word-list') ? NUMBERED : undefined;
    // The CSAF pages mark their title so.
    case 'h1big':
      return TITLE;
    case 'p':
      return element.has('OasisTitle') ? TITLE : undefined;
    case 'table':
      // AMQP's drawings and type declarations. Their lines and spaces count.
      return element.has('pre') || element.has('signature') ? CODE : undefined;
    default:
      return;
  }
}

/** Word can set a caption as a heading: "Figure 2.1 - Structure of an MQTT Control Packet". */
const CAPTION = /^(?:figure|table)\s*\d/i;
/** "18 November 2022" on a title page is no section 18. */
const DATE = /^\d{1,2} \p{L}+ \d{4}$/u;

export const wordExport: Profile = {
  element: meaningOf,
  heading({ documentTitle, element, heading, ids, level, number, text }) {
    if (element.has('word-title') || element.has('OasisTitle') || element.tag === 'h1big') {
      return { as: 'title' };
    }
    if (CAPTION.test(text) || DATE.test(text)) return { as: 'paragraph' };
    // A title repeated above the text.
    if (number === undefined && text === documentTitle) return { as: 'title' };
    return {
      as: 'section',
      id: number ?? headingSlug(heading),
      anchor: ids[0],
      // The number says where a section stands, and the size of its heading doesn't always.
      level: number?.split('.').length ?? level,
      ...(element.has('word-contents') && { role: 'toc' }),
    };
  },
};
