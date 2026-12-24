/**
 * @fileoverview Reads one dated publication of a W3C specification from its page, or from its pages when it has several.
 * @module src/services/sources/w3c/document
 */

import type {
  CatalogEntry,
  Locator,
  ParsedDocument,
  ParsedSection,
} from '../../../domain/model.js';
import { canonicalUrl, decodeEscapes } from '../../../domain/reference/urls.js';
import { nameKey } from '../../../domain/text.js';
import { documentNotices } from '../shared/document-notices.js';
import { type HtmlPage, readHtml } from '../shared/html-reader.js';
import { decodeHtml } from '../shared/html-walk.js';
import type { ReadRequest, ReadResult, SourceIo } from '../source-adapter.js';
import { broken } from './api.js';
import { settleChapters } from './chapters.js';
import { type ContentsLink, type PageSurvey, surveyPage } from './page-survey.js';

/** HTML 4.01 has 31. */
const MOST_PAGES = 100;
/** As many as the host has room for. */
const PAGES_AT_ONCE = 4;

/** One publication, as W3C's API gives it. */
export interface Publication {
  /** `YYYY-MM-DD`. */
  date: string;
  isLatest: boolean;
  status: string;
  /** The dated address. */
  uri: string;
}

interface SurveyedPage extends HtmlPage {
  survey: PageSurvey;
}

/** `REC-xml-20081126` of `https://www.w3.org/TR/2008/REC-xml-20081126/`. */
const datedName = (url: string) => /\/([^/]+)\/?(?:Overview\.html)?$/i.exec(url)?.[1] ?? '';

/** The other pages of a specification, in the order of its contents: those beside its first page or in a directory under it. SVG Tiny 1.2 links `refs` without an extension. */
function otherPages({ contents }: PageSurvey, first: string): string[] {
  const directory = first.replace(/[^/]*$/, '');
  const pages = contents
    .map(({ url }) => url)
    .filter(
      (url) =>
        url !== first &&
        url.startsWith(directory) &&
        /^(?!(?:Overview|index)(?:\.|$))(?:[^?]+\.html?|(?:[^?]*\/)?[^?/.]+)$/i.test(
          url.slice(directory.length),
        ),
    );
  return [...new Set(pages)];
}

/** The page that the contents name for a place. Undefined when they name none, or several. A number the contents don't go down to is on the page of its chapter. */
function pageOf({ kind, value }: Locator, contents: readonly ContentsLink[]): string | undefined {
  if (kind === 'anchor') {
    const links = contents.filter(({ fragment }) => fragment === value);
    return links.every(({ url }) => url === links[0]?.url) ? links[0]?.url : undefined;
  }
  if (kind === 'text') {
    const key = nameKey(value);
    return contents.find(({ title }) => nameKey(title) === key)?.url;
  }
  if (kind !== 'number') return undefined;
  // HTML 4.01 leaves the numbers to the browser, and its lists count as its chapters do.
  const field = contents.some(({ number }) => number !== undefined) ? 'number' : 'counted';
  for (const parts = value.toUpperCase().split('.'); parts.length > 0; parts.pop()) {
    const wanted = parts.join('.');
    const link = contents.find((each) => each[field] === wanted);
    if (link) return link.url;
  }
  return undefined;
}

/** The pages of the chapters that can say how MUST is to be read: "Conformance" in CSS 2 and HTML 4.01, and the first chapter of SVG 1.1 and SMIL 3.0. */
const mayDeclare = (contents: readonly ContentsLink[]) =>
  contents
    .filter(
      ({ counted = '', number = counted, title }) =>
        number === '1' ||
        (!number.includes('.') &&
          /\b(?:conformance|conventions?|notations?|terminology)\b/i.test(title)),
    )
    .map(({ url }) => url);

