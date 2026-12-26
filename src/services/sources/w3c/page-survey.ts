/**
 * @fileoverview Looks over a page of a W3C specification before it is read: which family of markup it is, which publication it says it is, whether it is whole, and where its table of contents leads.
 * @module src/services/sources/w3c/page-survey
 */

import { decodeEscapes } from '../../../domain/reference/urls.js';
import type { Profile } from '../shared/html-reader.js';
import { generatorOf, type HtmlElement, walkHtml } from '../shared/html-walk.js';
import { oneLine } from '../shared/one-line.js';
import { bikeshed } from '../shared/profiles/bikeshed.js';
import { respec } from '../shared/profiles/respec.js';
import { xmlspec } from '../shared/profiles/xmlspec.js';

/** One link of a table of contents. */
export interface ContentsLink {
  /** The number of its item, `17.6`, where the lists count and nothing is printed. A guess: a stylesheet can count in another way. */
  counted?: string;
  /** Decoded. Absent when the link is to the top of a page. */
  fragment?: string;
  /** The number printed before its title: `17.6`, `A`. */
  number?: string;
  /** The line it stands on up to its end, without the number. */
  title: string;
  /** Without the fragment. */
  url: string;
}

export interface PageSurvey {
  /** In order. Empty when the page has no table of contents. */
  contents: ContentsLink[];
  /** `closed`: its `</html>` was read. Many pages leave the tag out. Those end `outside` every element but `body`, and one that was cut off nearly always ends `inside` one, or on a heading. */
  end: 'closed' | 'outside' | 'inside';
  /** The numbers of its headings are in elements of their own. */
  hasMarkedNumbers: boolean;
  /** Set when its copyright notice links the software licence and not the document licence. One that links both puts the text under the document licence, and code beside it under the other. */
  licence?: { name: string; url: string };
  profile: Profile;
  /** The dated name of the address printed as "This version", or else of the first address of a W3C publication: `REC-xml-20081126`. */
  publication?: string;
}

