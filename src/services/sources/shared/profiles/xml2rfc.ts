/**
 * @fileoverview The markup of xml2rfc 2.35 and later: RFC 8650 and every later RFC, Internet-Drafts, JSON Schema 2020-12, and the newer OpenID specifications.
 * @module src/services/sources/shared/profiles/xml2rfc
 */

import { headingSlug, type Meaning, type Profile } from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';

const SKIP: Meaning = { as: 'skip' };
const NUMBER: Meaning = { as: 'number' };
const KEYWORD: Meaning = { as: 'keyword' };
const NOTE: Meaning = { as: 'block', note: true, informative: true };
const NUMBERED_ITEMS: Meaning = { as: 'dl', holds: 'numbered' };

/** `lang-json` on a piece of source code, as in RFC 9110, or on the box around it. */
function languageOf(pre: HtmlElement): string | undefined {
  for (const element of [pre, pre.parent]) {
    const named = /(?:^|\s)lang-(\S+)/.exec(element?.attributes.get('class') ?? '')?.[1];
    if (named !== undefined) return named;
  }
  return undefined;
}

function meaningOf(element: HtmlElement): Meaning | undefined {
  switch (element.tag) {
    case 'a':
      if (element.has('pilcrow') || element.has('toplink')) return SKIP;
      return element.has('section-number') ? NUMBER : undefined;
    case 'aside':
      return NOTE;
    case 'div':
      // The line of an author's address that holds the e-mail address.
      return element.has('email') ? SKIP : undefined;
    case 'dl':
      // An ordered list whose numbers have a form of their own: `(a)`, `REQ1.`.
      return element.has('olPercent') ? NUMBERED_ITEMS : undefined;
    case 'pre': {
      const language = languageOf(element);
      return language === undefined ? undefined : { as: 'pre', language };
    }
    case 'span':
      return element.has('bcp14') ? KEYWORD : undefined;
    case 'table':
      // The running header and footer.
      return element.has('ears') ? SKIP : undefined;
    default:
      return undefined;
  }
}

/** The paragraph and section ids this tool makes: `section-15.6.4-1`, `appendix-B.3`. */
const POSITION_ID = /^(?:section|appendix)-/;

export const xml2rfc: Profile = {
  numbersAreMarked: true,
  element: meaningOf,
  blockAnchor: (ids) => ids.findLast((id) => POSITION_ID.test(id)),
  heading({ container, element, heading, number }) {
    if (element.id === 'rfcnum') return { as: 'skip' };
    if (element.id === 'title') return { as: 'title' };
    const anchor = container?.id ?? element.id;
    // Unnumbered sections are cited by the rest of their id, unless that only says what kind they are.
    const rest = anchor?.replace(POSITION_ID, '');
    const named = rest !== undefined && !/^(?:toc|boilerplate|note|appendix)\b/.test(rest);
    const id = number ?? (named ? rest : headingSlug(heading));
    if (anchor?.startsWith('section-boilerplate')) {
      return { as: 'section', id, anchor, role: 'boilerplate' };
    }
    return { as: 'section', id, anchor };
  },
};