/** Fails for a page that was cut off: it ends inside an element, or before the last place that the contents name on it. */
function checkEnd(page: SurveyedPage, contents: readonly ContentsLink[], ids: Set<string>): void {
  const { survey, url } = page;
  if (survey.end === 'closed') return;
  const last = contents.findLast((link) => link.url === url && link.fragment)?.fragment;
  if (survey.end === 'outside' && (last === undefined || ids.has(last))) return;
  throw broken(url, `The page ${url} was cut off.`);
}

/** The words of a heading and of its line in the contents, which can have its number in one of them alone. */
const isHeadingOf = (heading: string, title: string) =>
  ` ${nameKey(heading)}`.endsWith(` ${nameKey(title)}`);

/** Fails for a page that is something else, such as an error or a chapter of another document: it has none of the places that the contents name on it, and none of the headings. */
function checkChapter(
  { url }: SurveyedPage,
  contents: readonly ContentsLink[],
  sections: readonly ParsedSection[],
): void {
  const own = sections.filter((section) => section.url.split('#', 1)[0] === url);
  const isNamed = contents.some(
    ({ fragment = '', title, url: page }) =>
      page === url &&
      own.some(({ heading, ids = [] }) => isHeadingOf(heading, title) || ids.includes(fragment)),
  );
  if (!isNamed) throw broken(url, `The page ${url} has nothing that the contents name on it.`);
}

/** Fails unless the first page is the publication that was asked for. */
function checkPublication({ survey, url }: SurveyedPage, uri: string, isTitled: boolean): void {
  const { publication } = survey;
  const wanted = datedName(uri);
  if (publication === undefined ? isTitled : publication.toLowerCase() === wanted.toLowerCase()) {
    return;
  }
  throw broken(
    url,
    publication === undefined
      ? `The page for ${wanted} is not that publication.`
      : `The page for ${wanted} holds ${publication}.`,
  );
}

const STATUS_LINE =
  /^(?=.{0,160}\b(?:19|20)?\d\d\b).{0,80}\b(?:recommendation|draft|note|statement|registry|submission)\b/i;

/** `W3C Recommendation 11 December 2008`, as the title page has it. */
const statusLine = (sections: readonly ParsedSection[]) =>
  sections
    .find(({ role }) => role === 'front')
    ?.blocks.slice(0, 8)
    .find(({ kind, text }) => kind !== 'table' && text.length < 200 && STATUS_LINE.test(text))
    ?.text;

const LEVELS = ['A', 'AA', 'AAA'] as const;

/** Adds to a success criterion of WCAG 2 its level, and every level whose claim includes it. */
function withLevel(section: ParsedSection): ParsedSection {
  if (!/^[1-4]\.\d+\.\d+$/.test(section.number ?? '')) return section;
  // WCAG 2.2 removed 4.1.1 and kept its heading.
  if (/\(obsolete and removed\)$/i.test(section.heading)) return { ...section, withdrawn: true };
  const printed = section.blocks
    .slice(0, 3)
    .map(({ text }) => /\(Level (A{1,3})\)/.exec(text)?.[1])
    .find((level) => level !== undefined);
  const level = LEVELS.find((each) => each === printed);
  return level === undefined
    ? section
    : { ...section, conformanceLevel: level, profiles: LEVELS.slice(LEVELS.indexOf(level)) };
}

async function readPage(url: string, io: SourceIo): Promise<SurveyedPage> {
  const { body, contentType, url: landed } = await io.http.bytes({ url }, io);
  if (canonicalUrl(landed) !== canonicalUrl(url)) {
    throw broken(url, `The page ${url} leads to ${landed}.`);
  }
  const html = decodeHtml(body, contentType);
  return { html, url, survey: surveyPage(html, url) };
}

/**
 * The sections of the pages that were read.
 *
 * @param pages The first page of the publication, and others in the order of its contents.
 * @param others How many pages it has besides the first.
 */