const PUBLICATION = /\/TR\/(?:\d{4}\/)?([A-Za-z]+-[^\s"'/<>]*\d{6})(?![^\s"'/<>])/i;

const SOFTWARE_LICENCE = /^https:\/\/www\.w3\.org\/.*\b(?:software-license|copyright-software)/i;
const DOCUMENT_LICENCE = /^https:\/\/www\.w3\.org\/.*\b(?:document-license|copyright-documents)/i;

const isContentsName = (name: string) => /^(?:mini-?|full-?)?toc$/i.test(name);

/** Whether an element is marked as a table of contents, by its id or one of its classes. A heading, or an anchor in one, holds only the words above it. The name `contents` tells nothing: InkML has it on the grammar of each element. */
const isContentsBox = ({ attributes, id = '', tag }: HtmlElement) =>
  /^(?:div|dl|nav|ol|p|section|table|ul)$/.test(tag) &&
  [id, ...(attributes.get('class') ?? '').split(/\s+/)].some(isContentsName);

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

const PRINTED_NUMBER =
  /^(?:(?:[Aa]ppendix|[Aa]nnex|[Cc]hapter|[Ss]ection)\s+)?(\d+(?:\.\d+)*|[A-Z](?:\.\d+)*)(?=[\s.:]|$)/;

/**
 * Splits a line of the contents into its number and its title.
 *
 * A capital alone can be the article of a title. It is a number after a word such as "Appendix", before a period or a colon, and where it stands outside the link.
 */
function splitLine(line: string, beforeLink: string): Pick<ContentsLink, 'number' | 'title'> {
  const [printed = '', number] = PRINTED_NUMBER.exec(line) ?? [];
  const isArticle =
    number?.length === 1 &&
    /\D/.test(number) &&
    printed === number &&
    !/^[.:]/.test(line.slice(1)) &&
    beforeLink !== number;
  if (number === undefined || isArticle) return { title: line };
  return { number, title: line.slice(printed.length).replace(/^[\s.:]+/, '') };
}

/** A list of the contents that is open. */
interface OpenList {
  count: number;
  element: HtmlElement;
  /** Undefined for bullets, and for a count that isn't in digits or capitals. */
  isCounted: boolean;
  /** Counts in capitals. */
  isLettered: boolean;
}

function openList(element: HtmlElement): OpenList {
  const style = element.attributes.get('type') ?? '1';
  return {
    count: 0,
    element,
    isCounted: element.tag === 'ol' && /^[1A]$/.test(style),
    isLettered: style === 'A',
  };
}

/** `17.6` for the sixth item of the list in the seventeenth. */
function countIn(lists: readonly OpenList[]): string | undefined {
  if (lists.length === 0 || lists.some(({ count, isCounted }) => !isCounted || count < 1)) {
    return undefined;
  }
  return lists
    .map(({ count, isLettered }) =>
      isLettered && count <= 26 ? String.fromCodePoint(64 + count) : String(count),
    )
    .join('.');
}

/** @param url The page's address, against which its links are read. */
export function surveyPage(html: string, url: string): PageSurvey {
  const contents: ContentsLink[] = [];
  const marks = { hasDivisions: false, hasMarkedNumbers: false, hasSections: false };
  /** The first dated address on the page, and the first after the words "This version". Some pages link a companion document above their title. */
  let firstPublication: string | undefined;
  let ownPublication: string | undefined;
  let hasNamedVersion = false;
  let licence: PageSurvey['licence'];
  let hasDocumentLicence = false;
  let boxes = 0;
  let line = '';
  let beforeLink = '';
  const lists: OpenList[] = [];
  let isFirstInItem = false;
  let heading: { level: number; text: string } | undefined;
  /** The level of the heading "Table of Contents", while what follows is under it. */
  let contentsLevel: number | undefined;
  /** How many elements besides `html` and `body` are open: now, and where the last text stood. */
  let open = 0;
  let openAtText = 0;
  const isInContents = () => boxes > 0 || contentsLevel !== undefined;
  const isPageBox = (tag: string) => tag === 'html' || tag === 'body';
  const look = (text: string) => {
    if (ownPublication !== undefined) return;
    const found = PUBLICATION.exec(text)?.[1];
    firstPublication ??= found;
    if (hasNamedVersion) ownPublication = found;
  };

  // The line feed is a last text, after every end tag that the page has.
  const isClosed = walkHtml(`${html}\n`, {
    open(element) {
      const { attributes, tag } = element;
      if (tag === 'head' || tag === 'script' || tag === 'style') return 'skip';
      if (!isPageBox(tag)) open++;
      if (isContentsBox(element)) boxes++;
      if (tag === 'section') marks.hasSections = true;
      if (element.has('div1')) marks.hasDivisions = true;
      if (heading && element.has('secno')) marks.hasMarkedNumbers = true;
      if (ENDS_LINE.test(tag)) line = '';
      if ((tag === 'ol' || tag === 'ul') && isInContents()) lists.push(openList(element));
      const list = lists.at(-1);
      if (tag === 'li' && list) {
        list.count++;
        isFirstInItem = true;
      }
      const level = HEADING.exec(tag)?.[1];
      if (level !== undefined) heading = { level: Number(level), text: '' };
      if (tag === 'a') {
        // Only a number is looked for there, and a line can go on through many links.
        beforeLink = line.length < 40 ? line.trim() : '';
        const href = attributes.get('href') ?? '';
        look(href);
        if (element.closest((around) => around.has('copyright')) !== undefined) {
          const terms = URL.parse(href, url)?.href ?? '';
          if (DOCUMENT_LICENCE.test(terms)) hasDocumentLicence = true;
          if (SOFTWARE_LICENCE.test(terms)) {
            licence ??= { name: 'W3C Software and Document License', url: terms };
          }
        }
      }
      return;
    },
    text(text) {
      openAtText = open;
      look(text);
      if (/\bthis version\b/i.test(text)) hasNamedVersion = true;
      if (heading) heading.text += text;
      if (isInContents()) line += text;
    },
    close(element) {
      const { attributes, tag } = element;
      if (!isPageBox(tag)) open--;
      if (heading && HEADING.test(tag)) {
        const words = oneLine(heading.text);
        // Inside a marked box, the box says where the contents end. InkML has "Contents" above what each element holds, as an `h6`.
        const isAbove = heading.level < 4 && /\bcontents:?$/i.test(words);
        if (isAbove && boxes === 0) contentsLevel ??= heading.level;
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
          const counted = isFirstInItem ? countIn(lists) : undefined;
          contents.push({
            url: target.href,
            ...splitLine(oneLine(line), beforeLink),
            ...(counted !== undefined && { counted }),
            ...(fragment !== '' && { fragment }),
          });
        }
        line = '';
        isFirstInItem = false;
      }
      if (lists.at(-1)?.element === element) lists.pop();
      if (isContentsBox(element) && --boxes === 0) contentsLevel = undefined;
    },
  });
  const publication = ownPublication ?? firstPublication;
  const isInside = openAtText > 0 || /(?:[^>\s]|<\/h[1-6]>)\s*$/i.test(html.slice(-200));
  return {
    contents,
    hasMarkedNumbers: marks.hasMarkedNumbers,
    end: isClosed ? 'closed' : isInside ? 'inside' : 'outside',
    profile: profileOf(html, marks),
    ...(licence && !hasDocumentLicence && { licence }),
    ...(publication !== undefined && { publication }),
  };
}
