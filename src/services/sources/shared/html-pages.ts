/**
 * @fileoverview Reads a specification that its publisher keeps as many pages: which page holds an address, by its table of contents, and the pages put together as one document.
 * @module src/services/sources/shared/html-pages
 */

import { setImmediate as turn } from 'node:timers/promises';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { Locator, ParsedSection } from '../../../domain/model.js';
import { canonicalUrl, decodeEscapes } from '../../../domain/reference/urls.js';
import { nameKey } from '../../../domain/text.js';
import type { SourceIo } from '../source-adapter.js';
import { type HtmlDocument, type HtmlPage, type Profile, readHtml } from './html-reader.js';
import { decodeHtml, type HtmlElement, walkHtml } from './html-walk.js';

/** As many as the host has room for. */
const PAGES_AT_ONCE = 4;

/** One line of a table of contents. */
export interface ContentsLink {
  fragment: string;
  /** As printed: `4.10.5`, `B.3`. */
  number?: string;
  /** The address of the page, without the fragment. */
  page: string;
  /** The heading, without its number. */
  text: string;
}

const isInContents = (link: HtmlElement) =>
  link.closest((element) => element.tag === 'ol' && element.has('toc')) !== undefined;

/** The links of a page's table of contents, in order: those in an `ol` with the class `toc`, as every generator of these pages writes it. */
export function contentsLinks({ html, url }: HtmlPage): ContentsLink[] {
  const links: ContentsLink[] = [];
  let open: { element: HtmlElement; href: string; text: string } | undefined;
  walkHtml(html, {
    open(element) {
      const href = element.tag === 'a' ? element.attributes.get('href') : undefined;
      if (href?.includes('#') && isInContents(element)) open = { element, href, text: '' };
      return;
    },
    close(element) {
      if (open?.element !== element) return;
      const address = new URL(open.href, url);
      const text = open.text.replace(/\s+/g, ' ').trim();
      const [, number, words] = /^(?:annex )?((?:\d+|[A-Z])(?:\.\d+)*) (.+)$/i.exec(text) ?? [];
      const fragment = decodeEscapes(address.hash.slice(1));
      address.hash = '';
      links.push({
        fragment,
        page: address.href,
        // The menu of a draft of ECMAScript prints "SS:" for "Static Semantics:", and has the heading in full beside it.
        text: element.attributes.get('title') ?? words ?? text,
        ...(number !== undefined && { number }),
      });
      open = undefined;
    },
    text(text) {
      if (open) open.text += text;
    },
  });
  return links;
}

/** The pages on which the contents place an address. Several for a heading that comes up again, and none for what the contents don't list, such as a term. */
function placesOf({ kind, value }: Locator, contents: readonly ContentsLink[]): string[] {
  const key = nameKey(value);
  const isWanted = ({ fragment, number, text }: ContentsLink) => {
    if (kind === 'anchor') return fragment === value;
    if (kind === 'number') return number === value;
    return kind === 'text' && nameKey(text) === key;
  };
  return contents.filter(isWanted).map(({ page }) => page);
}

/** A specification of many pages. */
export interface PageSet {
  /** Fails unless a page is one of this version, read to its end. */
  check(page: HtmlPage, document: HtmlDocument): void;
  contents: readonly ContentsLink[];
  /** The page that the contents are on. */
  first: HtmlPage;
  /** The page of each id in the text, terms included. It is asked for when the contents don't name an id. */
  pageOfIds(): Promise<ReadonlyMap<string, string>>;
  profile: Profile;
  /** What the reader gets of a page. Absent: the page as sent. */
  rewrite?(html: string): string;
}

const broken = (url: string, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url });

/** The pages with every address, or undefined when one can't be placed: then it takes the whole document to say that it isn't there. */
async function pagesWith(
  addresses: readonly Locator[],
  { contents, pageOfIds }: PageSet,
): Promise<ReadonlySet<string> | undefined> {
  const pages = new Set<string>();
  let byId: ReadonlyMap<string, string> | undefined;
  for (const address of addresses) {
    const places = placesOf(address, contents);
    if (places.length === 0 && address.kind === 'anchor') {
      byId ??= await pageOfIds();
      const page = byId.get(address.value);
      if (page !== undefined) places.push(page);
    }
    if (places.length === 0) return undefined;
    for (const page of places) pages.add(page);
  }
  return pages;
}