function sectionsOf(
  pages: readonly [SurveyedPage, ...SurveyedPage[]],
  others: number,
  entry: CatalogEntry,
  uri: string,
): ParsedSection[] {
  const [first] = pages;
  const { contents } = first.survey;
  // The first page of several can hold no numbered heading.
  const { profile } = pages.find(({ survey }) => survey.hasMarkedNumbers)?.survey ?? first.survey;
  const parsed = readHtml(pages, profile);
  checkPublication(first, uri, nameKey(parsed.title ?? '') === nameKey(entry.title));
  const ids = new Set(
    parsed.sections.flatMap(({ blocks, ids: own = [] }) => [
      ...own,
      ...blocks.flatMap((block) => block.ids ?? []),
    ]),
  );
  for (const page of pages) {
    checkEnd(page, contents, ids);
    if (page !== first) checkChapter(page, contents, parsed.sections);
  }
  const sections = settleChapters(parsed.sections, {
    areNumbersMarked: profile.numbersAreMarked ?? false,
    contents,
    isPartial: pages.length <= others,
    isSplit: others > 0,
  });
  return /^WCAG2\d$/i.test(entry.id) ? sections.map(withLevel) : sections;
}

/** Reads a publication whole, or only the pages with `addresses` when its contents name one for each. */
export async function readPublicationText(
  { addresses = [], entry, have }: ReadRequest,
  { date, isLatest, status, uri }: Publication,
  io: SourceIo,
): Promise<ReadResult> {
  const answer = await io.http.bytes({ url: uri, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') {
    return isLatest ? { state: 'unreadable', why: 'broken_link' } : { state: 'no_such_version' };
  }
  if (canonicalUrl(answer.url) !== canonicalUrl(uri)) {
    throw broken(uri, `The address of ${entry.id} leads to ${answer.url}.`);
  }
  if (answer.contentType !== undefined && !/\bx?html\b/i.test(answer.contentType)) {
    return { state: 'unreadable', why: 'no_text' };
  }
  const html = decodeHtml(answer.body, answer.contentType);
  // The links of an address without its final slash are read against the one it leads to.
  const first = { html, url: answer.url, survey: surveyPage(html, answer.url) };
  const { contents } = first.survey;

  const all = otherPages(first.survey, first.url);
  if (all.length >= MOST_PAGES) return { state: 'unreadable', why: 'too_long' };
  const read = new Map([[first.url, first]]);
  const pagesAt = async (
    urls: readonly string[],
  ): Promise<readonly [SurveyedPage, ...SurveyedPage[]]> => {
    const missing = urls.filter((url) => !read.has(url));
    for (let i = 0; i < missing.length; i += PAGES_AT_ONCE) {
      const next = missing.slice(i, i + PAGES_AT_ONCE);
      const pages = await Promise.all(next.map((url) => readPage(url, io)));
      for (const page of pages) read.set(page.url, page);
    }
    return [first, ...urls.flatMap((url) => read.get(url) ?? [])];
  };

  const named = addresses.map((address) => pageOf(address, contents));
  const isEnough = named.length > 0 && named.every((page) => page !== undefined);
  const declaring = isEnough ? mayDeclare(contents) : [];
  let wanted = isEnough ? all.filter((url) => named.includes(url) || declaring.includes(url)) : all;
  let sections = sectionsOf(await pagesAt(wanted), all.length, entry, uri);
  let notices = documentNotices(sections);
  // The words that say how MUST is to be read decide what is a requirement on every page.
  if (wanted.length < all.length && notices.convention === undefined) {
    wanted = all;
    sections = sectionsOf(await pagesAt(wanted), all.length, entry, uri);
    notices = documentNotices(sections);
  }

  const { licence } = first.survey;
  const document: ParsedDocument = {
    entryId: entry.id,
    version: date,
    isLatest,
    partial: wanted.length < all.length,
    sections,
    stamp: answer.stamp,
    statusText: statusLine(sections) ?? `${status}, ${date}`,
    ...notices,
    ...(licence && { licence }),
  };
  return { state: 'read', document };
}

/** The dated address in a link, when it is one of the publication of that day. */
export const isDatedAddress = (url: string | undefined, date: string | undefined): url is string =>
  url !== undefined &&
  date !== undefined &&
  decodeEscapes(datedName(url)).endsWith(date.replaceAll('-', ''));
