/**
 * @fileoverview Looks over a page of a W3C specification before it is read: which family of markup it is, which publication it says it is, and where its table of contents leads.
 * @module src/services/sources/w3c/page-survey
 */

import { decodeEscapes } from '../../../domain/reference/urls.js';
import type { Profile } from '../shared/html-reader.js';
import { generatorOf, type HtmlElement, walkHtml } from '../shared/html-walk.js';
import { bikeshed } from '../shared/profiles/bikeshed.js';
import { respec } from '../shared/profiles/respec.js';
import { xmlspec } from '../shared/profiles/xmlspec.js';

/** One link of a table of contents. */
export interface ContentsLink {
  /** Decoded. Absent when the link is to the top of a page. */
  fragment?: string;
  /** The line it stands on up to its end, with the number that can come before the link. */
  text: string;
  /** Without the fragment. */
  url: string;
}

export interface PageSurvey {
  /** In order. Empty when the page has no table of contents. */
  contents: ContentsLink[];
  /** The numbers of its headings are in elements of their own. */
  hasMarkedNumbers: boolean;
  /** The page's `</html>` was read. Many pages leave it out. */
  isClosed: boolean;
  /** Set when its copyright notice links the software licence in place of the document licence. */
  licence?: { name: string; url: string };
  profile: Profile;
  /** The dated name in the first address of a W3C publication it prints, which is its own: `REC-xml-20081126`. */
  publication?: string;
}

const PUBLICATION = /\/TR\/(?:\d{4}\/)?([A-Za-z]+-[^\s"'/<>]*\d{6})(?![^\s"'/<>])/i;

const SOFTWARE_LICENCE = /^https:\/\/www\.w3\.org\/.*\b(?:software-license|copyright-software)/i;

const isContentsName = (name: string) => /^(?:mini-?|full-?)?(?:toc|contents)$/i.test(name);

/** Whether an element is marked as a table of contents, by its id or one of its classes. */
const isContentsBox = ({ attributes, id }: HtmlElement) =>
  (id !== undefined && isContentsName(id)) ||
  (attributes.get('class') ?? '').split(/\s+/).some(isContentsName);

const HEADING = /^h([1-6])$/;
/** An element that ends the line before it. Within a line, a number can stand before its link. */
const ENDS_LINE = /^(?:br|dd|div|dl|dt|h[1-6]|li|ol|p|td|tr|ul)$/;

function profileOf(
  html: string,
  marks: { hasDivisions: boolean; hasMarkedNumbers: boolean; hasSections: boolean },
): Profile {
  const generator = generatorOf(html) ?? '';
  if (/^respec\b/i.test(generator)) return respec;
  if (/^bikeshed\b/i.test(generator)) return bikeshed;
  // The tools that wrote these pages before 2016 left no name. A later stylesheet for XML marks numbers too.
  if (!marks.hasMarkedNumbers || marks.hasDivisions) return xmlspec;
  return marks.hasSections ? respec : bikeshed;
}

/** @param url The page's address, against which its links are read. */
export function surveyPage(html: string, url: string): PageSurvey {
  const contents: ContentsLink[] = [];
  const marks = { hasDivisions: false, hasMarkedNumbers: false, hasSections: false };
  let publication: string | undefined;
  let licence: PageSurvey['licence'];
  let boxes = 0;
  let line = '';
  let heading: { level: number; text: string } | undefined;
  /** The level of the heading "Table of Contents", while what follows is under it. */
  let contentsLevel: number | undefined;
  const isInContents = () => boxes > 0 || contentsLevel !== undefined;
  const look = (text: string) => {
    publication ??= PUBLICATION.exec(text)?.[1];
  };

  const isClosed = walkHtml(html, {
    open(element) {
      const { attributes, tag } = element;
      if (tag === 'head' || tag === 'script' || tag === 'style') return 'skip';
      if (isContentsBox(element)) boxes++;
      if (tag === 'section') marks.hasSections = true;
      if (element.has('div1')) marks.hasDivisions = true;
      if (heading && element.has('secno')) marks.hasMarkedNumbers = true;
      if (ENDS_LINE.test(tag)) line = '';
      const level = HEADING.exec(tag)?.[1];
      if (level !== undefined) heading = { level: Number(level), text: '' };
      if (tag === 'a') {
        const href = attributes.get('href') ?? '';
        look(href);
        if (
          SOFTWARE_LICENCE.test(href) &&
          element.closest((around) => around.has('copyright')) !== undefined
        ) {
          licence ??= { name: 'W3C Software and Document License', url: href };
        }
      }
      return;
    },
    text(text) {
      if (publication === undefined) look(text);
      if (heading) heading.text += text;
      if (isInContents()) line += text;
    },
    close(element) {
      const { attributes, tag } = element;
      if (heading && HEADING.test(tag)) {
        const words = heading.text.replace(/\s+/g, ' ').trim();
        // Inside a marked box, the box says where the contents end.
        if (/\bcontents$/i.test(words) && boxes === 0) contentsLevel ??= heading.level;
        else if (contentsLevel !== undefined && heading.level <= contentsLevel) {
          contentsLevel = undefined;
        }
        heading = undefined;
      }
      const href = attributes.get('href');
      if (tag === 'a' && href !== undefined && isInContents()) {
        const target = URL.parse(href, url);
        if (target) {
          const fragment = decodeEscapes(target.hash.slice(1));
          target.hash = '';
          contents.push({
            url: target.href,
            text: line.replace(/\s+/g, ' ').trim(),
            ...(fragment !== '' && { fragment }),
          });
        }
        line = '';
      }
      if (isContentsBox(element) && --boxes === 0) contentsLevel = undefined;
    },
  });
  return {
    contents,
    hasMarkedNumbers: marks.hasMarkedNumbers,
    isClosed,
    profile: profileOf(html, marks),
    ...(licence && { licence }),
    ...(publication !== undefined && { publication }),
  };
}
