/**
 * @fileoverview The markup of documents written in a word processor or generated from Markdown and XML, as OASIS publishes them. A page from Word or OpenOffice goes through `rewriteWordHtml()` first.
 * @module src/services/sources/shared/profiles/word-export
 */

import { headingSlug, type Meaning, type PrintedHeading, type Profile } from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';
import { LEAD_ID } from '../word-html.js';

const SKIP: Meaning = { as: 'skip' };
const NOTE: Meaning = { as: 'block', note: true, informative: true };
const NUMBERED: Meaning = { as: 'dl', holds: 'numbered' };
const CODE: Meaning = { as: 'pre' };
const KEYWORD: Meaning = { as: 'keyword' };
const LEAD: Meaning = { as: 'dfn' };
const TITLE: Meaning = { as: 'heading', level: 1 };
const HEADINGS: readonly Meaning[] = [1, 2, 3, 4, 5, 6].map((level) => ({ as: 'heading', level }));

function meaningOf(element: HtmlElement): Meaning | undefined {
  switch (element.tag) {
    case 'a':
      // The "←" beside each heading, which leads back to the contents.
      return element.has('toc') ? SKIP : undefined;
    // Marked for whoever reads the terms of a document, and taken off again elsewhere.
    case 'b':
    case 'strong':
      return element.id === LEAD_ID ? LEAD : undefined;
    case 'blockquote':
      return NOTE;
    case 'dl':
      return element.has('word-list') ? NUMBERED : undefined;
    case 'em':
      return element.has('keyword') ? KEYWORD : undefined;
    // The CSAF pages mark their title so.
    case 'h1big':
      return TITLE;
    case 'p': {
      if (element.has('OasisTitle')) return TITLE;
      // WSRP 2.0 has `p.title` and `p.heading2`.
      const name = element.attributes.get('class') ?? '';
      if (name === 'title') return TITLE;
      return HEADINGS[Number(/^heading([1-6])\b/.exec(name)?.[1] ?? 0) - 1];
    }
    case 'table':
      // Drawings, type declarations, and samples. Their lines and spaces count.
      return element.has('pre') || element.has('signature') || element.has('codeBlock')
        ? CODE
        : undefined;
    default:
      return;
  }
}

/** Word can set a caption as a heading: "Figure 2.1 - Structure of an MQTT Control Packet". */
const CAPTION = /^(?:figure|table)\s*\d/i;
/** "18 November 2022" on a title page is no section 18. */
export const DATE = /^\d{1,2} \p{L}+ \d{4}$/u;
/** "Appendix 1 - Acknowledgments" is not section 1. */
const NUMBERED_APPENDIX = /^(appendix|annex) (\d+)\b/i;

/** The section that a heading opens, addressed by its number. */
export function numberedSection({
  element,
  heading,
  ids,
  level,
  number,
  text,
}: PrintedHeading): ReturnType<Profile['heading']> {
  const [, word, count] = NUMBERED_APPENDIX.exec(text) ?? [];
  return {
    as: 'section',
    id: word && count ? `${word.toLowerCase()}-${count}` : (number ?? headingSlug(heading)),
    anchor: ids[0],
    // "Annex A - RelaxNG schema"
    heading: heading.replace(/^[-–—:]\s+/, ''),
    // The number says where a section stands, and the size of its heading doesn't always.
    level: number?.split('.').length ?? level,
    ...(element.has('word-contents') && { role: 'toc' }),
  };
}

export const wordExport: Profile = {
  element: meaningOf,
  heading(printed) {
    const { documentTitle, element, number, text } = printed;
    if (
      element.has('word-title') ||
      element.has('OasisTitle') ||
      element.tag === 'h1big' ||
      (element.tag === 'p' && element.has('title'))
    ) {
      return { as: 'title' };
    }
    if (CAPTION.test(text) || DATE.test(text)) return { as: 'paragraph' };
    // A title repeated above the text.
    if (number === undefined && text === documentTitle) return { as: 'title' };
    return numberedSection(printed);
  },
};