/** Fails when a page lacks a section that the contents place on it. */
function checkContents(
  { url }: HtmlPage,
  { sections }: HtmlDocument,
  contents: readonly ContentsLink[],
): void {
  const ids = new Set(sections.flatMap(({ anchor = '', ids: own = [] }) => [anchor, ...own]));
  const missing = contents.find(({ fragment, page }) => page === url && !ids.has(fragment));
  if (missing === undefined) return;
  throw broken(url, `The page came back without its section "${missing.text}".`);
}

async function fetchPage(url: string, io: SourceIo): Promise<HtmlPage> {
  const answer = await io.http.bytes({ url }, io);
  if (canonicalUrl(answer.url) !== canonicalUrl(url)) {
    throw broken(url, `The page leads to another address, ${answer.url}.`);
  }
  return { html: decodeHtml(answer.body, answer.contentType), url };
}

/** The number of the section around one: `4` of `4.10`. */
const outerNumber = (number: string | undefined) => /^(.+)\.\d+$/.exec(number ?? '')?.[1];

/**
 * The sections of pages that were read apart, in the order given, as those of one document.
 *
 * Every page prints the title and its own part of the contents above its text, and only those of the first are kept. A section whose page begins below the top of the document goes under the one its number names.
 */
function joinPages(documents: readonly HtmlDocument[]): ParsedSection[] {
  const joined: ParsedSection[] = [];
  const byNumber = new Map<string, ParsedSection>();
  const times = new Map<string, number>();
  for (const [at, { sections }] of documents.entries()) {
    /** This page's sections by the id they had on it. */
    const own = new Map<string, ParsedSection>();
    for (const section of sections) {
      if (at > 0 && section.role === 'front') continue;
      const count = (times.get(section.id) ?? 0) + 1;
      times.set(section.id, count);
      const around =
        section.parent === undefined
          ? byNumber.get(outerNumber(section.number) ?? '')
          : own.get(section.parent);
      const placed: ParsedSection = {
        ...section,
        id: count === 1 ? section.id : `${section.id}~${count}`,
        ...(around && {
          parent: around.id,
          level: around.level + 1,
          informative: section.informative || (section.parent === undefined && around.informative),
          role: section.role === 'body' ? around.role : section.role,
        }),
      };
      own.set(section.id, placed);
      if (placed.number !== undefined) byNumber.set(placed.number, placed);
      joined.push(placed);
    }
  }
  return joined;
}

/**
 * Reads a document from its pages: all of them in the order of the contents, or the first and those that hold every one of `addresses`.
 *
 * Reading takes most of a second for the largest, so other work gets a turn before each page.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` when a page fails, isn't whole, or isn't of this version. A document is never returned with a page missing unless `partial` says so.
 */
export async function readPageSet(
  set: PageSet,
  addresses: readonly Locator[],
  io: SourceIo,
): Promise<{ partial: boolean; sections: ParsedSection[] }> {
  const { contents, first, profile, rewrite = (html: string) => html } = set;
  const read = ({ html, url }: HtmlPage) => readHtml([{ html: rewrite(html), url }], profile);
  const all = [...new Set(contents.map(({ page }) => page))].filter((page) => page !== first.url);
  const holding = addresses.length === 0 ? undefined : await pagesWith(addresses, set);
  const wanted = holding ? all.filter((page) => holding.has(page)) : all;
  const documents = [read(first)];
  for (let i = 0; i < wanted.length; i += PAGES_AT_ONCE) {
    const next = wanted.slice(i, i + PAGES_AT_ONCE);
    for (const page of await Promise.all(next.map((url) => fetchPage(url, io)))) {
      await turn(undefined, { signal: io.signal });
      const document = read(page);
      checkContents(page, document, contents);
      set.check(page, document);
      documents.push(document);
    }
  }
  return { partial: wanted.length < all.length, sections: joinPages(documents) };
}
