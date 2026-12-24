/**
 * @fileoverview Puts pages of one version of a document, read at different times, together in the document's order.
 * @module src/services/library/merge-pages
 */

import type { DocumentPage, ParsedDocument, ParsedSection } from '../../domain/model.js';

interface Page {
  sections: ParsedSection[];
  /** The address the page was read at. */
  url: string;
}

function pagesOf(sections: readonly ParsedSection[]): Page[] {
  const pages = new Map<string, Page>();
  for (const section of sections) {
    const url = section.url.replace(/#.*$/s, '');
    const page = pages.get(url);
    if (page) page.sections.push(section);
    else pages.set(url, { url, sections: [section] });
  }
  return [...pages.values()];
}

/** By parts: digits by value, and before letters, since annexes come last. A number comes before those under it. */
function compareNumbers(a: string, b: string): number {
  const [left, right] = [a.split('.'), b.split('.')];
  for (const [i, part] of left.entries()) {
    const other = right[i];
    if (other === undefined) return 1;
    if (part === other) continue;
    const [value, against] = [Number(part), Number(other)];
    if (Number.isNaN(value) !== Number.isNaN(against)) return Number.isNaN(value) ? 1 : -1;
    const order = Number.isNaN(value) ? (part < other ? -1 : 1) : value - against;
    if (order !== 0) return order;
  }
  return left.length - right.length;
}

/** The order of two pages by the first number on each. One without any is front matter, or comes after the numbered ones, as references do. */
function compareByNumber(a: Page, b: Page): number {
  const number = ({ sections }: Page) =>
    sections.find((section) => section.number !== undefined)?.number;
  const [left, right] = [number(a), number(b)];
  if (left !== undefined && right !== undefined) return compareNumbers(left, right);
  const rank = (page: Page, own: string | undefined) => {
    if (own !== undefined) return 1;
    const role = page.sections[0]?.role;
    return role === 'front' || role === 'toc' ? 0 : 2;
  };
  return rank(a, left) - rank(b, right);
}

/**
 * The pages of `stored` and those of `read`, which are of one version. A page in both is taken from `read`. So that ids stay unique, a stored page is left out when it has an id that a page of `read` has too.
 *
 * `order` is `CatalogEntry.pages`. The section numbers decide when it is absent or lacks one of the pages.
 */
export function mergePages(
  stored: ParsedDocument,
  read: ParsedDocument,
  order: readonly DocumentPage[] = [],
): ParsedDocument {
  const fresh = pagesOf(read.sections);
  const urls = new Set(fresh.map(({ url }) => url));
  const ids = new Set(read.sections.map(({ id }) => id));
  const kept = pagesOf(stored.sections).filter(
    ({ sections, url }) => !urls.has(url) && !sections.some(({ id }) => ids.has(id)),
  );
  const pages = [...kept, ...fresh];
  const position = ({ sections: [first] }: Page) =>
    order.findIndex(({ id }) => id === first?.id.replace(/#.*$/s, ''));
  const isPlaced = pages.every((page) => position(page) !== -1);
  const inOrder = pages.toSorted(isPlaced ? (a, b) => position(a) - position(b) : compareByNumber);
  return { ...stored, ...read, sections: inOrder.flatMap(({ sections }) => sections) };
}
